use crate::Context;
use crate::conflict::{ConflictResolution, handle_conflict, trash};
use crate::error::{FileError, MetadataError};
use crate::organize::error::OrganizeError;
use crate::scan::error::ScanError;
use crate::scan::{Scan, file::scan_file_inner};
use futures::{AsyncWriteExt, io::copy as async_copy};
use rawr_cache::Repository;
use rawr_extract::error::Error as ExtractError;
use rawr_storage::error::Error as StorageError;
use rawr_storage::file::{FileInfo, HashState};
use rawr_storage::{BackendHandle, ValidPath};

/// The outcome of (successfully) organizing a single file.
///
/// Each variant carries the relevant path — either the new location or the
/// path that was cleaned up. Consumers can pattern-match to decide whether
/// to log, report progress, or take further action.
pub enum Action {
    /// File was moved (and optionally re-compressed) to the correct path.
    Renamed { from: String, to: String },
    /// File was already at the correct path; no work performed.
    AlreadyCorrect(String),
    /// File no longer exists on disk (or a duplicate already existed in the
    /// location it was going to be moved to); its record was cleaned up.
    CleanedUp(String),
}

/// Moves a single file to its intended, template-derived location, handling
/// conflicts and compression conversion.
///
/// Looks up the file's [`Version`](rawr_extract::models::Version) in the
/// [`Repository`] cache, computes the correct path via the [`Context`]'s
/// [`PathGenerator`](crate::PathGenerator), and takes one of three actions:
///
/// - **[`Action::AlreadyCorrect`]** — the file is already where it belongs.
/// - **[`Action::Renamed`]** — the file was moved (re-compressed if needed).
/// - **[`Action::CleanedUp`]** — either:
///   - the file did not exist, and its cache entry was cleaned up, or
///   - a duplicate of that particular version already existed in the target
///     location, and the original was cleaned up.
///
/// When the target path is occupied by a file of a different version, conflict
/// resolution recursively relocates the occupant first.
///
/// # Errors
/// Returns a [`FileError`] that names the file and holds the
/// [`OrganizeError`] for the step that failed.
pub async fn organize_file<S: HashState>(
    backend: &BackendHandle,
    cache: &Repository,
    ctx: &Context,
    file: FileInfo<S>,
) -> Result<Action, FileError<OrganizeError>> {
    let path = file.path.clone();
    organize_file_inner(backend, cache, ctx, file, vec![])
        .await
        .map_err(|source| FileError::new("organise", backend.name(), path, source))
}

/// Inner implementation that carries a `depth` stack for cycle detection
/// during recursive conflict resolution.
pub(crate) async fn organize_file_inner<S: HashState>(
    backend: &BackendHandle,
    cache: &Repository,
    ctx: &Context,
    file: FileInfo<S>,
    depth: Vec<ValidPath>,
) -> Result<Action, OrganizeError> {
    if file.target != backend.name() {
        return Err(OrganizeError::WrongTarget);
    }

    if !backend.exists(&file.path).await? {
        cache.delete_by_target_path(&file.target, &file.path).await?;
        return Ok(Action::CleanedUp(file.path.to_string()));
    }

    let file_path = file.path.clone();
    let (file, version) = match cache.get_by_target_path(&file.target, &file_path).await? {
        Some(r) => r,
        // File not in cache, we need to scan it first to get the metadata for
        // path generation. This is NOT the intended use-case (organizing files
        // not already in cache), but the function is public, so...
        None => match scan_file_inner(backend, cache, file).await {
            // We scanned the file and now it's cached.
            Ok(Scan { file, version, .. }) => (file, version),
            // The file doesn't exist in the cache and, when we tried to perform a scan, it wasn't an AO3 download.
            Err(ScanError::Metadata(MetadataError::Extract(ExtractError::InvalidDocument(_)))) => {
                backend.delete(&file_path).await?;
                return Ok(Action::CleanedUp(file_path.to_string()));
            },
            // An operational error occured during scanning.
            Err(e) => return Err(e.into()),
        },
    };

    let compression_source = file.compression;
    let compression_target = ctx.compression.unwrap_or(compression_source);

    let correct_location = ctx.template.generate(&version, "html", compression_target)?;
    if correct_location == file.path {
        return Ok(Action::AlreadyCorrect(file.path.to_string()));
    }

    if let Some(existing) = match backend.stat(&correct_location).await {
        Ok(f) => Some(f),
        Err(StorageError::NotFound(_)) => None,
        Err(e) => return Err(e.into()),
    } {
        match handle_conflict(backend, cache, ctx, (&file, &version), &existing, depth).await {
            Ok(Some(ConflictResolution::TargetNowFree)) => (),
            Ok(Some(ConflictResolution::TrashExisting)) => match ctx.trash.as_ref() {
                Some(t) => trash(backend, t, &existing).await?,
                None => backend.delete(&existing.path).await?,
            },
            Ok(Some(ConflictResolution::TrashIncoming)) => {
                match ctx.trash.as_ref() {
                    Some(t) => trash(backend, t, &file).await?,
                    None => backend.delete(&file.path).await?,
                };
                return Ok(Action::CleanedUp(file.path.to_string()));
            },
            Ok(Some(ConflictResolution::DiscardExisting)) => {
                backend.delete(&existing.path).await?;
            },
            Ok(Some(ConflictResolution::DiscardIncoming)) => {
                backend.delete(&file.path).await?;
                return Ok(Action::CleanedUp(file.path.to_string()));
            },
            Err(e) => return Err(OrganizeError::Conflict(Box::new(e))),
            Ok(None) => {
                // TODO: CONFLICT CANNOT BE RESOLVED. WHAT DO NOW?
                return Err(OrganizeError::Unresolvable);
            },
        };
    }
    // Target location is now free. If there was a cache entry at the target location
    // it isn't there now, delete old entry. Silently ignore errors if it couldn't
    // be deleted, it's a dangling record anyway.
    _ = cache.delete_by_target_path(&file.target, &correct_location).await;

    if compression_source == compression_target {
        // The file is already compressed using the correct format, a simple rename will do.
        backend.rename(&file.path, &correct_location).await?;
    } else {
        let reader = backend.reader(&file.path).await?;
        let mut decompressor = compression_source.async_wrap_reader(reader);
        let writer = backend.writer(&correct_location).await?;
        let mut compressor = compression_target.async_wrap_writer(writer);
        async_copy(&mut decompressor, &mut compressor).await?;
        compressor.close().await?;
        // Delete the original.
        backend.delete(&file.path).await?;
    }

    // Update the cache with the new location, but silently ignore errors since
    // it can be cleaned up on the next library scan operation.
    _ = cache.update_target_path(&file.target, &file.path, &correct_location, compression_target).await;
    Ok(Action::Renamed {
        from: file.path.to_string(),
        to: correct_location.into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::PathGenerator;
    use rawr_cache::Database;
    use rawr_storage::backend::MockBackend;
    use std::sync::Arc;

    const BROKEN_WORK: &[u8] = br#"<html><body><div id="preface"><p class="message"><a href="https://archiveofourown.org/works/123">link</a></p></div></body></html>"#;

    async fn organize_one(name: &str, html: &[u8]) -> (BackendHandle, Result<Action, FileError<OrganizeError>>) {
        let db = Database::connect_in_memory().await.unwrap();
        let cache = Repository::from(&db);
        let backend: BackendHandle = Arc::new(MockBackend::with_data(vec![(name, html.to_vec())]).await);
        let template: PathGenerator = "{{ work }}".parse().unwrap();
        let ctx = Context::new(template, None, None::<BackendHandle>, false);
        let file = backend.stat(&ValidPath::new(name).unwrap()).await.unwrap();
        let result = organize_file(&backend, &cache, &ctx, file).await;
        (backend, result)
    }

    #[tokio::test]
    async fn deletes_an_uncached_file_that_is_not_a_work() {
        let (backend, result) = organize_one("notes.html", b"<html><body>not a work</body></html>").await;
        assert!(matches!(result, Ok(Action::CleanedUp(_))));
        assert!(!backend.exists(&ValidPath::new("notes.html").unwrap()).await.unwrap());
    }

    #[tokio::test]
    async fn keeps_an_uncached_work_that_fails_extraction() {
        let (backend, result) = organize_one("broken.html", BROKEN_WORK).await;
        let Err(error) = result else { panic!("organising a broken work succeeded") };
        assert!(matches!(
            error.source,
            OrganizeError::Scan(ScanError::Metadata(MetadataError::Extract(ExtractError::MissingField(_))))
        ));
        assert!(backend.exists(&ValidPath::new("broken.html").unwrap()).await.unwrap());
    }
}
