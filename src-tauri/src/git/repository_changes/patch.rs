//! One file's patch, as Git prints it, taken apart into its places and their lines.

/// What the head of a patch says of the file, and what stands under it.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Patch {
    /// The modes it names, a changed one before and after.
    modes: Vec<String>,
    /// Git compared no lines.
    pub(super) is_binary: bool,
    pub(super) places: Vec<Place>,
}

/// One changed place with the lines around it.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Place {
    /// The number of its first line before and after.
    pub(super) old: usize,
    pub(super) new: usize,
    pub(super) lines: Vec<(Sign, String)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Sign {
    Same,
    Removed,
    Added,
}

/// The pointer Git keeps in place of a file that LFS holds.
const POINTER: &str = "version https://git-lfs.github.com/spec/";

impl Patch {
    /// Reads `patch` line by line; what is no part of the format is passed over.
    pub(super) fn read(patch: &str) -> Self {
        let mut read = Self::default();
        let mut is_in_a_place = false;
        for line in patch.split('\n') {
            let line = line.strip_suffix('\r').unwrap_or(line);
            if let Some(place) = place(line) {
                read.places.push(place);
                is_in_a_place = true;
                continue;
            }
            if line.starts_with("diff --git ") {
                is_in_a_place = false;
            }
            if !is_in_a_place {
                read.head_line(line);
                continue;
            }
            let sign = match line.bytes().next() {
                Some(b' ') => Sign::Same,
                Some(b'-') => Sign::Removed,
                Some(b'+') => Sign::Added,
                // No newline at the end of the file, which is no line of it.
                _ => continue,
            };
            let text = line.get(1..).unwrap_or_default().to_string();
            if let Some(place) = read.places.last_mut() {
                place.lines.push((sign, text));
            }
        }
        read
    }

    fn head_line(&mut self, line: &str) {
        for start in [
            "old mode ",
            "new mode ",
            "deleted file mode ",
            "new file mode ",
        ] {
            self.modes
                .extend(line.strip_prefix(start).map(str::to_string));
        }
        if let Some(ids) = line.strip_prefix("index ") {
            let mode = ids.split_once(' ').map(|(_, mode)| mode.to_string());
            self.modes.extend(mode);
        }
        self.is_binary |= line.starts_with("Binary files ");
    }

    fn has_mode(&self, wanted: &str) -> bool {
        self.modes.iter().any(|mode| mode == wanted)
    }

    pub(super) fn is_submodule(&self) -> bool {
        self.has_mode("160000")
    }

    pub(super) fn is_link(&self) -> bool {
        self.has_mode("120000")
    }

    /// Only who may run the file changed.
    pub(super) fn is_mode_alone(&self) -> bool {
        self.places.is_empty() && !self.is_binary && self.modes.len() == 2
    }

    pub(super) fn is_pointer(&self) -> bool {
        let first = self.places.first();
        first.is_some_and(|place| {
            place.old.max(place.new) == 1
                && place
                    .lines
                    .iter()
                    .take(2)
                    .any(|(_, text)| text.starts_with(POINTER))
        })
    }

    /// Its removed and added lines.
    pub(super) fn changed(&self) -> usize {
        let lines = self.places.iter().flat_map(|place| &place.lines);
        lines.filter(|(sign, _)| *sign != Sign::Same).count()
    }
}

/// `@@ -old,count +new,count @@ words`.
fn place(line: &str) -> Option<Place> {
    let (ranges, _) = line.strip_prefix("@@ -")?.split_once(" @@")?;
    let (old, new) = ranges.split_once(" +")?;
    let first = |range: &str| range.split(',').next()?.parse().ok();
    Some(Place {
        old: first(old)?,
        new: first(new)?,
        lines: Vec::new(),
    })
}
