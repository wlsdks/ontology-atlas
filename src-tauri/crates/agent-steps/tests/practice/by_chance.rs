//! Whatever a person and two agents do one after another, an undo of the one agent takes nothing of the
//! person's or of the other agent's out of the folder.
//!
//! Each word that they write is one of its kind. All that stand somewhere in the folder before the undo stand
//! there after it too. `ATLAS_ROUNDS` runs more rounds than each check does.

use std::collections::BTreeSet;
use std::path::Path;
use std::thread::sleep;
use std::time::Duration;

use agent_steps::{CallWrites, WatchedTalk};

use crate::stand_in::{Dice, Practice, now, sh};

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

/// What an agent's command does. `F` stands for one of the places, and `N` for a number of its own.
const COMMANDS: [&str; 39] = [
    "sed -i.old '3s/.*/agent N/' F; rm -f F.old",
    "echo agent N >> F",
    "(echo agent N; cat F) > x.tmp; mv x.tmp F",
    "echo agent N > new-N.txt",
    "mkdir -p made; echo agent N > made/N.txt",
    "cp F copy-N.txt",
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

struct Round {
    practice: Practice,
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
            dice: Dice(seed),
            number: 0,
            did: Vec::new(),
        }
    }

    fn does(&mut self, who: &str, script: &str) {
        self.did.push(format!("{who}: {script}"));
        // What cannot be done, as to pop what was not stashed, changes nothing.
        let quiet = format!("({script}) > /dev/null 2>&1 || true");
        sh(&self.practice.shop(), &quiet);
    }

    fn person_writes(&mut self) {
        self.number += 1;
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
        let place = self.dice.one_of(&PLACES);
        let word = format!("PERSON{}E", self.number);
        let script = match self.dice.below(4) {
            0 => format!("[ -e {place} ] && sed -i.old '5s/$/ {word}/' {place}; rm -f {place}.old"),
            1 => format!(
                "mkdir -p $(dirname {place}); echo {word} > own-{}.txt",
                self.number
            ),
            2 => format!(
                "mkdir -p $(dirname {place}); (cat {place}; echo {word}) > y.tmp; mv y.tmp {place}"
            ),
            _ => format!("mkdir -p $(dirname {place}); echo {word} >> {place}"),
        };
        self.does("person", &script);
    }

    fn agent_runs(&mut self, agent: &WatchedTalk, name: &str) {
        self.number += 1;
        let place = self.dice.one_of(&PLACES);
        let command = self.dice.one_of(&COMMANDS);
        let command = command
            .replace('F', place)
            .replace(
                "agent N",
                if name == "claude" {
                    "agent N"
                } else {
                    "OTHERNE"
                },
            )
            .replace('N', &self.number.to_string());
        let call = format!("call {}", self.number);
        agent.before(&call, &CallWrites::Anything);
        let runs = match self.dice.below(12) {
            // Asked, and answered in Atlas.
            0 => {
                agent.asks(Some(&call));
                self.person_writes();
                agent.goes_on(Some(&call));
                true
            }
            // Asked, and answered in the terminal after a key or two that say nothing.
            1 => {
                agent.asks(Some(&call));
                for _ in 0..self.dice.below(3) {
                    self.person_writes();
                    self.did.push("a key".into());
                    agent.may_go_on(Some(&call), now());
                }
                self.person_writes();
                self.did.push("yes".into());
                agent.may_go_on(Some(&call), now());
                true
            }
            // A no in the terminal, of which nobody tells. The turn mostly ends with it.
            2 => {
                agent.asks(Some(&call));
                self.person_writes();
                self.did.push("no".into());
                agent.may_go_on(Some(&call), now());
                if self.dice.below(4) > 0 {
                    self.person_writes();
                    agent.ends();
                }
                false
            }
            // A rule or a hook stopped it, of which nobody tells either. The agent goes on with its turn.
            3 => {
                self.did.push(format!("{name}: stopped"));
                if self.dice.below(2) == 0 {
                    self.person_writes();
                }
                false
            }
            _ => true,
        };
        if !runs {
            return;
        }
        match self.dice.below(10) {
            // Another call of it runs beside it, or is stopped, while the person writes nothing.
            0 | 1 => {
                let beside = format!("beside {}", self.number);
                agent.before(&beside, &CallWrites::Anything);
                self.does(name, &command);
                self.did.push("beside it".into());
                if self.dice.below(2) == 0 {
                    agent.ended(&beside);
                }
                agent.ended(&call);
            }
            // Its end is told of once the person wrote again.
            2 => {
                self.does(name, &command);
                sleep(Duration::from_millis(12));
                let ended = now();
                sleep(Duration::from_millis(12));
                self.person_writes();
                self.did.push("a late end".into());
                agent.ended_at(&call, ended);
            }
            // Its end is told of by nothing.
            3 => {
                self.does(name, &command);
                self.did.push("no end".into());
                self.person_writes();
            }
            _ => {
                self.does(name, &command);
                agent.ended(&call);
            }
        }
    }
}

#[test]
fn no_word_of_anybody_else_goes_with_an_undo() {
    let rounds = std::env::var("ATLAS_ROUNDS").ok();
    let rounds = rounds.and_then(|rounds| rounds.parse().ok()).unwrap_or(8);
    let first = std::env::var("ATLAS_FIRST_ROUND").ok();
    let first = first.and_then(|first| first.parse().ok()).unwrap_or(400);
    let mut taken = 0;
    let mut lost = Vec::new();
    for seed in first..first + rounds {
        let mut round = Round::new(seed);
        let agents = ["claude", "claude", "codex"].map(|name| (name, &round.practice));
        let mut agents = agents.map(|(name, on)| (name, on.agent(name, &on.shop())));
        for _ in 0..10 {
            let (name, agent) = &mut agents[round.dice.below(3)];
            if round.dice.below(3) == 0 {
                agent.asked(now());
            }
            if round.dice.below(2) == 0 {
                round.person_writes();
            }
            round.agent_runs(agent, name);
            if round.dice.below(2) == 0 {
                agent.ends();
            }
        }
        drop(agents);
        if round.dice.below(2) == 0 {
            let goes = "git stash clear; git branch -qD mine || true";
            round.did.push(format!("while Atlas is closed: {goes}"));
            round.practice = round.practice.opened_again_after(goes);
        }
        let practice = &round.practice;
        // All of it, or one step alone.
        let mut steps: Vec<_> = practice.of("claude").into_iter().collect();
        let of_all = practice.steps();
        steps.sort_by_key(|id| of_all.iter().position(|step| step.id == *id));
        let picked = if round.dice.below(2) == 0 || steps.is_empty() {
            steps.into_iter().collect()
        } else {
            std::iter::once(*round.dice.one_of(&steps)).collect()
        };
        let before = words(&practice.shop());
        let undone = practice.take(&picked);
        taken += undone.files.iter().filter(|file| !file.has_moved).count();
        let after = words(&practice.shop());
        let after = &after | &words_elsewhere(&practice.shop());
        let gone: Vec<_> = before.difference(&after).collect();
        if !gone.is_empty() {
            lost.push(format!(
                "round {seed} lost {gone:?} of {undone:?}\n{}",
                round.did.join("\n")
            ));
        }
    }
    assert!(
        lost.is_empty(),
        "{} rounds\n{}",
        lost.len(),
        lost.join("\n\n")
    );
    println!("{taken} files were undone");
    assert!(taken > 0, "nothing was undone, which proves nothing");
}
