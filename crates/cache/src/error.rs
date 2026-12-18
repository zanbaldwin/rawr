//! Cache Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

/// Result type alias for cache operations.
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("could not query or update the library cache")]
    Database(#[from] sqlx::Error),
    #[error("could not migrate the library cache")]
    Migration(#[from] sqlx::migrate::MigrateError),
    /// Serialization/deserialization error.
    #[error("invalid cache data in field {field}")]
    InvalidData {
        field: &'static str,
        #[source]
        source: Box<dyn std::error::Error + Send + Sync>,
    },
    /// When the cache is asked to handle file/version pair that
    /// don't relate to each other
    #[error("the file and the version have different content hashes")]
    Constraint,
}

impl Error {
    pub(crate) fn invalid_data(
        field: &'static str,
        source: impl Into<Box<dyn std::error::Error + Send + Sync>>,
    ) -> Self {
        Self::InvalidData { field, source: source.into() }
    }
}
