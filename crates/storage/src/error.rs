//! Storage Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

use std::io::Error as IoError;

/// Result type alias for storage operations.
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// File does not exist
    #[error("file not found: {0}")]
    NotFound(String),
    /// Access denied (permissions or credentials)
    #[error("permission denied: {0}")]
    PermissionDenied(String),
    /// File already exists (for operations that require new files)
    #[error("file already exists: {0}")]
    AlreadyExists(String),
    /// Underlying I/O error
    #[error("could not read or write the data")]
    Io(#[source] IoError),
    /// Network-related error (S3 connections, etc.)
    #[error("the storage backend is not reachable")]
    Network(#[source] Box<opendal::Error>),
    /// Path contains invalid characters or escapes root
    #[error("invalid path: {0}")]
    InvalidPath(String),
    /// Backend-specific error
    #[error("the storage backend failed")]
    BackendError(#[source] Box<opendal::Error>),
    /// Path rejected by extension filter (e.g. HtmlBackend)
    #[error("filtered path: {0}")]
    FilteredPath(String),
}
