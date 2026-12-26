use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(target_os = "macos")]
mod task_ask_answer_from_menu_bar;

pub(crate) use talk_open::{
    AtlasServerFor, ConnectorReached, ConnectorValue, ConnectorValueIs, HandedConnector, TalkMode,
    TalkOpenFailure, TalkOpenInput, TalkOpened, TalkPanel, TalkProgram, TalkRun,
};
pub(crate) use task_asks::{
    AgentStanding, AskingTerminal, TaskAsk, TaskAsks, TaskAsksItem, TaskAsksSnapshot,
};
pub(crate) use task_talk::{TaskTalk, newest_of};
#[cfg(all(test, target_os = "macos"))]
pub(crate) use {
    panel_talk::PanelTalk, panel_talks::PanelTalks, talk_hold::TalkHold, talk_open::TalkOpen,
    talk_send::TalkSend, talk_stop::TalkStop, task_ask_answer::TaskAskAnswer,
};

act_door::operations! {
    pub(crate) register for Reads;
    act talk_open::TalkOpen;
    act talk_hold::TalkHold;
    act talk_send::TalkSend;
    act talk_stop::TalkStop;
    act task_ask_answer::TaskAskAnswer;
    stream task_asks::TaskAsks;
    stream task_talk::TaskTalk;
    fetch panel_talks::PanelTalks;
    fetch panel_talk::PanelTalk;
    query task_talk_before::TaskTalkBefore;
    query task_talk_step::TaskTalkStep;
}

/// Adds the answer to a request and nothing else, for the menu bar panel.
#[cfg(target_os = "macos")]
pub(crate) fn answers_alone(catalogue: &mut act_door::CatalogueBuilder, reads: &Reads) {
    let answers = task_ask_answer_from_menu_bar::FromMenuBar(reads.clone());
    catalogue.act::<task_ask_answer::TaskAskAnswer>(answers);
}
