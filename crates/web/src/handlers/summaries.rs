//! `GET /api/v1/summaries?b=3,17,40` — the summary buckets a client lacks.
//!
//! The index carries each bucket's hash; a client asks for the buckets
//! whose hash it does not hold, or for all of them (no `b`) on a first
//! visit. There is no validator: a client never asks for what it has.

use crate::dto::SUMMARY_BUCKETS;
use crate::error::{ErrorKind, Result, WebError};
use crate::index::{CACHE_CONTROL_REVALIDATE, Encoding};
use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use exn::{ResultExt, bail};

#[derive(serde::Deserialize)]
pub struct SummariesQuery {
    /// Bucket numbers, comma-separated. Absent: every bucket.
    b: Option<String>,
}

/// The buckets of `?b=`, ascending and once each.
fn wanted(list: &str) -> Result<Vec<u32>> {
    let mut buckets = Vec::new();
    for part in list.split(',').filter(|part| !part.is_empty()) {
        match part.parse::<u32>() {
            Ok(bucket) if bucket < SUMMARY_BUCKETS => buckets.push(bucket),
            _ => bail!(ErrorKind::BadRequest("`b` must list bucket numbers below 256")),
        }
    }
    buckets.sort_unstable();
    buckets.dedup();
    Ok(buckets)
}

pub async fn summaries(
    State(state): State<AppState>,
    Query(query): Query<SummariesQuery>,
    headers: HeaderMap,
) -> std::result::Result<Response, WebError> {
    let wanted = query.b.as_deref().map(wanted).transpose()?;
    let cached = state.index.current(&state.cache, &state.target, &state.fandoms, false).await?;
    let encoding = Encoding::negotiate(&headers);
    let body = tokio::task::spawn_blocking(move || cached.summaries.body(wanted.as_deref(), encoding))
        .await
        .or_raise(|| ErrorKind::Index)?
        .or_raise(|| ErrorKind::Index)?;
    let mut response = (StatusCode::OK, body).into_response();
    let headers_mut = response.headers_mut();
    headers_mut.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json; charset=utf-8"));
    headers_mut.insert(header::CACHE_CONTROL, HeaderValue::from_static(CACHE_CONTROL_REVALIDATE));
    headers_mut.insert(header::VARY, HeaderValue::from_static("Accept-Encoding"));
    if let Some(value) = encoding.content_encoding() {
        headers_mut.insert(header::CONTENT_ENCODING, HeaderValue::from_static(value));
    }
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_buckets_asked_for() {
        assert_eq!(wanted("40,3,17,3").unwrap(), vec![3, 17, 40]);
        assert_eq!(wanted("").unwrap(), Vec::<u32>::new());
        assert!(wanted("256").is_err());
        assert!(wanted("a").is_err());
    }
}
