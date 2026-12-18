//! Word counting for works that AO3 exported without a word count.
//!
//! A port of AO3's `WordCounter` (otwarchive, `lib/word_counter.rb`). Count
//! each text node on its own, as AO3 does.

/// Counts the words in one text node.
///
/// - `--` separates two words.
/// - Apostrophes and hyphens are removed, so `one-word` and `one's` are one word each.
/// - Each Han, Hiragana, Katakana and Thai character is one word.
/// - Each other run of word characters is one word.
///
/// AO3 uses the Unicode tables for scripts and word characters. This uses
/// `std` only, so rare characters can give a small difference.
pub(crate) fn count_words(text: &str) -> u64 {
    let mut count = 0;
    let mut in_word = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '-' if chars.peek() == Some(&'-') => {
                chars.next();
                in_word = false;
            },
            '-' | '\'' | '’' | '‘' => {},
            c if is_counted_per_character(c) => {
                count += 1;
                in_word = false;
            },
            c if is_word_character(c) => {
                if !in_word {
                    count += 1;
                }
                in_word = true;
            },
            _ => in_word = false,
        }
    }
    count
}

fn is_counted_per_character(c: char) -> bool {
    matches!(c,
        // Han
        '\u{2E80}'..='\u{2FDF}' | '\u{3005}' | '\u{3007}' | '\u{3021}'..='\u{3029}' | '\u{3038}'..='\u{303B}'
        | '\u{3400}'..='\u{4DBF}' | '\u{4E00}'..='\u{9FFF}' | '\u{F900}'..='\u{FAFF}' | '\u{20000}'..='\u{323AF}'
        // Hiragana
        | '\u{3041}'..='\u{3096}' | '\u{309D}'..='\u{309F}'
        // Katakana
        | '\u{30A1}'..='\u{30FA}' | '\u{30FD}'..='\u{30FF}' | '\u{31F0}'..='\u{31FF}' | '\u{32D0}'..='\u{32FE}'
        | '\u{3300}'..='\u{3357}' | '\u{FF66}'..='\u{FF6F}' | '\u{FF71}'..='\u{FF9D}'
        // Thai
        | '\u{0E01}'..='\u{0E3A}' | '\u{0E40}'..='\u{0E5B}'
    )
}

fn is_word_character(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || matches!(c, '\u{0300}'..='\u{036F}')
}

#[cfg(test)]
mod tests {
    use super::*;
    use rstest::rstest;

    #[rstest]
    #[case("", 0)]
    #[case("  ...  ", 0)]
    #[case("Hello, world!", 2)]
    #[case("one-word and one's", 3)]
    #[case("‘quoted’ it’s", 2)]
    #[case("one--two", 2)]
    #[case("a---b", 2)]
    #[case("it's 5 o'clock", 3)]
    #[case("snake_case", 1)]
    #[case("cafe\u{301} au lait", 3)]
    #[case("日本語のテキスト", 8)]
    #[case("I love 東京", 4)]
    #[case("สวัสดี", 6)]
    fn counts_like_ao3(#[case] text: &str, #[case] expected: u64) {
        assert_eq!(count_words(text), expected);
    }
}
