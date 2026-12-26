use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

#[cfg(all(test, target_os = "macos"))]
pub(crate) use task_ask_answer::{
    TaskAskAnswer, TaskAskAnswerFailure, TaskAskAnswerInput, TaskAskAnswerSeen, TaskAskAnswerTarget,
};
pub(crate) use task_asks::{TaskAsk, TaskAsks, TaskAsksItem, TaskAsksSnapshot};
pub(crate) use task_talk::{TaskTalk, newest_of};

act_door::operations! {
    pub(crate) register for Reads;
    act task_ask_answer::TaskAskAnswer;
    stream task_asks::TaskAsks;
    stream task_talk::TaskTalk;
    query task_talk_before::TaskTalkBefore;
    query task_talk_step::TaskTalkStep;
}
