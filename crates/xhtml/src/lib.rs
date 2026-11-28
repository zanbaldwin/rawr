//! XHTML serializer for converting html5ever-parsed DOM trees into valid XHTML.
//!
//! Implements the [`html5ever::serialize::Serializer`] trait to produce XHTML
//! output from scraper's tree walk. Handles void element self-closing, proper
//! XML entity escaping, and optional element filtering.
//!
//! Output is always restricted to AO3's own HTML allowlist (`Sanitize::Config::ARCHIVE`
//! in otwarchive's `config/initializers/gem-plugin_config/sanitizer_config.rb`),
//! plus the `class` attribute. Elements outside the allowlist are unwrapped (their
//! text is kept), script-like and non-HTML-namespace elements are dropped with their
//! contents, and URL attributes must use an allowed protocol. Genuine AO3 downloads
//! already satisfy the allowlist; it guards against crafted files.

use html5ever::serialize::{AttrRef, Serialize, Serializer, TraversalScope};
use html5ever::{QualName, local_name, ns};
use scraper::ElementRef;
use std::io::{Result as IoResult, Write};

/// Serialize an element's inner content as valid XHTML.
#[must_use]
pub fn to_xhtml(element: &ElementRef<'_>) -> String {
    serialize_inner(element, None, false, true)
}

/// Serialize an element's inner content as valid XHTML for offline use.
///
/// Strips external asset elements (scripts, images, media, iframes, etc). This
/// is the appropriate choice for ebook or archival rendering where external
/// resources are unavailable.
#[must_use]
pub fn to_offline_xhtml(element: &ElementRef<'_>) -> String {
    serialize_inner(element, Some(offline_filter), false, true)
}

/// Serialize a work or chapter summary as XHTML.
///
/// Same as [`to_offline_xhtml`], but without `class` attributes: AO3 allows
/// none in summaries, and summaries are shown inside other interfaces where
/// author-chosen classes could pick up the host's styles.
#[must_use]
pub fn to_summary_xhtml(element: &ElementRef<'_>) -> String {
    serialize_inner(element, Some(offline_filter), false, false)
}

/// Serialize an element's inner content as valid XHTML for ebook rendering.
///
/// Applies the same element filtering as [`to_offline_xhtml`], plus two
/// paragraph transforms for e-reader output:
///
/// - Paragraphs that should not be text-indented are annotated with a `first`
///   class: the first `<p>` in its container, and any `<p>` directly following
///   a block break element (`hr`, headings, `blockquote`, `ul`, `ol`, `div`).
///   E-reader engines (Kindle KF8, Adobe RMSDK) do not support
///   `:first-of-type` or sibling combinators, so the class must be present in
///   the markup.
/// - Paragraphs containing no printable characters (whitespace and no-break
///   spaces only, e.g. `<p>&#160;</p>` spacers) are removed — authors use them
///   for vertical spacing, which wastes screen space on small e-readers.
#[must_use]
pub fn to_ebook_xhtml(element: &ElementRef<'_>) -> String {
    serialize_inner(element, Some(offline_filter), true, true)
}

type FilterFn = fn(&QualName) -> bool;
/// Pre-built element filter for offline/ebook rendering.
///
/// Returns `true` for elements that should be stripped: scripts, stylesheets,
/// images, media, iframes, and other elements that reference external
/// resources.
fn offline_filter(name: &QualName) -> bool {
    name.ns == ns!(html)
        && matches!(
            name.local,
            local_name!("script")
                | local_name!("noscript")
                | local_name!("link")
                | local_name!("meta")
                | local_name!("base")
                | local_name!("style")
                | local_name!("iframe")
                | local_name!("object")
                | local_name!("embed")
                | local_name!("img")
                | local_name!("video")
                | local_name!("audio")
                | local_name!("canvas")
        )
}

fn serialize_inner(
    element: &ElementRef<'_>,
    filter: Option<FilterFn>,
    annotate_first: bool,
    allow_class: bool,
) -> String {
    let mut buf = Vec::new();
    let mut serializer = XhtmlSerializer::new(&mut buf, filter, annotate_first, allow_class);
    element
        .serialize(&mut serializer, TraversalScope::ChildrenOnly(None))
        // Safety: will only fail if you run out of memory, in which case the
        // process will panic and you're doomed anyway.
        .expect("XHTML serialization to Vec<u8> should not fail");
    // This I'm not quite sure about... the HTML is user-generated, and
    // untrustworthy. XHTML _should_ be UTF8, but does html5ever guarantee that?
    // Eh, we can fix this if I ever encounter panics...
    String::from_utf8(buf).expect("XHTML output should be valid UTF-8")
}

/// HTML void elements that must be self-closed with `/>` in XHTML.
///
/// Note: some entries overlap with [`offline_filter`] (e.g. `img`, `embed`,
/// `link`, `meta`, `base`). When filtering is active, those elements are
/// skipped before the void check is reached — the overlap is harmless.
fn is_void(name: &QualName) -> bool {
    name.ns == ns!(html)
        && matches!(
            name.local,
            local_name!("area")
                | local_name!("base")
                | local_name!("br")
                | local_name!("col")
                | local_name!("embed")
                | local_name!("hr")
                | local_name!("img")
                | local_name!("input")
                | local_name!("link")
                | local_name!("meta")
                | local_name!("param")
                | local_name!("source")
                | local_name!("track")
                | local_name!("wbr")
        )
}

/// What to do with an element, per AO3's allowlist.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Policy {
    Keep,
    /// Drop the tags but keep the contents.
    Unwrap,
    /// Drop the element and everything inside it.
    Drop,
}

fn element_policy(name: &QualName) -> Policy {
    if name.ns != ns!(html) {
        return Policy::Drop;
    }
    match &*name.local {
        "a" | "abbr" | "acronym" | "address" | "b" | "big" | "blockquote" | "br" | "caption" | "center" | "cite"
        | "code" | "col" | "colgroup" | "details" | "figcaption" | "figure" | "dd" | "del" | "dfn" | "div" | "dl"
        | "dt" | "em" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "hr" | "i" | "img" | "ins" | "kbd" | "li" | "ol"
        | "p" | "pre" | "q" | "rp" | "rt" | "ruby" | "s" | "samp" | "small" | "span" | "strike" | "strong" | "sub"
        | "summary" | "sup" | "table" | "tbody" | "td" | "tfoot" | "th" | "thead" | "tr" | "tt" | "u" | "ul"
        | "var" => Policy::Keep,
        // AO3's `remove_contents`, plus elements whose contents are never prose.
        "iframe" | "math" | "noembed" | "noframes" | "noscript" | "plaintext" | "script" | "style" | "svg" | "xmp"
        | "template" | "object" | "embed" | "video" | "audio" | "canvas" | "select" | "textarea" | "head" | "title" => {
            Policy::Drop
        },
        _ => Policy::Unwrap,
    }
}

/// Whether AO3's allowlist permits this attribute (and its value) on `element`.
fn is_allowed_attr(element: &QualName, attr: &QualName, value: &str) -> bool {
    if attr.ns != ns!() {
        return false;
    }
    let attr = &*attr.local;
    if matches!(attr, "align" | "dir" | "lang" | "title" | "class") {
        return true;
    }
    let allowed: &[&str] = match &*element.local {
        "a" => &["href", "name"],
        "blockquote" | "q" => &["cite"],
        "col" | "colgroup" => &["span", "width"],
        "details" => &["open"],
        "hr" => &["align", "width"],
        "img" => &["align", "alt", "border", "height", "src", "width"],
        "ol" => &["start", "type"],
        "table" => &["border", "summary", "width"],
        "td" => &["abbr", "axis", "colspan", "height", "rowspan", "width"],
        "th" => &["abbr", "axis", "colspan", "height", "rowspan", "scope", "width"],
        "ul" => &["type"],
        _ => &[],
    };
    if !allowed.contains(&attr) {
        return false;
    }
    let (protocols, relative): (&[&str], bool) = match (&*element.local, attr) {
        ("a", "href") => (&["ftp", "http", "https", "mailto"], true),
        ("blockquote" | "q", "cite") => (&["http", "https"], true),
        ("img", "src") => (&["http", "https"], false),
        _ => return true,
    };
    match url_scheme(value) {
        Some(scheme) => protocols.iter().any(|allowed| scheme.eq_ignore_ascii_case(allowed)),
        None => relative,
    }
}

/// The scheme of a URL attribute value, or `None` for a relative URL.
///
/// Browsers ignore ASCII whitespace and control characters inside a scheme
/// (`java\tscript:`), so they are removed before looking for the colon.
fn url_scheme(value: &str) -> Option<String> {
    let cleaned: String = value.chars().filter(|c| !c.is_ascii_whitespace() && !c.is_control()).collect();
    let colon = cleaned.find(':')?;
    if cleaned[..colon].contains(['/', '?', '#']) {
        return None;
    }
    Some(cleaned[..colon].to_string())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ElemAction {
    Write,
    Skip,
    /// Element tags omitted; children are still serialised.
    Unwrap,
}

/// A `<p>` being buffered in ebook mode until we know whether it contains
/// any printable characters. Paragraphs that do not are dropped entirely —
/// authors use empty paragraphs for vertical spacing, which wastes screen
/// space on small e-readers.
struct PendingParagraph {
    buf: Vec<u8>,
    /// `stack` depth when the paragraph started; used to detect its end tag.
    depth: usize,
    has_printable: bool,
}

struct XhtmlSerializer<W: Write> {
    writer: W,
    filter: Option<FilterFn>,
    /// Whether author `class` attributes are kept.
    allow_class: bool,
    stack: Vec<ElemAction>,
    ebook: bool,
    /// Last *written* element at each depth, parallel to `stack`. Filtered
    /// elements never update their parent's entry, so a stripped `<img>`
    /// between two `<p>`s does not count as a sibling.
    last_sibling: Vec<Option<html5ever::LocalName>>,
    pending: Option<PendingParagraph>,
}
impl<W: Write> XhtmlSerializer<W> {
    fn new(writer: W, filter: Option<FilterFn>, ebook: bool, allow_class: bool) -> Self {
        Self {
            writer,
            filter,
            allow_class,
            stack: vec![ElemAction::Write],
            ebook,
            last_sibling: vec![None],
            pending: None,
        }
    }

    /// The current output sink: the pending paragraph's buffer while one is
    /// being held back, the real writer otherwise.
    fn out(&mut self) -> &mut dyn Write {
        match &mut self.pending {
            Some(pending) => &mut pending.buf,
            None => &mut self.writer,
        }
    }

    /// Whether a `<p>` starting now should carry the `first` class: it is the
    /// first written element in its container, or directly follows a block
    /// break element after which indentation conventionally resets.
    fn marks_first(&self, name: &QualName) -> bool {
        if !self.ebook || name.ns != ns!(html) || name.local != local_name!("p") {
            return false;
        }
        match self.last_sibling.last() {
            Some(None) | None => true,
            Some(Some(prev)) => matches!(
                *prev,
                local_name!("hr")
                    | local_name!("h1")
                    | local_name!("h2")
                    | local_name!("h3")
                    | local_name!("h4")
                    | local_name!("h5")
                    | local_name!("h6")
                    | local_name!("blockquote")
                    | local_name!("ul")
                    | local_name!("ol")
                    | local_name!("div")
            ),
        }
    }

    fn is_skipping(&self) -> bool {
        self.stack.last() == Some(&ElemAction::Skip)
    }

    /// Escapes text for valid XHTML output.
    ///
    /// `<` and `>` are escaped unconditionally — XML requires `<` to be escaped
    /// even inside attribute values. `"` is only escaped in attribute mode since
    /// all attributes use double-quote delimiters.
    ///
    /// Note: `'` (`&apos;`) is intentionally not escaped because this serializer
    /// always uses double-quoted attribute values, so single quotes are safe.
    fn write_escaped(&mut self, text: &str, attr_mode: bool) -> IoResult<()> {
        let mut buf = [0u8; 4];
        for c in text.chars() {
            self.out().write_all(match c {
                '&' => b"&amp;",
                '"' if attr_mode => b"&quot;",
                '<' => b"&lt;",
                '>' => b"&gt;",
                '\u{00A0}' => b"&#160;",
                c => c.encode_utf8(&mut buf).as_bytes(),
            })?;
        }
        Ok(())
    }

    fn write_attrs(&mut self, element: &QualName, attrs: &[AttrRef<'_>], mark_first: bool) -> IoResult<()> {
        let mut class_written = false;
        for (name, value) in attrs {
            if !is_allowed_attr(element, name, value) || (!self.allow_class && &*name.local == "class") {
                continue;
            }
            self.out().write_all(b" ")?;
            self.out().write_all(name.local.as_bytes())?;
            self.out().write_all(b"=\"")?;
            self.write_escaped(value, true)?;
            if mark_first && name.ns == ns!() && name.local == local_name!("class") {
                class_written = true;
                if !value.split_ascii_whitespace().any(|class| class == "first") {
                    self.out().write_all(b" first")?;
                }
            }
            self.out().write_all(b"\"")?;
        }
        if mark_first && !class_written {
            self.out().write_all(b" class=\"first\"")?;
        }
        Ok(())
    }
}
impl<W: Write> Serializer for XhtmlSerializer<W> {
    /// Note: only the local element name is written (no namespace prefix).
    /// This is intentional — AO3 body fragments do not contain namespaced
    /// elements, so `xml:`/`svg:` prefixes are not needed for this use case.
    fn start_elem<'a, AttrIter>(&mut self, name: QualName, attrs: AttrIter) -> IoResult<()>
    where
        AttrIter: Iterator<Item = AttrRef<'a>>,
    {
        if self.is_skipping() {
            self.stack.push(ElemAction::Skip);
            self.last_sibling.push(None);
            return Ok(());
        }
        let policy = element_policy(&name);
        if policy == Policy::Drop || self.filter.is_some_and(|f| f(&name)) {
            self.stack.push(ElemAction::Skip);
            self.last_sibling.push(None);
            return Ok(());
        }
        if policy == Policy::Unwrap {
            self.stack.push(ElemAction::Unwrap);
            self.last_sibling.push(None);
            return Ok(());
        }
        let mark_first = self.marks_first(&name);
        // In ebook mode, hold paragraphs back until their content proves
        // printable; a dropped paragraph must not count as a sibling either,
        // so recording it in `last_sibling` is deferred to `end_elem`.
        let starts_pending =
            self.ebook && self.pending.is_none() && name.ns == ns!(html) && name.local == local_name!("p");
        if starts_pending {
            self.pending = Some(PendingParagraph {
                buf: Vec::new(),
                depth: self.stack.len(),
                has_printable: false,
            });
        } else if let Some(entry) = self.last_sibling.last_mut() {
            *entry = Some(name.local.clone());
        }
        let attrs: Vec<_> = attrs.collect();
        self.out().write_all(b"<")?;
        self.out().write_all(name.local.as_bytes())?;
        self.write_attrs(&name, &attrs, mark_first)?;
        if is_void(&name) {
            self.out().write_all(b"/>")?;
            self.stack.push(ElemAction::Skip);
        } else {
            self.out().write_all(b">")?;
            self.stack.push(ElemAction::Write);
        }
        self.last_sibling.push(None);
        Ok(())
    }

    fn end_elem(&mut self, name: QualName) -> IoResult<()> {
        self.last_sibling.pop();
        match self.stack.pop() {
            Some(ElemAction::Write) => {
                self.out().write_all(b"</")?;
                self.out().write_all(name.local.as_bytes())?;
                self.out().write_all(b">")?;
            },
            _ => {},
        }
        if self.pending.as_ref().is_some_and(|pending| pending.depth == self.stack.len()) {
            let pending = self.pending.take().expect("pending paragraph checked above");
            if pending.has_printable {
                if let Some(entry) = self.last_sibling.last_mut() {
                    *entry = Some(local_name!("p"));
                }
                self.writer.write_all(&pending.buf)?;
            }
        }
        Ok(())
    }

    fn write_text(&mut self, text: &str) -> IoResult<()> {
        if self.is_skipping() {
            return Ok(());
        }
        if let Some(pending) = &mut self.pending {
            if text.chars().any(|c| !c.is_whitespace()) {
                pending.has_printable = true;
            }
        }
        self.write_escaped(text, false)
    }

    fn write_comment(&mut self, _text: &str) -> IoResult<()> {
        Ok(())
    }

    fn write_doctype(&mut self, _name: &str) -> IoResult<()> {
        Ok(())
    }

    fn write_processing_instruction(&mut self, _target: &str, _data: &str) -> IoResult<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use scraper::{Html, Selector};

    /// Parse HTML as a document and run `to_xhtml` on the first child of `<body>`.
    fn xhtml(html: &str) -> String {
        let doc = Html::parse_document(html);
        let sel = Selector::parse("body > *").unwrap();
        let el = doc.select(&sel).next().unwrap();
        to_xhtml(&el)
    }

    /// Parse HTML as a document and run `to_offline_xhtml` on the first child of `<body>`.
    fn offline(html: &str) -> String {
        let doc = Html::parse_document(html);
        let sel = Selector::parse("body > *").unwrap();
        let el = doc.select(&sel).next().unwrap();
        to_offline_xhtml(&el)
    }

    #[test]
    fn plain_text_content() {
        assert_eq!(xhtml("<p>hello world</p>"), "hello world");
    }

    #[test]
    fn nested_elements() {
        assert_eq!(xhtml("<div><p>text</p></div>"), "<p>text</p>");
    }

    #[test]
    fn attributes_preserved() {
        assert_eq!(
            xhtml(r#"<div><a href="/works" class="tag">link</a></div>"#),
            r#"<a class="tag" href="/works">link</a>"#,
        );
    }

    #[test]
    fn empty_element() {
        assert_eq!(xhtml("<div></div>"), "");
    }

    #[test]
    fn empty_span_round_trips() {
        assert_eq!(xhtml("<div><span></span></div>"), "<span></span>");
    }

    #[test]
    fn br_self_closed() {
        assert_eq!(xhtml("<div><br></div>"), "<br/>");
    }

    #[test]
    fn hr_self_closed() {
        assert_eq!(xhtml("<div><hr></div>"), "<hr/>");
    }

    #[test]
    fn void_element_with_attributes() {
        assert_eq!(
            xhtml(r#"<div><img alt="a" src="https://example.com/a.png"/></div>"#),
            r#"<img alt="a" src="https://example.com/a.png"/>"#,
        );
    }

    #[test]
    fn ampersand_in_text() {
        assert_eq!(xhtml("<p>A &amp; B</p>"), "A &amp; B");
    }

    #[test]
    fn lt_gt_in_text() {
        assert_eq!(xhtml("<p>1 &lt; 2 &gt; 0</p>"), "1 &lt; 2 &gt; 0");
    }

    #[test]
    fn quote_in_attribute() {
        assert_eq!(
            xhtml(r#"<div><span title="say &quot;hi&quot;">x</span></div>"#),
            r#"<span title="say &quot;hi&quot;">x</span>"#,
        );
    }

    #[test]
    fn nbsp_encoded() {
        // \u{00A0} is a non-breaking space; the parser preserves it from &nbsp;
        assert_eq!(xhtml("<p>\u{00A0}</p>"), "&#160;");
    }

    #[test]
    fn lt_in_attribute_escaped() {
        assert_eq!(xhtml(r#"<div><span title="a&lt;b">y</span></div>"#), r#"<span title="a&lt;b">y</span>"#,);
    }

    #[test]
    fn single_quote_in_attribute_not_escaped() {
        assert_eq!(xhtml(r#"<div><span title="it's">z</span></div>"#), r#"<span title="it's">z</span>"#,);
    }

    #[test]
    fn script_stripped() {
        assert_eq!(offline("<div><script>alert(1)</script></div>"), "");
    }

    #[test]
    fn style_stripped() {
        assert_eq!(offline("<div><style>body{}</style></div>"), "");
    }

    #[test]
    fn img_stripped() {
        assert_eq!(offline(r#"<div><img src="a.png"/></div>"#), "");
    }

    #[test]
    fn iframe_stripped() {
        assert_eq!(offline(r#"<div><iframe src="x"></iframe></div>"#), "");
    }

    #[test]
    fn non_filtered_elements_preserved() {
        assert_eq!(offline("<div><p>keep</p></div>"), "<p>keep</p>");
        assert_eq!(offline("<div><span>ok</span></div>"), "<span>ok</span>");
        assert_eq!(offline(r##"<div><a href="#">link</a></div>"##), r##"<a href="#">link</a>"##,);
    }

    #[test]
    fn nested_content_inside_filtered_stripped() {
        assert_eq!(offline("<div><script><p>hidden</p></script></div>"), "",);
    }

    #[test]
    fn mixed_filtered_and_non_filtered() {
        let result = offline(r#"<div><p>keep</p><script>drop</script><span>also keep</span></div>"#);
        assert_eq!(result, "<p>keep</p><span>also keep</span>");
    }

    #[test]
    fn to_xhtml_preserves_img() {
        let html = r#"<div><img src="https://example.com/photo.jpg"/></div>"#;
        assert_eq!(xhtml(html), r#"<img src="https://example.com/photo.jpg"/>"#);
    }

    #[test]
    fn img_relative_src_dropped() {
        assert_eq!(xhtml(r#"<div><img src="photo.jpg" alt="a"/></div>"#), r#"<img alt="a"/>"#);
    }

    #[test]
    fn to_offline_xhtml_strips_img() {
        let html = r#"<div><img src="photo.jpg"/></div>"#;
        assert_eq!(offline(html), "");
    }

    #[test]
    fn to_xhtml_drops_script() {
        let html = "<div><script>var x=1;</script></div>";
        assert_eq!(xhtml(html), "");
    }

    #[test]
    fn to_offline_xhtml_strips_script() {
        let html = "<div><script>var x=1;</script></div>";
        assert_eq!(offline(html), "");
    }

    #[test]
    fn empty_input() {
        assert_eq!(xhtml("<div></div>"), "");
    }

    #[test]
    fn deeply_nested() {
        assert_eq!(
            xhtml("<div><div><div><div><p>deep</p></div></div></div></div>"),
            "<div><div><div><p>deep</p></div></div></div>",
        );
    }

    #[test]
    fn comments_stripped() {
        assert_eq!(xhtml("<div><!-- comment -->text</div>"), "text");
    }

    #[test]
    fn comments_stripped_offline() {
        assert_eq!(offline("<div><!-- comment -->text</div>"), "text");
    }

    /// Parse HTML as a document and run `to_ebook_xhtml` on the first child of `<body>`.
    fn ebook(html: &str) -> String {
        let doc = Html::parse_document(html);
        let sel = Selector::parse("body > *").unwrap();
        let el = doc.select(&sel).next().unwrap();
        to_ebook_xhtml(&el)
    }

    #[test]
    fn ebook_first_paragraph_marked() {
        assert_eq!(ebook("<div><p>one</p><p>two</p></div>"), r#"<p class="first">one</p><p>two</p>"#);
    }

    #[test]
    fn ebook_paragraph_after_break_elements_marked() {
        assert_eq!(ebook("<div><p>a</p><hr><p>b</p></div>"), r#"<p class="first">a</p><hr/><p class="first">b</p>"#,);
        assert_eq!(
            ebook("<div><p>a</p><h2>t</h2><p>b</p></div>"),
            r#"<p class="first">a</p><h2>t</h2><p class="first">b</p>"#,
        );
        assert_eq!(
            ebook("<div><p>a</p><blockquote><p>q</p></blockquote><p>b</p></div>"),
            r#"<p class="first">a</p><blockquote><p class="first">q</p></blockquote><p class="first">b</p>"#,
        );
        assert_eq!(
            ebook("<div><p>a</p><ul><li>i</li></ul><p>b</p></div>"),
            r#"<p class="first">a</p><ul><li>i</li></ul><p class="first">b</p>"#,
        );
    }

    #[test]
    fn ebook_paragraph_after_inline_sibling_not_marked() {
        assert_eq!(ebook("<div><span>x</span><p>y</p></div>"), r#"<span>x</span><p>y</p>"#,);
    }

    #[test]
    fn ebook_existing_class_appended_not_clobbered() {
        assert_eq!(ebook(r#"<div><p class="fancy">x</p></div>"#), r#"<p class="fancy first">x</p>"#,);
    }

    #[test]
    fn ebook_class_already_first_not_duplicated() {
        assert_eq!(ebook(r#"<div><p class="first">x</p></div>"#), r#"<p class="first">x</p>"#,);
    }

    #[test]
    fn ebook_first_paragraph_in_nested_container_marked() {
        assert_eq!(
            ebook("<div><p>a</p><div><p>b</p><p>c</p></div></div>"),
            r#"<p class="first">a</p><div><p class="first">b</p><p>c</p></div>"#,
        );
    }

    #[test]
    fn ebook_filtered_element_does_not_reset_sibling() {
        assert_eq!(ebook(r#"<div><p>a</p><img src="x.png"><p>b</p></div>"#), r#"<p class="first">a</p><p>b</p>"#,);
    }

    #[test]
    fn ebook_whitespace_text_nodes_ignored() {
        assert_eq!(ebook("<div>\n<p>a</p>\n<p>b</p>\n</div>"), "\n<p class=\"first\">a</p>\n<p>b</p>\n",);
    }

    #[test]
    fn ebook_empty_paragraphs_removed() {
        assert_eq!(ebook("<div><p> </p></div>"), "");
        assert_eq!(ebook("<div><p>\u{00A0}</p></div>"), "");
        assert_eq!(ebook("<div><p><br/></p></div>"), "");
        assert_eq!(ebook("<div><p><em> </em></p></div>"), "");
        assert_eq!(ebook(r#"<div><p class="spacer"> </p></div>"#), "");
    }

    #[test]
    fn ebook_paragraph_with_text_in_nested_element_kept() {
        assert_eq!(ebook("<div><p><strong>x</strong></p></div>"), r#"<p class="first"><strong>x</strong></p>"#);
    }

    #[test]
    fn ebook_removed_paragraph_does_not_count_as_sibling() {
        assert_eq!(ebook("<div><hr/><p>\u{00A0}</p><p>text</p></div>"), r#"<hr/><p class="first">text</p>"#,);
        assert_eq!(ebook("<div><p> </p><p>text</p></div>"), r#"<p class="first">text</p>"#,);
    }

    #[test]
    fn ebook_paragraph_with_only_filtered_content_removed() {
        assert_eq!(ebook(r#"<div><p><img src="x.png"/></p></div>"#), "");
        assert_eq!(ebook("<div><p><script>x</script></p></div>"), "");
    }

    #[test]
    fn offline_keeps_empty_paragraphs() {
        assert_eq!(offline("<div><p> </p></div>"), "<p> </p>");
        assert_eq!(offline("<div><p>\u{00A0}</p></div>"), "<p>&#160;</p>");
    }

    #[test]
    fn ebook_offline_filtering_still_applies() {
        assert_eq!(ebook("<div><script>alert(1)</script><p>x</p></div>"), r#"<p class="first">x</p>"#);
    }

    #[test]
    fn event_handler_attributes_dropped() {
        assert_eq!(
            xhtml(r#"<div><p onclick="alert(1)" ONMOUSEOVER="x" class="a">t</p></div>"#),
            r#"<p class="a">t</p>"#
        );
    }

    #[test]
    fn non_ascii_attribute_names_do_not_panic() {
        assert_eq!(xhtml(r#"<div><p éx="1" oné="2">t</p></div>"#), "<p>t</p>");
    }

    fn summary(html: &str) -> String {
        let doc = Html::parse_document(html);
        let sel = Selector::parse("body > *").unwrap();
        to_summary_xhtml(&doc.select(&sel).next().unwrap())
    }

    #[test]
    fn summary_drops_class() {
        assert_eq!(
            summary(r#"<div><p class="button-secondary">t <span class="hint">u</span></p></div>"#),
            "<p>t <span>u</span></p>"
        );
        assert_eq!(offline(r#"<div><p class="a">t</p></div>"#), r#"<p class="a">t</p>"#);
    }

    #[test]
    fn unknown_elements_unwrapped() {
        assert_eq!(xhtml(r#"<div><font color="red">a</font><section><p>b</p></section></div>"#), "a<p>b</p>");
    }

    #[test]
    fn foreign_namespaces_dropped_with_contents() {
        assert_eq!(xhtml(r#"<div><svg><script>alert(1)</script></svg>x</div>"#), "x");
        assert_eq!(
            xhtml(
                r#"<div><svg><a><animate attributeName="href" to="javascript:alert(1)"/><text>t</text></a></svg>y</div>"#
            ),
            "y"
        );
        assert_eq!(xhtml(r#"<div><math><mtext><style>p{}</style></mtext></math>z</div>"#), "z");
    }

    #[test]
    fn style_and_id_dropped() {
        assert_eq!(
            xhtml(
                r#"<div><p id="x" style="background:url(https://tracker.example/p.png)">t</p><style>p{}</style></div>"#
            ),
            "<p>t</p>"
        );
    }

    #[test]
    fn link_protocols_follow_ao3() {
        for href in [
            "https://a.example/",
            "http://a.example/",
            "ftp://a.example/",
            "mailto:a@example.com",
            "/works/1",
            "#fn1",
        ] {
            let html = format!(r#"<div><a href="{href}">x</a></div>"#);
            assert_eq!(xhtml(&html), format!(r#"<a href="{href}">x</a>"#), "{href}");
        }
        assert_eq!(xhtml(r#"<div><blockquote cite="mailto:a@b">q</blockquote></div>"#), "<blockquote>q</blockquote>");
    }

    #[test]
    fn script_urls_dropped() {
        for url in [
            "javascript:alert(1)",
            "  JaVa\tScRiPt:alert(1)",
            "vbscript:x",
            "data:text/html,<b>x</b>",
        ] {
            let html = format!(r#"<div><a href="{url}" title="t">x</a></div>"#);
            assert_eq!(xhtml(&html), r#"<a title="t">x</a>"#, "{url}");
        }
    }

    #[test]
    fn safe_urls_kept() {
        assert_eq!(
            xhtml(r#"<div><a href="https://archiveofourown.org/works/1">x</a></div>"#),
            r#"<a href="https://archiveofourown.org/works/1">x</a>"#
        );
        assert_eq!(xhtml(r##"<div><a href="#note">x</a></div>"##), r##"<a href="#note">x</a>"##);
        assert_eq!(xhtml(r#"<div><a title="javascript:">x</a></div>"#), r#"<a title="javascript:">x</a>"#);
    }

    #[test]
    fn first_class_added_when_unsafe_attribute_dropped() {
        assert_eq!(ebook(r#"<div><p onclick="x">t</p></div>"#), r#"<p class="first">t</p>"#);
    }

    #[test]
    fn awful_user_generated_content() {
        let html5 = r#"<div id=wrapper">
<H1>VERY LOUD HEADING</h1>
<div>
<p>Something, something<br  > &amp; <b class=test>something</b>&hellip;</p>
<p>Unclosed paragraph tag.
</div>
<img src="data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iODAwIiBoZWlnaHQ9IjgwMCIgdmlld0JveD0iMCAwIDMyIDMyIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxwYXRoIGQ9Ik0wIDJ2MjJoMzJWMnptMiAyaDI4djE3SDJ6IiBzdHlsZT0ib3BhY2l0eToxO2ZpbGw6IzM3MzczNztmaWxsLW9wYWNpdHk6MTtzdHJva2U6bm9uZSIvPjxwYXRoIHN0eWxlPSJvcGFjaXR5OjE7ZmlsbDojMzczNzM3O2ZpbGwtb3BhY2l0eToxO3N0cm9rZTpub25lIiBkPSJNMTMgMTExMy41Mmg2djZoLTZ6IiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwIC0xMDkwLjUyKSIvPjxwYXRoIHN0eWxlPSJvcGFjaXR5OjE7ZmlsbDojMzczNzM3O2ZpbGwtb3BhY2l0eToxO3N0cm9rZTpub25lO3N0cm9rZS13aWR0aDoxLjEzMzg5MzM3IiBkPSJNNyAxMTE4LjUyaDE4djJIN3oiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDAgLTEwOTAuNTIpIi8+PHBhdGggc3R5bGU9Im9wYWNpdHk6MTt2ZWN0b3ItZWZmZWN0Om5vbmU7ZmlsbDojMzczNzM3O2ZpbGwtb3BhY2l0eTouMjUwOTgwNDE7c3Ryb2tlOm5vbmU7c3Ryb2tlLXdpZHRoOjI7c3Ryb2tlLWxpbmVjYXA6YnV0dDtzdHJva2UtbGluZWpvaW46YmV2ZWw7c3Ryb2tlLW1pdGVybGltaXQ6NDtzdHJva2UtZGFzaGFycmF5Om5vbmU7c3Ryb2tlLWRhc2hvZmZzZXQ6My4yMDAwMDAwNTtzdHJva2Utb3BhY2l0eToxIiBkPSJNMiAxMDk0LjUyaDI4djE3SDJ6IiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwIC0xMDkwLjUyKSIvPjwvc3ZnPg==" width=100 height=100 alt='Screen'>
</div>"#;
        let expected = r#"
<h1>VERY LOUD HEADING</h1>
<div>
<p>Something, something<br/> &amp; <b class="test">something</b>…</p>
<p>Unclosed paragraph tag.
</p></div>
        "#;
        assert_eq!(offline(html5).trim(), expected.trim());
    }
}
