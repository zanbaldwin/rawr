use exn::{Exn, ResultExt};
use futures::io::AsyncRead;
use rawr_asyncutils::PeekableReader;
use rawr_extract::models::Metadata;
use rawr_extract::{ESTIMATED_HEADER_SIZE_BYTES, Extractor, MAX_HEADER_SIZE_BYTES, header_end};
use std::error::Error;

/// Peeks at the HTML until the whole header is in the buffer, then extracts
/// the metadata from it. The peeked bytes stay in `peekable`.
pub(crate) async fn read_metadata<R, K>(
    peekable: &mut PeekableReader<R>,
    read_failed: fn() -> K,
    extract_failed: fn() -> K,
) -> Result<Metadata, Exn<K>>
where
    R: AsyncRead + Unpin,
    K: Error + Send + Sync + 'static,
{
    let mut limit = ESTIMATED_HEADER_SIZE_BYTES;
    loop {
        let head = peekable.peek(limit).await.or_raise(read_failed)?;
        if header_end(head).is_some() || head.len() < limit || limit >= MAX_HEADER_SIZE_BYTES {
            break;
        }
        limit = (limit * 2).min(MAX_HEADER_SIZE_BYTES);
    }
    Extractor::from_long_html(peekable.head()).metadata().or_raise(extract_failed)
}
