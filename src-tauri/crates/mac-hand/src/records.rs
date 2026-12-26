use std::collections::HashSet;

use atlas_contract::{Millis, Moment};
use hand_rules::ending::{Became, Ending, HandStep};
use uuid::Uuid;

use crate::record_file::{Began, Ended, KEPT_FOR_MS, KeptRun};
use crate::state::{
    AppId, AppName, EndingWord, HandConversation, HandEnding, HandRecord, HandRecordId, LastTurn,
    SeenRows, moment,
};

/// What the hand did, one record for each turn on one app, the oldest first.
#[derive(Debug, Default)]
pub(crate) struct Records(Vec<HandRecord>);

impl Records {
    pub(crate) fn of(runs: Vec<KeptRun>) -> Self {
        Self(runs.into_iter().map(as_kept).collect())
    }

    pub(crate) fn all(&self) -> &[HandRecord] {
        &self.0
    }

    pub(crate) fn add(&mut self, record: HandRecord) {
        self.0.push(record);
    }

    pub(crate) fn last_of(&self, app: &AppId) -> Option<LastTurn> {
        let last = self.0.iter().rfind(|record| record.app.id == *app)?;
        Some(LastTurn {
            ending: EndingWord::from(&last.ending),
            ended_at: last.started_at.after(last.took_ms)?,
        })
    }

    /// Those past their 30 days, and those the file has no more.
    pub(crate) fn forget(&mut self, gone: &HashSet<Uuid>, now_ms: i64) -> Vec<HandRecordId> {
        let gone: HashSet<_> = gone.iter().map(|id| HandRecordId::from(*id)).collect();
        let is_gone = |record: &mut HandRecord| {
            now_ms - record.started_at.epoch_ms() > KEPT_FOR_MS || gone.contains(&record.id)
        };
        self.0
            .extract_if(.., is_gone)
            .map(|record| record.id)
            .collect()
    }
}

/// A run without its end line: Atlas ended before it could look again.
fn as_kept(run: KeptRun) -> HandRecord {
    let ended = run.ended.unwrap_or_else(|| Ended {
        ending: as_its_last_step(run.steps.last()),
        at_ms: run.began.at_ms,
        read_at_ms: None,
    });
    record(run.id, &run.began, run.steps, ended, None)
}

fn as_its_last_step(last: Option<&HandStep>) -> Ending {
    let Some(step) = last else {
        return Ending::OnlyLooked;
    };
    match step.became {
        Became::Changed => Ending::Changed {
            after: step.part.clone(),
            new: step.what.clone(),
        },
        Became::Nothing => Ending::NothingChanged {
            after: step.part.clone(),
        },
        Became::Sent | Became::Unknown => Ending::CannotTell,
    }
}

pub(crate) fn record(
    id: Uuid,
    began: &Began,
    steps: Vec<HandStep>,
    ended: Ended,
    seen: Option<SeenRows>,
) -> HandRecord {
    HandRecord {
        id: HandRecordId::from(id),
        conversation: HandConversation::from(&began.conversation),
        app: AppName {
            id: AppId::from(&began.app.id),
            name: began.name.clone(),
        },
        started_at: moment(began.at_ms),
        took_ms: Millis::of(u64::try_from(ended.at_ms - began.at_ms).unwrap_or_default()),
        steps: steps.into_iter().map(Into::into).collect(),
        ending: HandEnding::from(ended.ending),
        read_at: ended.read_at_ms.and_then(Moment::at_epoch_ms),
        seen,
    }
}

#[cfg(test)]
mod tests {
    use hand_rules::ending::ActKind;
    use turn_door::AskedBy;

    use super::*;
    use crate::planted::{installed, turn};

    fn left_with(became: Option<Became>) -> HandRecord {
        let app = installed("com.apple.mail", "Mail");
        let step = became.map(|became| HandStep {
            n: 1,
            act: ActKind::Press,
            part: "보내기".into(),
            text: None,
            became,
            what: None,
        });
        as_kept(KeptRun {
            id: Uuid::nil(),
            began: Began {
                conversation: turn(1, AskedBy::Person).of,
                app: app.copy,
                name: app.name,
                at_ms: 5,
            },
            steps: step.into_iter().collect(),
            ended: None,
        })
    }

    #[test]
    fn a_record_without_its_end_says_no_more_than_its_last_step() {
        for became in [Became::Sent, Became::Unknown] {
            assert_eq!(left_with(Some(became)).ending, HandEnding::CannotTell);
        }
        assert_eq!(left_with(None).ending, HandEnding::OnlyLooked);
        let after = "보내기".to_owned();
        assert_eq!(
            left_with(Some(Became::Nothing)).ending,
            HandEnding::NothingChanged { after }
        );
    }

    #[test]
    fn a_record_is_forgotten_past_its_thirty_days() {
        let mut records = Records::default();
        records.add(left_with(None));
        let none = HashSet::new();
        assert!(records.forget(&none, 5 + KEPT_FOR_MS).is_empty());
        assert_eq!(records.forget(&none, 6 + KEPT_FOR_MS).len(), 1);
        assert!(records.all().is_empty());
    }
}
