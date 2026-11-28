//! CSS custom properties (variables) for rendered documents.
//!
//! [`CssVariables`] is rendered as a `<style>` block setting `:root` custom
//! properties prefixed with `--meta-`. These are injected alongside stylesheets
//! so that CSS rules can reference work metadata (title, word count, etc.)
//! without template preprocessing.

#[cfg(feature = "metadata")]
use rawr_extract::models::Metadata;
use rslug::slugify;
use std::collections::HashMap;
use std::fmt::{Display, Formatter, Result as FmtResult};

/// A set of CSS custom properties injected as `:root` variables.
///
/// Each entry becomes `--meta-{key}: "{value}"` in a `<style>` block.
/// Values are escaped per the [W3C CSS string token grammar][spec].
///
/// [spec]: https://www.w3.org/TR/css-syntax-3/#consume-string-token
pub struct CssVariables {
    variables: HashMap<String, String>,
}

impl CssVariables {
    /// Creates a new set of CSS variables from any map-like type.
    pub fn new(map: impl Into<HashMap<String, String>>) -> Self {
        Self { variables: map.into() }
    }
}
impl<K: Into<String>, V: Into<String>> FromIterator<(K, V)> for CssVariables {
    fn from_iter<T: IntoIterator<Item = (K, V)>>(iter: T) -> Self {
        let variables = iter.into_iter().map(|(k, v)| (k.into(), v.into())).collect();
        Self { variables }
    }
}
/// Converts work [`Metadata`] into CSS variables for use in stylesheets.
///
/// Populates keys like `work-id`, `words`, `rating`, `published`, etc.
/// Numeric values are formatted with comma separators for display.
#[cfg(feature = "metadata")]
impl From<&Metadata> for CssVariables {
    fn from(m: &Metadata) -> Self {
        /// Format a number with comma separators: 21837 → "21,837"
        fn human_number(n: u64) -> String {
            let s = n.to_string();
            let mut result = String::new();
            for (i, c) in s.chars().rev().enumerate() {
                if i > 0 && i % 3 == 0 {
                    result.insert(0, ',');
                }
                result.insert(0, c);
            }
            result
        }
        let variables = [
            ("work-id", m.work_id.to_string()),
            ("summary", m.summary.as_deref().map(xhtml_to_text).unwrap_or_default()),
            ("words", human_number(m.words)),
            ("chapters-written", m.chapters.written.to_string()),
            ("chapters-total", m.chapters.total.map_or("?".into(), |t| t.to_string())),
            ("rating", m.rating.map_or_else(String::new, |r| r.as_str().into())),
            ("published", m.published.to_string()),
            ("updated", m.last_modified.to_string()),
        ];
        variables.into_iter().collect()
    }
}
impl Display for CssVariables {
    fn fmt(&self, f: &mut Formatter<'_>) -> FmtResult {
        writeln!(f, "<style>\n:root {{")?;
        for (key, value) in self.variables.iter() {
            writeln!(f, "    --meta-{}: \"{}\";", slugify!(key), css_escape_string(value))?;
        }
        write!(f, "}}\n</style>")
    }
}

/// Reduce a sanitised XHTML fragment (such as a work summary) to plain text.
///
/// Block elements become paragraph breaks and `<br/>` a line break; other
/// tags are dropped. Only the entities `rawr-xhtml` emits are decoded.
#[cfg(feature = "metadata")]
fn xhtml_to_text(xhtml: &str) -> String {
    fn push_text(out: &mut String, raw: &str) {
        let decoded = raw
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#160;", "\u{a0}")
            .replace("&amp;", "&");
        for (index, word) in decoded.split_ascii_whitespace().enumerate() {
            let at_line_start = out.is_empty() || out.ends_with('\n');
            let space_before = index > 0 || decoded.starts_with(|c: char| c.is_ascii_whitespace());
            if space_before && !at_line_start && !out.ends_with(' ') {
                out.push(' ');
            }
            out.push_str(word);
        }
        if decoded.ends_with(|c: char| c.is_ascii_whitespace()) && !out.is_empty() && !out.ends_with(['\n', ' ']) {
            out.push(' ');
        }
    }
    fn push_break(out: &mut String, newlines: usize) {
        out.truncate(out.trim_end_matches(' ').len());
        if out.is_empty() {
            return;
        }
        let existing = out.len() - out.trim_end_matches('\n').len();
        out.extend(std::iter::repeat_n('\n', newlines.saturating_sub(existing)));
    }
    let mut out = String::new();
    let mut rest = xhtml;
    while let Some(start) = rest.find('<') {
        push_text(&mut out, &rest[..start]);
        let Some(length) = rest[start..].find('>') else {
            rest = "";
            break;
        };
        let name: String = rest[start + 1..start + length]
            .trim_start_matches('/')
            .chars()
            .take_while(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase();
        match name.as_str() {
            "br" => push_break(&mut out, 1),
            "p" | "div" | "blockquote" | "ul" | "ol" | "li" | "hr" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                push_break(&mut out, 2)
            },
            _ => {},
        }
        rest = &rest[start + length + 1..];
    }
    push_text(&mut out, rest);
    out.trim().to_string()
}

/// https://www.w3.org/TR/css-syntax-3/#consume-string-token
fn css_escape_string(value: impl AsRef<str>) -> String {
    value
        .as_ref()
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\a ")
        .replace('\r', "\\d ")
        .replace('\x0C', "\\c ")
        .replace('\0', "\\fffd ")
}

#[cfg(all(test, feature = "metadata"))]
mod xhtml_text_tests {
    use super::xhtml_to_text;

    #[test]
    fn paragraphs_become_blank_lines() {
        assert_eq!(xhtml_to_text("<p>One <em>two</em>.</p>\n<p>Three</p>"), "One two.\n\nThree");
    }

    #[test]
    fn line_breaks_and_entities() {
        assert_eq!(xhtml_to_text("<p>a &amp; b<br/>c &lt;3&#160;&quot;d&quot;</p>"), "a & b\nc <3\u{a0}\"d\"");
    }

    #[test]
    fn nested_blocks_collapse_breaks() {
        assert_eq!(xhtml_to_text("<blockquote><p>Quote</p></blockquote><p>After</p>"), "Quote\n\nAfter");
    }

    #[test]
    fn plain_text_passes_through() {
        assert_eq!(xhtml_to_text("Just  text"), "Just text");
    }
}
