//! Main extraction logic for AO3 HTML downloads.

#[cfg(feature = "chapters")]
mod chapters;
mod data;
mod stats;

use std::convert::Infallible;
use std::str::FromStr;

pub use self::data::Datalist;
pub use self::stats::Stats;
use crate::error::{Error, ErrorKind, Result};
use crate::models::{Author, Metadata};
use crate::{MAX_HEADER_SIZE_BYTES, consts, header_end, safe_html_truncate};
use exn::{OptionExt, ResultExt};
use html5ever::driver;
use scraper::{Html, HtmlTreeSink};
use tendril::TendrilSink;
use tracing::instrument;

#[derive(Debug)]
pub struct Extractor {
    document: Html,
}
impl Extractor {
    pub fn from_document(document: Html) -> Self {
        Self { document }
    }

    /// Construct an [`Extractor`] from raw HTML bytes.
    ///
    /// Parses the bytes using html5ever directly, performing lossy UTF-8
    /// conversion (invalid byte sequences become `U+FFFD`).
    ///
    /// Copied directly from [Scraper](scraper)'s
    /// [`parse_document()`](scraper::Html::parse_document).
    pub fn from_html(html: impl AsRef<[u8]>) -> Self {
        let parser = driver::parse_document(HtmlTreeSink::new(Html::new_document()), Default::default());
        let document = parser.from_utf8().one(html.as_ref());
        Self::from_document(document)
    }

    /// Construct an [`Extractor`] from a large HTML string; automatically
    /// truncate the HTML to the header.
    pub fn from_long_html(html: impl AsRef<[u8]>) -> Self {
        let html = html.as_ref();
        match header_end(html) {
            Some(end) => Self::from_html(&html[..end]),
            None => Self::from_html(safe_html_truncate(html, MAX_HEADER_SIZE_BYTES)),
        }
    }

    /// Extraction of the metadata automatically performs a validity check,
    /// so [`is_valid`](Self::is_valid) is only useful if you don't plan on
    /// extracting metadata.
    #[must_use]
    pub fn is_valid(&self) -> bool {
        self.work_id().is_ok()
    }

    /// Extracts work metadata from AO3 HTML.
    ///
    /// Returns a `Metadata` struct containing all extracted fields. The caller
    /// is responsible for combining this with file-level data (`content_hash`,
    /// `file_size`) to create a full `Version`.
    ///
    /// # Errors
    ///
    /// Returns an error if:
    /// - The HTML is not a valid AO3 download
    /// - Required fields cannot be found or parsed
    #[instrument(skip(self))]
    pub fn metadata(&self) -> Result<Metadata> {
        // Always attempt extraction of the Work ID first, it's
        // equivalent to quickly checking the HTML document validity.
        let work_id = self.work_id().or_raise(|| ErrorKind::InvalidDocument)?;
        let datalist = self.datalist();
        let stats = datalist.stats()?;
        let (published, last_modified) = stats.dates()?;
        Ok(Metadata {
            // Main Document
            work_id,
            title: self.title().or_raise(|| ErrorKind::MissingField("title"))?,
            authors: self.authors(),
            summary: self.summary(),
            // Datalist
            fandoms: datalist.fandoms(),
            series: datalist.series(),
            rating: datalist.rating()?,
            warnings: datalist.warnings(),
            tags: datalist.tags(),
            language: datalist.language(),
            // Datalist -> Stats
            chapters: stats.chapters()?,
            words: match stats.words()? {
                Some(words) => words,
                None => self.counted_words()?,
            },
            published,
            last_modified,
        })
    }

    /// Counts the words in the chapter bodies the same way AO3 does.
    ///
    /// Requires the complete (non-truncated) HTML; returns 0 for a document
    /// without chapter bodies.
    #[must_use]
    pub fn count_words(&self) -> u64 {
        self.document
            .select(&consts::SINGLE_CHAPTER_SELECTOR)
            .flat_map(|body| body.text())
            .map(crate::words::count_words)
            .sum()
    }

    fn counted_words(&self) -> Result<u64> {
        if self.document.select(&consts::CHAPTERS_SELECTOR).next().is_none() {
            exn::bail!(ErrorKind::ContentRequired);
        }
        Ok(self.count_words())
    }

    fn work_id(&self) -> Result<u64> {
        for element in self.document.select(&consts::WORK_URL_SELECTOR) {
            if let Some(href) = element.value().attr("href")
                && let Some(captures) = consts::WORK_URL_REGEX.captures(href)
                && let Some(id_str) = captures.get(1)
            {
                return id_str.as_str().parse::<u64>().or_raise(|| ErrorKind::ParseError {
                    field: "work_id",
                    value: id_str.as_str().to_string(),
                });
            }
        }
        exn::bail!(ErrorKind::MissingField("id"));
    }

    fn title(&self) -> Result<String> {
        self.document
            .select(&consts::TITLE_SELECTOR)
            .next()
            .map(|el| el.text().collect::<String>().trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_raise(|| ErrorKind::MissingField("title"))
    }

    fn authors(&self) -> Vec<Author> {
        let mut authors = Vec::new();
        for element in self.document.select(&consts::BYLINE_SELECTOR) {
            if let Some(href) = element.value().attr("href")
                && let Some(captures) = consts::AUTHOR_REGEX.captures(href)
                && let Some(username) = captures.get(1).map(|m| m.as_str().to_string())
            {
                let pseudonym = captures.get(2).map(|m| m.as_str().to_string());
                let author: Author = (username, pseudonym).into();
                // Filter out `orphan_account`, technically there are cases where the
                // account has been orphaned but the pseudonym hasn't, but... I don't
                // want to deal with that headache.
                if author.username != "orphan_account" {
                    authors.push(author);
                }
            }
        }
        authors.sort();
        authors.dedup();
        authors
    }

    fn summary(&self) -> Option<String> {
        self.document
            .select(&consts::SUMMARY_SELECTOR)
            .next()
            .map(|el| rawr_xhtml::to_summary_xhtml(&el).trim().to_string())
            .filter(|xhtml| !xhtml.is_empty())
    }

    fn datalist(&self) -> Datalist<'_> {
        data::Datalist::new(&self.document)
    }
}
impl FromStr for Extractor {
    type Err = Infallible;
    fn from_str(s: &str) -> std::result::Result<Self, Self::Err> {
        Ok(Self::from_html(s))
    }
}
impl From<String> for Extractor {
    fn from(value: String) -> Self {
        Self::from_html(&value)
    }
}
impl From<Html> for Extractor {
    fn from(document: Html) -> Self {
        Self::from_document(document)
    }
}

impl TryFrom<Extractor> for Metadata {
    type Error = Error;
    fn try_from(extractor: Extractor) -> Result<Self> {
        extractor.metadata()
    }
}

/// Returns `true` if the HTML content appears to be a valid AO3 work download.
///
/// # Validation criteria
/// > Contains a valid AO3 work URL in `div#preface p.message a`
///
/// This function is designed to be fast and only examines the necessary parts
/// of the document. Extraction automatically performs validation, so skip this
/// function if you plan on extracting data anyway.
///
/// # Examples
///
/// ```rust
/// use rawr_extract::is_valid;
/// let valid_html = r#"
///     <div id="preface">
///         <p class="message">
///             <a href="https://archiveofourown.org/works/12345">Work Link</a>
///         </p>
///     </div>
/// "#;
///
/// assert!(is_valid(valid_html.as_bytes()));
/// ```
#[must_use]
#[instrument(skip(html), fields(html_size = html.as_ref().len()))]
pub fn is_valid(html: impl AsRef<[u8]>) -> bool {
    Extractor::from_long_html(html).is_valid()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn summary_of(blockquote: &str) -> Option<String> {
        let html = format!(r#"<html><body><div id="preface"><div class="meta">{blockquote}</div></div></body></html>"#);
        Extractor::from_html(html).summary()
    }

    #[test]
    fn summary_keeps_paragraphs_and_formatting() {
        let summary = summary_of(
            r#"<blockquote class="userstuff"><p class="x">One <em>two</em>.</p><p>Three &amp; <a href="javascript:x" onclick="y">four</a>.</p></blockquote>"#,
        );
        assert_eq!(summary.as_deref(), Some("<p>One <em>two</em>.</p><p>Three &amp; <a>four</a>.</p>"));
    }

    #[test]
    fn summary_strips_external_assets() {
        let summary =
            summary_of(r#"<blockquote class="userstuff"><p>Hi<img src="x.png"/></p><script>x</script></blockquote>"#);
        assert_eq!(summary.as_deref(), Some("<p>Hi</p>"));
    }

    fn work(stats: &str, chapters: &str) -> String {
        format!(
            r#"<html><body><div id="preface"><p class="message"><a href="https://archiveofourown.org/works/123">link</a></p><div class="meta"><dl class="tags"><dt>Stats:</dt><dd>{stats}</dd></dl><h1>Title</h1></div></div>{chapters}</body></html>"#
        )
    }

    const BLANK_WORDS: &str = "Published: 2024-01-02\n Words: \n Chapters: 1/1";
    const CHAPTERS: &str = r#"<div id="chapters" class="userstuff"><div class="meta group"><h2 class="heading">Not counted</h2></div><div class="userstuff"><p>Hel<em>lo</em> world, it's one-word.</p></div></div>"#;

    #[test]
    fn words_from_stats_are_not_counted() {
        let html = work("Published: 2024-01-02\n Words: 1,234\n Chapters: 1/1", CHAPTERS);
        assert_eq!(Extractor::from_html(html).metadata().unwrap().words, 1234);
    }

    #[test]
    fn blank_words_are_counted_from_the_chapters() {
        let extractor = Extractor::from_html(work(BLANK_WORDS, CHAPTERS));
        // Text nodes: "Hel", "lo", " world, it's one-word."
        assert_eq!(extractor.count_words(), 5);
        assert_eq!(extractor.metadata().unwrap().words, 5);
    }

    #[test]
    fn blank_words_without_chapter_text_are_zero() {
        let html = work(BLANK_WORDS, r#"<div id="chapters" class="userstuff"></div>"#);
        assert_eq!(Extractor::from_html(html).metadata().unwrap().words, 0);
    }

    #[test]
    fn blank_words_in_a_header_require_the_content() {
        let html = work(BLANK_WORDS, CHAPTERS);
        let error = Extractor::from_long_html(&html).metadata().unwrap_err();
        assert_eq!(*error, ErrorKind::ContentRequired);
        assert_eq!(crate::extract(&html).unwrap().metadata.words, 5);
    }

    #[test]
    fn missing_words_label_is_an_error() {
        let html = work("Published: 2024-01-02\n Chapters: 1/1", CHAPTERS);
        let error = Extractor::from_html(html).metadata().unwrap_err();
        assert_eq!(*error, ErrorKind::MissingField("word_count"));
    }

    #[test]
    fn summary_missing_or_empty_is_none() {
        assert_eq!(summary_of(""), None);
        assert_eq!(summary_of(r#"<blockquote class="userstuff">  </blockquote>"#), None);
    }
}
