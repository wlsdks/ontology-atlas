use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

pub(crate) use talk_open::{
    AtlasServerFor, ConnectorReached, ConnectorValue, ConnectorValueIs, HandedConnector, TalkMode,
    TalkOpenFailure, TalkOpenInput, TalkOpened, TalkPanel, TalkProgram, TalkRun,
};
#[cfg(target_os = "macos")]
pub(crate) use task_ask_answer::TaskAskAnswer;
#[cfg(target_os = "macos")]
pub(super) use task_ask_answer::{
    GivenAnswer, TaskAskAnswerFailure, TaskAskAnswerInput, TaskAskAnswerSeen, TaskAskAnswerTarget,
};
pub(crate) use task_asks::{
    AgentStanding, AskingTerminal, TaskAsk, TaskAsks, TaskAsksItem, TaskAsksSnapshot,
};
pub(crate) use task_talk::{TaskTalk, newest_of};
#[cfg(all(test, target_os = "macos"))]
pub(crate) use {
    panel_talk::PanelTalk, panel_talks::PanelTalks, talk_hold::TalkHold, talk_open::TalkOpen,
    talk_send::TalkSend, talk_stop::TalkStop, task_ask_answer::TaskAskAnswer,
    task_end_settle::TaskEndSettle, task_ends::TaskEnds,
    talk_send::TalkSend, talk_stop::TalkStop,
};

act_door::operations! {
    pub(crate) register for Reads;
    act talk_open::TalkOpen;
    act talk_hold::TalkHold;
    act talk_send::TalkSend;
    act talk_stop::TalkStop;
    act task_ask_answer::TaskAskAnswer;
    act task_end_settle::TaskEndSettle;
    fetch task_ends::TaskEnds;
    stream task_asks::TaskAsks;
    stream task_talk::TaskTalk;
    fetch panel_talks::PanelTalks;
    fetch panel_talk::PanelTalk;
    query task_talk_before::TaskTalkBefore;
    query task_talk_step::TaskTalkStep;
}
