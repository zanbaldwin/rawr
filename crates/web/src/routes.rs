//! Router assembly.

use crate::error::json_error_guard;
use crate::handlers;
use crate::state::AppState;
use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::routing::{get, post};

pub fn build(state: AppState) -> Router {
    // Every `/api/v1` response is JSON, always — including axum's own
    // 404/405 rejections, which the guard rewrites.
    let api = Router::new()
        .route("/health", get(handlers::health))
        .route("/meta", get(handlers::meta))
        .route("/index", get(handlers::index::index))
        .route("/works/{work_id}", get(handlers::works::detail))
        .route("/works/{work_id}/download.epub", get(handlers::download::best_epub))
        .route("/works/{work_id}/export", post(handlers::download::export_best))
        .route("/versions", get(handlers::versions::versions))
        .route("/versions/{cid}/download.epub", get(handlers::download::version_epub))
        .route("/versions/{cid}/export", post(handlers::download::export_epub))
        // axum's default body limit is 2 MiB — far too small for fic HTML.
        .route("/uploads", post(handlers::upload::upload).route_layer(DefaultBodyLimit::max(64 * 1024 * 1024)))
        .route("/stats", get(handlers::stats::stats))
        .route("/summaries", get(handlers::summaries::summaries))
        .route("/observations", post(handlers::observations::record))
        .route("/reads", get(handlers::reads::list).post(handlers::reads::record).delete(handlers::reads::undo))
        .route("/scan", get(handlers::scan::status).post(handlers::scan::trigger))
        // Explicit fallback: without it, unmatched paths inside the nest
        // fall through to the OUTER router's fallback and skip the JSON
        // guard below.
        .fallback(|| async { axum::http::StatusCode::NOT_FOUND })
        .layer(axum::middleware::map_response(json_error_guard));
    let router = Router::new().nest("/api/v1", api);
    // One fallback covers `/`, `/assets/*`, icons, and SPA deep links.
    #[cfg(ui_built)]
    let router = router.fallback(crate::assets::serve);
    #[cfg(not(ui_built))]
    let router = router.fallback(|| async {
        "rawr-web: API only — frontend not built. Run `make assets`, or `npm run dev` on :5173."
    });
    router.with_state(state)
}
