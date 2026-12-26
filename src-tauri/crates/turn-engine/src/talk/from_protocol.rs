//! SPIKE. Today's conversation over the agent protocol, as a runner: what it publishes, said in the
//! words of [`super::said`]. It owns the wire, the modes and the opening, and the fold owns the rest.

use super::said::*;
use crate::conversation::{
    CallPatch, CallRow, Change, Phase, Row, RowBody, RowChange, RowId, TurnOutcome,
};
use std::collections::HashMap;

pub const CAN: Can = Can {
    second_message: SecondMessage::IsRefused,
    unanswered_stop: UnansweredStop::EndsTheProgram,
    answers: Answers::HereOnly,
    words: WordsCome::ByPiece,
    mode: Mode::HeldByAtlas,
    comes_back: ComesBack::WithItsHistory,
};

#[derive(Debug, Default)]
pub struct ProtocolRunner {
    /// The next part of each message: the wire keeps the order, so a count names the place.
    parts: HashMap<RowId, u32>,
    turn: Option<ItemKey>,
    ended: Option<Ended>,
}

pub fn key(row: RowId) -> ItemKey {
    ItemKey::new(format!("{row:?}"))
}

impl ProtocolRunner {
    pub fn hear(&mut self, change: &Change, say: &mut Vec<Said>) {
        match change {
            Change::Row { change } => self.row(change, say),
            Change::LastTurn { outcome } => {
                self.ended = Some(match outcome {
                    TurnOutcome::Completed => Ended::Whole,
                    TurnOutcome::Stopped => Ended::Stopped,
                    _ => Ended::Failed,
                });
            }
            Change::Phase { phase } => self.phase(phase, say),
            Change::CardOpened { card } => say.push(Said::Asks(Ask {
                right: RightToAnswer::of(ItemKey::new(format!("{:?}", card.id))),
                what: Wanted::Leave {
                    tool: card.subject.target.clone(),
                    input: card.arguments.clone(),
                },
            })),
            Change::CardClosed { card, how } => say.push(Said::AskOver {
                ask: ItemKey::new(format!("{card:?}")),
                how: match how {
                    crate::conversation::Closing::Allowed
                    | crate::conversation::Closing::Refused => AskEnd::Answered,
                    crate::conversation::Closing::TakenBack => AskEnd::TakenBack,
                    _ => AskEnd::Ended,
                },
            }),
            // Beside the rows: they go on as they are.
            _ => {}
        }
    }

    fn phase(&mut self, phase: &Phase, say: &mut Vec<Said>) {
        let rests = |turn: Option<ItemKey>, ended: Option<Ended>| {
            turn.map(|turn| Said::Rests {
                turn: Some(turn),
                how: ended.unwrap_or(Ended::NotTold),
                last: LastWords::AllSaid,
                runs_on: RunsOn::MayBe,
            })
        };
        match phase {
            Phase::Working { turn, .. } => {
                let turn = ItemKey::new(format!("turn-{turn}"));
                self.turn = Some(turn.clone());
                say.push(Said::Open);
                say.push(Said::Works(Some(turn)));
            }
            Phase::Ready | Phase::Failed { .. } => {
                say.push(Said::Open);
                say.extend(rests(self.turn.take(), self.ended.take()));
            }
            Phase::AtRest | Phase::Broken { .. } => {
                say.extend(rests(self.turn.take(), self.ended.take()));
                let by = if *phase == Phase::AtRest {
                    GoneBy::Asked
                } else {
                    GoneBy::Itself
                };
                say.push(Said::Gone { by });
            }
            Phase::Starting => {}
        }
    }

    fn row(&mut self, change: &RowChange, say: &mut Vec<Said>) {
        match change {
            RowChange::Added { row } => {
                self.parts.insert(row.id, 1);
                say.push(match &row.body {
                    RowBody::Agent { text } => self.words(row.id, Voice::Agent, 0, text),
                    RowBody::Thought { text } => self.words(row.id, Voice::Thought, 0, text),
                    RowBody::Person { request } => Said::Person {
                        of: key(row.id),
                        text: request.text.clone(),
                        to: Delivery::Taken,
                    },
                    RowBody::Call { call } => Said::Call {
                        of: key(row.id),
                        now: whole(call),
                    },
                    RowBody::Remark { remark } => Said::Remark {
                        of: key(row.id),
                        says: remark.clone(),
                    },
                });
            }
            RowChange::Joined { row, text } => {
                let part = self.parts.entry(*row).or_insert(1);
                let at = *part;
                *part += 1;
                // The voice of a message that is known is not read again.
                say.push(self.words(*row, Voice::Agent, at, text));
            }
            RowChange::Call { row, patch } => {
                say.push(Said::Call {
                    of: key(*row),
                    now: patch.clone(),
                });
            }
            RowChange::Remark { row, remark } => {
                say.push(Said::Remark {
                    of: key(*row),
                    says: remark.clone(),
                });
            }
            RowChange::Removed { row } => say.push(Said::Removed { of: key(*row) }),
            RowChange::Told { rows } => say.push(Said::Before(rows.iter().map(kept).collect())),
        }
    }

    fn words(&self, row: RowId, voice: Voice, at: u32, text: &str) -> Said {
        Said::Words {
            of: key(row),
            turn: None,
            voice,
            part: Part::Nth { at, is_last: false },
            text: text.to_string(),
        }
    }
}

fn whole(call: &CallRow) -> Box<CallPatch> {
    Box::new(CallPatch {
        title: Some(call.title.clone()),
        kind: Some(call.kind.clone()),
        state: Some(call.state.clone()),
        input: call.input.clone(),
        files: Some(call.files.clone()),
        output: call.output.clone(),
    })
}

fn kept(row: &Row) -> Kept {
    let of = key(row.id);
    match &row.body {
        RowBody::Person { request } => Kept::Person {
            of,
            text: request.text.clone(),
        },
        RowBody::Agent { text } => Kept::Words {
            of,
            voice: Voice::Agent,
            text: text.clone(),
        },
        RowBody::Thought { text } => Kept::Words {
            of,
            voice: Voice::Thought,
            text: text.clone(),
        },
        RowBody::Call { call } => Kept::Call {
            of,
            now: whole(call),
        },
        RowBody::Remark { remark } => Kept::Remark {
            of,
            says: remark.clone(),
        },
    }
}
