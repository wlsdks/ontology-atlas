//! The form of lines of code, to draw them small: where each starts and how long it is, and no letter of it.

use crate::standing::Run;

/// Lines of one reason that are drawn.
pub const MOST_SHAPES: usize = 420;
const COLUMNS_OF_A_TAB: usize = 4;

/// In columns. A blank line has no length.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LineShape {
    pub indent: u8,
    pub length: u8,
}

impl LineShape {
    fn of(line: &str) -> Self {
        let text = line.trim_start();
        let blanks = line
            .chars()
            .take(line.chars().count() - text.chars().count());
        let indent = blanks.map(|blank| match blank {
            '\t' => COLUMNS_OF_A_TAB,
            _ => 1,
        });
        Self {
            indent: columns(indent.sum()),
            length: columns(text.trim_end().chars().count()),
        }
    }
}

fn columns(count: usize) -> u8 {
    u8::try_from(count).unwrap_or(u8::MAX)
}

/// Of the lines of each file's runs, which are in the order of their lines. O(the text of those files).
pub(crate) fn shapes_of(by_file: &[&[Run]], texts: &[Option<Vec<u8>>]) -> Vec<LineShape> {
    let mut shapes: Vec<LineShape> = Vec::new();
    for of_file in by_file.iter().copied() {
        let Some(Some(text)) = of_file.first().and_then(|run| texts.get(run.file)) else {
            continue;
        };
        let text = String::from_utf8_lossy(text);
        let mut lines = (1_u64..).zip(text.lines()).peekable();
        for run in of_file {
            while lines.next_if(|(at, _)| *at < run.first).is_some() {}
            while let Some((_, line)) = lines.next_if(|(at, _)| *at < run.first + run.count) {
                if shapes.len() == MOST_SHAPES {
                    return shapes;
                }
                shapes.push(LineShape::of(line));
            }
        }
    }
    shapes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shape_is_where_a_line_starts_and_how_long_it_is() {
        let text = b"fn a() {\n\t  go(\"\xc3\xa9\");  \n\n}\n".to_vec();
        let run = |first, count| Run {
            file: 0,
            first,
            count,
        };
        let drawn = |runs: &[Run]| -> Vec<(u8, u8)> {
            let shapes = shapes_of(&[runs], &[Some(text.clone())]);
            shapes.iter().map(|one| (one.indent, one.length)).collect()
        };
        assert_eq!(drawn(&[run(1, 4)]), [(0, 8), (6, 8), (0, 0), (0, 1)]);
        assert_eq!(drawn(&[run(2, 1), run(4, 9)]), [(6, 8), (0, 1)]);
        assert!(shapes_of(&[&[run(1, 1)]], &[None]).is_empty());
    }
}
