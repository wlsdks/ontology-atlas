use crate::opening::Agent;

/// How the agent stands. Atlas starts it itself here, so nothing has to be read from what is drawn.
pub(crate) struct AgentMarks {
    agent: Agent,
    began_anew: bool,
    is_spare: bool,
}

#[expect(
    clippy::unused_self,
    reason = "the marks of the other systems are taken out of what is drawn"
)]
impl AgentMarks {
    pub(crate) const fn new() -> Self {
        Self {
            agent: Agent::Starting,
            began_anew: false,
            is_spare: false,
        }
    }

    pub(crate) const fn stands(&mut self, agent: Agent) {
        self.agent = agent;
    }

    pub(crate) const fn begins_anew(&mut self) {
        self.began_anew = true;
    }

    pub(crate) const fn turns_to_the_spare(&mut self) {
        self.is_spare = true;
    }

    pub(crate) const fn agent(&self) -> Agent {
        self.agent
    }

    pub(crate) const fn began_anew(&self) -> bool {
        self.began_anew
    }

    pub(crate) const fn is_spare(&self) -> bool {
        self.is_spare
    }

    /// No version is laid on Windows, so none is refused.
    pub(crate) const fn took_no_other_rules(&self) -> bool {
        false
    }

    pub(crate) fn take_from(&mut self, output: &[u8]) -> Vec<u8> {
        output.to_vec()
    }

    pub(crate) fn rest(&mut self) -> Vec<u8> {
        Vec::new()
    }
}
