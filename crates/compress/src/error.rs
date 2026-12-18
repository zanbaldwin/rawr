//! Compression Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

use std::io::Error as IoError;

/// Result type alias for compression operations.
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// The encoder for the requested compression format could not be created.
    #[error("could not create the encoder")]
    Encoder(#[source] IoError),
    /// The decoder for the requested compression format could not be created.
    #[error("could not create the decoder")]
    Decoder(#[source] IoError),
    /// Data is corrupt or malformed. Don't retry with the same input. Used for reading/decoding.
    #[error("invalid or corrupted data")]
    InvalidData(#[source] IoError),
    /// The requested format is not supported.
    #[error("unsupported format: {0}")]
    UnsupportedFormat(String),
    /// The requested format is supported but not enabled.
    #[error("disabled format: {0}")]
    DisabledFormat(String),
    /// An I/O operation failed. Used for writing/encoding.
    #[error("could not read or write the data")]
    Io(#[source] IoError),
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_display() {
        assert_eq!(Error::InvalidData(IoError::other("x")).to_string(), "invalid or corrupted data");
        assert_eq!(Error::UnsupportedFormat("lz4".to_string()).to_string(), "unsupported format: lz4");
        assert_eq!(Error::Io(IoError::other("x")).to_string(), "could not read or write the data");
    }
}
