//! Web Server Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

use crate::dto::{ApiError, MAX_OBSERVATIONS_PER_REQUEST};
use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use std::error::Error as StdError;

/// An erased cause, for the failures that map to one status whatever the cause.
pub type BoxError = Box<dyn StdError + Send + Sync>;
/// Result type alias for web server operations.
pub type Result<T> = std::result::Result<T, Error>;

/// Actionable error categories.
///
/// These describe what the caller should *do*, not what went wrong internally.
/// Each maps to an HTTP status in [`Error::status`].
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// The requested work/version is not in the library.
    #[error("that work is not in your library")]
    NotFound,
    /// The version is known, but none of its files can be read.
    #[error(
        "none of this version's files can be read: they are missing from storage or use a compression format this build does not include"
    )]
    Unreadable,
    /// The request could not be understood.
    #[error("the request could not be understood: {0}")]
    BadRequest(&'static str),
    /// An uploaded file could not be read.
    #[error("the upload could not be read")]
    Upload(#[source] axum::extract::multipart::MultipartError),
    /// The library index could not be built.
    #[error("the library index could not be built")]
    Index(#[source] Option<BoxError>),
    /// The library cache could not be queried.
    #[error("the library cache could not be queried")]
    Cache(#[from] rawr_cache::error::Error),
    /// The work's file could not be read from storage.
    #[error("the work's file could not be read from storage")]
    Storage(#[from] rawr_storage::error::Error),
    /// The work's file was read, but could not be decompressed.
    #[error("the work's file could not be decompressed")]
    Decompress(#[from] rawr_compress::error::Error),
    /// The work could not be converted for download.
    #[error("the work could not be converted for download")]
    Render(#[source] BoxError),
    /// The read log could not be loaded or saved; check the file by hand.
    #[error("the read log could not be loaded or saved")]
    Reads(#[source] BoxError),
    /// The read to undo is not in the read log.
    #[error("that read is not in the read log")]
    ReadNotFound,
    /// The EPUB could not be written to the export target.
    #[error("the EPUB could not be written to the export target")]
    Export(#[source] BoxError),
    /// The request holds more observations than one request may.
    #[error("one request can hold at most {MAX_OBSERVATIONS_PER_REQUEST} observations; send smaller batches")]
    TooManyObservations,
    /// The stats database could not be written.
    #[error("the stats database could not be written")]
    Stats(#[source] BoxError),
}

impl Error {
    pub(crate) fn index(source: impl Into<BoxError>) -> Self {
        Self::Index(Some(source.into()))
    }

    pub(crate) fn render(source: impl Into<BoxError>) -> Self {
        Self::Render(source.into())
    }

    pub(crate) fn reads(source: impl Into<BoxError>) -> Self {
        Self::Reads(source.into())
    }

    pub(crate) fn export(source: impl Into<BoxError>) -> Self {
        Self::Export(source.into())
    }

    pub(crate) fn stats(source: impl Into<BoxError>) -> Self {
        Self::Stats(source.into())
    }

    /// HTTP status this error maps to.
    pub fn status(&self) -> StatusCode {
        use rawr_storage::error::Error as StorageError;
        match self {
            Self::NotFound | Self::Unreadable | Self::ReadNotFound => StatusCode::NOT_FOUND,
            Self::BadRequest(_) => StatusCode::BAD_REQUEST,
            Self::TooManyObservations => StatusCode::PAYLOAD_TOO_LARGE,
            Self::Upload(_) => StatusCode::UNPROCESSABLE_ENTITY,
            Self::Storage(StorageError::NotFound(_)) => StatusCode::NOT_FOUND,
            Self::Storage(StorageError::Network(_) | StorageError::BackendError(_)) | Self::Export(_) => {
                StatusCode::SERVICE_UNAVAILABLE
            },
            Self::Storage(_)
            | Self::Decompress(_)
            | Self::Index(_)
            | Self::Cache(_)
            | Self::Render(_)
            | Self::Reads(_)
            | Self::Stats(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    /// Stable machine slug for the JSON body. Exhaustive on purpose.
    pub fn slug(&self) -> &'static str {
        match self {
            Self::NotFound => "not_found",
            Self::Unreadable => "unreadable",
            Self::BadRequest(_) => "bad_request",
            Self::Upload(_) => "upload",
            Self::Index(_) => "index",
            Self::Cache(_) => "cache",
            Self::Storage(_) => "storage",
            Self::Decompress(_) => "decompress",
            Self::Render(_) => "render",
            Self::Reads(_) => "reads",
            Self::ReadNotFound => "read_not_found",
            Self::Export(_) => "export",
            Self::TooManyObservations => "too_many_observations",
            Self::Stats(_) => "stats",
        }
    }
}

/// A failure while the server starts, before it accepts a request.
#[derive(Debug, thiserror::Error)]
pub enum StartupError {
    #[error("could not set up the library from the config")]
    App(#[from] rawr_app::error::Error),
    #[error("no {0} target is configured")]
    NoTarget(&'static str),
    #[error("`library.reads` is not a valid path")]
    ReadsPath(#[source] rawr_storage::error::Error),
    #[error("could not open the stats database")]
    Stats(#[from] rawr_stats::error::Error),
}

/// Each error in the chain, outermost first.
pub fn chain<'a>(error: &'a (dyn StdError + 'static)) -> impl Iterator<Item = &'a (dyn StdError + 'static)> {
    std::iter::successors(Some(error), |e| (*e).source())
}

/// The chain on one line, for logs and per-file outcomes.
pub fn one_line(error: &(dyn StdError + 'static)) -> String {
    chain(error).map(ToString::to_string).collect::<Vec<_>>().join(": ")
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let status = self.status();
        if status.is_server_error() {
            tracing::error!(status = %status, error = %one_line(&self), "request failed");
        } else {
            tracing::warn!(status = %status, error = %one_line(&self), "request rejected");
        }
        let body = ApiError {
            kind: self.slug().to_string(),
            status: status.as_u16(),
            message: self.to_string(),
            chain: chain(&self).skip(1).map(ToString::to_string).collect(),
        };
        (status, Json(body)).into_response()
    }
}

/// `map_response` guard for the `/api/v1` router: rewrites any non-JSON
/// error response (axum's own 404/405s, `DefaultBodyLimit` 413s) into an
/// [`ApiError`] body, so the SPA's blanket `res.json()` never throws.
pub async fn json_error_guard(response: Response) -> Response {
    let status = response.status();
    if !(status.is_client_error() || status.is_server_error()) {
        return response;
    }
    let is_json = response
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .is_some_and(|v| v.as_bytes().starts_with(b"application/json"));
    if is_json {
        return response;
    }
    let (kind, message) = match status {
        StatusCode::NOT_FOUND => ("not_found", "no such API endpoint"),
        StatusCode::METHOD_NOT_ALLOWED => ("bad_request", "wrong method for this endpoint"),
        StatusCode::PAYLOAD_TOO_LARGE => ("too_large", "the upload is too large"),
        StatusCode::UNSUPPORTED_MEDIA_TYPE => ("unsupported", "this endpoint does not accept that content type"),
        _ => ("error", "the request failed"),
    };
    let body = ApiError {
        kind: kind.to_string(),
        status: status.as_u16(),
        message: message.to_string(),
        chain: Vec::new(),
    };
    (status, Json(body)).into_response()
}
