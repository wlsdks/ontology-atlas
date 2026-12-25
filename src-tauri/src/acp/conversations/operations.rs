use super::Conversations;

#[cfg(test)]
mod generated_types_tests;

pub(super) use agent_conversation::{
    AgentConversation, ConversationItem, ConversationShown, ProgramShown, RememberedShown,
};
pub(super) use agent_end::EndKeeps;
pub(super) use request_answer::RequestAnswer;

act_door::operations! {
    pub(crate) register for Conversations;
    stream agent_conversation::AgentConversation;
    query agent_conversations::AgentConversations;
    fetch agent_programs_in_app::AgentProgramsInApp;
    cue agent_turn_stop::AgentTurnStop;
    cue agents_asking::AgentsAsking;
    act agent_start::AgentStart;
    act agent_prompt::AgentPrompt;
    act agent_choice::AgentChoice;
    act agent_end::AgentEnd;
    act request_answer::RequestAnswer;
}
