//! EPUB generation from AO3 HTML content.
//!
//! Converts extracted chapter content and metadata into an EPUB 3 archive
//! with a title page and automatic TOC generation. An NCX is included for
//! EPUB 2 reading systems. Requires the `epub` feature flag.
//!
//! # Usage
//!
//! ```no_run
//! use rawr_render::epub::{EpubRenderer, EpubInput};
//! use rawr_render::StyleConfig;
//! # use rawr_render::error::Result;
//! # use rawr_extract::models::{Metadata, ChapterContent};
//!
//! # fn example(metadata: Metadata, chapters: Vec<ChapterContent>) -> Result<()> {
//! let renderer = EpubRenderer::new(
//!     StyleConfig::new().with_builtin("epub.css")?
//! );
//!
//! let input = EpubInput { metadata, chapters };
//! let output = renderer.render(&input)?;
//! println!("EPUB at: {}", output.path().display());
//! # Ok(())
//! # }
//! ```

mod package;

use crate::error::{ErrorKind, Result};
use crate::style::StyleConfig;
use exn::ResultExt;
use package::{Item, Package};
use rawr_extract::models::{ChapterContent, Metadata};
use std::collections::HashSet;
use std::io::Write;
use std::path::PathBuf;
use time::Date;
use tracing::debug;

pub const APP_NAME: &str = "rawr";
const PUBLISHER: &str = "Archive of Our Own";
const WORDS_PER_PAGE: u64 = 275;

/// Input for EPUB generation: metadata and chapter content.
pub struct EpubInput {
    pub metadata: Metadata,
    pub chapters: Vec<ChapterContent>,
}

/// An AO3-to-EPUB renderer that produces EPUB 3 archives.
///
/// Construct via [`new()`](Self::new) with a [`StyleConfig`], then call
/// [`render()`](Self::render) or [`render_to()`](Self::render_to).
pub struct EpubRenderer {
    styles: StyleConfig,
}

impl EpubRenderer {
    pub fn new(styles: StyleConfig) -> Self {
        Self { styles }
    }

    /// Generate an EPUB to a temporary file that is deleted when dropped.
    pub fn render(&self, input: &EpubInput) -> Result<crate::TempFile> {
        let mut tmp = tempfile::Builder::new().suffix(".epub").tempfile().or_raise(|| ErrorKind::Io)?;
        self.write(input, &mut tmp)?;
        Ok(tmp)
    }

    /// Generate an EPUB to the specified path.
    pub fn render_to(&self, input: &EpubInput, path: impl Into<PathBuf>) -> Result<PathBuf> {
        let path = path.into();
        let mut file = std::fs::File::create(&path).or_raise(|| ErrorKind::Io)?;
        self.write(input, &mut file)?;
        Ok(path)
    }

    /// Generate an EPUB into any writer — the path for rendering straight
    /// into a `Vec<u8>` (no tempfile) when serving over the network.
    pub fn write(&self, input: &EpubInput, writer: &mut impl Write) -> Result<()> {
        if input.chapters.is_empty() {
            exn::bail!(ErrorKind::NoChapterContent);
        }
        let meta = &input.metadata;
        let lang = lang(meta);
        let mut items = vec![Item {
            href: "title_page.xhtml".to_string(),
            title: "Title Page".to_string(),
            xhtml: wrap_xhtml_body(&title_page_body(meta), &meta.title, Some("stylesheet.css"), lang),
            landmark: Some("titlepage"),
        }];
        let multi_chapter = input.chapters.len() > 1;
        for (index, chapter) in input.chapters.iter().enumerate() {
            let (title, xhtml) = chapter_document(meta, chapter, multi_chapter);
            items.push(Item {
                href: format!("chapter_{:04}.xhtml", chapter.number),
                title,
                xhtml,
                landmark: (index == 0).then_some("bodymatter"),
            });
        }
        let mut css = Vec::new();
        self.styles.write_raw_to(&mut css).or_raise(|| ErrorKind::Io)?;
        let package = Package {
            uid: work_url(meta),
            title: meta.title.clone(),
            lang: lang.to_string(),
            metadata: opf_metadata(meta),
            stylesheet: (!css.is_empty()).then_some(css),
            items,
            nav_position: multi_chapter.then_some(1),
            toc_title: "Contents".to_string(),
            modified: meta.last_modified,
        };
        package.write(writer)?;
        debug!(work_id = meta.work_id, chapters = input.chapters.len(), "EPUB generated");
        Ok(())
    }
}

fn lang(meta: &Metadata) -> &'static str {
    meta.language.iso_code.unwrap_or("en")
}

fn work_url(meta: &Metadata) -> String {
    format!("https://archiveofourown.org/works/{}", meta.work_id)
}

fn iso_date(date: Date) -> String {
    format!("{:04}-{:02}-{:02}", date.year(), date.month() as u8, date.day())
}

/// Render the children of the OPF `<metadata>` element.
///
/// Fandoms become `dc:subject` (Book Orbit's genres); all AO3 tags
/// (relationships, characters and freeform) go to `bookorbit:tags`.
fn opf_metadata(meta: &Metadata) -> String {
    let url = xml_escape(&work_url(meta));
    let mut opf = format!("<dc:identifier id=\"pub-id\">{url}</dc:identifier>\n<dc:source>{url}</dc:source>\n");
    opf.push_str(&format!("<dc:title>{}</dc:title>\n", xml_escape(&meta.title)));
    opf.push_str(&format!("<dc:language>{}</dc:language>\n", xml_escape(lang(meta))));
    for (index, author) in meta.authors.iter().enumerate() {
        let id = format!("creator-{}", index + 1);
        opf.push_str(&format!("<dc:creator id=\"{id}\">{}</dc:creator>\n", xml_escape(&author.to_string())));
        opf.push_str(&format!("<meta refines=\"#{id}\" property=\"role\" scheme=\"marc:relators\">aut</meta>\n"));
    }
    opf.push_str(&format!("<dc:publisher>{PUBLISHER}</dc:publisher>\n"));
    opf.push_str(&format!("<dc:date>{}</dc:date>\n", iso_date(meta.published)));
    if let Some(summary) = &meta.summary {
        opf.push_str(&format!("<dc:description>{}</dc:description>\n", xml_escape(summary)));
    }
    let (subjects, tags) = subjects_and_tags(meta);
    for subject in subjects {
        opf.push_str(&format!("<dc:subject>{}</dc:subject>\n", xml_escape(subject)));
    }
    opf.push_str(&format!("<meta property=\"dcterms:modified\">{}T00:00:00Z</meta>\n", iso_date(meta.last_modified)));
    for (index, series) in meta.series.iter().enumerate() {
        let id = format!("series-{}", index + 1);
        opf.push_str(&format!(
            "<meta property=\"belongs-to-collection\" id=\"{id}\">{}</meta>\n\
             <meta refines=\"#{id}\" property=\"collection-type\">series</meta>\n\
             <meta refines=\"#{id}\" property=\"group-position\">{}</meta>\n",
            xml_escape(&series.name),
            series.position
        ));
    }
    if let Some(series) = meta.series.first() {
        opf.push_str(&format!(
            "<meta name=\"calibre:series\" content=\"{}\"/>\n<meta name=\"calibre:series_index\" content=\"{}\"/>\n",
            xml_escape(&series.name),
            series.position
        ));
    }
    if !tags.is_empty() {
        let json = serde_json::to_string(&tags).expect("a list of strings always serialises");
        opf.push_str(&format!("<meta property=\"bookorbit:tags\">{}</meta>\n", xml_escape(&json)));
    }
    let pages = meta.words.div_ceil(WORDS_PER_PAGE);
    if pages > 0 {
        opf.push_str(&format!("<meta property=\"bookorbit:page_count\">{pages}</meta>\n"));
        let calibre = serde_json::json!({
            "#pagecount": {"datatype": "int", "label": "pagecount", "name": "Page Count", "is_multiple": {}, "#value#": pages}
        });
        opf.push_str(&format!(
            "<meta property=\"calibre:user_metadata\">{}</meta>\n",
            xml_escape(&calibre.to_string())
        ));
    }
    opf.push_str(&format!("<meta property=\"bookorbit:custom:ao3_work_id\">{}</meta>\n", meta.work_id));
    opf.push_str(&format!("<meta property=\"bookorbit:custom:word_count\">{}</meta>\n", meta.words));
    opf.push_str(&format!("<meta name=\"generator\" content=\"{APP_NAME}\"/>\n"));
    opf
}

/// Split fandoms and tags into `dc:subject` values (fandoms) and Book Orbit
/// tags (all AO3 tags), in AO3 order. Each name appears once, in the first
/// list it qualifies for.
fn subjects_and_tags(meta: &Metadata) -> (Vec<&str>, Vec<&str>) {
    let mut seen = HashSet::new();
    let mut subjects = Vec::new();
    let mut tags = Vec::new();
    for fandom in &meta.fandoms {
        if seen.insert(fandom.name.as_str()) {
            subjects.push(fandom.name.as_str());
        }
    }
    for tag in &meta.tags {
        if seen.insert(tag.name.as_str()) {
            tags.push(tag.name.as_str());
        }
    }
    (subjects, tags)
}

/// Build one chapter's display title and complete XHTML document.
///
/// Multi-chapter works get a `Chapter N[: Title]` heading at the top of the
/// body (no heading otherwise exists in AO3 chapter content); one-shots get
/// no heading and take the work title for reader navigation.
fn chapter_document(meta: &Metadata, chapter: &ChapterContent, multi_chapter: bool) -> (String, String) {
    let lang = lang(meta);
    let (display_title, body) = if multi_chapter {
        // AO3 chapter headings usually already carry a "Chapter N" prefix;
        // only prepend one when the extracted title lacks it.
        let prefix = format!("Chapter {}", chapter.number);
        let display_title = match chapter.title.as_deref() {
            Some(title)
                if title.strip_prefix(&prefix).is_some_and(|rest| rest.is_empty() || rest.starts_with([':', ' '])) =>
            {
                title.to_string()
            },
            Some(title) => format!("{prefix}: {title}"),
            None => prefix,
        };
        let heading = format!("<h2 class=\"chapter-title\">{}</h2>\n", xml_escape(&display_title));
        (display_title, format!("{heading}{}", chapter.body_html))
    } else {
        (meta.title.clone(), chapter.body_html.clone())
    };
    let xhtml = wrap_xhtml_body(&body, &display_title, Some("stylesheet.css"), lang);
    (display_title, xhtml)
}

/// Build the title page body: work title, byline, summary and a small
/// metadata list. Warnings and the full tag list intentionally stay in the
/// OPF metadata only.
fn title_page_body(meta: &Metadata) -> String {
    let mut body = String::from("<div class=\"title-page\">\n");
    body.push_str(&format!("<h1 class=\"work-title\">{}</h1>\n", xml_escape(&meta.title)));
    let byline = if meta.authors.is_empty() {
        "Anonymous".to_string()
    } else {
        meta.authors.iter().map(ToString::to_string).collect::<Vec<_>>().join(", ")
    };
    body.push_str(&format!("<p class=\"byline\">by {}</p>\n", xml_escape(&byline)));
    if let Some(summary) = &meta.summary {
        body.push_str(&format!("<div class=\"summary\">\n{summary}\n</div>\n"));
    }
    body.push_str("<dl class=\"work-meta\">\n");
    let mut item = |term: &str, detail: String| {
        body.push_str(&format!("<dt>{term}</dt><dd>{}</dd>\n", xml_escape(&detail)));
    };
    if !meta.fandoms.is_empty() {
        item("Fandom", meta.fandoms.iter().map(ToString::to_string).collect::<Vec<_>>().join(", "));
    }
    for series in &meta.series {
        item("Series", series.to_string());
    }
    if let Some(rating) = &meta.rating {
        item("Rating", rating.to_string());
    }
    item("Words", meta.words.to_string());
    if meta.chapters.written > 1 {
        item("Chapters", meta.chapters.to_string());
    }
    item("Published", meta.published.to_string());
    if meta.last_modified != meta.published {
        item("Updated", meta.last_modified.to_string());
    }
    body.push_str("</dl>\n</div>");
    body
}

/// Wrap an XHTML body fragment in a complete XHTML document.
///
/// The `body_xhtml` parameter must already be valid XHTML content
/// (e.g., from [`chapters_xhtml()`](rawr_extract::Extractor::chapters_xhtml)).
pub(crate) fn wrap_xhtml_body(body_xhtml: &str, title: &str, css_href: Option<&str>, lang: &str) -> String {
    let css_link =
        css_href.map(|href| format!(r#"<link rel="stylesheet" type="text/css" href="{href}"/>"#)).unwrap_or_default();
    let escaped_title = xml_escape(title);
    let escaped_lang = xml_escape(lang);
    format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="{escaped_lang}" xml:lang="{escaped_lang}">
<head>
<title>{escaped_title}</title>
{css_link}
</head>
<body>
{body_xhtml}
</body>
</html>"#
    )
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;
    use rawr_extract::models::{
        Author, ChapterCount, Fandom, Language, Metadata, Rating, SeriesPosition, Tag, TagKind,
    };
    use std::str::FromStr;
    use time::{Date, Month};

    fn meta() -> Metadata {
        Metadata {
            work_id: 12345,
            title: "Tea & Biscuits".to_string(),
            authors: vec![Author::new("zan", None::<&str>)],
            fandoms: vec![Fandom { name: "Testing".to_string() }],
            series: vec![],
            chapters: ChapterCount { written: 2, total: Some(2) },
            words: 1000,
            rating: Some(Rating::GeneralAudiences),
            warnings: vec![],
            tags: vec![],
            summary: None,
            language: Language::from_str("English").unwrap(),
            published: Date::from_calendar_date(2024, Month::January, 1).unwrap(),
            last_modified: Date::from_calendar_date(2024, Month::January, 1).unwrap(),
        }
    }

    fn chapter(number: u32, title: Option<&str>) -> ChapterContent {
        ChapterContent {
            number,
            title: title.map(ToString::to_string),
            summary: None,
            body_html: "<p class=\"first\">Once upon a time.</p>".to_string(),
            author_notes: None,
            end_notes: None,
        }
    }

    #[test]
    fn wrapper_emits_html5_doctype_and_lang() {
        let doc = wrap_xhtml_body("<p>x</p>", "T", Some("stylesheet.css"), "en");
        assert!(doc.contains("<!DOCTYPE html>\n"));
        assert!(doc.contains(
            r#"<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">"#
        ));
        assert!(doc.contains(r#"<link rel="stylesheet" type="text/css" href="stylesheet.css"/>"#));
    }

    #[test]
    fn multi_chapter_gets_heading_with_title() {
        let (display, xhtml) = chapter_document(&meta(), &chapter(1, Some("The Kettle")), true);
        assert_eq!(display, "Chapter 1: The Kettle");
        assert!(xhtml.contains(r#"<h2 class="chapter-title">Chapter 1: The Kettle</h2>"#));
    }

    #[test]
    fn multi_chapter_prefixed_title_not_duplicated() {
        let (display, _) = chapter_document(&meta(), &chapter(1, Some("Chapter 1: Where Woes Begin")), true);
        assert_eq!(display, "Chapter 1: Where Woes Begin");
        let (display, _) = chapter_document(&meta(), &chapter(3, Some("Chapter 3")), true);
        assert_eq!(display, "Chapter 3");
        // A different chapter's number is not a prefix match.
        let (display, _) = chapter_document(&meta(), &chapter(1, Some("Chapter 12 Revisited")), true);
        assert_eq!(display, "Chapter 1: Chapter 12 Revisited");
    }

    #[test]
    fn multi_chapter_untitled_gets_numbered_heading() {
        let (display, xhtml) = chapter_document(&meta(), &chapter(2, None), true);
        assert_eq!(display, "Chapter 2");
        assert!(xhtml.contains(r#"<h2 class="chapter-title">Chapter 2</h2>"#));
    }

    #[test]
    fn heading_escapes_markup_in_title() {
        let (_, xhtml) = chapter_document(&meta(), &chapter(1, Some("Salt & <Pepper>")), true);
        assert!(xhtml.contains(r#"<h2 class="chapter-title">Chapter 1: Salt &amp; &lt;Pepper&gt;</h2>"#));
    }

    #[test]
    fn single_chapter_gets_no_heading_and_work_title() {
        let (display, xhtml) = chapter_document(&meta(), &chapter(1, Some("Ignored")), false);
        assert_eq!(display, "Tea & Biscuits");
        assert!(!xhtml.contains("chapter-title"));
        assert!(xhtml.contains("<title>Tea &amp; Biscuits</title>"));
    }

    #[test]
    fn title_page_basic_fields() {
        let body = title_page_body(&meta());
        assert!(body.contains(r#"<h1 class="work-title">Tea &amp; Biscuits</h1>"#));
        assert!(body.contains(r#"<p class="byline">by zan</p>"#));
        assert!(body.contains("<dt>Fandom</dt><dd>Testing</dd>"));
        assert!(body.contains("<dt>Rating</dt><dd>General Audiences</dd>"));
        assert!(body.contains("<dt>Words</dt><dd>1000</dd>"));
        assert!(body.contains("<dt>Chapters</dt><dd>2/2</dd>"));
        assert!(body.contains("<dt>Published</dt><dd>2024-01-01</dd>"));
    }

    #[test]
    fn title_page_anonymous_when_no_authors() {
        let body = title_page_body(&Metadata { authors: vec![], ..meta() });
        assert!(body.contains(r#"<p class="byline">by Anonymous</p>"#));
    }

    #[test]
    fn title_page_omits_missing_summary_and_rating() {
        let body = title_page_body(&Metadata { rating: None, ..meta() });
        assert!(!body.contains("summary"));
        assert!(!body.contains("<dt>Rating</dt>"));
    }

    #[test]
    fn title_page_summary_inserted_as_xhtml() {
        let body = title_page_body(&Metadata {
            summary: Some("<p>First <em>paragraph</em>.</p><p>Second &amp; final.</p>".to_string()),
            ..meta()
        });
        assert!(
            body.contains(
                "<div class=\"summary\">\n<p>First <em>paragraph</em>.</p><p>Second &amp; final.</p>\n</div>"
            )
        );
    }

    #[test]
    fn title_page_updated_suppressed_when_unchanged() {
        let body = title_page_body(&meta());
        assert!(!body.contains("<dt>Updated</dt>"));
        let updated = Metadata {
            last_modified: Date::from_calendar_date(2024, Month::June, 15).unwrap(),
            ..meta()
        };
        assert!(title_page_body(&updated).contains("<dt>Updated</dt><dd>2024-06-15</dd>"));
    }

    #[test]
    fn title_page_chapters_suppressed_for_single_chapter() {
        let single = Metadata {
            chapters: ChapterCount { written: 1, total: Some(1) },
            ..meta()
        };
        assert!(!title_page_body(&single).contains("<dt>Chapters</dt>"));
    }

    fn rendered_opf(chapters: Vec<ChapterContent>) -> String {
        use std::io::{Cursor, Read};
        let mut bytes = Vec::new();
        EpubRenderer::new(StyleConfig::new()).write(&EpubInput { metadata: meta(), chapters }, &mut bytes).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut opf = String::new();
        archive.by_name("OEBPS/content.opf").unwrap().read_to_string(&mut opf).unwrap();
        opf
    }

    #[test]
    fn single_chapter_spine_has_no_visible_nav() {
        let opf = rendered_opf(vec![chapter(1, None)]);
        assert!(opf.contains(
            "<spine toc=\"ncx\">\n<itemref idref=\"title_page\"/>\n<itemref idref=\"chapter_0001\"/>\n</spine>"
        ));
    }

    #[test]
    fn multi_chapter_spine_shows_nav_after_title_page() {
        let opf = rendered_opf(vec![chapter(1, None), chapter(2, None)]);
        assert!(
            opf.contains(
                "<itemref idref=\"title_page\"/>\n<itemref idref=\"nav\"/>\n<itemref idref=\"chapter_0001\"/>"
            )
        );
    }

    #[test]
    fn empty_chapters_rejected() {
        let result = EpubRenderer::new(StyleConfig::new())
            .write(&EpubInput { metadata: meta(), chapters: vec![] }, &mut Vec::new());
        assert!(result.is_err());
    }

    #[test]
    fn opf_metadata_fields() {
        let opf = opf_metadata(&Metadata {
            summary: Some("<p>Salt &amp; pepper.</p>".to_string()),
            last_modified: Date::from_calendar_date(2024, Month::June, 15).unwrap(),
            ..meta()
        });
        assert!(opf.contains("<dc:identifier id=\"pub-id\">https://archiveofourown.org/works/12345</dc:identifier>"));
        assert!(opf.contains("<dc:title>Tea &amp; Biscuits</dc:title>"));
        assert!(opf.contains("<dc:language>en</dc:language>"));
        assert!(opf.contains("<dc:creator id=\"creator-1\">zan</dc:creator>\n<meta refines=\"#creator-1\" property=\"role\" scheme=\"marc:relators\">aut</meta>"));
        assert!(opf.contains("<dc:description>&lt;p&gt;Salt &amp;amp; pepper.&lt;/p&gt;</dc:description>"));
        assert!(opf.contains("<dc:subject>Testing</dc:subject>"));
        assert!(opf.contains("<meta property=\"dcterms:modified\">2024-06-15T00:00:00Z</meta>"));
        assert!(opf.contains("<meta name=\"generator\" content=\"rawr\"/>"));
        assert!(opf.contains("<dc:source>https://archiveofourown.org/works/12345</dc:source>"));
        assert!(opf.contains("<dc:publisher>Archive of Our Own</dc:publisher>"));
        assert!(opf.contains("<dc:date>2024-01-01</dc:date>"));
        assert!(opf.contains("<meta property=\"bookorbit:custom:ao3_work_id\">12345</meta>"));
        assert!(opf.contains("<meta property=\"bookorbit:custom:word_count\">1000</meta>"));
        assert!(opf.contains("<meta property=\"bookorbit:page_count\">4</meta>"));
        assert!(opf.contains(
            "<meta property=\"calibre:user_metadata\">{&quot;#pagecount&quot;:{&quot;#value#&quot;:4,&quot;datatype&quot;:&quot;int&quot;,&quot;is_multiple&quot;:{},&quot;label&quot;:&quot;pagecount&quot;,&quot;name&quot;:&quot;Page Count&quot;}}</meta>"
        ));
        assert!(!opf.contains("bookorbit:tags"));
        assert!(!opf.contains("calibre:series"));
        assert!(!opf.contains("belongs-to-collection"));
    }

    fn tag(name: &str, kind: TagKind) -> Tag {
        Tag { name: name.to_string(), kind }
    }

    #[test]
    fn subjects_are_fandoms_and_all_tags_are_tags() {
        let meta = Metadata {
            fandoms: vec![
                Fandom { name: "Testing".to_string() },
                Fandom { name: "Other".to_string() },
            ],
            tags: vec![
                tag("A/B", TagKind::Relationship),
                tag("C & D", TagKind::Relationship),
                tag("Kate", TagKind::Character),
                tag("Fluff", TagKind::Freeform),
            ],
            ..meta()
        };
        let (subjects, tags) = subjects_and_tags(&meta);
        assert_eq!(subjects, ["Testing", "Other"]);
        assert_eq!(tags, ["A/B", "C & D", "Kate", "Fluff"]);
    }

    #[test]
    fn subjects_and_tags_deduplicate() {
        let meta = Metadata {
            fandoms: vec![Fandom { name: "Testing".to_string() }],
            tags: vec![
                tag("Testing", TagKind::Freeform),
                tag("A/B", TagKind::Relationship),
                tag("Kate", TagKind::Character),
                tag("Kate", TagKind::Freeform),
            ],
            ..meta()
        };
        let (subjects, tags) = subjects_and_tags(&meta);
        assert_eq!(subjects, ["Testing"]);
        assert_eq!(tags, ["A/B", "Kate"]);
    }

    #[test]
    fn opf_tags_are_escaped_json() {
        let meta = Metadata {
            tags: vec![
                tag("Salt & \"Pepper\" <3", TagKind::Character),
                tag("Fluff", TagKind::Freeform),
            ],
            ..meta()
        };
        let opf = opf_metadata(&meta);
        assert!(opf.contains(
            r#"<meta property="bookorbit:tags">[&quot;Salt &amp; \&quot;Pepper\&quot; &lt;3&quot;,&quot;Fluff&quot;]</meta>"#
        ));
    }

    #[test]
    fn opf_series_single() {
        let meta = Metadata {
            series: vec![SeriesPosition::new(9, "The Pantry & Co", 3)],
            ..meta()
        };
        let opf = opf_metadata(&meta);
        assert!(opf.contains(
            "<meta property=\"belongs-to-collection\" id=\"series-1\">The Pantry &amp; Co</meta>\n\
             <meta refines=\"#series-1\" property=\"collection-type\">series</meta>\n\
             <meta refines=\"#series-1\" property=\"group-position\">3</meta>"
        ));
        assert!(opf.contains(
            "<meta name=\"calibre:series\" content=\"The Pantry &amp; Co\"/>\n<meta name=\"calibre:series_index\" content=\"3\"/>"
        ));
    }

    #[test]
    fn opf_series_multiple_uses_first_for_calibre() {
        let meta = Metadata {
            series: vec![SeriesPosition::new(9, "First", 3), SeriesPosition::new(10, "Second", 7)],
            ..meta()
        };
        let opf = opf_metadata(&meta);
        assert!(opf.contains("<meta property=\"belongs-to-collection\" id=\"series-2\">Second</meta>"));
        assert!(opf.contains("<meta refines=\"#series-2\" property=\"group-position\">7</meta>"));
        assert_eq!(opf.matches("calibre:series\"").count(), 1);
        assert!(opf.contains("<meta name=\"calibre:series\" content=\"First\"/>"));
    }

    #[test]
    fn opf_title_and_author_escaped() {
        let meta = Metadata {
            title: "<Tea> & \"Biscuits\"".to_string(),
            authors: vec![Author::new("user", Some("Salt & Co"))],
            ..meta()
        };
        let opf = opf_metadata(&meta);
        assert!(opf.contains("<dc:title>&lt;Tea&gt; &amp; &quot;Biscuits&quot;</dc:title>"));
        assert!(opf.contains("<dc:creator id=\"creator-1\">Salt &amp; Co (user)</dc:creator>"));
    }

    #[test]
    fn opf_metadata_omits_creator_when_anonymous() {
        assert!(!opf_metadata(&Metadata { authors: vec![], ..meta() }).contains("dc:creator"));
    }

    #[test]
    fn title_page_series_listed() {
        let with_series = Metadata {
            series: vec![SeriesPosition::new(9, "The Pantry", 3)],
            ..meta()
        };
        assert!(title_page_body(&with_series).contains(r#"<dt>Series</dt><dd>Part 3 of &quot;The Pantry&quot;</dd>"#));
    }
}
