//! Embedded SPA asset serving. Compiled only when the frontend was built
//! (`ui_built` cfg from `build.rs`).
//!
//! One fallback handler covers everything that is not `/api`: hashed
//! assets get `immutable` (gated by `vite_chunks::Manifest::contains`, so
//! an unhashed file can never be cached forever), `public/` files get a
//! day, and everything else — `/`, deep links — falls back to the shell
//! with `no-cache`, **200, never a redirect**. Text files are compressed
//! once per encoding, on their first request, and kept for the process's
//! life: the embed never changes under it.

use crate::index::Encoding;
use axum::body::Bytes;
use axum::http::{HeaderMap, HeaderValue, Uri, header};
use axum::response::{IntoResponse, Response};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use vite_chunks::Manifest;

static MANIFEST: LazyLock<Manifest> = LazyLock::new(|| {
    include_str!(concat!(env!("OUT_DIR"), "/vite-manifest.json"))
        .parse()
        .expect("asset manifest validated by build.rs")
});

#[derive(rust_embed::RustEmbed)]
#[folder = "../../app/ui/dist/"]
#[exclude = ".vite/*"]
#[exclude = ".gitkeep"]
struct Assets;

/// Smaller files are not worth a `Vary` and a compressed copy.
const COMPRESS_FROM: usize = 1024;

static COMPRESSED: LazyLock<Mutex<HashMap<(String, Encoding), Bytes>>> = LazyLock::new(Mutex::default);

/// The body of `path` in the encoding the request accepts, compressed on first use.
fn encoded(path: &str, data: &[u8], headers: &HeaderMap) -> (Encoding, Bytes) {
    let encoding = Encoding::negotiate(headers);
    if encoding == Encoding::Identity {
        return (encoding, Bytes::copy_from_slice(data));
    }
    let key = (path.to_string(), encoding);
    if let Some(body) = COMPRESSED.lock().expect("asset cache lock").get(&key) {
        return (encoding, body.clone());
    }
    match encoding.compress(data) {
        Ok(body) => {
            let body = Bytes::from(body);
            COMPRESSED.lock().expect("asset cache lock").insert(key, body.clone());
            (encoding, body)
        },
        Err(_) => (Encoding::Identity, Bytes::copy_from_slice(data)),
    }
}

pub async fn serve(uri: Uri, headers: HeaderMap) -> Response {
    let path = uri.path().trim_start_matches('/');
    let Some(file) = Assets::get(path) else {
        // Standard SPA fallback rule: extensionless paths are app routes
        // and get the shell; a dotted final segment is a missing *file*
        // and must 404 (iOS treats an HTML body where it expected a PNG
        // as a broken icon, not a graceful fallback).
        let looks_like_file = path.rsplit('/').next().is_some_and(|segment| segment.contains('.'));
        if looks_like_file {
            return axum::http::StatusCode::NOT_FOUND.into_response();
        }
        return shell();
    };
    let cache_control = if MANIFEST.contains(path) {
        "public, max-age=31536000, immutable"
    } else if path == "sw.js" {
        // The service worker script drives its own update cycle; a cached
        // copy would pin users to old bundles for a day.
        "no-cache"
    } else {
        // Icons, manifest.webmanifest — replaceable, but not hot.
        "public, max-age=86400"
    };
    let content_type = content_type(path);
    let base = [
        (header::CONTENT_TYPE, content_type),
        (header::CACHE_CONTROL, cache_control),
    ];
    if !is_text(content_type) || file.data.len() < COMPRESS_FROM {
        return (base, file.data).into_response();
    }
    let (encoding, body) = encoded(path, &file.data, &headers);
    let mut response = (base, body).into_response();
    let response_headers = response.headers_mut();
    response_headers.insert(header::VARY, HeaderValue::from_static("Accept-Encoding"));
    if let Some(value) = encoding.content_encoding() {
        response_headers.insert(header::CONTENT_ENCODING, HeaderValue::from_static(value));
    }
    response
}

fn is_text(content_type: &str) -> bool {
    content_type.starts_with("text/")
        || content_type.starts_with("application/manifest")
        || content_type == "image/svg+xml"
}

/// The SPA shell: served for `/` and every deep link.
fn shell() -> Response {
    match Assets::get("index.html") {
        Some(file) => (
            [
                (header::CONTENT_TYPE, "text/html; charset=utf-8"),
                (header::CACHE_CONTROL, "no-cache"),
            ],
            file.data,
        )
            .into_response(),
        // ui_built guarantees the manifest existed at compile time, but a
        // debug build reads dist/ from disk at runtime — stay graceful.
        None => (
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "Frontend build missing its index.html — re-run `make assets`.",
        )
            .into_response(),
    }
}

/// Deliberately a hand-rolled match, not a mime dependency: the embed
/// only ever contains what Vite emits.
fn content_type(path: &str) -> &'static str {
    match path.rsplit_once('.').map(|(_, ext)| ext) {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("webmanifest") => "application/manifest+json",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[tokio::test]
    async fn compresses_a_script_once_for_a_client_that_accepts_brotli() {
        let path = Assets::iter().find(|path| path.ends_with(".js")).expect("a built script");
        let original = Assets::get(&path).unwrap().data;
        let mut headers = HeaderMap::new();
        headers.insert(header::ACCEPT_ENCODING, HeaderValue::from_static("gzip, br"));
        let uri: Uri = format!("/{path}").parse().unwrap();
        let response = serve(uri.clone(), headers.clone()).await;
        assert_eq!(response.headers()[header::CONTENT_ENCODING], "br");
        assert_eq!(response.headers()[header::VARY], "Accept-Encoding");
        let body = axum::body::to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let mut decoded = Vec::new();
        brotli::Decompressor::new(&body[..], 4096).read_to_end(&mut decoded).unwrap();
        assert_eq!(decoded, original.as_ref());

        let plain = serve(uri, HeaderMap::new()).await;
        assert!(plain.headers().get(header::CONTENT_ENCODING).is_none());
    }
}
