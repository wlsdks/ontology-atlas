use serde_json::{Value, json};
use turn_judge::{
    AgentRuns, Allowed, Arguments, Asked, Asking, Call, CardSlot, Copies, HostedCall, JudgeFacts,
    Known, Mandate, Offered, OpenedFolders, OptionKind, Placed, Question, Refusal, Request, Review,
    StartedBy, ToolName, TurnId, TurnRemovals, TurnStart, TurnTools, Undo, Verdict, Within, Work,
    judge,
};

pub(crate) const ASKED: Asked<'static> = Asked {
    id: "7",
    shown: "Edit /vault/a.md",
};
pub(crate) const ALLOW_ONCE: Offered<'static> = Offered {
    id: "yes",
    kind: OptionKind::AllowOnce,
};
pub(crate) const QUESTION: Question<'static> = Question::OfAProgram {
    asked: ASKED,
    options: &[ALLOW_ONCE],
};

/// Every fact known, and none of them in the way of an edit in the vault.
pub(crate) const KNOWN: JudgeFacts<'static> = JudgeFacts {
    place: Known::Yes(Placed::InVault),
    agent_runs: Known::Yes(AgentRuns::InTheVault),
    undo: Known::Yes(Undo::Ready),
    copies: Known::Yes(Copies::EveryFile),
    organization_fits: Known::Yes(None),
    removals: Known::Yes(TurnRemovals::Counted { so_far: 0 }),
    card_slot: Known::Yes(CardSlot::Open),
};

pub(crate) fn placed(place: Placed) -> JudgeFacts<'static> {
    JudgeFacts {
        place: Known::Yes(place),
        ..KNOWN
    }
}

pub(crate) fn arguments(value: &Value) -> Arguments {
    value.as_object().expect("arguments").clone()
}

pub(crate) fn start() -> TurnStart {
    TurnStart {
        turn: TurnId {
            conversation: "c1".to_string(),
            turn: "t1".to_string(),
        },
        started_by: StartedBy::Person,
        folders: OpenedFolders::new("/vault", None),
        asking: Asking::ByTheRule,
        work: Work::Changes,
        within: None,
        tools: TurnTools::default(),
    }
}

pub(crate) fn mandate() -> Mandate {
    Mandate::new(start())
}

pub(crate) fn mandate_within(place: Within) -> Mandate {
    let within = Some(place);
    Mandate::new(TurnStart { within, ..start() })
}

pub(crate) fn mandate_in(folders: OpenedFolders) -> Mandate {
    Mandate::new(TurnStart { folders, ..start() })
}

pub(crate) const fn asking(call: Call<'_>) -> Request<'_> {
    Request {
        question: QUESTION,
        call,
    }
}

/// `None` when the person is asked; nothing here is refused, but a read of the built-in agent.
pub(crate) fn allowed(
    mandate: &Mandate,
    call: Call<'_>,
    facts: &JudgeFacts<'_>,
) -> Option<Allowed> {
    match judge(Some(mandate), &asking(call), facts) {
        Verdict::Allow(proof) => Some(proof.into_allowed()),
        held => {
            let asks = matches!(
                held,
                Verdict::AskPerson(_) | Verdict::Refuse(Refusal::OutsideOpenedFolders)
            );
            assert!(asks, "{held:?}");
            None
        }
    }
}

pub(crate) fn applies(target: &str, removes: Option<&str>) -> Allowed {
    Allowed::Applies {
        target: target.to_string(),
        removes: removes.map(str::to_string),
    }
}

/// The arguments of [`edit`].
pub(crate) fn of_a_note() -> Arguments {
    arguments(&json!({ "file_path": "/vault/a.md" }))
}

/// An edit of a note by the agent's own tool, which goes under [`mandate`] and [`KNOWN`].
pub(crate) fn edit(arguments: &Arguments) -> HostedCall<'_> {
    HostedCall {
        tool: Some("Edit"),
        name_is: ToolName::Stated,
        kind: Some("edit"),
        review: Review::Permission,
        path: turn_judge::first_path(arguments),
        listed: &[],
        arguments,
        atlas_server: Some("atlas-vault"),
    }
}

/// A write by the Atlas tool `named`, spelled with its server.
pub(crate) fn atlas_write<'a>(named: &'a str, arguments: &'a Arguments) -> HostedCall<'a> {
    HostedCall {
        tool: Some(named),
        kind: Some("other"),
        review: Review::OntologyWrite,
        ..edit(arguments)
    }
}
