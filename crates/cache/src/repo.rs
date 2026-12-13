//! Combined repository for File and Version structs.
//!
//! They're tightly coupled: can't have a File without a Version, and there's
//! no point keeping a version if there's no physical file to extract it from
//! (unless for historical record keeping).

use crate::error::{ErrorKind, Result};
use crate::models::{FileRow, FullJoinRow, LeftJoinRow, VersionRow};
use crate::{Database, File, Version};
use exn::ResultExt;
use rawr_compress::Compression;
use rawr_storage::TryValidatePath;
use sqlx::SqlitePool;
use std::cmp::Ordering;
use std::collections::HashMap;
#[cfg(feature = "stats")]
use time::UtcDateTime;
use tracing::instrument;

type FileResult = (File, Version);
type VersionResult = (Version, Vec<File>);
type WorkResult = (u64, Vec<VersionResult>);

/// Aggregated library statistics computed from the cache database.
#[cfg(feature = "stats")]
pub struct LibraryStats {
    pub works: u64,
    pub versions: u64,
    pub files: u64,
    pub total_words_all_versions: u64,
    pub total_words_best_versions: u64,
    pub total_content_size: u64,
    pub total_file_size: u64,
    pub complete_works: u64,
    pub incomplete_works: u64,
    pub oldest_published: Option<UtcDateTime>,
    pub newest_published: Option<UtcDateTime>,
    pub ratings: Vec<(Option<String>, u64)>,
    pub languages: Vec<(String, u64)>,
    pub fandoms: Vec<(String, u64)>,
    pub tag_count: u64,
    pub unique_tag_count: u64,
    pub series_count: u64,
    pub works_in_series: u64,
    pub top_characters: Vec<(String, u64)>,
    pub top_relationships: Vec<(String, u64)>,
    pub top_freeform_tags: Vec<(String, u64)>,
}

/// A cheap change-detection token for a storage target's cache contents.
///
/// Two tokens comparing equal means the target *almost certainly* hasn't
/// changed — the aggregates are chosen so that imports, deletions, and
/// re-compressions each move at least one field. It is not a cryptographic
/// guarantee; callers needing certainty should compare content hashes.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct SnapshotToken {
    pub file_count: i64,
    pub latest_discovered_at: i64,
    pub total_file_size: i64,
    pub version_count: i64,
    pub latest_extracted_at: i64,
}

/// Result of checking whether a file exists in the cache.
#[derive(Debug, Eq, PartialEq)]
pub enum ExistenceResult {
    /// No file record exists at the given path.
    NotFound,
    /// A file record exists at the given path and the file hash matches.
    ExactMatch(File, Version),
    /// A file record exists at the given path, but the current file hash does
    /// not match what's on record.
    ///
    /// The file could be corrupt, it could have been replaced, it could have
    /// been recompressed to another format. Whatever happened, the current file
    /// record is stale and the file needs to be re-imported to update the cache.
    HashMismatch(File, Version),
    /// The specified file is not recorded in the cache database, but a file
    /// with the same file hash is known about at a different location.
    LocatedElsewhere(File, Version),
}

fn readable_full(mut rows: Vec<FullJoinRow>) -> Vec<FullJoinRow> {
    let before = rows.len();
    rows.retain(|row| !row.file.has_disabled_compression());
    warn_skipped(before - rows.len());
    rows
}

fn readable_left(mut rows: Vec<LeftJoinRow>) -> Vec<LeftJoinRow> {
    let mut skipped = 0;
    for row in &mut rows {
        if row.file.as_ref().is_some_and(FileRow::has_disabled_compression) {
            row.file = None;
            skipped += 1;
        }
    }
    warn_skipped(skipped);
    rows
}

fn warn_skipped(skipped: usize) {
    if skipped > 0 {
        tracing::warn!(
            "skipped {skipped} files in a compression format this build does not include; rebuild with that feature to read them"
        );
    }
}

fn group_by_version<F: Into<Option<File>>>(
    rows: impl IntoIterator<Item = Result<(F, Version)>>,
) -> Result<Vec<VersionResult>> {
    let mut map: HashMap<String, VersionResult> = HashMap::new();
    for row in rows {
        let (file, version) = row?;
        let entry = map.entry(version.hash.clone()).or_insert_with(|| (version, Vec::new()));
        if let Some(file) = file.into() {
            entry.1.push(file);
        }
    }
    Ok(map.into_values().collect())
}

/// Sorts one work's versions best-first. `Version::partial_cmp` calls versions with the same dates, words and
/// chapters equal, and it is not transitive across the deletion-notice check, so the input order would decide
/// between them. The first pass fixes that order: the version extracted last first, then by hash.
fn sort_best_first(versions: &mut [VersionResult]) {
    versions.sort_by(|(a, _), (b, _)| b.extracted_at.cmp(&a.extracted_at).then_with(|| a.hash.cmp(&b.hash)));
    versions.sort_by(|(a, _), (b, _)| b.partial_cmp(a).unwrap_or(Ordering::Less));
}

fn group_by_work(rows: impl IntoIterator<Item = Result<(File, Version)>>) -> Result<Vec<WorkResult>> {
    let mut works: HashMap<u64, Vec<VersionResult>> = HashMap::new();
    for vr in group_by_version(rows)? {
        works.entry(vr.0.metadata.work_id).or_default().push(vr);
    }
    // Order versions.
    let mut result: Vec<WorkResult> = works
        .into_iter()
        .map(|(work_id, mut versions)| {
            sort_best_first(&mut versions);
            (work_id, versions)
        })
        .collect();
    // Order works by most recently discovered.
    result.sort_by(|(a_id, a_versions), (b_id, b_versions)| {
        let a_date = a_versions.iter().flat_map(|(_, files)| files.iter().map(|f| f.discovered_at)).max();
        let b_date = b_versions.iter().flat_map(|(_, files)| files.iter().map(|f| f.discovered_at)).max();
        b_date.cmp(&a_date).then(b_id.cmp(a_id))
    });
    Ok(result)
}

/// Repository for managing File and Version entries in the cache database.
///
/// This repository treats files and versions as a unit. Files track physical
/// locations in storage targets by path, while versions track unique content
/// (identified by BLAKE3 hash of decompressed HTML) and its extracted metadata.
///
/// When `dry_run` is enabled, write operations (inserts, updates, deletes)
/// still validate their inputs but skip the actual database mutation,
/// returning the same values they would on success.
///
/// # Relationships
/// - Many files can reference the same version (duplicate content at different paths)
/// - Files can be using different compression (duplicate version content hash, different file hash)
/// - Many versions can exist for the same work_id (different downloads over time)
/// - Deleting a version cascades to delete all files referencing it
/// - Deleting all files for a version leaves an orphan (cleaned up separately)
#[derive(Debug, Clone)]
pub struct Repository {
    pool: SqlitePool,
    dry_run: bool,
}
impl From<&Database> for Repository {
    fn from(db: &Database) -> Self {
        Self { pool: db.pool().clone(), dry_run: false }
    }
}
impl Repository {
    /// Create a new repository with the given connection pool.
    pub fn new(pool: SqlitePool, dry_run: bool) -> Self {
        Self { pool, dry_run }
    }

    /* ============== *\
    |  Upsert Methods  |
    \* ============== */

    /// Insert a file and its associated version into the database.
    ///
    /// This performs an atomic upsert of both records in a transaction (if a
    /// version with the same content hash already exists, it is reused; if a
    /// file at the same (target, path) exists, it is replaced).
    ///
    /// Returns [`ErrorKind::Constraint`] if the file's content hash does not
    /// match the version's content hash.
    #[instrument(skip_all, fields(
        target = file.target,
        path = %file.path,
        file_hash = file.file_hash,
        content_hash = version.hash,
        work_id = version.metadata.work_id,
    ))]
    pub async fn upsert(&self, file: &File, version: &Version) -> Result<()> {
        if file.content_hash != version.hash {
            exn::bail!(ErrorKind::Constraint);
        }
        if self.dry_run {
            return Ok(());
        }
        let version_row = VersionRow::try_from(version)?;
        let file_row = FileRow::try_from(file)?;
        let mut tx = self.pool.begin().await.or_raise(|| ErrorKind::Database)?;
        sqlx::query(include_str!("../queries/upsert_version.sql"))
            .bind(version_row.content_hash)
            .bind(version_row.content_crc32)
            .bind(version_row.work_id)
            .bind(version_row.content_size)
            .bind(version_row.title)
            .bind(version_row.authors)
            .bind(version_row.fandoms)
            .bind(version_row.series)
            .bind(version_row.chapters_written)
            .bind(version_row.chapters_total)
            .bind(version_row.words)
            .bind(version_row.summary)
            .bind(version_row.rating)
            .bind(version_row.warnings)
            .bind(version_row.lang)
            .bind(version_row.published_on)
            .bind(version_row.last_modified)
            .bind(version_row.tags)
            .bind(version_row.extracted_at)
            .execute(&mut *tx)
            .await
            .or_raise(|| ErrorKind::Database)?;
        sqlx::query(include_str!("../queries/upsert_file.sql"))
            .bind(file_row.target)
            .bind(file_row.path)
            .bind(file_row.compression)
            .bind(file_row.file_size)
            .bind(file_row.file_hash)
            .bind(file_row.content_hash)
            .bind(file_row.discovered_at)
            .execute(&mut *tx)
            .await
            .or_raise(|| ErrorKind::Database)?;
        tx.commit().await.or_raise(|| ErrorKind::Database)?;
        Ok(())
    }

    /* ================ *\
    |  Fetching Methods  |
    \* ================ */

    /// Look up a single file record and its associated version by storage
    /// target and relative path.
    ///
    /// Returns `None` if no file is recorded at that location.
    pub async fn get_by_target_path(
        &self,
        target: impl AsRef<str>,
        path: impl TryValidatePath,
    ) -> Result<Option<FileResult>> {
        let path = path.try_validate().or_raise(|| ErrorKind::InvalidData("path"))?;
        let row: Option<FullJoinRow> = sqlx::query_as(include_str!("../queries/get_by_target_path.sql"))
            .bind(target.as_ref())
            .bind(path.as_str())
            .fetch_optional(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        row.map(|r| r.try_into()).transpose()
    }

    /// Look up all file records matching a relative path, regardless of target.
    pub async fn get_by_path_across_targets(&self, path: impl TryValidatePath) -> Result<Vec<FileResult>> {
        let path = path.try_validate().or_raise(|| ErrorKind::InvalidData("path"))?;
        let row: Vec<FullJoinRow> = sqlx::query_as(include_str!("../queries/get_by_path_across_targets.sql"))
            .bind(path.as_str())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        row.into_iter().map(|r| r.try_into()).collect::<Result<Vec<_>>>()
    }

    /// Get all files and their versions matching a file hash within a storage target.
    ///
    /// The file hash is a BLAKE3 hash of the (compressed) file as stored on
    /// disk. This is useful for detecting if a file's content has changed.
    ///
    /// > **Note:** Multiple files could theoretically have the same file hash
    /// > if they are exact copies (in different paths/targets).
    pub async fn get_by_target_file_hash(
        &self,
        target: impl AsRef<str>,
        file_hash: impl AsRef<str>,
    ) -> Result<Vec<FileResult>> {
        let rows: Vec<FullJoinRow> = sqlx::query_as(include_str!("../queries/get_by_target_file_hash.sql"))
            .bind(target.as_ref())
            .bind(file_hash.as_ref())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        readable_full(rows).into_iter().map(|r| r.try_into()).collect()
    }

    /// Get all files and their versions matching a file hash across all storage targets.
    ///
    /// The file hash is a BLAKE3 hash of the (compressed) file as stored on
    /// disk. This is useful for detecting if a file's content has changed.
    ///
    /// > **Note:** Multiple files could theoretically have the same file hash
    /// > if they are exact copies (in different paths/targets).
    pub async fn get_by_file_hash_across_targets(&self, file_hash: impl AsRef<str>) -> Result<Vec<FileResult>> {
        let rows: Vec<FullJoinRow> = sqlx::query_as(include_str!("../queries/get_by_file_hash_across_targets.sql"))
            .bind(file_hash.as_ref())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        readable_full(rows).into_iter().map(|r| r.try_into()).collect()
    }

    /// Get a version and all files that reference it by content hash.
    ///
    /// The content hash is a BLAKE3 hash of the decompressed HTML content.
    /// Multiple files may reference the same version if the same content
    /// exists at different paths, with different compression formats, or in different targets.
    pub async fn get_by_content_hash(&self, content_hash: impl AsRef<str>) -> Result<Option<VersionResult>> {
        let content_hash = content_hash.as_ref();
        let rows: Vec<LeftJoinRow> = sqlx::query_as(include_str!("../queries/get_by_content_hash.sql"))
            .bind(content_hash)
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        if rows.is_empty() {
            return Ok(None);
        }
        let pairs = readable_left(rows).into_iter().map(|r| r.try_into());
        Ok(group_by_version(pairs)?.into_iter().next())
    }

    /// Get all versions and their files for a given AO3 work ID.
    ///
    /// A work may have multiple versions if it was downloaded at different
    /// times (e.g., before and after the author added chapters). Each version
    /// may have multiple files if duplicates exist (possibly across targets).
    ///
    /// Results are sorted by the version comparison algorithm (best/newest first).
    pub async fn get_by_work_id(&self, work_id: u64) -> Result<Vec<VersionResult>> {
        let work_id = i64::try_from(work_id).or_raise(|| ErrorKind::InvalidData("work id"))?;
        let rows: Vec<LeftJoinRow> = sqlx::query_as(include_str!("../queries/get_by_work_id.sql"))
            .bind(work_id)
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        let pairs = readable_left(rows).into_iter().map(|r| r.try_into());
        let mut map = group_by_version(pairs)?;
        sort_best_first(&mut map);
        Ok(map)
    }

    /// Get the best version for a work ID and all files referencing it.
    ///
    /// "Best" is determined by the version comparison algorithm in `rawr-extract`,
    /// which considers factors like last modified date, chapter count, and
    /// file size.
    pub async fn get_best_for_work_id(&self, work_id: u64) -> Result<Option<VersionResult>> {
        // TODO: This is NOT more efficient, but it IS easier to implement and
        //       that's all we care about right now.
        Ok(self.get_by_work_id(work_id).await?.into_iter().next())
    }

    // =========================================================================
    // Listing
    // =========================================================================

    /// List all distinct target identifiers that have file records in the database.
    ///
    /// A "target" is a named storage location (e.g., `"local"`, `"s3-backup"`)
    /// under which files are tracked.
    pub async fn list_scanned_targets(&self) -> Result<Vec<String>> {
        let targets: Vec<String> = sqlx::query_scalar(include_str!("../queries/list_scanned_targets.sql"))
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(targets)
    }

    /// List all versions and their associated files for a target.
    ///
    /// Returns a list of (version, files) tuples. Each version appears once
    /// with all files that reference it within the target.
    pub async fn list_versions_for_target(&self, target: impl AsRef<str>) -> Result<Vec<VersionResult>> {
        let rows: Vec<FullJoinRow> = sqlx::query_as(include_str!("../queries/list_versions_for_target.sql"))
            .bind(target.as_ref())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        let pairs = readable_full(rows).into_iter().map(|r| r.try_into());
        group_by_version(pairs)
    }

    /// List the N most recently imported works and their versions for a target.
    ///
    /// Works are ordered by `MAX(files.discovered_at)` (most recent first).
    /// Within each work, versions are sorted best-first using `Version::partial_cmp`.
    /// Each version includes all files referencing it in the target.
    pub async fn list_recent_works_for_target(&self, target: impl AsRef<str>, limit: usize) -> Result<Vec<WorkResult>> {
        let limit = i64::try_from(limit).or_raise(|| ErrorKind::InvalidData("limit"))?;
        let target = target.as_ref();
        let rows: Vec<FullJoinRow> = sqlx::query_as(include_str!("../queries/list_recent_works_for_target.sql"))
            .bind(target)
            .bind(limit)
            .bind(target)
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        let pairs = readable_full(rows).into_iter().map(|r| r.try_into());
        group_by_work(pairs)
    }

    /// List every work in a target, grouped and ordered for browsing.
    ///
    /// Works are ordered by `MAX(files.discovered_at)` (most recently added
    /// first, `work_id` descending as the tie-break). Within each work,
    /// versions are sorted best-first using `Version::partial_cmp`, so the
    /// first version of each work is the one a consumer should present.
    pub async fn list_works_for_target(&self, target: impl AsRef<str>) -> Result<Vec<WorkResult>> {
        let rows: Vec<FullJoinRow> = sqlx::query_as(include_str!("../queries/list_versions_for_target.sql"))
            .bind(target.as_ref())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        let pairs = readable_full(rows).into_iter().map(|r| r.try_into());
        group_by_work(pairs)
    }

    /// Compute a cheap change-detection token for a target.
    ///
    /// Five aggregate values (see [`SnapshotToken`]) served almost entirely
    /// by existing indexes; suitable for calling on every request.
    pub async fn snapshot_token(&self, target: impl AsRef<str>) -> Result<SnapshotToken> {
        let row: (i64, i64, i64, i64, i64) = sqlx::query_as(include_str!("../queries/snapshot_token.sql"))
            .bind(target.as_ref())
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(SnapshotToken {
            file_count: row.0,
            latest_discovered_at: row.1,
            total_file_size: row.2,
            version_count: row.3,
            latest_extracted_at: row.4,
        })
    }

    /// Storage totals for a target: `(decompressed content bytes,
    /// on-disk compressed bytes)`.
    pub async fn storage_sizes(&self, target: impl AsRef<str>) -> Result<(u64, u64)> {
        let row: (i64, i64) = sqlx::query_as(include_str!("../queries/storage_sizes.sql"))
            .bind(target.as_ref())
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok((u64::try_from(row.0).unwrap_or(0), u64::try_from(row.1).unwrap_or(0)))
    }

    /// List all files for a specific target.
    ///
    /// Returns a list of (file, version) tuples for files in the given target.
    pub async fn list_files_for_target(&self, target: impl AsRef<str>) -> Result<Vec<FileResult>> {
        let rows: Vec<FullJoinRow> = sqlx::query_as(include_str!("../queries/list_files_for_target.sql"))
            .bind(target.as_ref())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        readable_full(rows).into_iter().map(|r| r.try_into()).collect()
    }

    /// List all file paths for a specific target.
    ///
    /// This is more efficient than [`list_files_for_target`](Self::list_files_for_target)
    /// when you only need paths (e.g., for comparing against storage backend listing).
    pub async fn list_all_paths_for_target(&self, target: impl AsRef<str>) -> Result<Vec<String>> {
        let paths: Vec<String> = sqlx::query_scalar(include_str!("../queries/list_all_paths_for_target.sql"))
            .bind(target.as_ref())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(paths)
    }

    /// List recently extracted files with their versions, ordered by extraction time.
    ///
    /// Useful for showing a picker of recent works.
    // TODO: Make a distinction between most recent discovered files and most recent imported files.
    pub async fn list_recent_files(&self, limit: usize) -> Result<Vec<FileResult>> {
        let limit = i64::try_from(limit).or_raise(|| ErrorKind::InvalidData("limit"))?;
        let rows: Vec<FullJoinRow> = sqlx::query_as(include_str!("../queries/list_recent_files.sql"))
            .bind(limit)
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        readable_full(rows).into_iter().map(|r| r.try_into()).collect::<Result<Vec<_>>>()
    }

    /// List all distinct work IDs in the database.
    ///
    /// Useful for iterating over all works in the library.
    pub async fn list_all_work_ids(&self) -> Result<Vec<u64>> {
        let ids: Vec<i64> = sqlx::query_scalar(include_str!("../queries/list_all_work_ids.sql"))
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        let ids = ids
            .into_iter()
            .map(|id| u64::try_from(id).or_raise(|| ErrorKind::InvalidData("work id")))
            .collect::<Result<Vec<u64>>>()?;
        Ok(ids)
    }

    /// List all distinct work IDs that have files in the given target.
    pub async fn list_all_work_ids_for_target(&self, target: impl AsRef<str>) -> Result<Vec<u64>> {
        let ids: Vec<i64> = sqlx::query_scalar(include_str!("../queries/list_all_work_ids_for_target.sql"))
            .bind(target.as_ref())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        let ids = ids
            .into_iter()
            .map(|id| u64::try_from(id).or_raise(|| ErrorKind::InvalidData("work id")))
            .collect::<Result<Vec<u64>>>()?;
        Ok(ids)
    }

    /// List the distinct `(work_id, chapters_written, words)` of every
    /// version that has a file in the given target, in that order.
    pub async fn list_version_keys_for_target(&self, target: impl AsRef<str>) -> Result<Vec<(u64, u32, u64)>> {
        let rows: Vec<(i64, i64, i64)> = sqlx::query_as(include_str!("../queries/list_version_keys_for_target.sql"))
            .bind(target.as_ref())
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        rows.into_iter()
            .map(|(work_id, chapters, words)| {
                Ok((
                    u64::try_from(work_id).or_raise(|| ErrorKind::InvalidData("work id"))?,
                    u32::try_from(chapters).or_raise(|| ErrorKind::InvalidData("chapters written"))?,
                    u64::try_from(words).or_raise(|| ErrorKind::InvalidData("words"))?,
                ))
            })
            .collect()
    }

    /* ============== *\
    |  Update Methods  |
    \* ============== */

    /// Update a file's path in the database (move/rename).
    ///
    /// Used during organize operations when files are moved to match the
    /// configured path template.
    ///
    /// Returns `true` if a record was updated, `false` if `old_path` was not found.
    pub async fn update_target_path(
        &self,
        target: impl AsRef<str>,
        old_path: impl TryValidatePath,
        new_path: impl TryValidatePath,
        new_compression: Compression,
    ) -> Result<bool> {
        let old_path = old_path.try_validate().or_raise(|| ErrorKind::InvalidData("path"))?;
        let new_path = new_path.try_validate().or_raise(|| ErrorKind::InvalidData("path"))?;
        if self.dry_run {
            return Ok(true);
        }
        let result = sqlx::query(include_str!("../queries/update_target_path.sql"))
            .bind(new_path.as_str())
            .bind(new_compression.as_str())
            .bind(target.as_ref())
            .bind(old_path.as_str())
            .execute(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(result.rows_affected() > 0)
    }

    /* ================ *\
    |  Existence Method  |
    \* ================ */

    /// Check if a file exists and whether its hash matches.
    ///
    /// This is the primary method for determining if a file needs to be
    /// re-imported during a scan operation:
    ///
    /// | Result                                | Action                                     |
    /// |---------------------------------------|--------------------------------------------|
    /// | [`ExistenceResult::NotFound`]         | File is new, needs full import             |
    /// | [`ExistenceResult::ExactMatch`]       | File unchanged, skip import                |
    /// | [`ExistenceResult::HashMismatch`]     | File changed, needs re-import              |
    /// | [`ExistenceResult::LocatedElsewhere`] | File is new, import but may re-use version |
    pub async fn exists(
        &self,
        target: impl AsRef<str>,
        path: impl TryValidatePath,
        file_hash: impl AsRef<str>,
    ) -> Result<ExistenceResult> {
        if let Some((file, version)) = self.get_by_target_path(target, path).await? {
            return Ok(match file.file_hash == file_hash.as_ref() {
                true => ExistenceResult::ExactMatch(file, version),
                false => ExistenceResult::HashMismatch(file, version),
            });
        }
        Ok(match self.get_by_file_hash_across_targets(file_hash.as_ref()).await?.into_iter().next() {
            Some((file, version)) => ExistenceResult::LocatedElsewhere(file, version),
            _ => ExistenceResult::NotFound,
        })
    }

    /// Check if a file record exists at the given target and path, without
    /// fetching the full row.
    pub async fn target_path_exists(&self, target: impl AsRef<str>, path: impl TryValidatePath) -> Result<bool> {
        let path = path.try_validate().or_raise(|| ErrorKind::InvalidData("path"))?;
        let row: (i64,) = sqlx::query_as(include_str!("../queries/target_path_exists.sql"))
            .bind(target.as_ref())
            .bind(path.as_str())
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(row.0 > 0)
    }

    /// Check if a file with the given compressed file hash exists in any target.
    ///
    /// Useful for detecting if an identical compressed file exists elsewhere
    /// in the library or other targets.
    pub async fn file_hash_exists(&self, file_hash: impl AsRef<str>) -> Result<bool> {
        let row: (i64,) = sqlx::query_as(include_str!("../queries/file_hash_exists.sql"))
            .bind(file_hash.as_ref())
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(row.0 > 0)
    }

    /// Check if a version with the given decompressed content hash (BLAKE3 of
    /// the HTML) exists in the database.
    pub async fn content_hash_exists(&self, content_hash: impl AsRef<str>) -> Result<bool> {
        let row: (i64,) = sqlx::query_as(include_str!("../queries/content_hash_exists.sql"))
            .bind(content_hash.as_ref())
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(row.0 > 0)
    }

    /* ============= *\
    |  Count Methods  |
    \* ============= */

    /// Count the total number of file records in the database.
    pub async fn count_scanned_files(&self) -> Result<u64> {
        let row: (i64,) = sqlx::query_as(include_str!("../queries/count_scanned_files.sql"))
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        u64::try_from(row.0).or_raise(|| ErrorKind::Database)
    }

    /// Count the total number of versions in the database.
    pub async fn count_versions(&self) -> Result<u64> {
        let row: (i64,) = sqlx::query_as(include_str!("../queries/count_versions.sql"))
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        u64::try_from(row.0).or_raise(|| ErrorKind::Database)
    }

    /// Count the number of distinct works in the database.
    pub async fn count_works(&self) -> Result<u64> {
        let row: (i64,) = sqlx::query_as(include_str!("../queries/count_works.sql"))
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        u64::try_from(row.0).or_raise(|| ErrorKind::Database)
    }

    /* ===== *\
    |  Stats  |
    \* ===== */

    /// Compute comprehensive library statistics for a specific target.
    ///
    /// Runs 7 queries in parallel via `tokio::try_join!` for maximum throughput
    /// on WAL-mode SQLite with a multi-connection pool.
    #[cfg(feature = "stats")]
    pub async fn stats(&self, target: &str, top_n: u8) -> Result<LibraryStats> {
        let (core, ratings, languages, fandoms, top_tags, tag_counts, series) = tokio::try_join!(
            self.stats_core(target),
            self.stats_ratings(target),
            self.stats_languages(target),
            self.all_fandoms(target),
            self.stats_top_tags(target, top_n),
            self.stats_tag_counts(target),
            self.stats_series(target),
        )?;

        let mut top_characters = Vec::new();
        let mut top_relationships = Vec::new();
        let mut top_freeform = Vec::new();
        for (kind, name, count) in top_tags {
            let entry = (name, count.max(0) as u64);
            match kind.as_str() {
                "Character" => top_characters.push(entry),
                "Relationship" => top_relationships.push(entry),
                "Freeform" => top_freeform.push(entry),
                _ => {},
            }
        }

        let to_u64 = |v: i64| v.max(0) as u64;
        Ok(LibraryStats {
            works: to_u64(core.0),
            versions: to_u64(core.1),
            files: to_u64(core.2),
            total_words_all_versions: to_u64(core.3),
            total_content_size: to_u64(core.4),
            total_file_size: to_u64(core.5),
            oldest_published: core
                .6
                .map(UtcDateTime::from_unix_timestamp)
                .transpose()
                .or_raise(|| ErrorKind::InvalidData("oldest published date"))?,
            newest_published: core
                .7
                .map(UtcDateTime::from_unix_timestamp)
                .transpose()
                .or_raise(|| ErrorKind::InvalidData("newest published date"))?,
            total_words_best_versions: to_u64(core.8),
            complete_works: to_u64(core.9),
            incomplete_works: to_u64(core.10),
            ratings: ratings.into_iter().map(|(r, c)| (r, to_u64(c))).collect(),
            languages: languages.into_iter().map(|(s, c)| (s, to_u64(c))).collect(),
            fandoms,
            tag_count: to_u64(tag_counts.0),
            unique_tag_count: to_u64(tag_counts.1),
            series_count: to_u64(series.0),
            works_in_series: to_u64(series.1),
            top_characters,
            top_relationships,
            top_freeform_tags: top_freeform,
        })
    }

    #[cfg(feature = "stats")]
    async fn stats_core(
        &self,
        target: &str,
    ) -> Result<(i64, i64, i64, i64, i64, i64, Option<i64>, Option<i64>, i64, i64, i64)> {
        sqlx::query_as(include_str!("../queries/stats_core.sql"))
            .bind(target)
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)
    }

    #[cfg(feature = "stats")]
    async fn stats_ratings(&self, target: &str) -> Result<Vec<(Option<String>, i64)>> {
        sqlx::query_as(include_str!("../queries/stats_ratings.sql"))
            .bind(target)
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)
    }

    #[cfg(feature = "stats")]
    async fn stats_languages(&self, target: &str) -> Result<Vec<(String, i64)>> {
        sqlx::query_as(include_str!("../queries/stats_languages.sql"))
            .bind(target)
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)
    }

    #[cfg(feature = "stats")]
    async fn stats_top_tags(&self, target: &str, top_n: u8) -> Result<Vec<(String, String, i64)>> {
        let top_n = top_n as i64;
        sqlx::query_as(include_str!("../queries/stats_top_tags.sql"))
            .bind(target)
            .bind(top_n)
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)
    }

    #[cfg(feature = "stats")]
    async fn stats_tag_counts(&self, target: &str) -> Result<(i64, i64)> {
        sqlx::query_as(include_str!("../queries/stats_tag_counts.sql"))
            .bind(target)
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)
    }

    #[cfg(feature = "stats")]
    async fn stats_series(&self, target: &str) -> Result<(i64, i64)> {
        sqlx::query_as(include_str!("../queries/stats_series.sql"))
            .bind(target)
            .fetch_one(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)
    }

    /// Return all fandom names with their work counts for a target, without limit.
    #[cfg(feature = "stats")]
    pub async fn all_fandoms(&self, target: &str) -> Result<Vec<(String, u64)>> {
        let rows: Vec<(String, i64)> = sqlx::query_as(include_str!("../queries/stats_all_fandoms.sql"))
            .bind(target)
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(rows.into_iter().map(|(s, c)| (s, c.max(0) as u64)).collect())
    }

    /* ========== *\
    |  Duplicates  |
    \* ========== */

    /// Find content hashes that have multiple files pointing to them, across any target.
    ///
    /// Like [`find_duplicate_content_within_targets()`](Self::find_duplicate_content_within_targets), but searches
    /// across target boundaries (eg, content backed up to a remote target will count as a duplicate of the original
    /// local content).
    pub async fn find_duplicate_content_across_targets(&self) -> Result<Vec<(String, u64)>> {
        let rows: Vec<(String, i64)> =
            sqlx::query_as(include_str!("../queries/find_duplicate_content_across_targets.sql"))
                .fetch_all(&self.pool)
                .await
                .or_raise(|| ErrorKind::Database)?;
        rows.into_iter()
            .map(|(hash, count)| u64::try_from(count).map(|c| (hash, c)).or_raise(|| ErrorKind::Database))
            .collect::<Result<Vec<_>>>()
    }

    /// Find duplicate content (content hashes that have multiple files pointing to them within the same target).
    ///
    /// These are duplicate files (same content at different paths within the
    /// same target). Returns a list of (content_hash, file_count) tuples,
    /// sorted by count descending.
    ///
    /// Use [`get_by_content_hash`](Self::get_by_content_hash) to retrieve
    /// the actual files for cleanup.
    pub async fn find_duplicate_content_within_targets(&self) -> Result<Vec<(String, u64)>> {
        let rows: Vec<(String, i64)> =
            sqlx::query_as(include_str!("../queries/find_duplicate_content_within_targets.sql"))
                .fetch_all(&self.pool)
                .await
                .or_raise(|| ErrorKind::Database)?;
        rows.into_iter()
            .map(|(hash, count)| u64::try_from(count).map(|c| (hash, c)).or_raise(|| ErrorKind::Database))
            .collect::<Result<Vec<_>>>()
    }

    /// Find works that have multiple versions.
    ///
    /// These may be intentional (tracking history) or candidates for cleanup.
    /// Returns a list of (work_id, version_count) tuples, sorted by count descending.
    ///
    /// Use [`get_by_work_id`](Self::get_by_work_id) to retrieve the versions
    /// and determine which to keep.
    pub async fn find_works_with_multiple_versions(&self) -> Result<Vec<(u64, u64)>> {
        let rows: Vec<(i64, i64)> = sqlx::query_as(include_str!("../queries/find_works_with_multiple_versions.sql"))
            .fetch_all(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        rows.into_iter()
            .map(|(id, count)| {
                u64::try_from(id).and_then(|i| u64::try_from(count).map(|c| (i, c))).or_raise(|| ErrorKind::Database)
            })
            .collect::<Result<Vec<_>>>()
    }

    /* ============== *\
    |  Delete Methods  |
    \* ============== */

    /// Delete a file record by its target and path.
    ///
    /// Only deletes the file record, not the version. If this was the last
    /// file referencing a version, the version becomes orphaned. Call
    /// [`delete_orphaned_versions`](Self::delete_orphaned_versions) to clean
    /// up orphans if `retain_deleted_versions` is not enabled.
    ///
    /// Returns `true` if a record was deleted, `false` if the path was not found.
    #[instrument(skip_all, fields(target = target.as_ref(), path))]
    pub async fn delete_by_target_path(&self, target: impl AsRef<str>, path: impl TryValidatePath) -> Result<bool> {
        let path = path.try_validate().or_raise(|| ErrorKind::InvalidData("path"))?;
        tracing::Span::current().record("path", path.as_str());
        if self.dry_run {
            return Ok(true);
        }
        let result = sqlx::query(include_str!("../queries/delete_by_target_path.sql"))
            .bind(target.as_ref())
            .bind(path.as_str())
            .execute(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        // Calling self.delete_orphaned_versions() is the responsibility of
        // the callee (orchestrator in app binary).
        Ok(result.rows_affected() > 0)
    }

    /// Delete all file records in a target with the given compressed file hash.
    ///
    /// Only deletes file records, not versions. May create orphaned versions;
    /// see [`delete_orphaned_versions`](Self::delete_orphaned_versions).
    ///
    /// Returns `true` if any records were deleted.
    #[instrument(skip_all, fields(target = target.as_ref(), file_hash = file_hash.as_ref()))]
    pub async fn delete_by_target_file_hash(
        &self,
        target: impl AsRef<str>,
        file_hash: impl AsRef<str>,
    ) -> Result<bool> {
        if self.dry_run {
            return Ok(true);
        }
        let result = sqlx::query(include_str!("../queries/delete_by_target_file_hash.sql"))
            .bind(target.as_ref())
            .bind(file_hash.as_ref())
            .execute(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(result.rows_affected() > 0)
    }

    /// Delete all file records across all targets with the given compressed file hash.
    ///
    /// Only deletes file records, not versions. May create orphaned versions;
    /// see [`delete_orphaned_versions`](Self::delete_orphaned_versions).
    ///
    /// Returns `true` if any records were deleted.
    #[instrument(skip_all, fields(file_hash = file_hash.as_ref()))]
    pub async fn delete_by_file_hash_across_targets(&self, file_hash: impl AsRef<str>) -> Result<bool> {
        if self.dry_run {
            return Ok(true);
        }
        let result = sqlx::query(include_str!("../queries/delete_by_file_hash_across_targets.sql"))
            .bind(file_hash.as_ref())
            .execute(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(result.rows_affected() > 0)
    }

    /// Delete a version and all files referencing it.
    ///
    /// Due to CASCADE, deleting a version automatically deletes all file
    /// records that reference it.
    ///
    /// Returns `true` if the version was deleted, `false` if it was not found.
    #[instrument(skip_all, fields(content_hash = content_hash.as_ref()))]
    pub async fn delete_by_content_hash(&self, content_hash: impl AsRef<str>) -> Result<bool> {
        if self.dry_run {
            return Ok(true);
        }
        let result = sqlx::query(include_str!("../queries/delete_by_content_hash.sql"))
            .bind(content_hash.as_ref())
            .execute(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(result.rows_affected() > 0)
    }

    /// Delete all versions and files for a given work ID.
    ///
    /// This removes the work entirely from the cache (versions and file
    /// records). The actual files on disk are not affected.
    ///
    /// Returns `true` if any versions were deleted.
    #[instrument(skip_all, fields(work_id = work_id))]
    pub async fn delete_by_work_id(&self, work_id: u64) -> Result<bool> {
        if self.dry_run {
            return Ok(true);
        }
        let result = sqlx::query(include_str!("../queries/delete_by_work_id.sql"))
            .bind(i64::try_from(work_id).or_raise(|| ErrorKind::Database)?)
            .execute(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(result.rows_affected() > 0)
    }

    /// Delete all versions that have no files referencing them.
    ///
    /// Versions become orphaned when all their files are deleted (e.g., via
    /// [`delete_by_target_path`](Self::delete_by_target_path)). This cleans them up.
    ///
    /// Whether to call this automatically is controlled by the
    /// `retain_deleted_versions` configuration option in the app binary, and
    /// is the responsibility of the repository callee.
    ///
    /// Returns the number of orphaned versions deleted.
    #[instrument(skip_all)]
    pub async fn delete_orphaned_versions(&self) -> Result<u64> {
        if self.dry_run {
            let row: (i64,) = sqlx::query_as(include_str!("../queries/count_orphan_versions.sql"))
                .fetch_one(&self.pool)
                .await
                .or_raise(|| ErrorKind::Database)?;
            // Operation already completed, do not failed because of a parse
            // error. It probably means that the number of rows affected is
            // negative (which the real operation below would never return).
            // Return zero even if it's wrong.
            return Ok(u64::try_from(row.0).unwrap_or(0));
        }
        let result = sqlx::query(include_str!("../queries/delete_orphan_versions.sql"))
            .execute(&self.pool)
            .await
            .or_raise(|| ErrorKind::Database)?;
        Ok(result.rows_affected())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Database, File, Version};
    use rawr_compress::Compression;
    use rawr_extract::models::{ChapterCount, Language, Metadata, Rating};
    use rawr_storage::file::FileMeta;
    use time::{Date, UtcDateTime};

    const DEFAULT_TARGET: &str = "local";

    fn make_test_version(work_id: u64, content_hash: &str) -> Version {
        Version {
            hash: content_hash.to_string(),
            length: 1000,
            crc32: 12_345_678,
            metadata: Metadata {
                work_id,
                title: "Test Work".to_string(),
                authors: vec![],
                fandoms: vec![],
                rating: Some(Rating::GeneralAudiences),
                warnings: vec![],
                tags: vec![],
                summary: Some("A test work".to_string()),
                language: Language {
                    name: "English".to_string(),
                    iso_code: Some("en"),
                },
                chapters: ChapterCount { written: 1, total: Some(1) },
                words: 1000,
                published: Date::from_calendar_date(2024, time::Month::January, 1).unwrap(),
                last_modified: Date::from_calendar_date(2024, time::Month::January, 1).unwrap(),
                series: vec![],
            },
            extracted_at: UtcDateTime::now(),
        }
    }

    fn make_test_file_with(target: &str, path: &str, content_hash: &str, discovered_at: UtcDateTime) -> File {
        FileMeta::new(target, path, Compression::Bzip2, 123, discovered_at)
            .expect("File path to be valid")
            .with_file_hash(path)
            .with_content_hash(content_hash)
    }

    fn make_test_version_with(
        work_id: u64,
        content_hash: &str,
        title: &str,
        last_modified: Date,
        words: u64,
        chapters: ChapterCount,
    ) -> Version {
        Version {
            hash: content_hash.to_string(),
            length: 1000,
            crc32: 12_345_678,
            metadata: Metadata {
                work_id,
                title: title.to_string(),
                authors: vec![],
                fandoms: vec![],
                rating: Some(Rating::GeneralAudiences),
                warnings: vec![],
                tags: vec![],
                summary: None,
                language: Language {
                    name: "English".to_string(),
                    iso_code: Some("en"),
                },
                chapters,
                words,
                published: Date::from_calendar_date(2024, time::Month::January, 1).unwrap(),
                last_modified,
                series: vec![],
            },
            extracted_at: UtcDateTime::now(),
        }
    }

    async fn make_repository() -> Repository {
        let db = Database::connect_in_memory().await.unwrap();
        // ... database should drop at the end of this function, but
        // repository keeps working? What in the Mara Bos magic is this?
        Repository::from(&db)
    }

    #[tokio::test]
    async fn test_tied_versions_keep_one_order() {
        let repo = make_repository().await;
        let extracted = |seconds| UtcDateTime::from_unix_timestamp(seconds).unwrap();
        // Same metadata: `Version::partial_cmp` calls them equal.
        for (hash, seconds) in [
            ("content_a", 1_700_000_000),
            ("content_b", 1_700_000_100),
            ("content_c", 1_700_000_100),
        ] {
            let version = Version {
                extracted_at: extracted(seconds),
                ..make_test_version(12345, hash)
            };
            let file = make_test_file_with(DEFAULT_TARGET, &format!("{hash}.html.bz2"), hash, UtcDateTime::now());
            repo.upsert(&file, &version).await.unwrap();
        }
        // Grouping goes through a HashMap with a random seed per map: ask often enough to see another order.
        for _ in 0..24 {
            let works = repo.list_works_for_target(DEFAULT_TARGET).await.unwrap();
            let hashes: Vec<&str> = works[0].1.iter().map(|(version, _)| version.hash.as_str()).collect();
            assert_eq!(hashes, ["content_b", "content_c", "content_a"]);
            let by_id = repo.get_by_work_id(12345).await.unwrap();
            let hashes: Vec<&str> = by_id.iter().map(|(version, _)| version.hash.as_str()).collect();
            assert_eq!(hashes, ["content_b", "content_c", "content_a"]);
        }
    }

    #[tokio::test]
    async fn test_insert_and_get() {
        let repo = make_repository().await;
        let version = make_test_version(12345, "content_abc");
        let file = make_test_file_with(DEFAULT_TARGET, "fandoms/work.html.bz2", "content_abc", UtcDateTime::now());
        repo.upsert(&file, &version).await.unwrap();
        let retrieved = repo.get_by_target_path(DEFAULT_TARGET, "fandoms/work.html.bz2").await.unwrap();
        assert!(retrieved.is_some());
        let (file, _version) = retrieved.unwrap();
        assert_eq!(file.content_hash, "content_abc");
    }

    #[tokio::test]
    async fn test_upsert() {
        let repo = make_repository().await;
        let version = make_test_version(12345, "content_abc");
        let file1 = make_test_file_with(DEFAULT_TARGET, "fandom/work1.html.bz2", "content_abc", UtcDateTime::now());
        let file2 = make_test_file_with(DEFAULT_TARGET, "fandom/work2.html.bz2", "content_abc", UtcDateTime::now());
        repo.upsert(&file1, &version).await.unwrap();
        repo.upsert(&file2, &version).await.unwrap();
        repo.upsert(&file1, &version).await.unwrap();
        assert_eq!(1, repo.count_versions().await.unwrap());
        assert_eq!(2, repo.count_scanned_files().await.unwrap());
    }

    #[tokio::test]
    async fn test_left_join_orphaned_version() {
        let path = "fandoms/work.html.bz2";
        let repo = make_repository().await;
        let version = make_test_version(12345, "content_abc");
        let file = make_test_file_with(DEFAULT_TARGET, path, "content_abc", UtcDateTime::now());
        repo.upsert(&file, &version).await.unwrap();
        assert!(repo.get_by_target_path(DEFAULT_TARGET, path).await.unwrap().is_some());
        assert!(repo.delete_by_target_path(DEFAULT_TARGET, path).await.unwrap());
        // Use one of the methods that use a LEFT JOIN (nullable file).
        let Some((v, f)) = repo.get_by_content_hash("content_abc").await.unwrap() else {
            panic!("orphaned version not fetched from database");
        };
        // Don't compare versions as the original will have nanoseconds
        // component in the datetimes. Use extracted metadata instead.
        assert_eq!(version.metadata, v.metadata);
        assert_eq!(0, f.len());
    }

    #[tokio::test]
    async fn test_get_by_content_hash() {
        let repo = make_repository().await;
        let version = make_test_version(12345, "content_abc");
        let file1 = make_test_file_with(DEFAULT_TARGET, "file1.html.bz2", "content_abc", UtcDateTime::now());
        repo.upsert(&file1, &version).await.unwrap();
        let file2 = make_test_file_with(DEFAULT_TARGET, "file2.html.bz2", "content_abc", UtcDateTime::now());
        repo.upsert(&file2, &version).await.unwrap();
        let (_version, files) = repo.get_by_content_hash("content_abc").await.unwrap().unwrap();
        assert_eq!(2, files.len());
        repo.delete_by_target_path(DEFAULT_TARGET, "file1.html.bz2").await.unwrap();
        let (_version, files) = repo.get_by_content_hash("content_abc").await.unwrap().unwrap();
        assert_eq!(1, files.len());
        repo.delete_by_target_path(DEFAULT_TARGET, "file2.html.bz2").await.unwrap();
        let (_version, files) = repo.get_by_content_hash("content_abc").await.unwrap().unwrap();
        assert_eq!(0, files.len());
    }

    #[tokio::test]
    async fn test_update_path() {
        let repo = make_repository().await;
        let version = make_test_version(12345, "content_abc");
        let file = make_test_file_with(DEFAULT_TARGET, "old/path.html.bz2", "content_abc", UtcDateTime::now());
        repo.upsert(&file, &version).await.unwrap();
        let updated = repo
            .update_target_path(DEFAULT_TARGET, "old/path.html.bz2", "new/path.html.bz2", Compression::Bzip2)
            .await
            .unwrap();
        assert!(updated);
        assert!(repo.get_by_target_path(DEFAULT_TARGET, "old/path.html.bz2").await.unwrap().is_none());
        assert!(repo.get_by_target_path(DEFAULT_TARGET, "new/path.html.bz2").await.unwrap().is_some());
    }

    #[tokio::test]
    async fn test_cascade_delete() {
        let repo = make_repository().await;
        let version = make_test_version(12345, "content_abc");
        let file = make_test_file_with(DEFAULT_TARGET, "fandoms/work.html.bz2", "content_abc", UtcDateTime::now());
        repo.upsert(&file, &version).await.unwrap();
        // Delete version should cascade to file
        repo.delete_by_content_hash("content_abc").await.unwrap();
        let retrieved = repo.get_by_target_path(DEFAULT_TARGET, "fandoms/work.html.bz2").await.unwrap();
        assert!(retrieved.is_none());
    }

    #[tokio::test]
    async fn test_find_duplicate_content() {
        let repo = make_repository().await;
        let version1 = make_test_version(111, "hash1");
        let version2 = make_test_version(222, "hash2");
        let file1 = make_test_file_with(DEFAULT_TARGET, "path1.html.bz2", "hash1", UtcDateTime::now());
        let file2 = make_test_file_with(DEFAULT_TARGET, "path2.html.bz2", "hash1", UtcDateTime::now());
        let file3 = make_test_file_with(DEFAULT_TARGET, "path3.html.bz2", "hash2", UtcDateTime::now());
        repo.upsert(&file1, &version1).await.unwrap();
        repo.upsert(&file2, &version1).await.unwrap();
        repo.upsert(&file3, &version2).await.unwrap();
        let dups = repo.find_duplicate_content_across_targets().await.unwrap();
        assert_eq!(dups.len(), 1);
        assert_eq!(dups[0], ("hash1".to_string(), 2));
    }

    #[tokio::test]
    async fn test_list_recent_works_for_target() {
        let repo = make_repository().await;
        let t1 =
            UtcDateTime::new(Date::from_calendar_date(2024, time::Month::January, 1).unwrap(), time::Time::MIDNIGHT);
        let t2 = UtcDateTime::new(Date::from_calendar_date(2024, time::Month::March, 1).unwrap(), time::Time::MIDNIGHT);
        let t3 = UtcDateTime::new(Date::from_calendar_date(2024, time::Month::June, 1).unwrap(), time::Time::MIDNIGHT);
        // Work 100: 2 versions, oldest import (t1)
        let v100a = make_test_version_with(
            100,
            "hash_100a",
            "Work 100",
            Date::from_calendar_date(2024, time::Month::January, 15).unwrap(),
            500,
            ChapterCount::new(3, None),
        );
        let v100b = make_test_version_with(
            100,
            "hash_100b",
            "Work 100",
            Date::from_calendar_date(2024, time::Month::June, 15).unwrap(),
            1000,
            ChapterCount::new(5, Some(5)),
        );
        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "w100/v1.html.bz2", "hash_100a", t1), &v100a).await.unwrap();
        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "w100/v2.html.bz2", "hash_100b", t1), &v100b).await.unwrap();
        // Work 200: 1 version, middle import (t2)
        let v200 = make_test_version_with(
            200,
            "hash_200a",
            "Work 200",
            Date::from_calendar_date(2024, time::Month::March, 10).unwrap(),
            800,
            ChapterCount::new(1, Some(1)),
        );
        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "w200/v1.html.bz2", "hash_200a", t2), &v200).await.unwrap();
        // Work 300: 1 version, newest import (t3)
        let v300 = make_test_version_with(
            300,
            "hash_300a",
            "Work 300",
            Date::from_calendar_date(2024, time::Month::February, 20).unwrap(),
            600,
            ChapterCount::new(2, Some(2)),
        );
        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "w300/v1.html.bz2", "hash_300a", t3), &v300).await.unwrap();
        // Work 400: different target — should not appear
        let v400 = make_test_version_with(
            400,
            "hash_400a",
            "Work 400",
            Date::from_calendar_date(2024, time::Month::December, 1).unwrap(),
            9999,
            ChapterCount::new(10, Some(10)),
        );
        repo.upsert(&make_test_file_with("other", "w400/v1.html.bz2", "hash_400a", t3), &v400).await.unwrap();
        // Full results: 3 works, ordered by discovered_at DESC
        let works = repo.list_recent_works_for_target(DEFAULT_TARGET, 10).await.unwrap();
        assert_eq!(works.len(), 3);
        // Work order: 300 (t3) → 200 (t2) → 100 (t1)
        assert_eq!(works[0].0, 300);
        assert_eq!(works[1].0, 200);
        assert_eq!(works[2].0, 100);
        // Work 100 has 2 versions, best first (hash_100b: Jun 2024, more words)
        assert_eq!(works[2].1.len(), 2);
        assert_eq!(works[2].1[0].0.hash, "hash_100b");
        assert_eq!(works[2].1[1].0.hash, "hash_100a");
        // Single-version works have 1 version each
        assert_eq!(works[0].1.len(), 1);
        assert_eq!(works[1].1.len(), 1);
        // Each version has exactly 1 file
        assert_eq!(works[0].1[0].1.len(), 1);
        assert_eq!(works[1].1[0].1.len(), 1);
        assert_eq!(works[2].1[0].1.len(), 1);
        assert_eq!(works[2].1[1].1.len(), 1);
        // Limit: only 2 most recent works
        let limited = repo.list_recent_works_for_target(DEFAULT_TARGET, 2).await.unwrap();
        assert_eq!(limited.len(), 2);
        assert_eq!(limited[0].0, 300);
        assert_eq!(limited[1].0, 200);
    }

    #[tokio::test]
    async fn test_list_works_for_target_orders_versions_and_works() {
        let repo = make_repository().await;
        let jan = Date::from_calendar_date(2024, time::Month::January, 1).unwrap();
        let jun = Date::from_calendar_date(2024, time::Month::June, 1).unwrap();
        let t = |secs: i64| UtcDateTime::from_unix_timestamp(secs).unwrap();

        // Work 100: two versions, the June one is better (newer last_modified).
        let old =
            make_test_version_with(100, "hash_100a", "Work 100", jan, 1000, ChapterCount { written: 3, total: None });
        let new =
            make_test_version_with(100, "hash_100b", "Work 100", jun, 2000, ChapterCount { written: 6, total: None });
        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "a.html.bz2", "hash_100a", t(1_000)), &old).await.unwrap();
        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "b.html.bz2", "hash_100b", t(2_000)), &new).await.unwrap();
        // Work 200: discovered more recently, so it lists first.
        let solo =
            make_test_version_with(200, "hash_200", "Work 200", jan, 500, ChapterCount { written: 1, total: Some(1) });
        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "c.html.bz2", "hash_200", t(3_000)), &solo).await.unwrap();

        let works = repo.list_works_for_target(DEFAULT_TARGET).await.unwrap();
        assert_eq!(works.len(), 2);
        assert_eq!(works[0].0, 200);
        assert_eq!(works[1].0, 100);
        assert_eq!(works[1].1[0].0.hash, "hash_100b");
        assert_eq!(works[1].1[1].0.hash, "hash_100a");
    }

    #[tokio::test]
    async fn test_list_works_for_target_demotes_deletion_notice() {
        let repo = make_repository().await;
        let jan = Date::from_calendar_date(2024, time::Month::January, 1).unwrap();
        let jun = Date::from_calendar_date(2024, time::Month::June, 1).unwrap();
        let t = |secs: i64| UtcDateTime::from_unix_timestamp(secs).unwrap();

        // The full fic: 10 chapters, 100k of content.
        let mut full = make_test_version_with(
            100,
            "hash_full",
            "Real Fic",
            jan,
            50_000,
            ChapterCount { written: 10, total: None },
        );
        full.length = 100_000;
        // The "found God" replacement: newer, but 1 chapter and tiny.
        let mut notice = make_test_version_with(
            100,
            "hash_notice",
            "Real Fic",
            jun,
            50,
            ChapterCount { written: 1, total: Some(1) },
        );
        notice.length = 500;

        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "full.html.bz2", "hash_full", t(1_000)), &full)
            .await
            .unwrap();
        repo.upsert(&make_test_file_with(DEFAULT_TARGET, "notice.html.bz2", "hash_notice", t(2_000)), &notice)
            .await
            .unwrap();

        let works = repo.list_works_for_target(DEFAULT_TARGET).await.unwrap();
        assert_eq!(works.len(), 1);
        // Best-first must keep the full fic on top despite the notice being newer.
        assert_eq!(works[0].1[0].0.hash, "hash_full");
        assert_eq!(works[0].1[1].0.hash, "hash_notice");
    }

    #[tokio::test]
    async fn test_snapshot_token_moves_on_change() {
        let repo = make_repository().await;
        let empty = repo.snapshot_token(DEFAULT_TARGET).await.unwrap();
        assert_eq!(empty.file_count, 0);
        assert_eq!(empty.version_count, 0);

        let version = make_test_version(100, "hash_a");
        let file = make_test_file_with(DEFAULT_TARGET, "a.html.bz2", "hash_a", UtcDateTime::now());
        repo.upsert(&file, &version).await.unwrap();

        let after = repo.snapshot_token(DEFAULT_TARGET).await.unwrap();
        assert_ne!(empty, after);
        assert_eq!(after.file_count, 1);
        // Stable when nothing changes.
        assert_eq!(after, repo.snapshot_token(DEFAULT_TARGET).await.unwrap());
        // Blind to other targets.
        let other = repo.snapshot_token("elsewhere").await.unwrap();
        assert_eq!(other.file_count, 0);
        // ... but version aggregates are global, so `elsewhere` still moved.
        assert_eq!(other.version_count, 1);
    }

    /// Measurement harness, not a test: prints per-column byte tallies for
    /// the web index payload against the real library cache, so the
    /// summaries-in-or-out decision is made on data rather than estimates.
    ///
    /// Run explicitly:
    /// `cargo test -p rawr-cache measure_real_library_index_size -- --ignored --nocapture`
    /// Override the cache path with `RAWR_CACHE_DB`, the target with `RAWR_TARGET`.
    #[tokio::test]
    #[ignore = "measurement harness against the real library cache"]
    async fn measure_real_library_index_size() {
        use std::collections::HashSet;

        let default_db = format!("{}/.local/share/rawr/cache.db", std::env::var("HOME").expect("HOME set"));
        let path = std::env::var("RAWR_CACHE_DB").unwrap_or(default_db);
        let db = Database::connect(&path).await.expect("open cache db");
        let repo = Repository::from(&db);
        let target = match std::env::var("RAWR_TARGET") {
            Ok(t) => t,
            Err(_) => {
                repo.list_scanned_targets().await.unwrap().into_iter().next().expect("at least one scanned target")
            },
        };
        let works = repo.list_works_for_target(&target).await.unwrap();

        let (mut titles, mut summaries, mut summary_count) = (0usize, 0usize, 0usize);
        let mut fandoms: HashSet<String> = HashSet::new();
        let mut authors: HashSet<(String, Option<String>)> = HashSet::new();
        let mut tags: HashSet<String> = HashSet::new();
        let mut series: HashSet<u64> = HashSet::new();
        let mut series_bytes = 0usize;
        let (mut fandom_refs, mut author_refs, mut tag_refs, mut series_refs) = (0usize, 0usize, 0usize, 0usize);

        for (_, versions) in &works {
            let (best, _) = &versions[0];
            let m = &best.metadata;
            titles += m.title.len();
            if let Some(s) = &m.summary {
                summaries += s.len();
                summary_count += 1;
            }
            fandom_refs += m.fandoms.len();
            author_refs += m.authors.len();
            tag_refs += m.tags.len();
            series_refs += m.series.len();
            for f in &m.fandoms {
                fandoms.insert(f.name.clone());
            }
            for a in &m.authors {
                authors.insert((a.username.clone(), a.pseudonym.clone()));
            }
            for t in &m.tags {
                tags.insert(t.name.clone());
            }
            for s in &m.series {
                if series.insert(s.id) {
                    series_bytes += s.name.len();
                }
            }
        }

        let count = works.len();
        let dict_bytes = |set: &HashSet<String>| set.iter().map(String::len).sum::<usize>();
        let fandom_bytes = dict_bytes(&fandoms);
        let tag_bytes = dict_bytes(&tags);
        let author_bytes = authors.iter().map(|(u, p)| u.len() + p.as_deref().map_or(0, str::len)).sum::<usize>();
        // JSON overhead estimates: ~7 bytes per numeric cell across 13 numeric
        // columns, ~4 bytes per u32 dictionary reference, 64+2 per cid,
        // 8+2 per crc32 hash.
        let numeric = count * 13 * 7;
        let refs = (fandom_refs + author_refs + tag_refs + series_refs) * 4;
        let ids = count * (66 + 10);
        let strings = titles + summaries + fandom_bytes + tag_bytes + author_bytes + series_bytes;
        println!("== index sizing for target `{target}` ==");
        println!("works: {count} (best versions only)");
        println!("titles:            {titles:>10} B");
        println!("summaries:         {summaries:>10} B  ({summary_count} works have one)");
        println!("fandom dict:       {fandom_bytes:>10} B  ({} unique, {fandom_refs} refs)", fandoms.len());
        println!("author dict:       {author_bytes:>10} B  ({} unique, {author_refs} refs)", authors.len());
        println!("tag dict:          {tag_bytes:>10} B  ({} unique, {tag_refs} refs)", tags.len());
        println!("series dict:       {series_bytes:>10} B  ({} unique, {series_refs} refs)", series.len());
        println!("cid + crc32 cols:  {ids:>10} B");
        println!("numeric cols est:  {numeric:>10} B");
        println!("dict ref cols est: {refs:>10} B");
        println!("---");
        println!("string total:      {strings:>10} B");
        println!("rough JSON total:  {:>10} B (strings + ids + numeric + refs)", strings + ids + numeric + refs);
        println!("without summaries: {:>10} B", strings - summaries + ids + numeric + refs);
        db.close().await;
    }

    fn disabled_format() -> Option<&'static str> {
        ["brotli", "bzip3", "xz", "zstd"].into_iter().find(|name| {
            name.parse::<Compression>()
                .is_err_and(|e| matches!(&*e, rawr_compress::error::ErrorKind::DisabledFormat(_)))
        })
    }

    async fn set_compression(repo: &Repository, path: &str, compression: &str) {
        sqlx::query("UPDATE files SET compression = ? WHERE path = ?")
            .bind(compression)
            .bind(path)
            .execute(&repo.pool)
            .await
            .unwrap();
    }

    async fn insert_mixed_and_disabled_versions(repo: &Repository, disabled: &str) {
        let mixed = make_test_version(12345, "content_mixed");
        let readable = make_test_file_with(DEFAULT_TARGET, "mixed.html.bz2", "content_mixed", UtcDateTime::now());
        let unreadable =
            make_test_file_with(DEFAULT_TARGET, "mixed-copy.html.bz2", "content_mixed", UtcDateTime::now());
        repo.upsert(&readable, &mixed).await.unwrap();
        repo.upsert(&unreadable, &mixed).await.unwrap();
        set_compression(repo, "mixed-copy.html.bz2", disabled).await;

        let only = make_test_version(12345, "content_only");
        let file = make_test_file_with(DEFAULT_TARGET, "only.html.bz2", "content_only", UtcDateTime::now());
        repo.upsert(&file, &only).await.unwrap();
        set_compression(repo, "only.html.bz2", disabled).await;
    }

    #[tokio::test]
    async fn test_list_works_for_target_skips_disabled_compression() {
        let Some(disabled) = disabled_format() else { return };
        let repo = make_repository().await;
        let a = make_test_version(111, "content_a");
        let a_file = make_test_file_with(DEFAULT_TARGET, "a.html.bz2", "content_a", UtcDateTime::now());
        repo.upsert(&a_file, &a).await.unwrap();
        set_compression(&repo, "a.html.bz2", disabled).await;
        let b = make_test_version(222, "content_b");
        let b_file1 = make_test_file_with(DEFAULT_TARGET, "b1.html.bz2", "content_b", UtcDateTime::now());
        let b_file2 = make_test_file_with(DEFAULT_TARGET, "b2.html.bz2", "content_b", UtcDateTime::now());
        repo.upsert(&b_file1, &b).await.unwrap();
        repo.upsert(&b_file2, &b).await.unwrap();
        set_compression(&repo, "b2.html.bz2", disabled).await;

        let works = repo.list_works_for_target(DEFAULT_TARGET).await.unwrap();
        assert_eq!(1, works.len());
        let (work_id, versions) = &works[0];
        assert_eq!(222, *work_id);
        assert_eq!(1, versions.len());
        assert_eq!(1, versions[0].1.len());
        assert_eq!("b1.html.bz2", versions[0].1[0].path.to_string());
    }

    #[tokio::test]
    async fn test_get_by_work_id_hides_disabled_compression() {
        let Some(disabled) = disabled_format() else { return };
        let repo = make_repository().await;
        insert_mixed_and_disabled_versions(&repo, disabled).await;

        let versions = repo.get_by_work_id(12345).await.unwrap();
        assert_eq!(2, versions.len());
        let mixed = versions.iter().find(|(v, _)| v.hash == "content_mixed").unwrap();
        assert_eq!(1, mixed.1.len());
        assert_eq!("mixed.html.bz2", mixed.1[0].path.to_string());
        let only = versions.iter().find(|(v, _)| v.hash == "content_only").unwrap();
        assert!(only.1.is_empty());
    }

    #[tokio::test]
    async fn test_get_by_content_hash_hides_disabled_compression() {
        let Some(disabled) = disabled_format() else { return };
        let repo = make_repository().await;
        insert_mixed_and_disabled_versions(&repo, disabled).await;

        let (_, files) = repo.get_by_content_hash("content_mixed").await.unwrap().unwrap();
        assert_eq!(1, files.len());
        assert_eq!("mixed.html.bz2", files[0].path.to_string());
        let (_, files) = repo.get_by_content_hash("content_only").await.unwrap().unwrap();
        assert!(files.is_empty());
    }

    #[tokio::test]
    async fn test_listings_and_file_hash_lookups_hide_disabled_compression() {
        let Some(disabled) = disabled_format() else { return };
        let repo = make_repository().await;
        insert_mixed_and_disabled_versions(&repo, disabled).await;

        let files = repo.list_files_for_target(DEFAULT_TARGET).await.unwrap();
        assert_eq!(1, files.len());
        assert_eq!("mixed.html.bz2", files[0].0.path.to_string());

        let versions = repo.list_versions_for_target(DEFAULT_TARGET).await.unwrap();
        assert_eq!(1, versions.len());
        assert_eq!("content_mixed", versions[0].0.hash);
        assert_eq!(1, versions[0].1.len());

        let works = repo.list_recent_works_for_target(DEFAULT_TARGET, 10).await.unwrap();
        assert_eq!(1, works.len());
        assert_eq!(1, works[0].1.len());
        assert_eq!(1, works[0].1[0].1.len());

        assert_eq!(1, repo.list_recent_files(10).await.unwrap().len());

        assert_eq!(1, repo.get_by_target_file_hash(DEFAULT_TARGET, "mixed.html.bz2").await.unwrap().len());
        assert!(repo.get_by_target_file_hash(DEFAULT_TARGET, "mixed-copy.html.bz2").await.unwrap().is_empty());
        assert!(repo.get_by_file_hash_across_targets("only.html.bz2").await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_get_by_target_path_still_errors_on_disabled_compression() {
        let Some(disabled) = disabled_format() else { return };
        let repo = make_repository().await;
        insert_mixed_and_disabled_versions(&repo, disabled).await;

        assert!(repo.get_by_target_path(DEFAULT_TARGET, "only.html.bz2").await.is_err());
    }

    #[tokio::test]
    async fn test_unknown_compression_still_errors() {
        let repo = make_repository().await;
        let version = make_test_version(12345, "content_abc");
        let file = make_test_file_with(DEFAULT_TARGET, "file.html.bz2", "content_abc", UtcDateTime::now());
        repo.upsert(&file, &version).await.unwrap();
        set_compression(&repo, "file.html.bz2", "nonsense").await;

        assert!(repo.list_works_for_target(DEFAULT_TARGET).await.is_err());
    }

    #[tokio::test]
    async fn test_list_version_keys_for_target() {
        let repo = make_repository().await;
        let date = Date::from_calendar_date(2024, time::Month::January, 15).unwrap();
        let versions = [
            ("hash_100a", 100, 500, ChapterCount::new(3, None), DEFAULT_TARGET),
            ("hash_100b", 100, 1000, ChapterCount::new(5, Some(5)), DEFAULT_TARGET),
            ("hash_100c", 100, 500, ChapterCount::new(3, None), DEFAULT_TARGET),
            ("hash_50", 50, 200, ChapterCount::new(1, Some(1)), DEFAULT_TARGET),
            ("hash_300", 300, 900, ChapterCount::new(2, None), "other"),
        ];
        for (hash, work_id, words, chapters, target) in versions {
            let version = make_test_version_with(work_id, hash, "Work", date, words, chapters);
            let file = make_test_file_with(target, &format!("{hash}.html.bz2"), hash, UtcDateTime::now());
            repo.upsert(&file, &version).await.unwrap();
        }
        if let Some(disabled) = disabled_format() {
            set_compression(&repo, "hash_50.html.bz2", disabled).await;
        }

        let keys = repo.list_version_keys_for_target(DEFAULT_TARGET).await.unwrap();
        assert_eq!(vec![(50, 1, 200), (100, 3, 500), (100, 5, 1000)], keys);
    }
}
