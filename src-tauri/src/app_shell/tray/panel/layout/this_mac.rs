//! The sunken ground at the foot of the rows, and what this Mac spends in it: two bars, the disk, the heat
//! and the ports. Numbers are points from the left edge of a row.

use super::super::leaders::{Figures, cores, gigabytes, in_gigabytes};
use super::super::words::Said;
use super::super::words::this_mac::OfMac;
use super::{
    Area, BELOW_UNFOLDED, BESIDE_LABEL, Bar, Figure, Ground, Group, Ink, LABEL_LEFT, LINE, Name,
    ONE_LINE, PADDING, Part, Press, ROW_WIDTH, Session, Shape, Shown, Style, TEXT_LEFT, TEXT_RIGHT,
    Text, UNFOLDED, WORKTREE_AT_LEAST, Writer, read_aloud, rect, scrolled, text,
};
use crate::app_shell::this_mac::{Celsius, Heat, Judged, Load};
use crate::work_status::build_output::DiskRoom;
use crate::work_status::overview::{By, Held, Overview, PortLine, Runs};
use machine_calls::macos::sensors::Fan;
use machine_calls::resources::Pressure;
use objc2_foundation::NSRect;

/// A line, a bar below it, and the air around both that takes the pointer.
const BARRED: f64 = 43.0;
const BARRED_LINE_TOP: f64 = 7.0;
const BAR_TOP: f64 = BARRED_LINE_TOP + LINE + 5.0;
const BAR_HEIGHT: f64 = 8.0;
const ABOVE_BARRED: f64 = 4.0;
const BELOW_BARRED: f64 = 2.0;
const BELOW_ROWS: f64 = 4.0;
pub(super) const VALUE_LEFT: f64 = TEXT_LEFT;
const SQUARE: f64 = 8.0;
const BESIDE_SQUARE: f64 = 6.0;
const BETWEEN_NAMED: f64 = 14.0;
const BESIDE_FIGURE: f64 = 6.0;
const BESIDE_SLASH: f64 = 4.0;
const BESIDE_ALARM: f64 = 8.0;
const ALARM: f64 = 11.0;
pub(super) const ALARM_LEFT: f64 = VALUE_LEFT - 6.0 - ALARM;
const BESIDE_OTHER: f64 = 8.0;
const PROGRAM_LEFT: f64 = VALUE_LEFT + 90.0;
/// A name cut to less says nothing.
const NAME_AT_LEAST: f64 = 40.0;
const GIGABYTES_A_CELL: f64 = 4.0;
/// Above 64 GB a cell stands for more, so that none is too thin to count.
const MEMORY_CELLS: u32 = 16;
/// What macOS runs a page inside an app as, its drawing and its network too: names no person knows.
const WEB_PAGE_PROCESSES: &str = "com.apple.WebKit.";
/// As System Settings counts a disk.
const DISK_GIGABYTE: u64 = 1_000_000_000;

/// The rows of the ground, from its top.
pub(super) struct Well {
    pub(super) parts: Vec<Part>,
    pub(super) ports: Option<Area>,
    pub(super) height: f64,
}

/// One of the two bars, with the words of its line.
struct Barred {
    figure: Figure,
    label: OfMac<'static>,
    cells: u32,
    /// None before the first figure.
    told: Option<Told>,
    without: OfMac<'static>,
}

struct Told {
    used: f64,
    whole: f64,
    /// Who takes the most, how much, and that as it is written.
    named: Option<(String, f64, String)>,
    used_words: String,
    /// As wide as `used_words` can become, so that nothing moves as it changes.
    widest_words: String,
    whole_words: String,
    alarm: Option<String>,
}

impl Writer<'_> {
    pub(super) fn well(&self, figures: &Figures, top: f64) -> Well {
        let load = &figures.mac.load;
        let mut below = top + ABOVE_BARRED;
        let mut parts = vec![];
        for barred in [self.cpu(figures), self.memory(figures)] {
            parts.push(self.barred(&barred, below));
            below += BARRED;
        }
        below += BELOW_BARRED;
        let disk = figures.mac.disk.map(|disk| self.disk(disk));
        let disk = disk
            .unwrap_or_else(|| self.without_figure(Name::Figure(Figure::Disk), OfMac::Disk, load));
        let heat = figures.mac.heat.map(|heat| self.heat(heat));
        for mut row in [Some(disk), heat].into_iter().flatten() {
            row.frame.origin.y = below;
            below += ONE_LINE;
            parts.push(row);
        }
        let lines = match load {
            Load::Read(overview) => overview.ports.as_deref(),
            Load::NotYet | Load::Unread => None,
        };
        let mut row = self.ports(lines, load);
        row.frame.origin.y = below;
        below += ONE_LINE;
        let is_unfolded = row.unfolds == Some(true);
        parts.push(row);
        let listening = lines.filter(|_| is_unfolded).map(|lines| {
            let area = self.unfolded_ports(lines, below);
            below += area.frame.size.height + BELOW_UNFOLDED;
            area
        });
        below += BELOW_ROWS;
        let height = below - top;
        let ground = rect(PADDING, top, ROW_WIDTH, height);
        parts.insert(0, Part::at(Name::Well, ground, Shape::Well));
        Well {
            parts,
            ports: listening,
            height,
        }
    }

    fn cpu(&self, figures: &Figures) -> Barred {
        let overview = match &figures.mac.load {
            Load::Read(overview) => Some(overview),
            Load::NotYet | Load::Unread => None,
        };
        let told = overview.and_then(|overview| {
            let used = overview.busy_cores?;
            let whole = f64::from(overview.core_count);
            let named = self.named(overview, figures.of_cores.as_ref(), cores, |taken| {
                OfMac::Cores(&taken).in_(self.setting.language)
            });
            Some(Told {
                used,
                whole,
                named,
                used_words: format!("{used:.1}"),
                widest_words: format!("{whole:.1}"),
                whole_words: self.tells(OfMac::OfCores(overview.core_count)),
                alarm: None,
            })
        });
        Barred {
            figure: Figure::Cpu,
            label: OfMac::Cpu,
            cells: overview.map_or(1, |overview| overview.core_count.max(1)),
            told,
            without: match &figures.mac.load {
                Load::Unread => OfMac::NotRead,
                Load::NotYet | Load::Read(_) => OfMac::Reading,
            },
        }
    }

    fn memory(&self, figures: &Figures) -> Barred {
        let overview = match &figures.mac.load {
            Load::Read(overview) => Some(overview),
            Load::NotYet | Load::Unread => None,
        };
        let told = overview.map(|overview| {
            let memory = &overview.memory;
            let used = in_gigabytes(memory.used_bytes);
            let whole = in_gigabytes(memory.total_bytes);
            let named = self.named(overview, figures.of_memory.as_ref(), gigabytes, |taken| {
                OfMac::Gigabytes(&taken).in_(self.setting.language)
            });
            let alarm = match memory.pressure {
                Some(Pressure::Critical) => Some(OfMac::NotEnough),
                Some(Pressure::Warning) => Some(OfMac::RunningLow),
                Some(Pressure::Normal) | None => None,
            };
            Told {
                used,
                whole,
                named,
                used_words: format!("{used:.0}"),
                widest_words: format!("{whole:.0}"),
                whole_words: self.tells(OfMac::OfGigabytes(rounded(whole))),
                alarm: alarm.map(|alarm| self.tells(alarm)),
            }
        });
        let cells = told
            .as_ref()
            .map_or(1, |told| rounded(told.whole / GIGABYTES_A_CELL));
        Barred {
            figure: Figure::Memory,
            label: OfMac::Memory,
            cells: cells.clamp(1, MEMORY_CELLS),
            told,
            without: match &figures.mac.load {
                Load::Unread => OfMac::NotRead,
                Load::NotYet | Load::Read(_) => OfMac::Reading,
            },
        }
    }

    /// Who takes the most and how much, unless that would be written as nothing.
    fn named(
        &self,
        overview: &Overview,
        by: Option<&By>,
        takes: fn(&Held) -> f64,
        write: impl Fn(String) -> String,
    ) -> Option<(String, f64, String)> {
        let by = by?;
        let share = takes(overview.holders.iter().find(|held| held.by == *by)?);
        let name = match by {
            By::Session(process) => self.session_named(*process)?,
            By::Agent(folder) => self.tells(OfMac::Folder(folder)),
            By::Program(name) if name.starts_with(WEB_PAGE_PROCESSES) => self.tells(OfMac::WebPage),
            By::Program(name) => name.clone(),
        };
        (share >= 0.05).then(|| (name, share, write(format!("{share:.1}"))))
    }

    /// By its worktree, and by its project first where the panel lists several.
    fn session_named(&self, process: u32) -> Option<String> {
        let every = self.every_session();
        let lives = |one: &&Session| one.lives.as_ref().is_some_and(|it| it.process == process);
        let session = every.clone().find(lives)?;
        let project = &session.project;
        let has_one_project = every.clone().all(|one| one.project == *project);
        Some(match session.worktree.as_deref() {
            Some(worktree) if has_one_project => worktree.to_string(),
            Some(worktree) => format!("{project} {worktree}"),
            None => project.clone(),
        })
    }

    pub(super) fn every_session(&self) -> impl Iterator<Item = &Session> + Clone {
        let Shown {
            waits,
            others,
            works,
            idle,
            ..
        } = self.shown;
        waits.iter().chain(others).chain(works).chain(idle)
    }

    fn barred(&self, barred: &Barred, top: f64) -> Part {
        let label = self.tells(barred.label);
        let first = BARRED_LINE_TOP;
        let mut texts = vec![self.label(&label, first)];
        let mut squares = vec![];
        let mut shares = [0.0; 2];
        let mut spoken = vec![label];
        let is_alarm = matches!(&barred.told, Some(told) if told.alarm.is_some());
        if let Some(told) = &barred.told {
            let whole = told.whole.max(f64::MIN_POSITIVE);
            let used = (told.used / whole).clamp(0.0, 1.0);
            let named = told.named.as_ref().map_or(0.0, |(_, taken, _)| *taken);
            shares[0] = (named / whole).clamp(0.0, used);
            shares[1] = used - shares[0];
            let right = self.total(told, first, &mut texts);
            if let Some((name, _, taken)) = &told.named {
                spoken.push(format!("{name} {taken}"));
                self.legend(name, taken, (first, right), &mut texts, &mut squares);
            }
            spoken.extend(told.alarm.clone());
            spoken.push(format!("{} {}", told.used_words, told.whole_words));
        } else {
            let without = self.tells(barred.without);
            texts.push(self.written(&without, (VALUE_LEFT, first), Style::Line, Ink::Third));
            spoken.push(without);
        }
        let spoken: Vec<&str> = spoken.iter().map(String::as_str).collect();
        let bar = rect(VALUE_LEFT, BAR_TOP, TEXT_RIGHT - VALUE_LEFT, BAR_HEIGHT);
        Part {
            texts,
            squares,
            alarm: alarm_beside(is_alarm, first),
            bars: vec![Bar {
                frame: bar,
                cells: barred.cells,
                named: shares[0],
                others: shares[1],
                is_alarm: false,
            }],
            ..self.leads_to_resources(
                Name::Figure(barred.figure),
                read_aloud(&spoken),
                (top, BARRED),
            )
        }
    }

    /// How much is used of how much, at the right end. Gives where it begins at its widest.
    fn total(&self, told: &Told, top: f64, texts: &mut Vec<Text>) -> f64 {
        let is_alarm = told.alarm.is_some();
        let (style, ink, whole_ink) = if is_alarm {
            (Style::Button, Ink::Alarm, Ink::Alarm)
        } else {
            (Style::Figures, Ink::First, Ink::Third)
        };
        let whole = self.written_up_to(
            &told.whole_words,
            (TEXT_RIGHT, top),
            Style::Figures,
            whole_ink,
        );
        let right = whole.frame.origin.x - BESIDE_SLASH;
        let used = self.written_up_to(&told.used_words, (right, top), style, ink);
        let mut left = right
            - self
                .width(&told.widest_words, style)
                .max(used.frame.size.width);
        let alarm = told.alarm.as_ref().map(|alarm| {
            let at = used.frame.origin.x - BESIDE_ALARM;
            let word = self.written_up_to(alarm, (at, top), Style::Button, Ink::Alarm);
            left = left.min(word.frame.origin.x);
            word
        });
        texts.extend([Some(used), Some(whole), alarm].into_iter().flatten());
        left
    }

    /// Whose the two parts of the bar are. For lack of room the second goes first, and then the name is cut.
    fn legend(
        &self,
        name: &str,
        taken: &str,
        (top, right): (f64, f64),
        texts: &mut Vec<Text>,
        squares: &mut Vec<(NSRect, Ground)>,
    ) {
        let square = |left: f64| rect(left, top + (LINE - SQUARE) / 2.0, SQUARE, SQUARE);
        let name_left = VALUE_LEFT + SQUARE + BESIDE_SQUARE;
        let taken_width = self.width(taken, Style::Figures);
        let room = right - BETWEEN_NAMED - name_left - BESIDE_FIGURE - taken_width;
        if room < NAME_AT_LEAST {
            return;
        }
        let name = self.cut(name, Style::Line, room);
        let name = self.written(&name, (name_left, top), Style::Line, Ink::First);
        let left = right_of(&name) + BESIDE_FIGURE;
        let taken = self.written(taken, (left, top), Style::Figures, Ink::Second);
        squares.push((square(VALUE_LEFT), Ground::Named));
        let next = right_of(&taken) + BETWEEN_NAMED;
        let other = self.tells(OfMac::Other);
        let other = self.written(
            &other,
            (next + SQUARE + BESIDE_SQUARE, top),
            Style::Line,
            Ink::Third,
        );
        texts.extend([name, taken]);
        if right_of(&other) + BESIDE_OTHER <= right {
            squares.push((square(next), Ground::Others));
            texts.push(other);
        }
    }

    fn disk(&self, disk: DiskRoom) -> Part {
        let left = self.tells(OfMac::Left(disk.free.get() / DISK_GIGABYTE));
        let whole = self.tells(OfMac::WholeDisk(disk.total.get() / DISK_GIGABYTE));
        let value = if disk.is_low {
            (Style::Button, Ink::Alarm)
        } else {
            (Style::Figures, Ink::First)
        };
        let top = (ONE_LINE - LINE) / 2.0;
        let texts = vec![
            self.written(&left, (VALUE_LEFT, top), value.0, value.1),
            self.written_up_to(&whole, (TEXT_RIGHT, top), Style::Figures, Ink::Third),
        ];
        Part {
            alarm: alarm_beside(disk.is_low, top),
            ..self.one_line(
                Name::Figure(Figure::Disk),
                OfMac::Disk,
                texts,
                &[&left, &whole],
            )
        }
    }

    fn heat(&self, heat: Heat) -> Part {
        let top = (ONE_LINE - LINE) / 2.0;
        let mut texts = vec![];
        let mut spoken = vec![];
        let mut right = TEXT_RIGHT;
        if let Some(Fan { speed, top_speed }) = heat.fan {
            let [word, speed, most] = [
                self.tells(OfMac::Fan),
                in_thousands(speed),
                self.tells(OfMac::OfTurns(&in_thousands(top_speed))),
            ];
            spoken.push(format!("{word} {speed} {most}"));
            let most = self.written_up_to(&most, (right, top), Style::Figures, Ink::Third);
            let at = most.frame.origin.x - BESIDE_SLASH;
            let speed = self.written_up_to(&speed, (at, top), Style::Figures, Ink::First);
            let at = speed.frame.origin.x - BESIDE_FIGURE;
            let word = self.written_up_to(&word, (at, top), Style::Line, Ink::Second);
            right = word.frame.origin.x - BETWEEN_NAMED;
            texts.extend([word, speed, most]);
        }
        let mut left = VALUE_LEFT;
        let slows_the_mac = heat.judged == Judged::SlowsTheMac;
        let (style, ink, said_ink) = if slows_the_mac {
            (Style::Button, Ink::Alarm, Ink::Alarm)
        } else {
            (Style::Figures, Ink::First, Ink::Third)
        };
        let degrees = match heat.hottest {
            Celsius::Told(degrees) => Some(self.tells(OfMac::Celsius(degrees))),
            Celsius::NotYet | Celsius::Untold => None,
        };
        let said = self.tells(match (heat.judged, heat.hottest) {
            (Judged::SlowsTheMac, _) => OfMac::SlowsDown,
            (_, Celsius::NotYet) => OfMac::Reading,
            (Judged::SlightlyHigh, _) => OfMac::SlightlyHigh,
            (Judged::Normal, _) => OfMac::Normal,
        });
        spoken.insert(0, said.clone());
        let hottest = self.tells(OfMac::HottestSensor);
        let mut help = self.say(Said::OpensResources);
        if let Some(degrees) = degrees {
            let degrees = self.written(&degrees, (left, top), style, ink);
            left = right_of(&degrees) + BESIDE_FIGURE;
            spoken.splice(0..0, [degrees.words.clone(), hottest.clone()]);
            help = read_aloud(&[&degrees.words, &hottest, &help]);
            texts.push(degrees);
        }
        let words = self.cut_end(&said, Style::Line, right - left);
        texts.push(self.written(&words, (left, top), Style::Line, said_ink));
        let spoken: Vec<&str> = spoken.iter().map(String::as_str).collect();
        Part {
            alarm: alarm_beside(slows_the_mac, top),
            help: Some(help),
            ..self.one_line(Name::Figure(Figure::Heat), OfMac::Heat, texts, &spoken)
        }
    }

    /// Whether it is still to come or did not come.
    fn without_figure(&self, name: Name, label: OfMac<'_>, load: &Load) -> Part {
        let said = self.tells(match load {
            Load::NotYet => OfMac::Reading,
            Load::Read(_) | Load::Unread => OfMac::NotRead,
        });
        let top = (ONE_LINE - LINE) / 2.0;
        let word = self.written(&said, (VALUE_LEFT, top), Style::Line, Ink::Third);
        self.one_line(name, label, vec![word], &[&said])
    }

    fn one_line(
        &self,
        name: Name,
        label: OfMac<'_>,
        mut texts: Vec<Text>,
        spoken: &[&str],
    ) -> Part {
        let label = self.tells(label);
        texts.insert(0, self.label(&label, (ONE_LINE - LINE) / 2.0));
        let spoken = [&[label.as_str()], spoken].concat();
        Part {
            texts,
            ..self.leads_to_resources(name, read_aloud(&spoken), (0.0, ONE_LINE))
        }
    }

    fn ports(&self, lines: Option<&[PortLine]>, load: &Load) -> Part {
        let Some(lines) = lines else {
            return self.without_figure(Name::Group(Group::Ports), OfMac::Ports(None), load);
        };
        let count = match load {
            Load::Read(overview) => overview.port_count(),
            Load::NotYet | Load::Unread => 0,
        };
        let label = self.tells(OfMac::Ports(Some(count)));
        let top = (ONE_LINE - LINE) / 2.0;
        let mut texts = vec![self.label(&label, top)];
        let is_unfolded = self.setting.unfolded.contains(&Group::Ports);
        if !is_unfolded {
            texts.extend(self.first_ports(lines, top));
        }
        let folds = !lines.is_empty();
        Part {
            texts,
            unfolds: folds.then_some(is_unfolded),
            press: folds.then_some(Press::Fold(Group::Ports)),
            spoken: label,
            ..Part::at(
                Name::Group(Group::Ports),
                rect(PADDING, 0.0, ROW_WIDTH, ONE_LINE),
                Shape::Sunk,
            )
        }
    }

    /// As many as fit whole, each with whose it is, or its program where nobody knows.
    fn first_ports(&self, lines: &[PortLine], top: f64) -> Vec<Text> {
        let right = TEXT_RIGHT - 7.0 - BESIDE_LABEL;
        let mut texts = vec![];
        let mut left = VALUE_LEFT;
        for line in lines {
            let [port, more] = self.numbers(line, (left, top));
            let beside = more.as_ref().or(port.as_ref()).map_or(left, right_of);
            let whose = match line.runs {
                Runs::ForSession(_) | Runs::InFolder(_) => self.whose(&line.runs),
                Runs::AsPartOfMacos | Runs::OnItsOwn => None,
            };
            let whose = self.written(
                whose.as_ref().unwrap_or(&line.program),
                (beside + BESIDE_FIGURE, top),
                Style::Line,
                Ink::Third,
            );
            if right_of(&whose) > right {
                break;
            }
            left = right_of(&whose) + BETWEEN_NAMED;
            texts.extend(port.into_iter().chain(more).chain([whose]));
        }
        texts
    }

    /// The first port of a program, and how many more it has.
    fn numbers(&self, line: &PortLine, (left, top): (f64, f64)) -> [Option<Text>; 2] {
        let Some(port) = line.ports.first() else {
            return [None, None];
        };
        let port = self.written(&port.to_string(), (left, top), Style::Figures, Ink::First);
        let more = line.ports.len() - 1;
        let more = (more > 0).then(|| {
            let more = self.tells(OfMac::MorePorts(more));
            let at = (right_of(&port) + BESIDE_SLASH, top);
            self.written(&more, at, Style::Figures, Ink::Third)
        });
        [Some(port), more]
    }

    fn unfolded_ports(&self, lines: &[PortLine], top: f64) -> Area {
        let mut parts: Vec<Part> = vec![];
        for (line, row) in lines.iter().zip(0_u32..) {
            let middle = (UNFOLDED - LINE) / 2.0;
            let whose = self.whose(&line.runs);
            let whose_text = whose.as_deref().map(|whose| {
                let room = TEXT_RIGHT - PROGRAM_LEFT - WORKTREE_AT_LEAST - BESIDE_LABEL;
                let whose = self.cut(whose, Style::Line, room);
                self.written_up_to(&whose, (TEXT_RIGHT, middle), Style::Line, Ink::Third)
            });
            let right = whose_text
                .as_ref()
                .map_or(TEXT_RIGHT, |whose| whose.frame.origin.x - BESIDE_LABEL);
            let program = self.cut(&line.program, Style::Line, right - PROGRAM_LEFT);
            let program = self.written(&program, (PROGRAM_LEFT, middle), Style::Line, Ink::Second);
            let listed: Vec<String> = line.ports.iter().map(u16::to_string).collect();
            let listed = listed.join(" ");
            let key = format!("{listed} {}", line.program);
            let alike =
                |part: &&Part| matches!(&part.name, Name::Unfolded(_, of) if of.starts_with(&key));
            let key = format!("{key} {}", parts.iter().filter(alike).count());
            let numbers = self.numbers(line, (VALUE_LEFT, middle));
            let texts = numbers.into_iter().flatten().chain([program]);
            parts.push(Part {
                texts: texts.chain(whose_text).collect(),
                ..self.leads_to_resources(
                    Name::Unfolded(Group::Ports, key),
                    read_aloud(&[&listed, &line.program, whose.as_deref().unwrap_or_default()]),
                    (f64::from(row) * UNFOLDED, UNFOLDED),
                )
            });
        }
        scrolled(parts, top)
    }

    fn whose(&self, runs: &Runs) -> Option<String> {
        match runs {
            Runs::ForSession(process) => self.session_named(*process),
            Runs::InFolder(folder) => Some(self.tells(OfMac::Folder(folder))),
            Runs::AsPartOfMacos => Some("macOS".into()),
            Runs::OnItsOwn => None,
        }
    }

    fn leads_to_resources(&self, name: Name, spoken: String, (top, high): (f64, f64)) -> Part {
        Part {
            spoken,
            press: Some(Press::Resources),
            help: Some(self.say(Said::OpensResources)),
            ..Part::at(name, rect(PADDING, top, ROW_WIDTH, high), Shape::Sunk)
        }
    }

    pub(super) fn label(&self, label: &str, top: f64) -> Text {
        self.written(label, (LABEL_LEFT, top), Style::Figures, Ink::Second)
    }

    pub(super) fn written(
        &self,
        words: &str,
        (left, top): (f64, f64),
        style: Style,
        ink: Ink,
    ) -> Text {
        let frame = rect(left, top, self.width(words, style), LINE);
        text(words.to_string(), frame, style, ink)
    }

    pub(super) fn written_up_to(
        &self,
        words: &str,
        (right, top): (f64, f64),
        style: Style,
        ink: Ink,
    ) -> Text {
        let left = right - self.width(words, style);
        self.written(words, (left, top), style, ink)
    }

    fn tells(&self, said: OfMac<'_>) -> String {
        said.in_(self.setting.language)
    }
}

pub(super) fn alarm_beside(is_alarm: bool, line_top: f64) -> Option<NSRect> {
    let top = line_top + (LINE - ALARM) / 2.0;
    is_alarm.then_some(rect(ALARM_LEFT, top, ALARM, ALARM))
}

pub(super) fn right_of(text: &Text) -> f64 {
    text.frame.origin.x + text.frame.size.width
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "how many GB a Mac has"
)]
fn rounded(gigabytes: f64) -> u32 {
    gigabytes.round() as u32
}

fn in_thousands(turns: u32) -> String {
    if turns < 1_000 {
        return turns.to_string();
    }
    format!("{},{:03}", turns / 1_000, turns % 1_000)
}

#[cfg(test)]
mod tests;
