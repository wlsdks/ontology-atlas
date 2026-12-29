use atlas_contract::wire;

use crate::ItemKey;

/// How it goes with a message the person sent from Atlas.
pub enum Sending {
    /// It is being typed into the agent's input line.
    Types { text: String },
    /// It stood there alone, and Return was pressed.
    Entered,
    /// A command stood there alone, and Return was pressed. An agent need not say one back.
    CommandEntered,
    /// The agent said it back, as the line `line`.
    SaidBack { line: ItemKey },
    /// It was typed and Return was not pressed, so it may stand in the input line still.
    NotEntered { why: WhyNotEntered },
    /// The input line of one that was not entered holds nothing now.
    LineIsClear,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyNotEntered {
    /// The person typed in the terminal meanwhile.
    PersonTyped,
    /// The agent began to ask something.
    Asks,
    MenuStands,
    /// Nothing on the terminal looks like the input line Atlas knows.
    LineNotFound,
    /// The message never came to stand in the input line, whole and alone.
    NotThere,
    /// The agent or its terminal ended.
    Gone,
    /// Nothing would hold the agent to the message's limit, as its hooks are switched off.
    NothingHolds,
    /// It was typed for the person to read and enter.
    LeftToThePerson,
}
