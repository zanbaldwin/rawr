//! Stats database error types.
//!
//! See `docs/ERRORS.md` for the conventions.

/// Result type alias for stats database operations.
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("could not query or update the stats database")]
    Database(#[from] sqlx::Error),
    #[error("could not migrate the stats database")]
    Migration(#[from] sqlx::migrate::MigrateError),
    #[error("invalid stats data in field {field}")]
    InvalidData {
        field: &'static str,
        #[source]
        source: Box<dyn std::error::Error + Send + Sync>,
    },
}

impl Error {
    pub(crate) fn invalid_data(
        field: &'static str,
        source: impl Into<Box<dyn std::error::Error + Send + Sync>>,
    ) -> Self {
        Self::InvalidData { field, source: source.into() }
    }
}
