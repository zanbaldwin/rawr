//! Read Log Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

/// Result type alias for read log operations.
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// The read log could not be read from or written to storage.
    #[error("read log `{path}` could not be accessed in storage")]
    Storage {
        path: String,
        // TODO: Hold `rawr_storage::error::Error` once that crate no longer uses `exn`.
        #[source]
        source: Box<dyn std::error::Error + Send + Sync>,
    },
    /// A row in the read log is not valid CSV; fix the file by hand.
    #[error("read log line {line} is not valid CSV")]
    Csv {
        line: u64,
        #[source]
        source: csv::Error,
    },
    /// A row in the read log is malformed; fix the file by hand.
    #[error("read log line {line}: {reason}")]
    Parse { line: u64, reason: String },
}
