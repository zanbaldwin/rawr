//! Library Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

/// A failure that affects one file. Names the operation and the file once,
/// so the errors below it do not repeat the path. `target` names the storage
/// target that holds the file; it is not part of the message.
#[derive(Debug, thiserror::Error)]
#[error("could not {operation} {path}")]
pub struct FileError<E: std::error::Error + 'static> {
    pub operation: &'static str,
    pub target: String,
    pub path: String,
    #[source]
    pub source: E,
}

impl<E: std::error::Error + 'static> FileError<E> {
    pub(crate) fn new(operation: &'static str, target: &str, path: impl ToString, source: E) -> Self {
        Self {
            operation,
            target: target.to_string(),
            path: path.to_string(),
            source,
        }
    }
}

/// A path template could not be compiled or rendered.
#[derive(Debug, thiserror::Error)]
pub enum TemplateError {
    #[error("could not compile the path template")]
    Compile(#[source] Box<upon::Error>),
    #[error("could not render the path template")]
    Render(#[source] Box<upon::Error>),
    #[error("the path template rendered an invalid path")]
    InvalidPath(#[source] rawr_storage::error::Error),
}

/// The work's metadata could not be read from the start of the file.
#[derive(Debug, thiserror::Error)]
pub enum MetadataError {
    #[error("could not read the start of the file")]
    Read(#[from] std::io::Error),
    #[error("could not read the work's metadata")]
    Extract(#[from] rawr_extract::error::Error),
}
