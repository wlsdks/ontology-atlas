//! The hand itself, one for each app and for as long as the helper lives.

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::sync::Arc;
use std::sync::mpsc::{SyncSender, sync_channel};

use hand_rules::acts::{HandAct, PartRef};
use hand_rules::names::{AppCopy, BundleId};
use hand_rules::seen::{ActSeen, LookSeen};
use hand_rules::wire::{Permission, Why};
use machine_calls::process_key::StartTime;
use machine_calls::signed_app::is_still;
use quiet_hand::{Act, Doing, Hand, Look, Marks, Refusal, Target};

use crate::progress::Progress;
use crate::seen::{act_seen, look_seen, needs_a_look, not_taken, reads_as};
use crate::talk::Apps;

/// The word this program is started with to draw the marks.
pub(crate) const MARKS: &str = "marks";
/// More than the acts of a second: nobody waits for a mark.
const MOST_WAITING: usize = 8;

pub(crate) struct Hands {
    by_app: HashMap<AppCopy, (Process, Hand)>,
    progress: Arc<Progress>,
    /// The second process of this program, which draws; it is started with the first act.
    marks: Option<Marks>,
}

impl Hands {
    pub(crate) fn new(progress: Arc<Progress>) -> Self {
        Self {
            by_app: HashMap::new(),
            progress,
            marks: None,
        }
    }

    /// The running copy is asked for anew each time: an app may have ended, and another one may run at its
    /// path or have its process id now. It is not looked at before it is known.
    fn on(&mut self, app: &AppCopy, requirement: &str) -> Result<&mut Hand, Why> {
        if self.permission(Some(&app.id)) != Permission::Allowed {
            return Err(Why::PermissionOff);
        }
        let known = running_as_picked(&quiet_hand::running(), app, requirement);
        if self.by_app.get(app).map(|(process, _)| *process) != known.ok() {
            self.by_app.remove(app);
        }
        let process = known?;
        match self.by_app.entry(app.clone()) {
            Entry::Occupied(known) => Ok(&mut known.into_mut().1),
            Entry::Vacant(place) => {
                let mut hand = Hand::on(process.pid).map_err(|refusal| why(&refusal))?;
                hand.halt = self.progress.halt();
                Ok(&mut place.insert((process, hand)).1)
            }
        }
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
    fn permission(&mut self, app: Option<&BundleId>) -> Permission {
        let Some(app) = app else {
            return if quiet_hand::permission_at_all(true) {
                Permission::Allowed
            } else {
                Permission::Off
            };
        };
        match quiet_hand::permission(app.as_str(), false) {
            quiet_hand::Permission::Allowed => Permission::Allowed,
            quiet_hand::Permission::OtherAppsOnly => Permission::ThisAppNot,
            quiet_hand::Permission::None => Permission::Off,
        }
    }

    fn look(&mut self, app: &AppCopy, requirement: &str) -> Result<(String, LookSeen), Why> {
        let look = self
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
        let progress = Arc::clone(&self.progress);
        let mut marks = self.marks.take();
        let hand = self.on(app, requirement);
        let done = hand.and_then(|hand| {
            hand.leave_front_app_alone = !while_in_front;
            let draws = |doing| {
                if marks.is_none() {
                    marks = start_marks().ok();
                }
                if let Some(to) = marks.as_ref().and_then(Marks::teller) {
                    let _ = to.try_send(doing);
                }
            };
            told_as_it_goes(&progress, draws, |about_to| {
                let hand = Told::new(hand, about_to);
                acted(hand.0, act)
            })
        });
        self.marks = marks;
        done
    }

    fn in_front(&mut self) -> Vec<(BundleId, bool)> {
        let hands = self.by_app.iter();
        hands
            .map(|(app, (_, hand))| (app.id.clone(), hand.in_front()))
            .collect()
    }
}

fn acted(hand: &mut Hand, act: &HandAct) -> Result<(String, ActSeen), Why> {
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

/// A hand that tells its marks for one act. Dropped, also by a panic, it lets the listener end.
struct Told<'a>(&'a mut Hand);

impl<'a> Told<'a> {
    fn new(hand: &'a mut Hand, about_to: SyncSender<Doing>) -> Self {
        hand.marks = Some(about_to);
        Self(hand)
    }
}

impl Drop for Told<'_> {
    fn drop(&mut self) {
        self.0.marks = None;
    }
}

/// Runs one act. The hand tells its mark right before it touches the app, which is how a stop and the
/// answer know that the act has gone out, so all it told is heard before this returns. `work` lets go of
/// what it is given.
fn told_as_it_goes<Done>(
    progress: &Progress,
    mut draws: impl FnMut(Doing) + Send,
    work: impl FnOnce(SyncSender<Doing>) -> Done,
) -> Done {
    let (tells, about_to) = sync_channel(MOST_WAITING);
    std::thread::scope(|scope| {
        scope.spawn(move || {
            for doing in about_to {
                progress.goes_out();
                draws(doing);
            }
        });
        work(tells)
    })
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
        HandAct::Key { key } => Act::Key {
            key: serde_json::from_value(key.to_lowercase().into()).map_err(|_| Why::NotOffered)?,
        },
    })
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
        Refusal::NoSuchPart => Why::Gone,
        Refusal::Ambiguous { .. } => Why::Ambiguous,
        Refusal::Secret => Why::Secret,
        Refusal::LeadsElsewhere
        | Refusal::SwitchedOff
        | Refusal::OffBehind
        | Refusal::Doubtful
        | Refusal::CannotPress
        | Refusal::CannotWrite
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
    fn an_act_that_fails_at_once_has_gone_out_by_the_time_it_is_answered() {
        for act in 1..=200 {
            let progress = Progress::default();
            assert!(progress.begins(act));
            let mut drawn = 0;
            let failed = told_as_it_goes(
                &progress,
                |_| {
                    std::thread::sleep(std::time::Duration::from_micros(50));
                    drawn += 1;
                },
                |about_to| about_to.try_send(Doing { pid: 1, at: None }).is_ok(),
            );
            assert!(failed && progress.has_gone_out(act) && drawn == 1);
        }
        let progress = Progress::default();
        assert!(progress.begins(1));
        told_as_it_goes(&progress, |_| (), drop);
        assert!(!progress.has_gone_out(1), "it told nothing");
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
