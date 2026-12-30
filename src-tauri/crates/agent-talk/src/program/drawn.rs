use std::fmt;

/// One place of the screen, as the terminal holds it.
#[derive(Clone, Copy)]
pub struct DrawnCell<'a> {
    /// Empty where nothing was drawn.
    pub letter: &'a str,
    /// The second half of a letter that takes two places.
    pub ends_a_wide_letter: bool,
    pub is_dim: bool,
    pub is_inverse: bool,
}

pub struct DrawnRow<'a>(pub Vec<DrawnCell<'a>>);

impl DrawnRow<'_> {
    pub fn text(&self) -> String {
        let letters = self.0.iter().map(|cell| match cell.letter {
            "" if cell.ends_a_wide_letter => "",
            "" => " ",
            letter => letter,
        });
        letters.collect()
    }
}

/// All that is drawn, with one space for each gap: a narrow screen breaks a sentence anywhere between two words.
pub fn in_one_line(rows: &[DrawnRow<'_>]) -> String {
    let rows: Vec<String> = rows.iter().map(DrawnRow::text).collect();
    let words: Vec<&str> = rows.iter().flat_map(|row| row.split_whitespace()).collect();
    words.join(" ")
}

#[derive(Clone, PartialEq, Eq)]
pub enum Look {
    /// Its placeholder may be drawn there.
    EmptyLine,
    /// What stands there. Its spaces mean nothing.
    Words(String),
    /// Words of which some rows are not drawn: all of them are in a terminal of `lacks_rows` rows more.
    PartOfWords {
        lacks_rows: u16,
    },
    Menu,
    NotFound,
}

impl Look {
    /// Whether the input line is there, whatever stands in it.
    #[must_use]
    pub const fn is_the_line(&self) -> bool {
        matches!(
            self,
            Self::EmptyLine | Self::Words(_) | Self::PartOfWords { .. }
        )
    }
}

/// Never what stands there, which is the person's.
impl fmt::Debug for Look {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::EmptyLine => "EmptyLine",
            Self::Words(_) => "Words",
            Self::PartOfWords { .. } => "PartOfWords",
            Self::Menu => "Menu",
            Self::NotFound => "NotFound",
        })
    }
}

/// What one Escape would do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Escape {
    StopsTheTurn,
    /// It may do something else, as leaving a mode of the line.
    NotKnown,
}

pub struct InputLine {
    pub look: Look,
    pub escape: Escape,
    /// How many rows below it look like a list to choose from, as of files after a `@`.
    pub listed: usize,
}
