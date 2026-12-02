//! Stats database error types.

use derive_more::{Display, Error};

/// A stats database error with automatic location tracking.
pub type Error = exn::Exn<ErrorKind>;
/// Result type alias for stats database operations.
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Display, Error)]
pub enum ErrorKind {
    #[display("database error")]
    Database,
    #[display("database migration error")]
    Migration,
    #[display("invalid stats data in field {_0}")]
    InvalidData(#[error(not(source))] &'static str),
}
