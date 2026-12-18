//! Scan Error Types
//!
//! This module provides structured errors using `exn` for automatic location
//! tracking and error tree construction. See `ERRORS.md` for design rationale.
//!
//! TODO: Definitely going to refactor this later once I've written a few
//!       more crates. Designing errors in Rust is **hard** and I don't want
//!       to resort to anyhow+thiserror just because I don't want to deal with it.

use derive_more::{Display, Error};

/// A library error with automatic location tracking.
pub type Error = exn::Exn<ErrorKind>;
/// Result type alias for library operations.
pub type Result<T> = std::result::Result<T, Error>;

/// Classifies the subsystem where a scan operation failed.
#[derive(Debug, Display, Error)]
pub enum ErrorKind {
    /// A [`Repository`](rawr_cache::Repository) query or write failed.
    #[display("could not query or update the library cache")]
    Cache,
    /// Reading from the [`BackendHandle`](rawr_storage::BackendHandle) failed.
    #[display("could not read the file from storage")]
    Storage,
    /// Decompressing file contents failed.
    #[display("could not decompress the file")]
    Compression,
    /// Metadata extraction via [`rawr_extract`] failed.
    #[display("could not read the work's metadata")]
    Extract,
    #[display("could not read the file")]
    Io,
}
