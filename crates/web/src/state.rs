//! Shared server state, built once at boot via `rawr-app` wiring.

use crate::error::StartupError;
use crate::index::IndexCache;
use crate::versions::VersionsCache;
use rawr_app::BackendPurpose;
use rawr_cache::Repository;
use rawr_config::Config;
use rawr_config::models::{FandomConfig, StyleFormat};
use rawr_library::{Context as LibraryContext, PathGenerator};
use rawr_render::EpubRenderer;
use rawr_storage::{BackendHandle, ValidPath};
use std::ops::Deref;
use std::sync::Arc;

/// Cheap-to-clone handle on everything handlers need.
///
/// `Arc<Inner>` rather than field-wise clone because [`PathGenerator`]
/// isn't `Clone`.
#[derive(Clone)]
pub struct AppState(Arc<Inner>);

impl Deref for AppState {
    type Target = Inner;

    fn deref(&self) -> &Inner {
        &self.0
    }
}

pub struct Inner {
    pub cache: Repository,
    /// The import target: read source HTML, and the upload sink.
    pub library: BackendHandle,
    /// Import wiring for the upload handler.
    pub library_ctx: Arc<LibraryContext>,
    /// Built once; `Send + Sync`, shared across render tasks.
    pub epub: Arc<EpubRenderer>,
    /// Names EPUB downloads and exports via the user's export template.
    pub export_paths: PathGenerator,
    /// The export target: where "Export to Target" writes EPUBs.
    pub export: BackendHandle,
    /// The one target every query is scoped to (`library.targets.import`).
    pub target: String,
    pub fandoms: FandomConfig,
    pub dry_run: bool,
    pub index: Arc<IndexCache>,
    pub versions: VersionsCache,
    /// Single-entry render cache keyed `"{cid}-{renderer version}"` —
    /// Safari's range probe re-requests the same EPUB immediately.
    pub epub_cache: tokio::sync::RwLock<Option<(String, axum::body::Bytes)>>,
    /// Single-flight library scan bookkeeping.
    pub scan: crate::handlers::scan::ScanTracker,
    /// The reads target, which holds the read log.
    pub reads: BackendHandle,
    /// The read log's path within the reads target.
    pub reads_path: ValidPath,
    /// Serialises read log writes (load, change, save).
    pub reads_lock: tokio::sync::Mutex<()>,
    /// The stats database, which holds the addon's observations.
    pub stats_db: rawr_stats::Database,
    pub stats: rawr_stats::Repository,
}

impl AppState {
    pub async fn build(config: &Config, cache: Repository, dry_run: bool) -> Result<Self, StartupError> {
        let library = rawr_app::backend_by_purpose(config, BackendPurpose::Import, dry_run)
            .await?
            .ok_or(StartupError::NoTarget("import"))?;
        let library_ctx = rawr_app::library_context(config, config.library.compression, dry_run).await?;
        let styles = rawr_app::styles_for(config, StyleFormat::Epub)?;
        let export_paths = rawr_app::export_path_generator(config)?;
        let export = rawr_app::backend_by_purpose(config, BackendPurpose::Export, dry_run)
            .await?
            .ok_or(StartupError::NoTarget("export"))?;
        let reads = rawr_app::backend_by_purpose(config, BackendPurpose::Reads, dry_run)
            .await?
            .ok_or(StartupError::NoTarget("reads"))?;
        let reads_path = ValidPath::new(&config.library.reads).map_err(StartupError::ReadsPath)?;
        let stats_db = rawr_stats::Database::connect(config.library.stats_path()).await?;
        let stats = rawr_stats::Repository::new(stats_db.pool().clone(), dry_run);
        Ok(Self(Arc::new(Inner {
            cache,
            library,
            library_ctx: Arc::new(library_ctx),
            epub: Arc::new(EpubRenderer::new(styles)),
            export_paths,
            export,
            target: config.library.targets.import.clone(),
            fandoms: config.fandoms.clone(),
            dry_run,
            index: Arc::new(IndexCache::new()),
            versions: VersionsCache::default(),
            epub_cache: tokio::sync::RwLock::new(None),
            scan: crate::handlers::scan::ScanTracker::default(),
            reads,
            reads_path,
            reads_lock: tokio::sync::Mutex::new(()),
            stats_db,
            stats,
        })))
    }
}
