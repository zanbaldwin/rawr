use crate::RECOMMENDED_MAX_CONCURRENCY as MAX_CONCURRENCY;
use crate::error::FileError;
use crate::scan::Scan;
use crate::scan::error::ScanError;
use crate::scan::file::scan_file_inner;
use async_stream::stream;
use futures::{Stream, StreamExt};
use rawr_cache::Repository;
use rawr_storage::{BackendHandle, TryValidatePath, ValidPath};
use std::pin::pin;
use std::sync::Arc;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

/// Progress events emitted during a streaming [`scan`].
///
/// Events are emitted in a predictable lifecycle:
/// [`Started`](Self::Started) → [`FileDiscovered`](Self::FileDiscovered) →
/// [`DiscoveryComplete`](Self::DiscoveryComplete) →
/// [`Scanned`](Self::Scanned) → [`Complete`](Self::Complete).
///
/// **Note:** `FileDiscovered` and `Scanned` events interleave during the
/// discovery phase, since extraction begins before all files are known.
pub enum ScanEvent {
    /// Scanning has begun; emitted exactly once before any other event.
    Started,
    /// A file was found in the storage backend and queued for processing.
    FileDiscovered(String),
    /// All files have been discovered; the total count is now known. Extraction
    /// of already-queued files may still be in progress.
    DiscoveryComplete(u64),
    /// A file has been scanned (from cache or fresh extraction). Boxed to keep
    /// the enum's overall size small.
    Scanned(Box<Scan>),
    /// All discovered files have been scanned; the stream is finished.
    Complete,
}

/// Scans all files in a storage backend, emitting [`ScanEvent`]s as progress
/// is made.
///
/// Discovery and extraction run concurrently: up to
/// `MAX_PROCESS_CONCURRENCY` (100) files are extracted in parallel while new
/// files are still being discovered. This allows callers (e.g. a TUI) to
/// show progress bars with known totals as early as possible.
///
/// An optional `prefix` restricts scanning to a subdirectory of the backend.
/// Each failed file is an `Err` item that names the file, and the stream
/// continues after it.
pub fn scan<'a>(
    backend: &'a BackendHandle,
    cache: &'a Repository,
    prefix: Option<impl TryValidatePath>,
) -> Result<impl Stream<Item = Result<ScanEvent, FileError<ScanError>>> + 'a, rawr_storage::error::Error> {
    // I've been using AsRef too much, and need to start using Into more.
    let prefix = prefix.map(|p| p.try_validate()).transpose()?;
    Ok(scan_inner(backend, cache, prefix))
}

fn scan_inner<'a>(
    backend: &'a BackendHandle,
    cache: &'a Repository,
    prefix: Option<ValidPath>,
) -> impl Stream<Item = Result<ScanEvent, FileError<ScanError>>> + 'a {
    let semaphore = Arc::new(Semaphore::new(MAX_CONCURRENCY));
    // This was using FuturesUnordered before, but it polled all the futures
    // on the same thread. Async is great and all that, but what's the
    // point if it's still single-threaded? This way we can delegate
    // to Tokio's (BOO TOKIO) work scheduler.
    let mut processing = JoinSet::new();
    stream!({
        yield Ok(ScanEvent::Started);

        // Three options:
        // 1. We fetch all the files into memory first, then we can tell the
        //    caller "we found X files!" via ScanEvent::DiscoveryComplete(X).
        // 2. We process the files as soon as we know about them, but we won't
        //    know how many there are until we stop receiving more.
        // 3. We prioritise discovery so we can yield a DiscoveryComplete(X) as
        //    soon as possible BUT but we also process files in our queue while
        //    that's going on (yay tokio select!) DOUBLE BUT it's the most
        //    complex because streams are hard, yo.
        // ... guess which one we're gonna implement, kiddos!

        // Well, great. Processing needs to return a future for tokio::select
        // to work. So much for "a queue of files will be easy!". Do I really
        // want to push thousands and thousands of futures onto the heap?
        // How many bytes do state machines require?? They could possibly
        // contain the bytes of the entire decompressed HTML file?! With
        // thousands of files at several megabytes that would cause a heap
        // overflow. Plus, what the hell do I use instead of a Vec?
        // LeVecDeFutures::new()???

        // Oh. LeVecDeFutures wasn't actually far off. `futures::stream::FuturesUnordered`
        // exists and is literally a collection of futures. Damn, I'm good.
        // Oh, and I was wrong about heap size: it'll keep growing into swap. But a
        // ulimit could be set and that's essentially the same thing as max heap size.
        // Either way, let's not request 10's of GB of heap, shall we?

        // Okay, so I thought `FuturesUnordered::buffer_unordered(MAX_PROCESS_CONCURRENCY)`
        // was a super-convenient perfect way forward, but `futures::stream::BufferUnordered`
        // doesn't allow adding more futures to it once it's been constructed, so we won't
        // be able to process files before discovery is complete (Option 1).
        // Adding `if !discovery_complete && processing.len() < MAX_PROCESS_CONCURRENCY`
        // guard clause to the select arm is basically the same as Option 2. It's not the end
        // of the world, but there'd be no point in having progress bars in the TUI. And I
        // want my goddamn progress bars!
        // So we need a buffer of our buffer. A process queue for our process queue?
        // And we have to make sure that it doesn't start/poll the futures, so I was
        // right all along: we need a LeVecDeFutures!! I am not looking forward to figuring
        // out the type signature of that.

        // This is ending up waaay harder than I thought it was going to be, I'm neck-deep
        // in docs.rs pages, and this entire time VSCode has highlighted this entire
        // function as "unreachable statement" so I don't even get IDE completions while writing it.

        // The code compiles! The LSP is giving me type information again! Hallelujah!
        // I've got `processing` (max: 100) and `not_processing_yet`. When a file is
        // processed it'll grab another future from the "not yet" pile into the queue.
        // The code compiles, but it seems too easy. There's a bug in here somewhere, I know it.

        // Refactor the existing code and structs and enums to make the code pretty
        // because I'm procrastinating... I'm so used to Clippy telling me I'm a
        // dumb dumb that I don't know what to do when it doesn't say anything.

        // Add a "just covering my ass" clause in the else block.
        // I think this is now done, but I've still got this nagging feeling that
        // I'm missing something. Guess I'll come back to this later on when I
        // start encountering bugs in the main CLI application...

        let mut file_stream = pin!(backend.list_stream(prefix.as_ref()));
        let mut discovery_complete = false;
        let mut discovered = 0u64;
        loop {
            // I really, REALLY, want to replace this with `futures::select_biased!`
            // so I can completely remove Tokio as a dependency entirely, but I
            // haven't figured out a good way to replicate those if-guards :(
            // I think futures' "complete" arm is a close replacement, but it's
            // just not the same.
            // Plus Tokio's is compile-time whereas futures' is run-time.
            tokio::select! {
                biased;

                file = file_stream.next(), if !discovery_complete => match file {
                    Some(Ok(file)) => {
                        discovered += 1;
                        let path = file.path.clone();
                        let backend = backend.clone();
                        let cache = cache.clone();
                        let semaphore = Arc::clone(&semaphore);
                        processing.spawn(async move {
                            let _permit = semaphore.acquire().await.expect("semaphore closed");
                            let path = file.path.clone();
                            scan_file_inner(&backend, &cache, file).await.map_err(|e| FileError::new("scan", backend.name(), path, e))
                        });
                        yield Ok(ScanEvent::FileDiscovered(path.into()));
                    },
                    Some(Err(e)) => {
                        let path = prefix.as_ref().map_or(backend.name(), |p| p.as_str());
                        yield Err(FileError::new("scan", backend.name(), path, ScanError::List(e)));
                    },
                    None => {
                        discovery_complete = true;
                        yield Ok(ScanEvent::DiscoveryComplete(discovered));
                    }
                },

                Some(result) = processing.join_next(), if !processing.is_empty() => {
                    let result = result.expect("scan task panicked so we panic");
                    yield result.map(|s| ScanEvent::Scanned(Box::new(s)));
                },

                else => break,
            }
        }
        yield Ok(ScanEvent::Complete);
    })
}
