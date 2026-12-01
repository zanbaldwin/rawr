//! `GET /api/v1/versions` — every archived version as parallel columns.

use crate::error::WebError;
use crate::index::{CACHE_CONTROL_REVALIDATE, Encoding};
use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};

pub async fn versions(State(state): State<AppState>, headers: HeaderMap) -> std::result::Result<Response, WebError> {
    let cached = state.versions.current(&state.cache, &state.target).await?;
    let encoding = Encoding::negotiate(&headers);
    let etag = cached.etag(encoding);
    let base = [
        (header::ETAG, etag.clone()),
        (header::CACHE_CONTROL, CACHE_CONTROL_REVALIDATE.to_string()),
        (header::VARY, "Accept-Encoding".to_string()),
    ];
    let matches = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(',').any(|candidate| candidate.trim() == etag));
    if matches {
        return Ok((StatusCode::NOT_MODIFIED, base).into_response());
    }

    let mut response = (StatusCode::OK, base, cached.body(encoding)).into_response();
    let headers_mut = response.headers_mut();
    headers_mut.insert(header::CONTENT_TYPE, "application/json; charset=utf-8".parse().expect("static header"));
    if let Some(value) = encoding.content_encoding() {
        headers_mut.insert(header::CONTENT_ENCODING, value.parse().expect("static header"));
    }
    Ok(response)
}
