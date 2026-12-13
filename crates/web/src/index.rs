//! The in-memory index cache behind `GET /api/v1/index`.
//!
//! Two-tier change detection: tier 1 is [`SnapshotToken`] (five cheap SQL
//! aggregates) plus a generation counter bumped by the upload handler —
//! it only decides whether to *rebuild*. Tier 2 is the ETag,
//! `blake3(identity_body)[..16]`, computed from the serialised payload
//! itself (less `snapshot` and `generated_at`) — so the validator can never
//! be stale relative to the body, and a tier-1 false positive costs one
//! rebuild that keeps the previous snapshot, bodies and all, and still 304s.
//!
//! A request never waits for a rebuild while a snapshot exists: it gets the
//! last snapshot, and a rebuild starts in the background, at most once per
//! [`REBUILD_INTERVAL`]. Only the first build after start-up and a manual
//! refresh are waited for.
//!
//! The payload is pre-compressed once per snapshot (gzip -6, brotli q5 —
//! moderate levels on purpose; q11 over ~6 MB is seconds of latency), and
//! the strong ETag carries an encoding suffix because validators are
//! per-representation.

use crate::dto::{LibraryIndex, SUMMARIES_FORMAT, StorageStatsDto, summary_buckets};
use crate::error::{ErrorKind, Result};
use axum::body::Bytes;
use axum::http::HeaderMap;
use axum::http::header;
use exn::ResultExt;
use rawr_cache::{Repository, SnapshotToken};
use rawr_config::models::FandomConfig;
use std::collections::HashMap;
use std::io::Write;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;
use time::UtcDateTime;
use tokio::sync::{Mutex, RwLock};
use tokio::time::Instant;

/// The `Cache-Control` value for the index and other revalidate-always
/// API responses.
pub const CACHE_CONTROL_REVALIDATE: &str = "private, no-cache";

/// The response encoding chosen for a request.
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub enum Encoding {
    Identity,
    Gzip,
    Brotli,
}

impl Encoding {
    /// Hand-rolled `Accept-Encoding` negotiation: token presence only,
    /// preferring brotli, then gzip. LAN clients (Safari, curl) don't
    /// send q-values worth honouring.
    pub fn negotiate(headers: &HeaderMap) -> Self {
        let accept =
            headers.get(header::ACCEPT_ENCODING).and_then(|v| v.to_str().ok()).unwrap_or_default().to_ascii_lowercase();
        let offered = |token: &str| accept.split(',').any(|part| part.split(';').next().unwrap_or("").trim() == token);
        if offered("br") {
            Self::Brotli
        } else if offered("gzip") {
            Self::Gzip
        } else {
            Self::Identity
        }
    }

    /// Value for the `Content-Encoding` header; `None` for identity.
    pub fn content_encoding(self) -> Option<&'static str> {
        match self {
            Self::Identity => None,
            Self::Gzip => Some("gzip"),
            Self::Brotli => Some("br"),
        }
    }

    /// Strong validators are per-representation, so the ETag carries the
    /// encoding.
    pub(crate) fn etag_suffix(self) -> &'static str {
        match self {
            Self::Identity => "id",
            Self::Gzip => "gz",
            Self::Brotli => "br",
        }
    }

    /// Encode `body` for this representation, at the same levels as the index.
    pub(crate) fn compress(self, body: &[u8]) -> std::io::Result<Vec<u8>> {
        match self {
            Self::Identity => Ok(body.to_vec()),
            Self::Gzip => {
                let mut gzip = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::new(6));
                gzip.write_all(body)?;
                gzip.finish()
            },
            Self::Brotli => {
                let mut out = Vec::new();
                {
                    let mut writer = brotli::CompressorWriter::new(&mut out, 4096, 5, 22);
                    writer.write_all(body)?;
                }
                Ok(out)
            },
        }
    }
}

/// The summary buckets of one snapshot.
pub struct CachedSummaries {
    /// By bucket: its JSON.
    buckets: Vec<Bytes>,
    /// The response with every bucket, by encoding: what a first visit asks for, compressed on first request.
    everything: std::sync::Mutex<HashMap<Encoding, Bytes>>,
}

impl CachedSummaries {
    /// The `/summaries` body with the buckets `wanted` (ascending, each in range), or every bucket.
    pub fn body(&self, wanted: Option<&[u32]>, encoding: Encoding) -> std::io::Result<Bytes> {
        let Some(wanted) = wanted else {
            if let Some(body) = self.everything.lock().expect("summaries lock").get(&encoding) {
                return Ok(body.clone());
            }
            let body = Bytes::from(encoding.compress(&self.payload(self.buckets.iter()))?);
            self.everything.lock().expect("summaries lock").insert(encoding, body.clone());
            return Ok(body);
        };
        let buckets = wanted.iter().map(|&bucket| &self.buckets[bucket as usize]);
        Ok(Bytes::from(encoding.compress(&self.payload(buckets))?))
    }

    /// A [`crate::dto::SummariesPayload`], from buckets already serialised.
    fn payload<'a>(&self, buckets: impl Iterator<Item = &'a Bytes>) -> Vec<u8> {
        let mut out = format!(r#"{{"format":{SUMMARIES_FORMAT},"buckets":["#).into_bytes();
        for (at, bucket) in buckets.enumerate() {
            if at > 0 {
                out.push(b',');
            }
            out.extend_from_slice(bucket);
        }
        out.extend_from_slice(b"]}");
        out
    }
}

/// One built snapshot of the index, in all three representations.
#[derive(Clone)]
pub struct CachedIndex {
    /// `blake3(identity_body)[..16]` hex; also the payload's `snapshot`.
    pub snapshot: String,
    pub token: SnapshotToken,
    pub generation: u64,
    pub identity: Bytes,
    pub gzip: Bytes,
    pub brotli: Bytes,
    pub summaries: Arc<CachedSummaries>,
}

impl CachedIndex {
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

/// The shortest time from the end of one background rebuild to the start of the next. Changes that arrive sooner wait
/// for it, so that a library that changes every minute does not keep the server rebuilding.
pub const REBUILD_INTERVAL: Duration = Duration::from_secs(5 * 60);

/// Shared, single-flight cache of the current index snapshot.
pub struct IndexCache {
    current: RwLock<Option<Arc<CachedIndex>>>,
    building: Mutex<()>,
    generation: AtomicU64,
    /// A background rebuild is waiting for its time or running.
    scheduled: AtomicBool,
    /// When the last build ended.
    built_at: std::sync::Mutex<Option<Instant>>,
    interval: Duration,
}

impl Default for IndexCache {
    fn default() -> Self {
        Self::new()
    }
}

impl IndexCache {
    pub fn new() -> Self {
        Self::with_interval(REBUILD_INTERVAL)
    }

    /// A cache whose background rebuilds are at least `interval` apart.
    pub fn with_interval(interval: Duration) -> Self {
        Self {
            current: RwLock::new(None),
            building: Mutex::new(()),
            generation: AtomicU64::new(0),
            scheduled: AtomicBool::new(false),
            built_at: std::sync::Mutex::new(None),
            interval,
        }
    }

    /// Server-initiated change (an upload) never relies on tier-1
    /// aggregates: bumping the generation forces the next request to
    /// rebuild.
    pub fn bump_generation(&self) {
        self.generation.fetch_add(1, Ordering::Relaxed);
    }

    /// The freshest snapshot the cache knows about, if any — without
    /// checking whether it is stale. Used by `/meta`.
    pub async fn peek(&self) -> Option<Arc<CachedIndex>> {
        self.current.read().await.clone()
    }

    /// Return the current snapshot. When the change token (or generation) moved, return the last snapshot and
    /// rebuild in the background; with no snapshot yet, build and wait. `force` builds and waits whatever the token
    /// says: the manual refresh path (`?refresh=1`).
    pub async fn current(
        self: &Arc<Self>,
        cache: &Repository,
        target: &str,
        fandoms: &FandomConfig,
        force: bool,
    ) -> Result<Arc<CachedIndex>> {
        if !force {
            let token = cache.snapshot_token(target).await.or_raise(|| ErrorKind::Cache)?;
            let generation = self.generation.load(Ordering::Relaxed);
            if let Some(cached) = self.fresh(token, generation).await {
                return Ok(cached);
            }
            if let Some(stale) = self.peek().await {
                self.schedule(cache.clone(), target.to_string(), fandoms.clone());
                return Ok(stale);
            }
        }
        self.rebuild(cache, target, fandoms, force).await
    }

    /// One background rebuild, when the interval since the last build has passed. Further calls before it starts
    /// change nothing: it reads the library as it is when it starts.
    fn schedule(self: &Arc<Self>, cache: Repository, target: String, fandoms: FandomConfig) {
        if self.scheduled.swap(true, Ordering::AcqRel) {
            return;
        }
        let due = self.built_at.lock().expect("index build time").map(|at| at + self.interval);
        let this = Arc::clone(self);
        tokio::spawn(async move {
            if let Some(due) = due {
                tokio::time::sleep_until(due).await;
            }
            if let Err(error) = this.rebuild(&cache, &target, &fandoms, false).await {
                tracing::warn!(error = ?error, "background index rebuild failed");
            }
            this.scheduled.store(false, Ordering::Release);
        });
    }

    /// Build unless the snapshot is fresh by now (or `force`), and wait for it. Single-flight: concurrent callers
    /// queue here; whoever wins rebuilds, the rest re-check and reuse.
    async fn rebuild(
        &self,
        cache: &Repository,
        target: &str,
        fandoms: &FandomConfig,
        force: bool,
    ) -> Result<Arc<CachedIndex>> {
        let _guard = self.building.lock().await;
        let token = cache.snapshot_token(target).await.or_raise(|| ErrorKind::Cache)?;
        let generation = self.generation.load(Ordering::Relaxed);
        if !force && let Some(cached) = self.fresh(token, generation).await {
            return Ok(cached);
        }
        let previous = self.current.read().await.clone();
        let built = build(cache, target, fandoms, token, generation, previous).await;
        *self.built_at.lock().expect("index build time") = Some(Instant::now());
        let built = Arc::new(built?);
        *self.current.write().await = Some(Arc::clone(&built));
        Ok(built)
    }

    async fn fresh(&self, token: SnapshotToken, generation: u64) -> Option<Arc<CachedIndex>> {
        let current = self.current.read().await;
        current.as_ref().filter(|c| c.token == token && c.generation == generation).map(Arc::clone)
    }
}

async fn build(
    cache: &Repository,
    target: &str,
    fandoms: &FandomConfig,
    token: SnapshotToken,
    generation: u64,
    previous: Option<Arc<CachedIndex>>,
) -> Result<CachedIndex> {
    let started = std::time::Instant::now();
    let works = cache.list_works_for_target(target).await.or_raise(|| ErrorKind::Cache)?;
    let (content_size, file_size) = cache.storage_sizes(target).await.or_raise(|| ErrorKind::Cache)?;
    let storage = StorageStatsDto { content_size, file_size };
    let read = started.elapsed();
    let target = target.to_string();
    let fandoms = fandoms.clone();
    let generated_at = UtcDateTime::now();
    // Transform + serialise + hash + compress are all CPU-bound over
    // megabytes; keep them off the async threads.
    tokio::task::spawn_blocking(move || -> Result<CachedIndex> {
        let started = std::time::Instant::now();
        let buckets = summary_buckets(&works)?;
        let mut index = LibraryIndex::build(&target, generated_at, &works, &fandoms, &buckets, storage)?;
        let built = started.elapsed();
        // The snapshot hash covers the body serialised with an empty
        // `snapshot` field and no build time; serialising twice (~ms) buys a
        // validator that can never diverge from the content.
        let built_at = std::mem::take(&mut index.generated_at);
        let unsalted = serde_json::to_vec(&index).or_raise(|| ErrorKind::Index)?;
        let snapshot = blake3::hash(&unsalted).to_hex()[..16].to_string();
        if let Some(previous) = previous.filter(|previous| previous.snapshot == snapshot) {
            tracing::info!(
                works = index.count,
                read_ms = read.as_millis(),
                build_ms = built.as_millis(),
                "index unchanged"
            );
            return Ok(CachedIndex { token, generation, ..(*previous).clone() });
        }
        index.generated_at = built_at;
        index.snapshot = snapshot.clone();
        let identity = serde_json::to_vec(&index).or_raise(|| ErrorKind::Index)?;
        let serialised = started.elapsed() - built;

        let mut gzip = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::new(6));
        gzip.write_all(&identity).or_raise(|| ErrorKind::Index)?;
        let gzip = gzip.finish().or_raise(|| ErrorKind::Index)?;

        let mut brotli_out = Vec::new();
        {
            let mut writer = brotli::CompressorWriter::new(&mut brotli_out, 4096, 5, 22);
            writer.write_all(&identity).or_raise(|| ErrorKind::Index)?;
        }
        let compressed = started.elapsed() - built - serialised;

        tracing::info!(
            works = index.count,
            raw = identity.len(),
            gzip = gzip.len(),
            brotli = brotli_out.len(),
            read_ms = read.as_millis(),
            build_ms = built.as_millis(),
            serialise_ms = serialised.as_millis(),
            compress_ms = compressed.as_millis(),
            "index rebuilt"
        );
        let summaries = CachedSummaries {
            buckets: buckets
                .iter()
                .map(|bucket| serde_json::to_vec(bucket).map(Bytes::from))
                .collect::<std::result::Result<_, _>>()
                .or_raise(|| ErrorKind::Index)?,
            everything: std::sync::Mutex::default(),
        };
        Ok(CachedIndex {
            snapshot,
            token,
            generation,
            identity: identity.into(),
            gzip: gzip.into(),
            brotli: brotli_out.into(),
            summaries: Arc::new(summaries),
        })
    })
    .await
    .or_raise(|| ErrorKind::Index)?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(accept: &str) -> HeaderMap {
        let mut map = HeaderMap::new();
        map.insert(header::ACCEPT_ENCODING, accept.parse().unwrap());
        map
    }

    #[tokio::test]
    async fn a_rebuild_without_changes_keeps_the_snapshot() {
        let db = rawr_cache::Database::connect_in_memory().await.unwrap();
        let repo = Repository::from(&db);
        let cache = Arc::new(IndexCache::new());
        let fandoms = FandomConfig::default();
        let first = cache.current(&repo, "local", &fandoms, true).await.unwrap();
        // The build time is in whole seconds: wait for the next one.
        tokio::time::sleep(std::time::Duration::from_millis(1_100)).await;
        let second = cache.current(&repo, "local", &fandoms, true).await.unwrap();
        assert_eq!(first.snapshot, second.snapshot);
        assert_eq!(first.identity, second.identity);
    }

    #[tokio::test]
    async fn the_index_carries_the_storage_sizes() {
        let db = rawr_cache::Database::connect_in_memory().await.unwrap();
        let cache = Arc::new(IndexCache::new());
        let cached = cache.current(&Repository::from(&db), "local", &FandomConfig::default(), false).await.unwrap();
        let index: serde_json::Value = serde_json::from_slice(&cached.identity).unwrap();
        assert_eq!(index["storage"], serde_json::json!({ "content_size": 0, "file_size": 0 }));
    }

    #[tokio::test]
    async fn a_change_is_served_from_the_last_snapshot_until_the_background_rebuild() {
        let db = rawr_cache::Database::connect_in_memory().await.unwrap();
        let repo = Repository::from(&db);
        let cache = Arc::new(IndexCache::with_interval(Duration::ZERO));
        let fandoms = FandomConfig::default();
        let first = cache.current(&repo, "local", &fandoms, false).await.unwrap();
        cache.bump_generation();
        let served = cache.current(&repo, "local", &fandoms, false).await.unwrap();
        assert!(Arc::ptr_eq(&first, &served), "the request does not wait for the rebuild");
        for _ in 0..200 {
            if cache.peek().await.unwrap().generation == 1 {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("the background rebuild did not finish");
    }

    #[tokio::test]
    async fn background_rebuilds_wait_for_the_interval() {
        let db = rawr_cache::Database::connect_in_memory().await.unwrap();
        let repo = Repository::from(&db);
        let cache = Arc::new(IndexCache::with_interval(Duration::from_secs(3_600)));
        let fandoms = FandomConfig::default();
        cache.current(&repo, "local", &fandoms, false).await.unwrap();
        cache.bump_generation();
        cache.current(&repo, "local", &fandoms, false).await.unwrap();
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(cache.peek().await.unwrap().generation, 0);
        // A manual refresh does not wait for it.
        assert_eq!(cache.current(&repo, "local", &fandoms, true).await.unwrap().generation, 1);
    }

    #[tokio::test]
    async fn serves_every_summary_bucket_or_the_ones_asked_for() {
        let db = rawr_cache::Database::connect_in_memory().await.unwrap();
        let cache = Arc::new(IndexCache::new());
        let cached = cache.current(&Repository::from(&db), "local", &FandomConfig::default(), false).await.unwrap();
        let parse = |body: Bytes| serde_json::from_slice::<serde_json::Value>(&body).unwrap();
        let all = parse(cached.summaries.body(None, Encoding::Identity).unwrap());
        assert_eq!(all["format"], SUMMARIES_FORMAT);
        assert_eq!(all["buckets"].as_array().unwrap().len(), 256);
        let some = parse(cached.summaries.body(Some(&[3, 17]), Encoding::Identity).unwrap());
        let numbers: Vec<_> = some["buckets"].as_array().unwrap().iter().map(|b| b["bucket"].clone()).collect();
        assert_eq!(numbers, [3, 17]);
        assert_eq!(some["buckets"][0]["ids"], serde_json::json!([]));
    }

    #[test]
    fn negotiates_encoding() {
        assert_eq!(Encoding::negotiate(&HeaderMap::new()), Encoding::Identity);
        assert_eq!(Encoding::negotiate(&headers("gzip, deflate, br")), Encoding::Brotli);
        assert_eq!(Encoding::negotiate(&headers("gzip;q=1.0, identity")), Encoding::Gzip);
        assert_eq!(Encoding::negotiate(&headers("identity")), Encoding::Identity);
        // "brotli" is not the token name; must not match "br".
        assert_eq!(Encoding::negotiate(&headers("brotli")), Encoding::Identity);
    }
}
