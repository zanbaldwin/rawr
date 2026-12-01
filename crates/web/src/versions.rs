//! The in-memory cache behind `GET /api/v1/versions`.
//!
//! Same change detection as [`crate::index`]: the [`SnapshotToken`] plus a
//! generation counter decide whether to rebuild, and the ETag is a hash of
//! the serialised payload.

use crate::dto::VersionKeys;
use crate::error::{ErrorKind, Result};
use crate::index::Encoding;
use axum::body::Bytes;
use exn::ResultExt;
use rawr_cache::{Repository, SnapshotToken};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use tokio::sync::{Mutex, RwLock};

/// One built snapshot of the version list, in all three representations.
pub struct CachedVersions {
    pub snapshot: String,
    pub token: SnapshotToken,
    pub generation: u64,
    pub identity: Bytes,
    pub gzip: Bytes,
    pub brotli: Bytes,
}

impl CachedVersions {
    pub fn etag(&self, encoding: Encoding) -> String {
        format!("\"{}-{}\"", self.snapshot, encoding.etag_suffix())
    }

    pub fn body(&self, encoding: Encoding) -> Bytes {
        match encoding {
            Encoding::Identity => self.identity.clone(),
            Encoding::Gzip => self.gzip.clone(),
            Encoding::Brotli => self.brotli.clone(),
        }
    }
}

/// Shared, single-flight cache of the current version list.
#[derive(Default)]
pub struct VersionsCache {
    current: RwLock<Option<Arc<CachedVersions>>>,
    rebuild: Mutex<()>,
    generation: AtomicU64,
}

impl VersionsCache {
    /// Forces the next request to rebuild, for changes the server makes itself.
    pub fn bump_generation(&self) {
        self.generation.fetch_add(1, Ordering::Relaxed);
    }

    pub async fn current(&self, cache: &Repository, target: &str) -> Result<Arc<CachedVersions>> {
        let token = cache.snapshot_token(target).await.or_raise(|| ErrorKind::Cache)?;
        let generation = self.generation.load(Ordering::Relaxed);
        if let Some(cached) = self.fresh(token, generation).await {
            return Ok(cached);
        }
        let _guard = self.rebuild.lock().await;
        let generation = self.generation.load(Ordering::Relaxed);
        if let Some(cached) = self.fresh(token, generation).await {
            return Ok(cached);
        }
        let built = Arc::new(build(cache, target, token, generation).await?);
        *self.current.write().await = Some(Arc::clone(&built));
        Ok(built)
    }

    async fn fresh(&self, token: SnapshotToken, generation: u64) -> Option<Arc<CachedVersions>> {
        let current = self.current.read().await;
        current.as_ref().filter(|c| c.token == token && c.generation == generation).map(Arc::clone)
    }
}

async fn build(cache: &Repository, target: &str, token: SnapshotToken, generation: u64) -> Result<CachedVersions> {
    let keys = cache.list_version_keys_for_target(target).await.or_raise(|| ErrorKind::Cache)?;
    tokio::task::spawn_blocking(move || -> Result<CachedVersions> {
        let mut dto = VersionKeys::build(&keys)?;
        let unsalted = serde_json::to_vec(&dto).or_raise(|| ErrorKind::Index)?;
        let snapshot = blake3::hash(&unsalted).to_hex()[..16].to_string();
        dto.snapshot = snapshot.clone();
        let identity = serde_json::to_vec(&dto).or_raise(|| ErrorKind::Index)?;
        let gzip = Encoding::Gzip.compress(&identity).or_raise(|| ErrorKind::Index)?;
        let brotli = Encoding::Brotli.compress(&identity).or_raise(|| ErrorKind::Index)?;
        Ok(CachedVersions {
            snapshot,
            token,
            generation,
            identity: identity.into(),
            gzip: gzip.into(),
            brotli: brotli.into(),
        })
    })
    .await
    .or_raise(|| ErrorKind::Index)?
}
