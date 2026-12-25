//! What the menu bar says as readings come, fail and come again.

use atlas_contract::{Count, Moment};
use control_tower::{
    Agent, AgentId, Answer, Doing, Gap, IconState, Kind, Missing, NotRead, ProjectId, Sentence,
    Source, Standing, Tower,
};

fn at(seconds: i64) -> Moment {
    Moment::at_epoch_ms(1_798_000_000_000 + seconds * 1000).expect("a moment that can be written")
}

fn agent(id: &str, project: &str, doing: Doing) -> Agent {
    Agent {
        id: AgentId(id.to_string()),
        project: ProjectId {
            name: project.to_string(),
            key: format!("/work/{project}"),
        },
        title: None,
        doing,
        place: String::new(),
        is_in_background: false,
        is_from_before: false,
    }
}

fn sessions() -> Source {
    sessions_of("own")
}

fn sessions_of(settings: &str) -> Source {
    let settings = settings.to_string();
    Source::Sessions { settings }
}

fn asking(sources: impl IntoIterator<Item = Source>) -> Tower {
    let mut tower = Tower::default();
    tower.ask(sources);
    tower
}

fn fail_twice(tower: &mut Tower, source: &Source) {
    for second in [100, 110] {
        tower.read(source, Err(NotRead), at(second));
    }
}

fn waits(count: u64) -> (IconState, Sentence) {
    let count = Count::of(count);
    (
        IconState::NeedsYou { waits: count },
        Sentence::Waits { count },
    )
}

fn lost(second: Option<i64>) -> (IconState, Sentence) {
    let last_read_at = second.map(at);
    (IconState::Trouble, Sentence::Lost { last_read_at })
}

fn said(answer: &Answer) -> (IconState, Sentence) {
    (answer.icon, answer.sentence)
}

fn order(answer: &Answer) -> Vec<(&str, Vec<&str>)> {
    let projects = answer.projects.iter();
    let named = projects.map(|project| {
        let rows = project.rows.iter().map(|row| row.agent.as_str());
        (project.name.as_str(), rows.collect())
    });
    named.collect()
}

#[test]
fn a_wait_in_the_project_that_is_not_in_front_is_shown_with_its_project() {
    let mut tower = asking([sessions()]);
    let read = vec![
        agent("1", "atlas", Doing::Works),
        agent("2", "shop", Doing::WaitsForLeave),
        agent("3", "atlas", Doing::Replied),
    ];
    tower.read(&sessions(), Ok(read), at(0));
    let answer = tower.answer();
    assert_eq!(said(&answer), waits(1));
    assert_eq!(answer.gaps, []);
    assert_eq!(
        order(&answer),
        [("shop", vec!["2"]), ("atlas", vec!["1", "3"])]
    );
}

#[test]
fn a_list_that_fails_twice_is_trouble_and_never_nothing_waits() {
    for before in [
        vec![],
        vec![agent("1", "atlas", Doing::Works)],
        vec![agent("1", "atlas", Doing::WaitsForAnswer)],
    ] {
        let mut tower = asking([sessions()]);
        tower.read(&sessions(), Ok(before.clone()), at(0));
        let first = tower.answer();
        tower.read(&sessions(), Err(NotRead), at(10));
        assert_eq!(tower.answer(), first, "one failure changes nothing yet");
        tower.read(&sessions(), Err(NotRead), at(20));
        let answer = tower.answer();
        assert_eq!(said(&answer), lost(Some(0)));
        let rows = answer.projects.iter().flat_map(|project| &project.rows);
        let standings: Vec<Standing> = rows.map(|row| row.standing).collect();
        assert_eq!(
            standings,
            vec![Standing::LastSeen { at: at(0) }; before.len()]
        );
    }
}

#[test]
fn one_lost_source_among_two_is_enough_whatever_the_other_says() {
    for other in [
        vec![],
        vec![agent("chat", "atlas", Doing::Works)],
        vec![agent("chat", "atlas", Doing::Failed)],
        vec![agent("chat", "atlas", Doing::Unclear)],
    ] {
        let mut tower = asking([sessions(), Source::Chats]);
        tower.read(&sessions(), Ok(vec![]), at(0));
        tower.read(&Source::Chats, Ok(other), at(0));
        fail_twice(&mut tower, &sessions());
        assert_eq!(said(&tower.answer()), lost(Some(0)));
    }
}

#[test]
fn a_known_wait_is_told_and_does_not_hide_the_gap_beside_it() {
    let last_read_at = Some(at(0));
    for (read_first, fails, missing) in [
        (true, false, None),
        (false, false, Some(Missing::NotReadYet)),
        (true, true, Some(Missing::Lost { last_read_at })),
    ] {
        let mut tower = asking([sessions(), Source::Chats]);
        let chat = agent("chat", "atlas", Doing::WaitsForLeave);
        tower.read(&Source::Chats, Ok(vec![chat]), at(0));
        if read_first {
            tower.read(&sessions(), Ok(vec![]), at(0));
        }
        if fails {
            fail_twice(&mut tower, &sessions());
        }
        let answer = tower.answer();
        assert_eq!(said(&answer), waits(1));
        let kind = Kind::Session;
        let gaps: Vec<Gap> = missing
            .into_iter()
            .map(|missing| Gap { kind, missing })
            .collect();
        assert_eq!(answer.gaps, gaps);
    }
}

#[test]
fn one_settings_folder_that_fails_keeps_its_wait_and_the_fresh_reading_of_the_other() {
    let (own, work) = (sessions_of("own"), sessions_of("work"));
    let mut tower = asking([own.clone(), work.clone()]);
    let waiting = agent("1", "atlas", Doing::WaitsForLeave);
    tower.read(&work, Ok(vec![waiting]), at(0));
    tower.read(&own, Ok(vec![]), at(0));
    tower.read(&work, Err(NotRead), at(10));
    let works = agent("2", "shop", Doing::Works);
    tower.read(&own, Ok(vec![works]), at(10));
    let answer = tower.answer();
    assert_eq!(said(&answer), waits(1));
    assert_eq!(order(&answer), [("atlas", vec!["1"]), ("shop", vec!["2"])]);
}

#[test]
fn of_two_lost_sources_the_one_lost_for_longest_is_named() {
    let mut tower = asking([sessions(), Source::Chats]);
    tower.read(&sessions(), Ok(vec![]), at(50));
    tower.read(&Source::Chats, Ok(vec![]), at(5));
    fail_twice(&mut tower, &sessions());
    fail_twice(&mut tower, &Source::Chats);
    assert_eq!(said(&tower.answer()), lost(Some(5)));
}

#[test]
fn a_reading_that_comes_again_is_believed_at_once() {
    let mut tower = asking([sessions()]);
    fail_twice(&mut tower, &sessions());
    assert_eq!(said(&tower.answer()), lost(None));
    tower.read(&sessions(), Ok(vec![]), at(120));
    let answer = tower.answer();
    assert_eq!(said(&answer), (IconState::Quiet, Sentence::Quiet));
    assert_eq!(answer.gaps, []);
}

#[test]
fn nothing_is_called_quiet_before_every_source_was_read() {
    let not_yet = (IconState::NotReadYet, Sentence::NotReadYet);
    assert_eq!(said(&Tower::default().answer()), not_yet, "none is asked");
    for (doing, icon) in [
        (None, IconState::NotReadYet),
        (Some(Doing::Replied), IconState::NotReadYet),
        (Some(Doing::Works), IconState::Working),
        (Some(Doing::Failed), IconState::Trouble),
    ] {
        let mut tower = asking([sessions(), Source::Chats]);
        assert_eq!(said(&tower.answer()), not_yet);
        tower.read(&sessions(), Err(NotRead), at(0));
        assert_eq!(said(&tower.answer()), not_yet, "after one failure");
        let chats = doing.map(|doing| agent("chat", "atlas", doing));
        tower.read(&Source::Chats, Ok(chats.into_iter().collect()), at(0));
        assert_eq!(said(&tower.answer()), (icon, Sentence::NotReadYet));
    }
}

#[test]
fn a_known_state_is_said_once_every_source_was_read() {
    for (doing, icon, sentence) in [
        (
            Doing::Works,
            IconState::Working,
            Sentence::Works {
                count: Count::of(1),
            },
        ),
        (
            Doing::Failed,
            IconState::Trouble,
            Sentence::Failed {
                count: Count::of(1),
            },
        ),
        (
            Doing::Unclear,
            IconState::Trouble,
            Sentence::Unclear {
                count: Count::of(1),
            },
        ),
        (Doing::Replied, IconState::Quiet, Sentence::Quiet),
    ] {
        let mut tower = asking([sessions()]);
        tower.read(&sessions(), Ok(vec![agent("1", "atlas", doing)]), at(0));
        assert_eq!(said(&tower.answer()), (icon, sentence));
        tower.read(&sessions(), Ok(vec![]), at(10));
        assert_eq!(
            said(&tower.answer()),
            (IconState::Quiet, Sentence::Quiet),
            "it ended"
        );
    }
}

#[test]
fn a_source_that_is_asked_no_more_goes_with_its_agents_and_its_late_answers() {
    let mut tower = asking([sessions(), Source::Chats]);
    tower.read(&Source::Chats, Ok(vec![]), at(0));
    let waiting = vec![agent("1", "atlas", Doing::WaitsForLeave)];
    tower.read(&sessions(), Ok(waiting.clone()), at(0));
    tower.ask([Source::Chats]);
    tower.read(&sessions(), Ok(waiting), at(10));
    let answer = tower.answer();
    assert_eq!(said(&answer), (IconState::Quiet, Sentence::Quiet));
    assert_eq!(answer.projects, []);
}

#[test]
fn since_is_kept_while_an_agent_does_the_same_and_begins_anew_when_it_does_another() {
    let mut tower = asking([sessions()]);
    for (second, doing, expected) in [
        // It may have worked for hours before Atlas first looked.
        (0, Doing::Works, None),
        (5, Doing::Works, None),
        (10, Doing::WaitsForLeave, Some(10)),
        (400, Doing::WaitsForLeave, Some(10)),
        (410, Doing::Works, Some(410)),
    ] {
        tower.read(
            &sessions(),
            Ok(vec![agent("1", "atlas", doing)]),
            at(second),
        );
        let since_at = tower.answer().projects[0].rows[0].since_at;
        assert_eq!(since_at, expected.map(at), "at {second} s");
    }
}

#[test]
fn what_changed_while_the_list_was_lost_has_no_time() {
    let mut tower = asking([sessions()]);
    tower.read(&sessions(), Ok(vec![]), at(0));
    for second in [10, 20] {
        tower.read(&sessions(), Err(NotRead), at(second));
    }
    let waiting = agent("1", "atlas", Doing::WaitsForLeave);
    tower.read(&sessions(), Ok(vec![waiting]), at(900));
    assert_eq!(tower.answer().projects[0].rows[0].since_at, None);
}

#[test]
fn the_project_that_waits_longest_comes_first() {
    let mut tower = asking([sessions()]);
    let shop = agent("1", "shop", Doing::WaitsForLeave);
    let atlas = agent("2", "atlas", Doing::WaitsForLeave);
    tower.read(&sessions(), Ok(vec![]), at(0));
    tower.read(&sessions(), Ok(vec![shop.clone()]), at(10));
    tower.read(&sessions(), Ok(vec![shop, atlas]), at(20));
    let answer = tower.answer();
    let names: Vec<_> = answer.projects.iter().map(|it| it.name.as_str()).collect();
    assert_eq!(names, ["shop", "atlas"]);
}

#[test]
fn an_agent_named_twice_is_one_and_its_wait_still_ages() {
    let works = agent("1", "atlas", Doing::Works);
    let waiting = agent("1", "atlas", Doing::WaitsForLeave);
    for read in [
        vec![waiting.clone(), waiting.clone()],
        vec![waiting.clone(), works.clone()],
        vec![works, waiting],
    ] {
        let mut tower = asking([sessions()]);
        tower.read(&sessions(), Ok(vec![]), at(0));
        for second in [5, 10, 300] {
            tower.read(&sessions(), Ok(read.clone()), at(second));
        }
        let answer = tower.answer();
        assert_eq!(said(&answer), waits(1));
        assert_eq!(answer.projects[0].rows.len(), 1);
        assert_eq!(answer.projects[0].rows[0].since_at, Some(at(5)));
    }
}

#[test]
fn a_session_that_two_settings_folders_list_is_one_and_the_fresh_word_wins() {
    let (own, work) = (sessions_of("own"), sessions_of("work"));
    let waiting = agent("1", "atlas", Doing::WaitsForLeave);
    let works = agent("1", "atlas", Doing::Works);
    for (first, second) in [(&own, &work), (&work, &own)] {
        let mut tower = asking([own.clone(), work.clone()]);
        tower.read(first, Ok(vec![waiting.clone()]), at(0));
        tower.read(second, Ok(vec![waiting.clone()]), at(0));
        assert_eq!(said(&tower.answer()), waits(1));
        fail_twice(&mut tower, first);
        tower.read(second, Ok(vec![works.clone()]), at(120));
        let answer = tower.answer();
        assert_eq!(said(&answer), lost(Some(0)));
        let rows = &answer.projects[0].rows;
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (rows[0].doing, rows[0].standing),
            (Doing::Works, Standing::Now)
        );
    }
}

#[test]
fn the_longest_wait_stands_first_and_then_the_last_change() {
    let mut tower = asking([sessions()]);
    let mut agents = Vec::new();
    for (second, id, doing) in [
        (0, "old work", Doing::Works),
        (10, "old wait", Doing::WaitsForAnswer),
        (20, "new wait", Doing::WaitsForLeave),
        (30, "new work", Doing::Replied),
    ] {
        agents.push(agent(id, "atlas", doing));
        tower.read(&sessions(), Ok(agents.clone()), at(second));
    }
    let answer = tower.answer();
    assert_eq!(said(&answer), waits(2));
    assert_eq!(
        order(&answer),
        [(
            "atlas",
            vec!["old wait", "new wait", "new work", "old work"]
        )]
    );
}

#[test]
fn a_wait_that_was_only_last_seen_stands_below_one_that_stands_now() {
    let mut tower = asking([sessions(), Source::Chats]);
    let seen = [
        agent("lost", "atlas", Doing::WaitsForLeave),
        agent("lost", "desk", Doing::WaitsForLeave),
    ];
    tower.read(&sessions(), Ok(seen[..1].to_vec()), at(0));
    fail_twice(&mut tower, &sessions());
    let live = vec![
        agent("a", "atlas", Doing::WaitsForLeave),
        agent("b", "shop", Doing::WaitsForLeave),
    ];
    tower.read(&Source::Chats, Ok(live), at(120));
    let answer = tower.answer();
    assert_eq!(said(&answer), waits(2));
    assert_eq!(
        order(&answer),
        [("atlas", vec!["a", "lost"]), ("shop", vec!["b"])]
    );

    let mut tower = asking([sessions(), Source::Chats]);
    tower.read(&sessions(), Ok(seen[1..].to_vec()), at(0));
    fail_twice(&mut tower, &sessions());
    let live = vec![agent("b", "shop", Doing::WaitsForLeave)];
    tower.read(&Source::Chats, Ok(live), at(120));
    assert_eq!(
        order(&tower.answer()),
        [("shop", vec!["b"]), ("desk", vec!["lost"])]
    );
}

#[test]
fn the_order_in_which_a_reading_lists_its_agents_changes_nothing() {
    let mut agents = vec![
        agent("a", "atlas", Doing::WaitsForLeave),
        agent("b", "atlas", Doing::WaitsForLeave),
        agent("c", "atlas", Doing::Works),
        agent("d", "atlas", Doing::Works),
    ];
    let answer = |agents: Vec<Agent>| {
        let mut tower = asking([sessions()]);
        tower.read(&sessions(), Ok(agents), at(0));
        tower.answer()
    };
    let first = answer(agents.clone());
    assert_eq!(order(&first), [("atlas", vec!["a", "b", "c", "d"])]);
    agents.reverse();
    assert_eq!(answer(agents), first);
}

#[test]
fn two_projects_of_one_name_and_two_kinds_of_one_id_stay_apart() {
    let mut tower = asking([sessions(), Source::Chats]);
    let session = agent("1", "app", Doing::Works);
    let mut chat = session.clone();
    chat.project.key = "/other/app".to_string();
    tower.read(&sessions(), Ok(vec![session]), at(0));
    tower.read(&Source::Chats, Ok(vec![chat]), at(0));
    let answer = tower.answer();
    let told: Vec<(&str, &str, Kind)> = answer
        .projects
        .iter()
        .map(|project| {
            let kind = project.rows[0].kind;
            (project.name.as_str(), project.key.as_str(), kind)
        })
        .collect();
    assert_eq!(
        told,
        [
            ("app", "/other/app", Kind::Chat),
            ("app", "/work/app", Kind::Session)
        ]
    );
}
