//! Extraction Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

/// Result type alias for extraction operations.
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error, Clone, PartialEq, Eq)]
pub enum Error {
    /// The HTML is not a valid AO3 download.
    #[error("invalid AO3 download: missing required structure")]
    InvalidDocument(#[source] Box<Error>),
    /// A required field could not be found in the document.
    #[error("missing required field: {0}")]
    MissingField(&'static str),
    /// A field was found but could not be parsed.
    #[error("failed to parse field '{field}', found value: {value}")]
    ParseError {
        /// The field that failed to parse.
        field: &'static str,
        /// Details about the parsing failure.
        value: String,
    },
    /// The word count is empty and must be counted from the chapters, but
    /// the HTML does not contain them. Extract again from the full document.
    #[error("the word count is empty and the HTML does not contain the chapters")]
    ContentRequired,
}
