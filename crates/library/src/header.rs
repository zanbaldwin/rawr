use exn::{Exn, ResultExt};
use futures::io::AsyncRead;
use rawr_asyncutils::PeekableReader;
use rawr_extract::error::ErrorKind as ExtractErrorKind;
use rawr_extract::models::Metadata;
use rawr_extract::{ESTIMATED_HEADER_SIZE_BYTES, Extractor, MAX_HEADER_SIZE_BYTES, header_end, is_valid};
use std::error::Error;
use std::ops::Deref;

/// The most decompressed HTML to hold in memory to count the words of a
/// work. A compressed file can decompress to much more than its own size.
const MAX_COUNTED_DOCUMENT_SIZE_BYTES: usize = 64 * 1024 * 1024;

/// Peeks at the HTML until the whole header is in the buffer, then extracts
/// the metadata from it. The peeked bytes stay in `peekable`.
///
/// The peek grows past [`ESTIMATED_HEADER_SIZE_BYTES`] only for a valid AO3
/// download, because the work link is always at the start of the header.
///
/// A work without a word count needs its chapters to count the words, so
/// the whole document is read into the buffer for it. The extraction fails
/// for a document larger than [`MAX_COUNTED_DOCUMENT_SIZE_BYTES`].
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
        if limit == ESTIMATED_HEADER_SIZE_BYTES && !is_valid(head) {
            break;
        }
        limit = (limit * 2).min(MAX_HEADER_SIZE_BYTES);
    }
    let from_header = Extractor::from_long_html(peekable.head()).metadata();
    match from_header {
        Err(error) if matches!(error.deref(), ExtractErrorKind::ContentRequired) => {
            let document = peekable.peek(MAX_COUNTED_DOCUMENT_SIZE_BYTES + 1).await.or_raise(read_failed)?;
            if document.len() > MAX_COUNTED_DOCUMENT_SIZE_BYTES {
                return Err(error).or_raise(extract_failed);
            }
            Extractor::from_html(document).metadata().or_raise(extract_failed)
        },
        result => result.or_raise(extract_failed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::error::ErrorKind;
    use futures::io::Cursor;

    fn work_without_word_count(body: &str) -> Vec<u8> {
        format!(
            r#"<html><body><div id="preface"><p class="message"><a href="https://archiveofourown.org/works/123">link</a></p><div class="meta"><dl class="tags"><dt>Stats:</dt><dd>Published: 2024-01-02 Words: Chapters: 1/1</dd></dl><h1>Title</h1></div></div><div id="chapters" class="userstuff"><div class="userstuff"><p>{body}</p></div></div></body></html>"#
        )
        .into_bytes()
    }

    async fn read(html: Vec<u8>) -> Result<Metadata, Exn<ErrorKind>> {
        let mut peekable = PeekableReader::new(Cursor::new(html));
        read_metadata(&mut peekable, || ErrorKind::Compression, || ErrorKind::Extract).await
    }

    #[tokio::test]
    async fn counts_the_words_of_a_work_without_word_count() {
        let metadata = read(work_without_word_count("one two three")).await.unwrap();
        assert_eq!(metadata.words, 3);
    }

    #[tokio::test]
    async fn reads_only_the_estimate_of_an_invalid_document() {
        let html = format!("<html><body>{}</body></html>", "<p>not a work</p>".repeat(MAX_HEADER_SIZE_BYTES / 8));
        assert!(html.len() > MAX_HEADER_SIZE_BYTES);
        let mut peekable = PeekableReader::new(Cursor::new(html.into_bytes()));
        let error = read_metadata(&mut peekable, || ErrorKind::Compression, || ErrorKind::Extract).await.unwrap_err();
        assert!(matches!(error.deref(), ErrorKind::Extract));
        assert_eq!(peekable.head().len(), ESTIMATED_HEADER_SIZE_BYTES);
    }

    #[tokio::test]
    async fn refuses_to_buffer_a_document_over_the_limit() {
        let body = "word ".repeat(MAX_COUNTED_DOCUMENT_SIZE_BYTES / 5 + 1);
        let error = read(work_without_word_count(&body)).await.unwrap_err();
        assert!(matches!(error.deref(), ErrorKind::Extract));
    }
}
