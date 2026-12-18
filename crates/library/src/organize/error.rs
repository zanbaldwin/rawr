//! Error types for the [`organize`](super) module.
//!
//! See `docs/ERRORS.md` for the conventions.

use crate::error::TemplateError;
use crate::scan::error::ScanError;

/// The step of organising a file that failed.
#[derive(Debug, thiserror::Error)]
pub enum OrganizeError {
    /// The file belongs to a different storage target than the backend.
    #[error("the file belongs to a different storage target")]
    WrongTarget,
    /// A cache lookup or update via [`rawr_cache::Repository`] failed.
    #[error("could not query or update the library cache")]
    Cache(#[from] rawr_cache::error::Error),
    /// A storage backend operation (read, write, rename, delete) failed.
    #[error("could not read, move or delete the file in storage")]
    Storage(#[from] rawr_storage::error::Error),
    /// The [`PathGenerator`](crate::PathGenerator) could not render a path.
    #[error("could not make the file's library path from the template")]
    Template(#[from] TemplateError),
    /// The file is not in the cache, and scanning it failed.
    #[error("could not scan the file")]
    Scan(#[from] ScanError),
    /// Moving the file that occupies the target path failed.
    #[error("could not resolve the conflict at the target path")]
    Conflict(#[source] Box<ConflictError>),
    /// The file at the target path is a different version that cannot be
    /// ranked against this one.
    #[error("the conflict at the target path cannot be resolved")]
    Unresolvable,
    /// Converting the file to the target compression failed.
    #[error("could not recompress the file")]
    Io(#[from] std::io::Error),
}

/// The step of resolving a path conflict that failed.
#[derive(Debug, thiserror::Error)]
pub enum ConflictError {
    #[error("could not look up the existing file in the library cache")]
    Cache(#[from] rawr_cache::error::Error),
    #[error("could not scan the existing file")]
    Scan(#[from] ScanError),
    /// Recursive conflict resolution exceeded the depth limit or returned to
    /// a path already in the chain.
    #[error("the chain of conflicts is too long or forms a cycle")]
    TooDeep,
    #[error("could not move the existing file out of the way")]
    Organize(#[source] Box<OrganizeError>),
}
