//! Error types for the [`import`](super) module.
//!
//! See `docs/ERRORS.md` for the conventions.

use crate::error::{MetadataError, TemplateError};
use crate::organize::error::OrganizeError;

/// The step of an import that failed.
#[derive(Debug, thiserror::Error)]
pub enum ImportError {
    /// Decompressing the file contents failed.
    #[error("could not decompress the file")]
    Compression(#[from] rawr_compress::error::Error),
    /// The work's metadata could not be read from the file.
    #[error(transparent)]
    Metadata(#[from] MetadataError),
    /// A storage backend operation failed.
    #[error("could not write the file into storage")]
    Storage(#[from] rawr_storage::error::Error),
    /// Streaming the file into storage failed.
    #[error("could not copy the file into the library")]
    Io(#[from] std::io::Error),
    /// A cache lookup or update via the
    /// [cache repository](rawr_cache::Repository) failed.
    #[error("could not update the library cache")]
    Cache(#[from] rawr_cache::error::Error),
    /// The [`PathGenerator`](crate::PathGenerator) could not render a path.
    #[error("could not make the file's library path from the template")]
    Template(#[from] TemplateError),
    /// The imported file could not be moved to its library path.
    #[error("could not move the file into the library")]
    Organize(#[from] OrganizeError),
}
