use crate::routes;
use crate::state::AppState;
use std::net::SocketAddr;

pub async fn serve(bind: SocketAddr, state: AppState) -> std::io::Result<()> {
    let listener = tokio::net::TcpListener::bind(bind).await?;
    tracing::info!(
        "listening on http://{} — no authentication; anyone who can reach this port can browse and upload",
        listener.local_addr()?
    );
    if state.dry_run {
        tracing::info!("dry-run: uploads are simulated, nothing will be written");
    }
    // The first index build starts now, so that the first visit does not wait for all of it.
    let warm = state.clone();
    tokio::spawn(async move {
        if let Err(error) = warm.index.current(&warm.cache, &warm.target, &warm.fandoms, false).await {
            tracing::warn!(error = %crate::error::one_line(&error), "first index build failed");
        }
    });
    let stats_db = state.stats_db.clone();
    axum::serve(listener, routes::build(state)).with_graceful_shutdown(shutdown_signal()).await?;
    stats_db.close().await;
    Ok(())
}

/// Ctrl-C or SIGTERM (systemd/container stop).
async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c().await.expect("install Ctrl-C handler");
    };
    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("install SIGTERM handler")
            .recv()
            .await;
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
    tracing::info!("shutting down");
}
