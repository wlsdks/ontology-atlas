use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

pub(crate) use talk_left_running::{LOOKS_FOR, LeftRunning};
pub(crate) use talk_open::{
    AtlasServerFor, HandOfTalk, HandedConnector, RoundChanges, TalkMode, TalkOpenFailure,
    TalkOpenInput, TalkOpened, TalkPanel, TalkProgram, TalkRun,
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
    panel_talk::PanelTalk, panel_talks::PanelTalks, talk_commands::TalkCommands,
    talk_files::TalkFiles, talk_hold::TalkHold, talk_open::TalkOpen,
    talk_part_shown::TalkPartShown, talk_pass::TalkPass, talk_picture_keep::TalkPictureKeep,
    talk_send::TalkSend, talk_stop::TalkStop, task_earlier_talk::TaskEarlierTalk,
    task_end_settle::TaskEndSettle, task_ends::TaskEnds,
};

act_door::operations! {
    pub(crate) register for Reads;
    fetch talk_models::TalkModels;
    fetch talk_account::TalkAccount;
    fetch talk_commands::TalkCommands;
    fetch talk_files::TalkFiles;
    act talk_open::TalkOpen;
    act talk_hold::TalkHold;
    act talk_picture_keep::TalkPictureKeep;
    act talk_pass::TalkPass;
    act talk_send::TalkSend;
    act talk_stop::TalkStop;
    fetch talk_part_shown::TalkPartShown;
    fetch talk_words_shown::TalkWordsShown;
    act task_ask_answer::TaskAskAnswer;
    act task_end_settle::TaskEndSettle;
    fetch task_ask_file::TaskAskFile;
    fetch task_ends::TaskEnds;
    fetch task_while_closed::TaskWhileClosed;
    stream task_asks::TaskAsks;
    stream task_talk::TaskTalk;
    fetch panel_talks::PanelTalks;
    fetch task_earlier_talk::TaskEarlierTalk;
    fetch panel_talk::PanelTalk;
    fetch talk_left_running::TalkLeftRunning;
    query task_talk_before::TaskTalkBefore;
    query task_talk_step::TaskTalkStep;
}
