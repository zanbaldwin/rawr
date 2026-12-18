//! Error types for the [`organize`](super) module.
//!
//! Uses [`exn`] for automatic location tracking and error tree construction.
//! See `ERRORS.md` for design rationale.
//!
//! TODO: Definitely going to refactor this later once I've written a few
//!       more crates. Designing errors in Rust is **hard** and I don't want
//!       to resort to anyhow+thiserror just because I don't want to deal with it.

use derive_more::{Display, Error};

/// An organize error with automatic location tracking via [`exn::Exn`].
pub type Error = exn::Exn<ErrorKind>;
/// Result type alias for organize operations.
pub type Result<T> = std::result::Result<T, Error>;

/// Classifies the origin of an organize failure.
///
/// Each variant identifies the subsystem that failed, allowing callers to
/// inspect the error tree without matching on opaque strings.
///
/// ### Operational Errors
/// - [`ErrorKind::Template`]
/// - [`ErrorKind::WrongTarget`]
/// - [`ErrorKind::Conflict`]
///
/// ### Dependency Errors
/// - [`ErrorKind::Cache`]
/// - [`ErrorKind::Storage`]
/// - [`ErrorKind::Scan`] - dependency error, but happened during an
///   implicit scan of an unknown file.
#[derive(Debug, Display, Error)]
pub enum ErrorKind {
    /// The file belongs to a different storage target than the backend.
    #[display("the file belongs to a different storage target")]
    WrongTarget,
    /// A cache lookup or update via [`rawr_cache::Repository`] failed.
    #[display("could not update the library cache")]
    Cache,
    /// A storage backend operation (read, write, rename, delete) failed.
    #[display("could not read, move or delete the file in storage")]
    Storage,
    /// The [`PathGenerator`](crate::PathGenerator) could not render a path.
    #[display("could not make the file's library path from the template")]
    Template,
    /// A scan was required to resolve a conflict but failed.
    #[display("could not scan the file to resolve a conflict")]
    Scan,
    /// Recursive conflict resolution exceeded the depth limit or encountered
    /// an irreconcilable collision.
    #[display("could not resolve the conflict at the target path")]
    Conflict,
    #[display("could not recompress the file")]
    Io,
}
