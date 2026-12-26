//! What the steps were given and gave back, for whoever opens one: in memory, and only so much.

use std::collections::VecDeque;
use std::sync::Arc;

use agent_talk::{ItemKey, StepDetail, Wanted};
use atlas_contract::{Count, wire};

use super::view::Returned;
use crate::limits::{STEP_DETAIL_BYTES, STEP_OUTPUT_BYTES};

#[wire(output)]
#[derive(Clone)]
pub struct KeptDetail {
    /// `None` where it was not told, or is too long to be kept.
    pub given: Option<Arc<Wanted>>,
    pub returned: Option<KeptOutput>,
}

#[wire(output)]
#[derive(Clone)]
pub struct KeptOutput {
    pub text: String,
    pub shows: OutputShows,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutputShows {
    All,
    /// The last `lines` of `of`, the first of which may lack its beginning. The rest is not kept here.
    End {
        lines: Count,
        of: Count,
    },
}

#[derive(Default, Clone)]
pub(super) struct Details {
    kept: VecDeque<Kept>,
    bytes: usize,
}

#[derive(Clone)]
struct Kept {
    step: ItemKey,
    bytes: usize,
    detail: KeptDetail,
}

impl Details {
    /// The steps that made room for this one.
    pub(super) fn keep(&mut self, step: &ItemKey, detail: StepDetail) -> Vec<ItemKey> {
        let before = self.kept.iter().rposition(|kept| kept.step == *step);
        let before = before.and_then(|place| self.kept.remove(place));
        self.bytes -= before.as_ref().map_or(0, |kept| kept.bytes);
        let before = before.and_then(|kept| kept.detail.given);
        let given = detail.given.or(before);
        let given = given.map(|given| (given.bytes(), given));
        let given = given.filter(|(bytes, _)| *bytes <= STEP_DETAIL_BYTES / 4);
        let returned = detail.returned.map(KeptOutput::of);
        let output_bytes = returned.as_ref().map_or(0, |output| output.text.len());
        let bytes = given.as_ref().map_or(0, |(bytes, _)| *bytes) + output_bytes;
        self.bytes += bytes;
        self.kept.push_back(Kept {
            step: step.clone(),
            bytes,
            detail: KeptDetail {
                given: given.map(|(_, given)| given),
                returned,
            },
        });
        let mut let_go = Vec::new();
        while self.bytes > STEP_DETAIL_BYTES
            && let Some(oldest) = self.kept.pop_front()
        {
            self.bytes -= oldest.bytes;
            let_go.push(oldest.step);
        }
        let_go
    }

    pub(super) const fn bytes(&self) -> usize {
        self.bytes
    }

    pub(super) fn of(&self, step: &str) -> Option<&KeptDetail> {
        let mut kept = self.kept.iter().rev();
        let kept = kept.find(|kept| kept.step.as_str() == step);
        kept.map(|kept| &kept.detail)
    }

    pub(super) fn returned(&self, step: &ItemKey) -> Returned {
        let kept = self.of(step.as_str());
        if kept.is_some_and(|kept| kept.returned.is_some()) {
            Returned::Kept
        } else {
            Returned::Nothing
        }
    }
}

impl KeptOutput {
    fn of(text: String) -> Self {
        let over = text.len().saturating_sub(STEP_OUTPUT_BYTES);
        if over == 0 {
            let shows = OutputShows::All;
            return Self { text, shows };
        }
        let end = text.get(text.ceil_char_boundary(over)..);
        let end = end.unwrap_or_default().to_owned();
        let lines = |text: &str| Count::of(text.lines().count() as u64);
        Self {
            shows: OutputShows::End {
                lines: lines(&end),
                of: lines(&text),
            },
            text: end,
        }
    }
}
