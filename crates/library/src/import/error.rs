//! Error types for the [`import`](super) module.
//!
//! Uses [`exn`] for automatic location tracking and error tree construction.
//! See `ERRORS.md` for design rationale.
//!
//! TODO: Definitely going to refactor this later once I've written a few
//!       more crates. Designing errors in Rust is **hard** and I don't want
//!       to resort to anyhow+thiserror just because I don't want to deal with it.

use derive_more::{Display, Error};

/// An import error with automatic location tracking via [`exn::Exn`].
pub type Error = exn::Exn<ErrorKind>;
/// Result type alias for import operations.
pub type Result<T> = std::result::Result<T, Error>;

/// Classifies the origin of an import failure.
#[derive(Debug, Display, Error)]
pub enum ErrorKind {
    /// Decompressing the file contents failed.
    #[display("could not decompress the file")]
    Compression,
    /// A cache lookup or update via the
    /// [cache repository](rawr_cache::Repository) failed.
    #[display("could not update the library cache")]
    Cache,
    /// A storage backend operation (read, write, rename, delete) failed.
    #[display("could not read or write the file in storage")]
    Storage,
    /// The [`PathGenerator`](crate::PathGenerator) could not render a path.
    #[display("could not make the file's library path from the template")]
    Template,
    /// Metadata extraction via [`rawr_extract`] failed (not a valid AO3 HTML file).
    #[display("could not read the work's metadata")]
    Extract,
    /// Importing the file required organizing others out of the way.
    #[display("could not move other files out of the way")]
    Organize,
    #[display("could not copy the file into the library")]
    Io,
}
