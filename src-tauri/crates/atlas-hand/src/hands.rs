//! The hand itself, one for each app and for as long as the helper lives.

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::sync::Arc;

use hand_rules::acts::{HandAct, PartRef};
use hand_rules::names::{AppCopy, BundleId};
use hand_rules::seen::{ActSeen, LookSeen};
use hand_rules::wire::{Permission, Why};
use machine_calls::process_key::StartTime;
use machine_calls::signed_app::is_still;
use quiet_hand::{Act, Hand, Key, Look, Marks, Refusal, Target};

use crate::progress::Flags;
use crate::seen::{act_seen, look_seen, needs_a_look, not_taken, reads_as};
use crate::talk::Apps;

/// The word this program is started with to draw the marks.
pub(crate) const MARKS: &str = "marks";

pub(crate) struct Hands {
    by_app: ByApp,
    /// The second process of this program, which draws; it is started with the first act.
    marks: Option<Marks>,
    /// macOS before 27.3 shows a window for each time that it is told to ask.
    has_had_macos_ask: bool,
}

struct ByApp {
    hands: HashMap<AppCopy, (Process, Hand)>,
    flags: Flags,
}

impl Hands {
    pub(crate) fn new(flags: Flags) -> Self {
        let hands = HashMap::new();
        Self {
            by_app: ByApp { hands, flags },
            marks: None,
            has_had_macos_ask: false,
        }
    }
}

impl ByApp {
    /// The running copy is asked for anew each time: an app may have ended, and another one may run at its
    /// path or have its process id now. It is not looked at before it is known.
    fn on(&mut self, app: &AppCopy, requirement: &str) -> Result<&mut Hand, Why> {
        if permission(&app.id, true) != Permission::Allowed {
            return Err(Why::PermissionOff);
        }
        let known = running_as_picked(&quiet_hand::running(), app, requirement);
        if self.hands.get(app).map(|(process, _)| *process) != known.ok() {
            self.hands.remove(app);
        }
        let process = known?;
        match self.hands.entry(app.clone()) {
            Entry::Occupied(known) => Ok(&mut known.into_mut().1),
            Entry::Vacant(place) => {
                let mut hand = Hand::on(process.pid).map_err(|refusal| why(&refusal))?;
                hand.halt = Arc::clone(&self.flags.halt);
                hand.sent = Arc::clone(&self.flags.sent);
                Ok(&mut place.insert((process, hand)).1)
            }
        }
    }
}

/// With `prompts` it lets macOS ask the person, who may have set the app to "Ask First": macOS shows its own
/// question then, once in the life of this program. A helper that is not in the list yet comes under its
/// recent requests.
fn permission(app: &BundleId, prompts: bool) -> Permission {
    match quiet_hand::permission(app.as_str(), prompts) {
        quiet_hand::Permission::Allowed => Permission::Allowed,
        quiet_hand::Permission::OtherAppsOnly => Permission::ThisAppNot,
        quiet_hand::Permission::None => Permission::Off,
    }
}

/// One run of an app: its number alone may pass to another program.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Process {
    pid: i32,
    started: StartTime,
}

fn running_as_picked(
    running: &[quiet_hand::App],
    app: &AppCopy,
    requirement: &str,
) -> Result<Process, Why> {
    let is_there = |one: &&quiet_hand::App| {
        one.path == app.path && one.bundle_id.eq_ignore_ascii_case(app.id.as_str())
    };
    let pid = running.iter().find(is_there).ok_or(Why::NotRunning)?.pid;
    let number = u32::try_from(pid).map_err(|_| Why::NotRunning)?;
    let started = StartTime::of(number).map_err(|_| Why::NotRunning)?;
    if is_still(number, started, requirement) {
        Ok(Process { pid, started })
    } else {
        Err(Why::NotThePicked)
    }
}

impl Apps for Hands {
    fn permission(&mut self, app: Option<&BundleId>, prompts: bool) -> Permission {
        if let Some(app) = app {
            return permission(app, prompts);
        }
        let asks = prompts && !std::mem::replace(&mut self.has_had_macos_ask, true);
        if quiet_hand::permission_at_all(asks) {
            Permission::Allowed
        } else {
            Permission::Off
        }
    }

    fn look(&mut self, app: &AppCopy, requirement: &str) -> Result<(String, LookSeen), Why> {
        let look = self
            .by_app
            .on(app, requirement)?
            .look()
            .map_err(|refusal| why(&refusal))?;
        Ok((quiet_hand::as_text(&look), look_seen(&look)))
    }

    fn act(
        &mut self,
        app: &AppCopy,
        requirement: &str,
        act: &HandAct,
        while_in_front: bool,
    ) -> Result<(String, ActSeen), Why> {
        let hand = self.by_app.on(app, requirement)?;
        if self.marks.is_none() {
            self.marks = start_marks().ok();
        }
        hand.marks = self.marks.as_ref().and_then(Marks::teller);
        hand.leave_front_app_alone = !while_in_front;
        let act = act_of(hand, act)?;
        let done = hand.act(&act);
        let part = |look: Option<&Look>| meant(&act, look?);
        match done {
            Ok(report) => {
                let after = hand.shown();
                let seen = act_seen(&report, after, part(after));
                Ok((quiet_hand::report_as_text(&report), seen))
            }
            Err(Refusal::NotTaken { now }) => {
                let after = hand.look().ok();
                let seen = not_taken(&now, after.as_ref(), part(after.as_ref()));
                Ok((String::new(), seen))
            }
            Err(refusal) => Err(why(&refusal)),
        }
    }

    fn in_front(&mut self) -> Vec<(BundleId, bool)> {
        let hands = self.by_app.hands.iter();
        hands
            .map(|(app, (_, hand))| (app.id.clone(), hand.in_front()))
            .collect()
    }
}

#[expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the marks are drawn by a second process of this same program"
)]
fn start_marks() -> std::io::Result<Marks> {
    let mut program = std::process::Command::new(std::env::current_exe()?);
    program.arg(MARKS);
    Marks::start(program)
}

/// The crate's act. A part that is named with a number is looked for anew, because its number may stand
/// for another part by now.
fn act_of(hand: &mut Hand, act: &HandAct) -> Result<Act, Why> {
    Ok(match act {
        HandAct::Press { part } => Act::Press {
            part: target(hand, part)?,
        },
        HandAct::Write { part, text } => Act::Write {
            part: target(hand, part)?,
            text: text.clone(),
        },
        HandAct::Set { part, to } => Act::Set {
            part: target(hand, part)?,
            to: to.clone(),
        },
        HandAct::Menu { path } => Act::Menu { path: path.clone() },
        HandAct::Key { key } => Act::Key { key: key_of(key)? },
    })
}

fn key_of(name: &str) -> Result<Key, Why> {
    serde_json::from_value(name.to_lowercase().into()).map_err(|_| Why::NotOffered)
}

fn target(hand: &mut Hand, part: &PartRef) -> Result<Target, Why> {
    if part.id.is_none() && !needs_a_look(&part.name) {
        return Ok(Target::Named {
            name: part.name.clone(),
            role: part.role.clone(),
        });
    }
    among(&hand.look().map_err(|refusal| why(&refusal))?, part)
}

fn among(look: &Look, part: &PartRef) -> Result<Target, Why> {
    let mut found = look.parts.iter().filter(|one| {
        reads_as(one, &part.name)
            && part.id.is_none_or(|id| one.id == id)
            && part.role.as_ref().is_none_or(|role| one.role == *role)
    });
    match (found.next(), found.next()) {
        (Some(one), None) => Ok(Target::Id(one.id)),
        (None, _) => Err(Why::Gone),
        (Some(_), Some(_)) => Err(Why::Ambiguous),
    }
}

/// The number of the part an act named, if the look has one part alone that it can be.
fn meant(act: &Act, look: &Look) -> Option<u32> {
    let (Act::Press { part } | Act::Write { part, .. } | Act::Set { part, .. }) = act else {
        return None;
    };
    match part {
        Target::Id(id) => Some(*id),
        Target::Named { name, role } => {
            let named = |one: &&quiet_hand::Part| {
                one.name == *name && role.as_ref().is_none_or(|role| one.role == *role)
            };
            let mut found = look.parts.iter().filter(named);
            found
                .next()
                .filter(|_| found.next().is_none())
                .map(|one| one.id)
        }
    }
}

fn why(refusal: &Refusal) -> Why {
    match refusal {
        Refusal::NotAllowed => Why::PermissionOff,
        Refusal::AppGone => Why::NotRunning,
        Refusal::InFront => Why::InFront,
        Refusal::CalledOff => Why::Stopped,
        Refusal::NoSuchPart | Refusal::Gone { .. } => Why::Gone,
        Refusal::Ambiguous { .. } => Why::Ambiguous,
        Refusal::Secret => Why::Secret,
        Refusal::OtherWindow => Why::OtherWindow,
        Refusal::LeadsElsewhere
        | Refusal::SwitchedOff
        | Refusal::OffBehind
        | Refusal::Doubtful
        | Refusal::CannotPress
        | Refusal::CannotWrite
        | Refusal::CannotSelect
        | Refusal::CannotScroll
        | Refusal::CannotRead { .. }
        | Refusal::ReaderNotReady
        | Refusal::LookOnly
        | Refusal::NotAgreed { .. }
        | Refusal::WouldLand
        | Refusal::WouldLose
        | Refusal::NoMenu
        | Refusal::NoSuchOption { .. } => Why::NotOffered,
        Refusal::Stuck | Refusal::CameUp { .. } | Refusal::NotTaken { .. } => Why::Failed,
    }
}

#[cfg(test)]
mod tests {
    use machine_calls::signed_app::signed_app;
    use quiet_hand::Part;

    use super::*;

    fn look(parts: &[(u32, &str)]) -> Look {
        let part = |&(id, name): &(u32, &str)| Part {
            id,
            role: "Button".to_owned(),
            name: name.to_owned(),
            ..Part::default()
        };
        Look {
            parts: parts.iter().map(part).collect(),
            ..Look::default()
        }
    }

    fn part(name: &str, id: Option<u32>) -> PartRef {
        PartRef {
            name: name.to_owned(),
            role: None,
            id,
        }
    }

    #[test]
    fn a_program_that_is_not_the_picked_one_is_no_hands_to_touch() {
        #[expect(
            clippy::disallowed_methods,
            clippy::disallowed_types,
            reason = "a program of macOS stands in for the app at the picked path"
        )]
        let mut sleep = std::process::Command::new("/bin/sleep")
            .arg("30")
            .spawn()
            .expect("it starts");
        let of = |program: &str| {
            let signed = signed_app(program.as_ref());
            signed.expect("a program of macOS").requirement
        };
        let app = AppCopy {
            id: BundleId::parse("com.example.app").expect("an identifier"),
            path: "/Applications/Example.app".into(),
        };
        let runs = quiet_hand::App {
            pid: i32::try_from(sleep.id()).expect("a number"),
            name: "Example".to_owned(),
            bundle_id: "com.example.App".to_owned(),
            path: app.path.clone(),
        };
        let runs = [runs];
        let judged = |requirement: &str| running_as_picked(&runs, &app, requirement);
        let picked = judged(&of("/bin/sleep")).map(|process| process.pid);
        let another = [judged(&of("/bin/cat")), judged(""), judged("no such text")];
        let nothing = running_as_picked(&[], &app, &of("/bin/sleep"));
        sleep.kill().expect("ends");
        sleep.wait().expect("ended");
        assert_eq!(picked, Ok(runs[0].pid));
        assert_eq!(another, [Err(Why::NotThePicked); 3]);
        assert_eq!(nothing, Err(Why::NotRunning));
    }

    #[test]
    fn a_number_that_stands_for_another_name_by_now_is_gone() {
        let look = look(&[(3, "Delete"), (4, "Delete"), (5, "Send"), (6, "4")]);
        assert_eq!(
            among(&look, &part("Delete", Some(4))),
            Ok(Target::Id(4)),
            "the number tells two of one name apart"
        );
        assert_eq!(among(&look, &part("Delete", Some(5))), Err(Why::Gone));
        assert_eq!(among(&look, &part("", Some(5))), Err(Why::Gone));
        assert_eq!(among(&look, &part("Delete", None)), Err(Why::Ambiguous));
        assert_eq!(among(&look, &part("4", None)), Ok(Target::Id(6)));
        assert_eq!(among(&look, &part("5", None)), Err(Why::Gone));
        let menu = PartRef {
            role: Some("MenuItem".to_owned()),
            ..part("Send", Some(5))
        };
        assert_eq!(among(&look, &menu), Err(Why::Gone));
    }

    #[test]
    fn every_key_an_agent_is_shown_is_one_of_the_crate() {
        for key in hand_rules::acts::KEYS {
            assert!(key_of(key).is_ok(), "{key}");
        }
        assert_eq!(key_of("cmd+q"), Err(Why::NotOffered));
    }

    #[test]
    fn the_part_that_was_meant_is_numbered_only_when_there_is_one() {
        let look = look(&[(3, "Delete"), (4, "Delete"), (5, "Send")]);
        let press = |name: &str| Act::Press {
            part: Target::Named {
                name: name.to_owned(),
                role: None,
            },
        };
        assert_eq!(meant(&press("Send"), &look), Some(5));
        assert_eq!(meant(&press("Delete"), &look), None);
        assert_eq!(meant(&press("Save"), &look), None);
    }
}
