//! Render Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

use std::io::Error as IoError;

/// Result type alias for render operations.
pub type Result<T> = std::result::Result<T, Error>;

/// Actionable error categories.
///
/// These describe what the caller should *do*, not what went wrong internally.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[cfg(feature = "pdf")]
    #[error("chrome/chromium not detected on your system")]
    ChromeNotFound,
    /// The Chrome process exceeded the allowed execution time.
    #[cfg(feature = "pdf")]
    #[error("Chrome did not finish in the allowed time")]
    ChromeTimeout,
    /// Chrome exited with a non-zero exit code.
    #[cfg(feature = "pdf")]
    #[error("Chrome exited with code: {0}")]
    ChromeFailed(i32),
    /// Asset was not loadable (either file or builtin).
    #[error("asset not found: {0}")]
    AssetNotFound(String),
    /// An underlying I/O operation failed (file read, temp file creation, etc.).
    #[error("could not read or write a file")]
    Io(#[source] IoError),
    /// The HTML input does not exist, or the PDF output path is not an
    /// absolute file path.
    #[cfg(feature = "pdf")]
    #[error("the HTML input is missing or the PDF output path is invalid")]
    InvalidPaths,
    /// EPUB archive generation failed.
    #[cfg(feature = "epub")]
    #[error("failed to generate EPUB")]
    EpubGeneration(#[source] zip::result::ZipError),
    /// No chapter content found in the HTML document.
    #[cfg(feature = "epub")]
    #[error("no chapter content found in HTML document")]
    NoChapterContent,
}
