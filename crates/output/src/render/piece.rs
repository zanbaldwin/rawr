use crate::Render;
use console::Style;
use std::borrow::{Borrow, Cow};

/// How a [`Piece`] reacts to a width limit during rendering.
pub enum Flexibility {
    /// Never truncated; the piece always renders at its full display width.
    Fixed,
    /// May be shortened with an ellipsis down to the given minimum display columns.
    Truncatable(usize),
}

/// A styled text fragment, the unit a [`Line`](crate::Line) is built from.
///
/// # Examples
///
/// ```
/// use rawr_output::{Line, Piece, Render, PALETTE};
/// let line = Line::new([
///     Piece::fixed("hello", &PALETTE.heading),
///     Piece::space(),
///     Piece::plain("world"),
/// ]);
/// // Without colour, styling is dropped and pieces render verbatim.
/// assert_eq!(&*line.render(None, false), "hello world");
/// ```
pub struct Piece<'a> {
    pub(crate) text: Cow<'a, str>,
    pub(crate) style: Style,
    pub(crate) flex: Flexibility,
}
impl<'a> Piece<'a> {
    /// A styled piece that is never truncated.
    pub fn fixed(text: impl Into<Cow<'a, str>>, style: impl Borrow<Style>) -> Self {
        Self {
            text: without_controls(text.into()),
            style: style.borrow().clone(),
            flex: Flexibility::Fixed,
        }
    }

    /// A piece that may shrink with an ellipsis, but never below `min_width`
    /// display columns.
    pub fn flex(text: impl Into<Cow<'a, str>>, style: impl Borrow<Style>, min_width: usize) -> Self {
        Self {
            text: without_controls(text.into()),
            style: style.borrow().clone(),
            flex: Flexibility::Truncatable(min_width),
        }
    }

    /// A single unstyled space, for separating pieces on a [`Line`](crate::Line).
    pub fn space() -> Self {
        Self::plain(" ")
    }

    /// An unstyled piece that is never truncated.
    pub fn plain(text: impl Into<Cow<'a, str>>) -> Self {
        Self {
            text: without_controls(text.into()),
            style: Style::new(),
            flex: Flexibility::Fixed,
        }
    }

    /// The piece's display width in columns, measured ANSI-aware via the
    /// `console` crate.
    pub(crate) fn width(&self) -> usize {
        console::measure_text_width(&self.text)
    }
}

/// Replaces each control character with U+FFFD. Pieces often hold text from
/// files (titles, paths, error messages), and an escape sequence in that text
/// would otherwise reach the terminal.
fn without_controls(text: Cow<'_, str>) -> Cow<'_, str> {
    if text.chars().any(char::is_control) {
        Cow::Owned(text.chars().map(|c| if c.is_control() { '\u{FFFD}' } else { c }).collect())
    } else {
        text
    }
}

/// `(text,)` builds a [`plain`](Piece::plain) piece.
impl<'a, S> From<(S,)> for Piece<'a>
where
    S: Into<Cow<'a, str>>,
{
    fn from(value: (S,)) -> Self {
        Self::plain(value.0)
    }
}
/// `(text, style)` builds a [`fixed`](Piece::fixed) piece.
impl<'a, S, Y> From<(S, Y)> for Piece<'a>
where
    S: Into<Cow<'a, str>>,
    Y: Borrow<Style>,
{
    fn from(value: (S, Y)) -> Self {
        Self::fixed(value.0, value.1)
    }
}
/// `(text, style, width)` builds a [`flex`](Piece::flex) piece when `width` is
/// `Some`, otherwise a [`fixed`](Piece::fixed) one.
impl<'a, S, Y, W> From<(S, Y, W)> for Piece<'a>
where
    S: Into<Cow<'a, str>>,
    Y: Borrow<Style>,
    W: Into<Option<usize>>,
{
    fn from(value: (S, Y, W)) -> Self {
        let width = value.2.into();
        match width {
            Some(w) => Self::flex(value.0, value.1, w),
            None => Self::fixed(value.0, value.1),
        }
    }
}

/// Renders the piece. A truncatable piece that exceeds `width` is shortened with
/// a `…` ellipsis; when even its minimum will not fit the result is an empty
/// string. The style is applied (with forced styling) only when `colour` is true.
impl<'a> Render<'a> for Piece<'a> {
    fn render(&'a self, width: Option<usize>, colour: bool) -> Cow<'a, str> {
        let text = match (width, &self.flex) {
            (Some(max), Flexibility::Truncatable(min)) if self.width() > max => {
                if *min > max {
                    return Cow::Borrowed("");
                }
                console::truncate_str(&self.text, max, "…")
            },
            _ => Cow::Borrowed(self.text.as_ref()),
        };
        if colour { Cow::Owned(self.style.apply_to(text.as_ref()).force_styling(true).to_string()) } else { text }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn control_characters_are_replaced() {
        let piece = Piece::plain("title\u{1b}]52;c;aGk=\u{7}\nend");
        assert_eq!(piece.text, "title\u{FFFD}]52;c;aGk=\u{FFFD}\u{FFFD}end");
        assert!(matches!(Piece::plain("plain text").text, Cow::Borrowed(_)));
    }

    #[test]
    fn plain_creates_fixed_piece_with_default_style() {
        let piece = Piece::plain("hello");
        assert_eq!(piece.text, "hello");
        assert!(matches!(piece.flex, Flexibility::Fixed));
    }

    #[test]
    fn space_creates_plain_space_piece() {
        let piece = Piece::space();
        assert_eq!(piece.text, " ");
        assert!(matches!(piece.flex, Flexibility::Fixed));
    }

    #[test]
    fn fixed_creates_fixed_piece_with_given_style() {
        let style = Style::new().bold();
        let piece = Piece::fixed("hello", &style);
        assert_eq!(piece.text, "hello");
        assert!(matches!(piece.flex, Flexibility::Fixed));
    }

    #[test]
    fn flex_creates_truncatable_piece_with_given_style_and_min_width() {
        let style = Style::new().bold();
        let piece = Piece::flex("hello", &style, 3);
        assert_eq!(piece.text, "hello");
        assert!(matches!(piece.flex, Flexibility::Truncatable(3)));
    }

    #[test]
    fn from_1_tuple_creates_plain_piece() {
        let piece: Piece = ("hello",).into();
        assert_eq!(piece.text, "hello");
        assert!(matches!(piece.flex, Flexibility::Fixed));
    }

    #[test]
    fn from_2_tuple_creates_fixed_piece() {
        let style = Style::new().bold();
        let piece: Piece = ("hello", &style).into();
        assert_eq!(piece.text, "hello");
        assert!(matches!(piece.flex, Flexibility::Fixed));
    }

    #[test]
    fn from_3_tuple_with_direct_width_creates_flex_piece() {
        let style = Style::new().bold();
        let piece: Piece = ("hello", &style, 4).into();
        assert_eq!(piece.text, "hello");
        assert!(matches!(piece.flex, Flexibility::Truncatable(4)));
    }

    #[test]
    fn from_3_tuple_with_some_width_creates_flex_piece() {
        let style = Style::new().bold();
        let piece: Piece = ("hello", &style, Some(4usize)).into();
        assert_eq!(piece.text, "hello");
        assert!(matches!(piece.flex, Flexibility::Truncatable(4)));
    }

    #[test]
    fn from_3_tuple_with_none_width_creates_fixed_piece() {
        let style = Style::new().bold();
        let piece: Piece = ("hello", &style, None::<usize>).into();
        assert_eq!(piece.text, "hello");
        assert!(matches!(piece.flex, Flexibility::Fixed));
    }

    #[test]
    fn render_fixed_no_width_no_colour_returns_text() {
        let piece = Piece::plain("hello");
        assert_eq!(piece.render(None, false), "hello");
    }

    #[test]
    fn render_fixed_with_width_no_colour_never_truncates() {
        let piece = Piece::plain("hello world");
        assert_eq!(piece.render(Some(5), false), "hello world");
    }

    #[test]
    fn render_truncatable_no_width_no_colour_returns_text() {
        let piece = Piece::flex("hello world", Style::new(), 3);
        assert_eq!(piece.render(None, false), "hello world");
    }

    #[test]
    fn render_truncatable_text_fits_within_width() {
        let piece = Piece::flex("hello", Style::new(), 3);
        assert_eq!(piece.render(Some(20), false), "hello");
    }

    #[test]
    fn render_truncatable_text_exceeds_width_truncates() {
        let piece = Piece::flex("hello world", Style::new(), 3);
        let rendered = piece.render(Some(5), false);
        assert!(rendered.len() <= "hello world".len());
        assert!(rendered.contains("…") || rendered.len() <= 5);
        assert_eq!(console::measure_text_width(&rendered), 5);
    }

    #[test]
    fn render_truncatable_min_width_exceeds_max_returns_empty() {
        let piece = Piece::flex("hello world", Style::new(), 10);
        let rendered = piece.render(Some(5), false);
        assert_eq!(rendered, "");
    }

    #[test]
    fn render_no_colour_returns_unstyled_text() {
        let style = Style::new().bold();
        let piece = Piece::fixed("hello", &style);
        assert_eq!(piece.render(None, false), "hello");
    }

    #[test]
    fn render_with_colour_returns_styled_text() {
        let style = Style::new().bold();
        let piece = Piece::fixed("hello", &style);
        let rendered = piece.render(None, true);
        assert_ne!(rendered, "hello");
        assert!(rendered.contains("hello"));
    }
}
