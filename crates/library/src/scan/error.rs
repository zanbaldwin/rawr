//! Error types for the [`scan`](super) module.
//!
//! See `docs/ERRORS.md` for the conventions.

use crate::error::MetadataError;

/// The step of a scan that failed.
#[derive(Debug, thiserror::Error)]
pub enum ScanError {
    /// A [`Repository`](rawr_cache::Repository) query or write failed.
    #[error("could not query or update the library cache")]
    Cache(#[from] rawr_cache::error::Error),
    /// Reading from the [`BackendHandle`](rawr_storage::BackendHandle) failed.
    #[error("could not read the file from storage")]
    Storage(#[source] rawr_storage::error::Error),
    /// The storage backend could not list its files.
    #[error("could not list the files in storage")]
    List(#[source] rawr_storage::error::Error),
    /// Decompressing file contents failed.
    #[error("could not decompress the file")]
    Compression(#[from] rawr_compress::error::Error),
    /// The work's metadata could not be read from the file.
    #[error(transparent)]
    Metadata(#[from] MetadataError),
    /// The rest of the file could not be read to hash it.
    #[error("could not read the file")]
    Io(#[from] std::io::Error),
}
