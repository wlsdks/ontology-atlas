//! Whoever attaches, whenever, holds what the first holds; and streaming costs what is streamed.

use super::programs::{claude, claude_opens_in, codex, opens_in, state_told, tasks_told};
use super::*;

/// The same numbers for the same seed (xorshift).
struct Dice(u64);

impl Dice {
    fn below(&mut self, count: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % count
    }

    fn of<'a, T>(&mut self, all: &'a [T]) -> &'a T {
        let at = usize::try_from(self.below(all.len() as u64)).expect("small");
        &all[at]
    }
}

fn play(chat: &mut Chat, dice: &mut Dice, step: u64) {
    let modes = [
        "default",
        "plan",
        "acceptEdits",
        "read-only",
        "workspace-write",
        "turbo",
    ];
    let call = format!("call-{}", dice.below(6));
    match dice.below(28) {
        0..=3 => chat.says("lamp "),
        4 => chat.updates(chunk("agent_thought_chunk", "hm ")),
        5 => chat.updates(chunk("user_message_chunk", "told again")),
        6 => chat.updates(json!({
            "sessionUpdate": "tool_call", "toolCallId": call, "title": "Read", "status": "pending",
        })),
        7 | 8 => chat.updates(json!({
            "sessionUpdate": "tool_call_update", "toolCallId": call,
            "status": dice.of(&["in_progress", "completed", "failed"]),
        })),
        9 | 10 => drop(chat.conversation.prompt(request("Go."))),
        11 => {
            if let Phase::Working { turn, .. } = chat.view().phase {
                chat.conversation.turn_prepared(turn, chat.now);
            }
        }
        12 => drop(chat.stops()),
        13 => chat.moves_to(dice.of(&modes)),
        14 => drop(
            chat.conversation
                .choose_mode(mode(dice.of(&modes)), chat.now),
        ),
        15 => {
            let asking = *dice.of(&[Asking::EveryWrite, Asking::ByTheRule]);
            chat.conversation.ask(asking, chat.now);
        }
        16 | 17 => drop(chat.wants_to_write_or_not(100 + step)),
        18 => {
            let asked = chat.asked().map(|asked| asked.id);
            let rulings = [
                Ruling::Allow(AllowedBy::Setting),
                Ruling::Refuse(None),
                Ruling::AskPerson(AskBecause::Permission),
                Ruling::AskPerson(AskBecause::Permission),
            ];
            if let Some(id) = asked {
                chat.judges(id, dice.of(&rulings).clone());
            }
        }
        19 => {
            let card = chat.view().cards.first().map(|card| card.id);
            if let Some(id) = card {
                chat.answers_card(id, dice.of(&["allow", "reject", "none"]));
            }
        }
        20 => chat.hear(state_told(dice.of(&["running", "idle"]))),
        21 => chat.hear(tasks_told(&["Wait"])),
        22 => chat.waits(Duration::from_millis(dice.below(4_000))),
        23 if dice.below(4) == 0 => {
            let how = *dice.of(&[ProgramEnd::Asked, ProgramEnd::ByItself]);
            chat.ends(how);
            let session = SessionId::new(SESSION);
            let resume = [Resume::New, Resume::Session(session)];
            let asking = *dice.of(&[Asking::EveryWrite, Asking::ByTheRule]);
            chat.begin(beginning(dice.of(&resume).clone(), asking));
        }
        25 => chat.updates(json!({
            "sessionUpdate": "available_commands_update",
            "availableCommands": [{ "name": format!("review-{}", dice.below(3)) }],
        })),
        26 => chat.updates(json!({
            "sessionUpdate": "usage_update", "used": dice.below(200), "size": 200,
        })),
        24 | 23 => chat.answers_anything(dice.below(8) == 0),
        _ => {
            chat.answers_anything(false);
            if chat.has_open("session/set_mode") {
                let mode = chat.last_mode_asked();
                chat.takes_mode(&mode);
            }
        }
    }
    chat.take();
}

impl Chat {
    fn wants_to_write_or_not(&mut self, id: u64) -> Option<AskId> {
        let is_open = !matches!(self.view().phase, Phase::Starting | Phase::Broken { .. });
        let judged = self.asked().map(|asked| asked.id);
        if !is_open {
            return None;
        }
        let stopping = TurnStage::Stopping;
        let is_stopping =
            matches!(self.view().phase, Phase::Working { stage, .. } if stage == stopping);
        if is_stopping {
            return judged;
        }
        Some(self.wants_to_write(id, "one.txt"))
    }

    fn answers_anything(&mut self, is_refused: bool) {
        let methods = [
            "session/load",
            "session/new",
            "session/list",
            "session/prompt",
        ];
        let open = methods.into_iter().find(|method| self.has_open(method));
        match open {
            Some(method) if is_refused => self.refuses(method, "no"),
            Some("session/list") => self.answers("session/list", json!({ "sessions": [] })),
            Some("session/prompt") => self.ends_turn("end_turn"),
            Some(method) => {
                let opened = self.opens_as.clone();
                self.answers(method, opened);
            }
            None => {}
        }
    }
}

/// What has to hold whatever came before.
fn holds(chat: &Chat, seed: u64) {
    let view = chat.view();
    let is_running = !matches!(view.phase, Phase::AtRest | Phase::Broken { .. });
    assert!(
        view.cards.is_empty() || is_running,
        "{seed}: a card and no program"
    );
    let mut ids: Vec<RowId> = view.rows.iter().map(|row| row.id).collect();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(
        ids.len(),
        view.rows.iter().count(),
        "{seed}: a row's number twice"
    );
    let turns = |is_open: bool| {
        let effects = chat.effects.iter().filter(|effect| match effect {
            Effect::TurnOpened { .. } => is_open,
            Effect::TurnEnded { .. } => !is_open,
            _ => false,
        });
        effects.count()
    };
    let open = usize::from(matches!(view.phase, Phase::Working { .. }));
    assert_eq!(
        turns(true),
        turns(false) + open,
        "{seed}: a turn without its end"
    );
    let mut answered: Vec<&str> = (chat.wrote.iter())
        .filter_map(|line| line.strip_prefix("answer ")?.split(' ').next())
        .collect();
    let answers = answered.len();
    answered.sort_unstable();
    answered.dedup();
    assert_eq!(answered.len(), answers, "{seed}: a question answered twice");
}

fn opened_by(seed: u64) -> (Chat, Dice) {
    let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15));
    let is_claude = dice.below(2) == 0;
    let mut chat = Chat::new(if is_claude { claude() } else { codex() });
    chat.opens_as = if is_claude {
        claude_opens_in(dice.of(&["default", "acceptEdits"]))
    } else {
        opens_in("workspace-write", &["read-only", "workspace-write"])
    };
    chat.begin(beginning(Resume::New, Asking::EveryWrite));
    chat.opens();
    (chat, dice)
}

/// The page folds the same changes to the same view (`conversation-fold.contract.test.ts`).
#[test]
#[expect(
    clippy::disallowed_methods,
    reason = "the golden lies in the source tree, not in a person's folder"
)]
fn the_page_is_held_to_the_same_fold() {
    let mut plays = String::new();
    for seed in 1..=6 {
        let (mut chat, mut dice) = opened_by(seed);
        for step in 0..60 {
            play(&mut chat, &mut dice, step);
        }
        let play =
            json!({ "from": View::default(), "changes": chat.published, "shown": chat.shown });
        plays.push_str(&play.to_string());
        plays.push('\n');
    }
    let golden = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/goldens/fold.jsonl");
    if std::env::var_os("ATLAS_WRITE_GOLDENS").is_some() {
        std::fs::write(golden, &plays).unwrap();
    }
    let committed = std::fs::read_to_string(golden).unwrap_or_default();
    let is_same = committed.replace("\r\n", "\n") == plays;
    assert!(
        is_same,
        "run ATLAS_WRITE_GOLDENS=1 cargo test -p turn-engine --lib fold"
    );
}

#[test]
fn whoever_attaches_at_any_point_folds_to_what_the_first_one_has() {
    for seed in 1..=400_u64 {
        let (mut chat, mut dice) = opened_by(seed);
        let mut late: Vec<(usize, View)> = Vec::new();
        for step in 0..80 {
            late.push((chat.published.len(), chat.shown.clone()));
            play(&mut chat, &mut dice, step);
            holds(&chat, seed);
        }
        for (from, mut shown) in late {
            for change in &chat.published[from..] {
                shown.take(change);
            }
            assert_eq!(
                shown, chat.shown,
                "[R-TURN-1] {seed} from {from}: only a published change may change the state"
            );
        }
    }
}

#[test]
fn streamed_words_are_published_once_each() {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    let from = chat.published.len();
    for _ in 0..5_000 {
        chat.conversation.hear(
            AgentLine::read(
                json!({
                    "jsonrpc": "2.0", "method": "session/update",
                    "params": { "sessionId": SESSION, "update": chunk("agent_message_chunk", "lamp ") },
                })
                .to_string(),
            ),
            chat.now,
        );
    }
    chat.take();
    let streamed = &chat.published[from..];
    let letters: usize = streamed
        .iter()
        .map(|published| match published {
            Change::Row {
                change: RowChange::Joined { text, .. },
            } => text.len(),
            Change::Row {
                change: RowChange::Added { row },
            } => match &row.body {
                RowBody::Agent { text } => text.len(),
                body => panic!("{body:?}"),
            },
            change => panic!("{change:?}"),
        })
        .sum();
    assert_eq!((streamed.len(), letters), (5_000, 25_000));
}
