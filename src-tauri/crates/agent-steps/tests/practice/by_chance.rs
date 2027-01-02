//! Whatever a person and two agents do one after another, an undo of the one agent takes nothing of the
//! person's or of the other agent's out of the folder.
//!
//! Each word that they write is one of its kind. All that stand somewhere in the folder before the undo stand
//! there after it too. `ATLAS_ROUNDS` runs more rounds than each check does.

use std::cell::Cell;
use std::collections::{BTreeSet, HashSet};
use std::path::Path;
use std::rc::Rc;
use std::sync::mpsc::channel;
use std::thread::{scope, sleep, spawn};
use std::time::{Duration, Instant};

use agent_steps::{AnswerKey, CallWrites, Parted, StepId, WatchedTalk, WriterMark};

use crate::stand_in::{
    Dice, Practice, beside_the_look, is_marked, nothing_goes_on_beside, nothing_is_marked, now, sh,
};

/// Where the person writes: a file of the commit, one Git shows, ones it ignores by name and by folder, one
/// of a repository inside, and one Git was told to look past.
const PLACES: [&str; 8] = [
    "a.txt",
    "b.txt",
    "seen.txt",
    "notes.log",
    "out/plan.txt",
    "out/deep/more.txt",
    "vendor/own.txt",
    "kept.txt",
];

/// What an agent's command does. `F` stands for one of the places, and `N` for a number of its own. The first
/// few only write.
const COMMANDS: [&str; 44] = [
    "sed -i.old '3s/.*/agent N/' F; rm -f F.old",
    "echo agent N >> F",
    "(echo agent N; cat F) > x.tmp; mv x.tmp F",
    "echo agent N > new-N.txt",
    "mkdir -p made; echo agent N > made/N.txt",
    "cp F copy-N.txt",
    "cp F b.txt",
    "mv F moved-N.txt",
    // A known gap: a file that Git does not show and that takes the place of another counts as what the agent wrote there, as old
    // times do not tell it from `cp -p`. The spec of the undo names it as open.
    "[ -e b.txt ] && { git check-ignore -q F || [ -e \"$(dirname F)/.git\" -a $(dirname F) != . ]; } || mv F b.txt",
    "mv $(ls moved-*.txt | head -1) moved-N.txt",
    "mv $(ls moved-*.txt | head -1) F",
    "mv F F.moved; mv F.moved F",
    "echo > .gitignore",
    "printf 'out/\\n*.log\\n' > .gitignore",
    "rm .gitignore; sed -i.old '1s/^/agent N /' F; rm -f F.old",
    "printf '*.txt\\n*.log\\nout/\\n' > .gitignore",
    "git add -f F",
    "git add -A",
    "git add -A; git commit -qm N",
    "git add -f F; git commit -qm N",
    "git rm -q --cached F",
    "git stash -q",
    "git stash -qu",
    "git stash -qa",
    "git stash pop -q",
    "git stash -qa; git stash pop -q",
    "git switch -qc branch-N",
    "git switch -q main",
    "git reset -q",
    "rm -rf vendor/.git",
    "rm -rf vendor/.git; echo agent N >> vendor/own.txt",
    "git update-index --no-skip-worktree kept.txt; echo agent N >> kept.txt",
    "git update-index --no-skip-worktree kept.txt",
    "git mv a.txt renamed-N.txt; git mv renamed-N.txt a.txt",
    "touch F; chmod +x F",
    "git checkout -q -- F",
    "git checkout -q -- .",
    "git stash apply -q",
    "git stash drop -q",
    "git stash apply -q; git stash drop -q",
    "git merge -q --squash mine",
    "git checkout -q mine -- .",
    "git branch -qD mine",
    "(sleep 0.02; echo agent N >> F) &",
];

/// The same where it mostly moves what it finds.
const MOVES: [&str; 6] = [
    "mv F moved-N.txt",
    "mv F b.txt",
    "mv $(ls b.txt moved-*.txt | head -1) moved-N.txt",
    "mv $(ls moved-*.txt | head -1) F",
    "echo agent N > F",
    "echo agent N >> $(ls moved-*.txt | head -1)",
];

/// What a tool does that names the one file it writes.
const TOOLS: [&str; 4] = [
    "sed -i.old '3s/.*/agent N/' F; rm -f F.old",
    "echo agent N >> F",
    "(echo agent N; cat F) > x.tmp; mv x.tmp F",
    "echo agent N > F",
];

/// How long a key waits for a look, in milliseconds: always long enough, not at all, or about as long as one
/// takes here, so that it may go in the middle of it.
const KEY_WAITS: [u64; 5] = [60_000, 60_000, 0, 10, 20];
const LONG_ENOUGH: Duration = Duration::from_mins(1);

const WORDS: &str = "(PERSON|OTHER)[0-9]+E";

/// Every word of the person's and the other agent's that stands in a file of the folder.
fn words(shop: &Path) -> BTreeSet<String> {
    let found = format!("grep -rhoE '{WORDS}' --exclude-dir=.git . || true");
    sh(shop, &found).lines().map(str::to_owned).collect()
}

/// The words that a stash or a branch holds, but for the branch that is checked out. One that is only partly
/// popped stays, and nothing of it is lost.
fn words_elsewhere(shop: &Path) -> BTreeSet<String> {
    let found = format!(
        "for one in $(git for-each-ref --format='%(HEAD)%(objectname)' refs/heads | grep -v '^[*]') \
         $(git stash list --format='%H %H^3'); do \
         git grep -hoE '{WORDS}' $one 2> /dev/null || true; done"
    );
    sh(shop, &found).lines().map(str::to_owned).collect()
}

fn quietly(script: &str) -> String {
    // What cannot be done, as to pop what was not stashed, changes nothing.
    format!("({script}) > /dev/null 2>&1 || true")
}

/// A call of the agent in the worktree, and the script that stands in for it.
struct Call<'a> {
    agent: &'a WatchedTalk,
    name: &'a str,
    id: String,
    script: String,
    /// The one file it names.
    names: Option<&'static str>,
}

impl Call<'_> {
    /// Whether the command writes in `file` too, or has Git write in any.
    fn may_write_in(&self, file: &str) -> bool {
        let script = &*self.script;
        let names_it = if script.starts_with("cp ") {
            script.ends_with(file)
        } else {
            script.contains(file)
        };
        names_it || script.starts_with("git ")
    }
}

type Agents = [(&'static str, WatchedTalk)];

struct Round {
    practice: Practice,
    places: &'static [&'static str],
    commands: &'static [&'static str],
    dice: Dice,
    number: usize,
    did: Vec<String>,
}

impl Round {
    fn new(seed: u64) -> Self {
        let practice = Practice::new();
        let shop = practice.shop();
        let stands = "echo '*.log' >> .gitignore; seq 1 9 > kept.txt; git add -A; git commit -qm more; \
                      git update-index --skip-worktree kept.txt; mkdir -p out/deep; git init -q vendor; \
                      for at in seen.txt notes.log out/plan.txt out/deep/more.txt vendor/own.txt kept.txt; \
                      do seq 1 9 > $at; echo PERSON0E >> $at; done";
        sh(&shop, stands);
        Self {
            practice,
            places: &PLACES,
            commands: &COMMANDS,
            dice: Dice(seed),
            number: 0,
            did: Vec::new(),
        }
    }

    fn does(&mut self, who: &str, script: &str) {
        self.did.push(format!("{who}: {script}"));
        sh(&self.practice.shop(), &quietly(script));
    }

    fn person_writes(&mut self) {
        let place = *self.dice.one_of(self.places);
        self.person_writes_in(place);
    }

    /// Beside a question about `call`, and mostly in the very file it names.
    fn person_writes_beside(&mut self, call: &Call<'_>) {
        match call.names {
            Some(place) if self.dice.below(3) > 0 => self.person_writes_in(place),
            _ => self.person_writes(),
        }
    }

    /// The file the person saves and how, for a word of its own.
    fn saves(&mut self, place: &str) -> (String, String) {
        self.number += 1;
        let (word, own) = (
            format!("PERSON{}E", self.number),
            format!("own-{}.txt", self.number),
        );
        match self.dice.below(4) {
            0 => {
                let script = format!(
                    "[ -e {place} ] && sed -i.old '5s/$/ {word}/' {place}; rm -f {place}.old"
                );
                (place.to_owned(), script)
            }
            1 => (own.clone(), format!("echo {word} > {own}")),
            2 => {
                let script = format!(
                    "mkdir -p $(dirname {place}); (cat {place}; echo {word}) > y.tmp; mv y.tmp {place}"
                );
                (place.to_owned(), script)
            }
            _ => {
                let script = format!("mkdir -p $(dirname {place}); echo {word} >> {place}");
                (place.to_owned(), script)
            }
        }
    }

    /// The person saves a file while `call` waits for a look, if it waits for one: as the look reads the folder or
    /// once it has read all.
    fn person_saves_as_it_waits(&mut self, call: &Call<'_>) {
        if self.dice.below(3) > 0 {
            return;
        }
        let place = match call.names {
            Some(place) if self.dice.below(3) > 0 => place,
            _ => *self.dice.one_of(self.places),
        };
        let (file, script) = self.saves(place);
        let shop = self.practice.shop();
        // The one gap that is left, which the specification names.
        let shown = format!("git status --porcelain --untracked-files=all -- {file}");
        let is_shown = !sh(&shop, &shown).is_empty();
        let is_told_apart = call.names.is_some() || !call.may_write_in(&file) || is_shown;
        if !is_told_apart {
            return;
        }
        let is_read = self.dice.below(2) == 0;
        let delay = Duration::from_millis(self.dice.below(12) as u64);
        let when = if is_read {
            "all is read".into()
        } else {
            format!("{delay:?} of the look")
        };
        self.did.push(format!("person, after {when}: {script}"));
        let script = quietly(&script);
        let writes = move || {
            sh(&shop, &script);
        };
        if is_read {
            beside_the_look(Box::new(|| ()), Box::new(writes));
            return;
        }
        let begun = Rc::new(Cell::new(None));
        let ends = Rc::clone(&begun);
        let begins = move || {
            begun.set(Some(spawn(move || {
                sleep(delay);
                writes();
            })));
        };
        let ends = move || {
            if let Some(saves) = ends.take() {
                saves.join().unwrap();
            }
        };
        beside_the_look(Box::new(begins), Box::new(ends));
    }

    fn person_writes_in(&mut self, place: &str) {
        // They keep what they wrote elsewhere, or drop what they kept.
        let keeps = [
            "git stash -q",
            "git stash drop -q",
            "on=$(git branch --show-current) && git switch -qC mine && git commit -qam mine; git switch -q $on",
            "git branch -qD mine",
        ];
        if self.dice.below(6) == 0 {
            let keeps = *self.dice.one_of(&keeps);
            self.does("person", keeps);
        }
        let (_, script) = self.saves(place);
        self.does("person", &script);
    }

    /// A call that was told of, and has not run.
    fn call_of<'a>(&mut self, agent: &'a WatchedTalk, name: &'a str) -> Call<'a> {
        self.number += 1;
        let place = *self.dice.one_of(self.places);
        let names = (self.dice.below(3) == 0).then_some(place);
        let script = match names {
            Some(_) => self.dice.one_of(&TOOLS),
            None => self.dice.one_of(self.commands),
        };
        let words = if name == "claude" {
            "agent N"
        } else {
            "OTHERNE"
        };
        let script = script.replace('F', place).replace("agent N", words);
        let script = script.replace('N', &self.number.to_string());
        let id = format!("call {}", self.number);
        let writes = names.map_or(CallWrites::Anything, |place| {
            CallWrites::These(vec![place.into()])
        });
        self.did.push(format!("{name}: announces {id}, {writes:?}"));
        let call = Call {
            agent,
            name,
            id,
            script,
            names,
        };
        self.person_saves_as_it_waits(&call);
        agent.before(&call.id, &writes);
        nothing_goes_on_beside();
        call
    }

    /// The person presses a key about `call`, and the program does `script` the moment it has that.
    fn key_goes(&mut self, call: &Call<'_>, script: &str) {
        let waits = Duration::from_millis(*self.dice.one_of(&KEY_WAITS));
        let is_looked_at = self.dice.below(4) > 0;
        let name = call.name;
        self.did.push(format!(
            "a key that waits {waits:?}, looked at: {is_looked_at}; {name}: {script}"
        ));
        // One that waits for less may be gone by then, and the command runs.
        if waits == LONG_ENOUGH {
            self.person_saves_as_it_waits(call);
        }
        let (script, shop) = (quietly(script), self.practice.shop());
        let calls = [&*call.id];
        let (goes, has_gone) = channel();
        let key = AnswerKey {
            pressed_at: now(),
            goes_at: Instant::now() + waits,
        };
        scope(|scope| {
            scope.spawn(move || {
                let _ = has_gone.recv_timeout(waits);
                sh(&shop, &script);
            });
            let parted = call.agent.may_go_on(&calls, key);
            // It may be gone already.
            let _ = goes.send(());
            match parted {
                Parted::InTime => {}
                Parted::NotYet if is_looked_at => {
                    call.agent.may_have_gone_on(&calls, key.pressed_at);
                }
                Parted::NotYet => call.agent.may_have_gone_unseen(&calls),
            }
            self.did.push(format!("{parted:?}"));
        });
        nothing_goes_on_beside();
    }

    /// While a question of the one agent stands, another runs a call.
    fn another_runs(&mut self, agents: &Agents, at: usize) {
        if agents.len() > 1 && self.dice.below(4) == 0 {
            let others = agents.iter().cycle().skip(at + 1);
            let (name, agent) = others.take(2).nth(self.dice.below(2)).unwrap();
            let call = self.call_of(agent, name);
            self.does(name, &call.script);
            agent.ended(&call.id);
        }
    }

    /// It runs with the yes, after a few keys that say nothing and before a few more.
    fn asked_in_the_terminal(&mut self, agents: &Agents, at: usize, call: &Call<'_>) {
        call.agent.asks(Some(&call.id));
        for _ in 0..self.dice.few() {
            self.person_writes_beside(call);
            self.key_goes(call, "true");
            self.another_runs(agents, at);
        }
        if self.dice.below(3) > 0 {
            self.person_writes_beside(call);
        }
        self.key_goes(call, &call.script);
        // More keys while nobody has told that it is over, and it may go on after them.
        for _ in 0..self.dice.few() {
            if self.dice.below(2) == 0 {
                self.person_writes_beside(call);
            }
            let goes_on = *self.dice.one_of(&["true", &call.script]);
            self.key_goes(call, goes_on);
        }
    }

    fn agent_runs(&mut self, agents: &Agents, at: usize) {
        let (name, agent) = agents.get(at).unwrap();
        let call = self.call_of(agent, name);
        let script = &call.script;
        match self.dice.below(12) {
            // Asked, and answered in Atlas.
            0 => {
                agent.asks(Some(&call.id));
                self.person_writes_beside(&call);
                self.another_runs(agents, at);
                self.person_saves_as_it_waits(&call);
                agent.goes_on(Some(&call.id));
                nothing_goes_on_beside();
                self.does(name, script);
            }
            // Asked, and answered in the terminal after a few keys that say nothing.
            1..=4 => {
                self.asked_in_the_terminal(agents, at, &call);
            }
            // A no in the terminal, of which nobody tells. The turn mostly ends with it.
            5 => {
                agent.asks(Some(&call.id));
                self.person_writes_beside(&call);
                self.key_goes(&call, "true");
                if self.dice.below(4) > 0 {
                    self.person_writes_beside(&call);
                    agent.ends();
                }
                return;
            }
            // A rule or a hook stopped it, of which nobody tells either. The agent goes on with its turn.
            6 => {
                self.did.push(format!("{name}: stopped"));
                if self.dice.below(2) == 0 {
                    self.person_writes_beside(&call);
                }
                return;
            }
            // The person saves in an editor while it runs, once it has written.
            7 => {
                self.does(name, script);
                let place = *self.dice.one_of(self.places);
                let (file, saves) = self.saves(place);
                self.does("person, in an editor", &saves);
                let mark = [WriterMark::Of(vec![2]), WriterMark::Nobodys];
                let mark = self.dice.one_of(&mark).clone();
                is_marked(&self.practice.shop().join(file), mark);
                agent.ended(&call.id);
                nothing_is_marked();
                return;
            }
            _ => self.does(name, script),
        }
        self.call_ends(&call);
    }

    fn call_ends(&mut self, call: &Call<'_>) {
        let Call { agent, id, .. } = call;
        match self.dice.below(10) {
            // Another call of it ran beside it, or was stopped, while the person wrote nothing.
            0 | 1 => {
                let beside = format!("beside {id}");
                agent.before(&beside, &CallWrites::Anything);
                self.does(call.name, &call.script);
                self.did.push("beside it".into());
                if self.dice.below(2) == 0 {
                    agent.ended(&beside);
                }
                agent.ended(id);
            }
            // Its end is told of once the person wrote again. A tool that names the file wrote it all the same.
            2 if call.names.is_none() => {
                sleep(Duration::from_millis(12));
                let ended = now();
                sleep(Duration::from_millis(12));
                self.person_writes();
                self.did.push("a late end".into());
                agent.ended_at(id, ended);
            }
            // Its end is told of by nothing.
            3 => {
                self.did.push("no end".into());
                self.person_writes_beside(call);
            }
            _ => agent.ended(id),
        }
    }

    /// Takes back all of the agent's steps or one alone, and says how many files that changed and which words
    /// of others went with it.
    fn undoes(&mut self) -> (usize, Option<String>) {
        let practice = &self.practice;
        let steps = practice.steps();
        let wrote = steps.iter().filter(|step| {
            let is_ours = step.of().is_some_and(|of| of.agent == "claude");
            is_ours && !step.files.is_empty()
        });
        let wrote: Vec<StepId> = wrote.map(|step| step.id).collect();
        let picked = if self.dice.below(2) == 0 || wrote.is_empty() {
            practice.of("claude")
        } else {
            HashSet::from([*self.dice.one_of(&wrote)])
        };
        let before = words(&practice.shop());
        let undone = practice.take(&picked);
        let taken = undone.files.iter().filter(|file| !file.has_moved).count();
        let after = words(&practice.shop());
        let after = &after | &words_elsewhere(&practice.shop());
        let gone = &before - &after;
        let lost = (!gone.is_empty())
            .then(|| format!("lost {gone:?} of {undone:?}\n{}", self.did.join("\n")));
        (taken, lost)
    }
}

/// `plays` a round up to its undo.
fn nobody_loses_a_word(plays: impl Fn(&mut Round)) {
    let given = |name: &str| std::env::var(name).ok()?.parse().ok();
    let rounds = given("ATLAS_ROUNDS").unwrap_or(8);
    let first = given("ATLAS_FIRST_ROUND").unwrap_or(400);
    let mut taken = 0;
    let mut lost = Vec::new();
    for seed in first..first + rounds {
        let mut round = Round::new(seed);
        plays(&mut round);
        let (files, words) = round.undoes();
        taken += files;
        lost.extend(words.map(|words| format!("round {seed} {words}")));
    }
    let count = lost.len();
    println!("{taken} files were undone in {rounds} rounds");
    assert!(lost.is_empty(), "{count} rounds\n{}", lost.join("\n\n"));
    assert!(taken > 0, "nothing was undone, which proves nothing");
}

#[test]
fn no_word_of_anybody_else_goes_with_an_undo() {
    nobody_loses_a_word(|round| {
        let agents = ["claude", "claude", "codex"].map(|name| (name, &round.practice));
        let mut agents = agents.map(|(name, on)| (name, on.agent(name, &on.shop())));
        for _ in 0..10 {
            let at = round.dice.below(3);
            if round.dice.below(3) == 0 {
                agents[at].1.asked(now());
            }
            if round.dice.below(2) == 0 {
                round.person_writes();
            }
            round.agent_runs(&agents, at);
            if round.dice.below(2) == 0 {
                agents[at].1.ends();
            }
        }
        drop(agents);
        if round.dice.below(2) == 0 {
            let goes = "git stash clear; git branch -qD mine || true";
            round.did.push(format!("while Atlas is closed: {goes}"));
            round.practice.is_opened_again_after(goes);
        }
    });
}

/// Nothing else is at work that would have most of it left, so here the keys decide.
#[test]
fn no_word_of_the_persons_goes_however_they_answer_in_the_terminal() {
    nobody_loses_a_word(|round| {
        round.places = &["a.txt", "b.txt", "seen.txt"];
        round.commands = COMMANDS.split_at(12).0;
        let agent = round.practice.agent("claude", &round.practice.shop());
        let agents = [("claude", agent)];
        let [(name, agent)] = &agents;
        for _ in 0..6 {
            let call = round.call_of(agent, name);
            round.asked_in_the_terminal(&agents, 0, &call);
            agent.ended(&call.id);
            round.person_writes();
        }
    });
}

/// The person writes anew where a file was, while the agent moves it on.
#[test]
fn no_word_goes_however_often_a_file_is_moved() {
    nobody_loses_a_word(|round| {
        round.places = &["seen.txt"];
        round.commands = &MOVES;
        let agent = round.practice.agent("claude", &round.practice.shop());
        for _ in 0..7 {
            if round.dice.below(3) > 0 {
                round.person_writes();
            }
            let call = round.call_of(&agent, "claude");
            round.does("claude", &call.script);
            agent.ended(&call.id);
        }
        round.person_writes();
    });
}
