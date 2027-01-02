use atlas_contract::ByteSize;
use machine_calls::resources::Memory;

use super::super::{
    BELOW_WELL, BETWEEN_KINDS, Layout, layout,
    tests::{laid_out_on, nothing, said, session, setting},
};
use super::*;
use crate::app_shell::outside_window::sessions::State;
use crate::app_shell::this_mac::ThisMac;
use crate::app_shell::tray::Language;
use crate::app_shell::tray::panel::Cards;

const GIB: u64 = 1 << 30;

fn held(by: By, cores: f64, gigabytes: u64) -> Held {
    Held {
        by,
        cores: Some(cores),
        memory_bytes: gigabytes * GIB,
    }
}

fn line(ports: &[u16], program: &str, runs: Runs) -> PortLine {
    PortLine {
        ports: ports.to_vec(),
        program: program.into(),
        runs,
    }
}

fn overview() -> Overview {
    Overview {
        busy_cores: Some(12.8),
        core_count: 18,
        memory: Memory {
            used_bytes: 44 * GIB,
            total_bytes: 64 * GIB,
            pressure: Some(Pressure::Normal),
        },
        holders: vec![
            held(By::Session(7), 4.6, 10),
            held(By::Program("Browser".into()), 1.0, 6),
        ],
        ports: Some(vec![
            line(&[5173], "vite.js", Runs::ForSession(7)),
            line(&[3198], "serve.mjs", Runs::InFolder("main".into())),
            line(&[5000, 7000], "AirPlay Receiver", Runs::AsPartOfMacos),
            line(&[6768], "Browser", Runs::OnItsOwn),
        ]),
    }
}

fn mac() -> ThisMac {
    ThisMac {
        load: Load::Read(overview()),
        disk: Some(DiskRoom {
            total: ByteSize::of(994_610_000_000),
            free: ByteSize::of(502_990_000_000),
            is_low: false,
        }),
        heat: Some(Heat {
            hottest: Celsius::Told(66),
            fan: Some(Fan {
                speed: 1_462,
                top_speed: 5_777,
            }),
            judged: Judged::Normal,
        }),
    }
}

/// Under one session that works in `fix` of `shop`, with the process 7.
fn over(mac: ThisMac, unfolded: &[Group], room: f64) -> Layout {
    let shown = Shown {
        works: vec![session("a", "shop", Some("fix"), State::Works)],
        ..nothing()
    };
    laid_out_on(&shown, &Figures::after(mac, None), unfolded, room)
}

fn part<'a>(layout: &'a Layout, name: &Name) -> &'a Part {
    let mut parts = layout.rows.parts.iter();
    let part = parts.find(|part| part.name == *name);
    part.unwrap_or_else(|| panic!("no {name:?}"))
}

fn figure(layout: &Layout, figure: Figure) -> &Part {
    part(layout, &Name::Figure(figure))
}

fn inks(part: &Part) -> Vec<Ink> {
    part.texts.iter().map(|text| text.ink).collect()
}

/// Nothing of one part stands on something else of it, and all of it within the row.
fn nothing_overlaps(part: &Part) {
    let mut spans: Vec<(f64, f64)> = part
        .texts
        .iter()
        .filter(|text| !text.words.is_empty())
        .map(|text| (text.frame.origin.x, right_of(text)))
        .chain(
            part.squares
                .iter()
                .map(|(at, _)| (at.origin.x, at.origin.x + at.size.width)),
        )
        .collect();
    spans.sort_by(|one, other| one.0.total_cmp(&other.0));
    for two in spans.windows(2) {
        assert!(two[0].1 < two[1].0, "{:?}: {spans:?}", said(part));
    }
    let ends = spans.last().expect("some words").1;
    assert!(spans[0].0 >= LABEL_LEFT && ends <= TEXT_RIGHT, "{spans:?}");
}

#[test]
fn it_stands_as_it_was_drawn() {
    let layout = over(mac(), &[], 900.0);
    let line = layout.rows.parts.first().expect("the session").frame;
    let well = part(&layout, &Name::Well).frame;
    let below = |part: &Part| part.frame.origin.y - well.origin.y;
    assert_eq!(well.origin.x, PADDING);
    assert_eq!(
        well.origin.y,
        line.origin.y + line.size.height + BETWEEN_KINDS
    );
    assert_eq!((well.size.width, well.size.height), (404.0, 180.0));
    let cpu = figure(&layout, Figure::Cpu);
    assert_eq!(below(cpu) + cpu.texts[0].frame.origin.y, 11.0);
    let bar = cpu.bars[0];
    assert_eq!(bar.frame, rect(78.0, 29.0, 316.0, 8.0));
    let memory = figure(&layout, Figure::Memory);
    assert_eq!(below(memory) + memory.texts[0].frame.origin.y, 54.0);
    let ports = part(&layout, &Name::Group(Group::Ports));
    let tops = [
        figure(&layout, Figure::Disk),
        figure(&layout, Figure::Heat),
        ports,
    ]
    .map(below);
    assert_eq!(tops, [92.0, 120.0, 148.0]);
    let foot = layout.foot.frame.origin.y;
    assert_eq!(foot, well.origin.y + 180.0 + BELOW_WELL);
    assert!(
        layout
            .foot
            .parts
            .iter()
            .all(|part| part.name != Name::Hairline)
    );

    let unfolded = over(mac(), &[Group::Ports], 900.0);
    let grown = part(&unfolded, &Name::Well).frame.size.height - 180.0;
    assert_eq!(grown, 4.0 * UNFOLDED + BELOW_UNFOLDED);
    assert_eq!(unfolded.height - layout.height, grown);
}

#[test]
fn a_bar_says_who_takes_the_most_and_how_much_is_used_of_how_much() {
    let layout = over(mac(), &[], 900.0);
    let cpu = figure(&layout, Figure::Cpu);
    assert_eq!(
        said(cpu),
        ["CPU", "12.8", "/ 18 cores", "fix", "4.6 cores", "other"]
    );
    assert_eq!(cpu.spoken, "CPU, fix 4.6 cores, 12.8 / 18 cores");
    let bar = cpu.bars[0];
    assert_eq!(bar.cells, 18);
    assert!((bar.named - 4.6 / 18.0).abs() < 1e-9);
    assert!((bar.named + bar.others - 12.8 / 18.0).abs() < 1e-9);
    let memory = figure(&layout, Figure::Memory);
    assert_eq!(
        said(memory),
        ["Memory", "44", "/ 64 GB", "fix", "10.0 GB", "other"]
    );
    assert_eq!(memory.bars[0].cells, 16);
    for part in &layout.rows.parts[2..] {
        nothing_overlaps(part);
    }
}

#[test]
fn the_other_rows_say_what_is_left_how_hot_it_is_and_who_listens() {
    let layout = over(mac(), &[], 900.0);
    let of = |one| said(figure(&layout, one));
    assert_eq!(of(Figure::Disk), ["Disk", "502 GB left", "of 994 GB"]);
    let heat = ["Heat", "Fan", "1,462", "/ 5,777 rpm", "66°C", "Normal"];
    assert_eq!(of(Figure::Heat), heat);
    let spoken = &figure(&layout, Figure::Heat).spoken;
    assert_eq!(
        spoken,
        "Heat, 66°C, hottest sensor, Normal, Fan 1,462 / 5,777 rpm"
    );
    let ports = part(&layout, &Name::Group(Group::Ports));
    let folded = [
        "5 ports",
        "5173",
        "fix",
        "3198",
        "folder main",
        "5000",
        "+1",
        "AirPlay Receiver",
    ];
    assert_eq!(said(ports), folded, "a fourth would not fit whole");

    let layout = over(mac(), &[Group::Ports], 900.0);
    let ports = part(&layout, &Name::Group(Group::Ports));
    assert_eq!((said(ports), ports.unfolds), (vec!["5 ports"], Some(true)));
    let (_, area) = layout.unfolded.last().expect("the ports");
    let rows: Vec<_> = area.parts.iter().map(said).collect();
    assert_eq!(rows[0], ["5173", "vite.js", "fix"]);
    assert_eq!(rows[1], ["3198", "serve.mjs", "folder main"]);
    assert_eq!(rows[2], ["5000", "+1", "AirPlay Receiver", "macOS"]);
    assert_eq!(rows[3], ["6768", "Browser"]);
    for part in &area.parts {
        nothing_overlaps(part);
        assert_eq!(part.press, Some(Press::Resources));
    }
}

#[test]
fn what_the_person_should_know_of_is_told_apart_and_nothing_else_is() {
    let calm = over(mac(), &[], 900.0);
    let every = |layout: &Layout| -> Vec<Ink> { layout.rows.parts.iter().flat_map(inks).collect() };
    assert!(!every(&calm).contains(&Ink::Alarm));
    assert!(calm.rows.parts.iter().all(|part| part.alarm.is_none()));

    let mut trouble = mac();
    let mut read = overview();
    read.memory.pressure = Some(Pressure::Warning);
    trouble.load = Load::Read(read);
    trouble.disk.as_mut().expect("a disk").is_low = true;
    trouble.heat.as_mut().expect("its heat").judged = Judged::SlowsTheMac;
    let layout = over(trouble, &[], 900.0);
    let alarms = |one| {
        let texts = figure(&layout, one).texts.iter();
        let alarms = texts.filter(|text| text.ink == Ink::Alarm);
        alarms.map(|text| text.words.as_str()).collect::<Vec<_>>()
    };
    assert_eq!(alarms(Figure::Memory), ["44", "/ 64 GB", "Running low"]);
    assert_eq!(alarms(Figure::Disk), ["502 GB left"]);
    assert_eq!(alarms(Figure::Heat), ["66°C", "Mac may slow down"]);
    assert!(alarms(Figure::Cpu).is_empty());
    let marked = |part: &&Part| part.alarm.is_some();
    let marked: Vec<_> = layout.rows.parts.iter().filter(marked).collect();
    let names: Vec<_> = marked.iter().map(|part| part.name.clone()).collect();
    let expected = [Figure::Memory, Figure::Disk, Figure::Heat].map(Name::Figure);
    assert_eq!(names, expected);
    for part in &layout.rows.parts[2..] {
        nothing_overlaps(part);
    }
}

#[test]
fn a_warning_is_whole_in_every_language() {
    let mut read = overview();
    read.memory.pressure = Some(Pressure::Critical);
    let mut hot = mac();
    hot.load = Load::Read(read);
    hot.heat.as_mut().expect("its heat").judged = Judged::SlowsTheMac;
    let figures = Figures::after(hot, None);
    let cards = Cards::default();
    for language in [
        Language::English,
        Language::Korean,
        Language::Japanese,
        Language::Chinese,
    ] {
        let mut setting = setting(&cards, &[], 900.0);
        setting.figures = Some(&figures);
        setting.language = language;
        let layout = layout(&nothing(), &setting);
        for one in [Figure::Memory, Figure::Heat] {
            let part = figure(&layout, one);
            assert!(!said(part).concat().contains('…'), "{:?}", said(part));
            let mark = part.alarm.expect("its mark").origin.x;
            assert!(right_of(&part.texts[0]) < mark, "{:?}", said(part));
            nothing_overlaps(part);
        }
    }
}

#[test]
fn before_the_first_figure_every_row_has_its_place_already() {
    let first = ThisMac {
        load: Load::NotYet,
        disk: None,
        heat: Some(Heat {
            hottest: Celsius::NotYet,
            ..mac().heat.expect("its heat")
        }),
    };
    let before = over(first.clone(), &[], 900.0);
    let after = over(mac(), &[], 900.0);
    let places = |layout: &Layout| -> Vec<_> {
        let parts = layout.rows.parts.iter();
        parts.map(|part| (part.name.clone(), part.frame)).collect()
    };
    assert_eq!(places(&before), places(&after));
    assert_eq!(said(figure(&before, Figure::Cpu)), ["CPU", "Reading"]);
    assert_eq!(said(figure(&before, Figure::Disk)), ["Disk", "Reading"]);
    let heat = &figure(&before, Figure::Heat).spoken;
    assert_eq!(heat, "Heat, Reading, Fan 1,462 / 5,777 rpm");

    let mut no_rate = overview();
    no_rate.busy_cores = None;
    let load = Load::Read(no_rate);
    let layout = over(ThisMac { load, ..mac() }, &[], 900.0);
    let cpu = figure(&layout, Figure::Cpu);
    assert_eq!(said(cpu), ["CPU", "Reading"]);
    assert_eq!(cpu.bars[0].cells, 18);

    let load = Load::Unread;
    let layout = over(ThisMac { load, ..first }, &[], 900.0);
    let memory = figure(&layout, Figure::Memory);
    assert_eq!(said(memory), ["Memory", "Could not be read"]);
    let ports = part(&layout, &Name::Group(Group::Ports));
    assert_eq!(said(ports), ["Ports", "Could not be read"]);
}

#[test]
fn a_mac_that_tells_no_heat_has_no_row_for_it() {
    let layout = over(
        ThisMac {
            heat: None,
            ..mac()
        },
        &[],
        900.0,
    );
    assert_eq!(part(&layout, &Name::Well).frame.size.height, 152.0);
    let no_fans = Heat {
        fan: None,
        ..mac().heat.expect("its heat")
    };
    let heat = Some(no_fans);
    let layout = over(ThisMac { heat, ..mac() }, &[], 900.0);
    let told = ["Heat", "66°C", "Normal"];
    assert_eq!(said(figure(&layout, Figure::Heat)), told);
    let heat = Some(Heat {
        hottest: Celsius::Untold,
        judged: Judged::SlowsTheMac,
        fan: None,
    });
    let layout = over(ThisMac { heat, ..mac() }, &[], 900.0);
    let heat = figure(&layout, Figure::Heat);
    assert_eq!(said(heat), ["Heat", "Mac may slow down"]);
    assert_eq!(heat.spoken, "Heat, Mac may slow down");
}

#[test]
fn a_long_name_gives_way_and_the_rest_before_it() {
    let mut read = overview();
    let name = "a-very-long-name-of-a-program-that-ends-in-7";
    read.holders = vec![held(By::Program(name.into()), 4.6, 10)];
    let load = Load::Read(read);
    let layout = over(ThisMac { load, ..mac() }, &[], 900.0);
    let cpu = figure(&layout, Figure::Cpu);
    let words = said(cpu);
    assert!(
        words[3].contains('…') && words[3].ends_with("-7"),
        "{words:?}"
    );
    assert!(!words.contains(&"other"));
    nothing_overlaps(cpu);
}

#[test]
fn a_page_inside_an_app_is_told_in_words_and_not_as_macos_calls_it() {
    for part in ["WebContent", "GPU", "Networking"] {
        let mut read = overview();
        let name = format!("com.apple.WebKit.{part}");
        read.holders = vec![held(By::Program(name), 4.6, 10)];
        let load = Load::Read(read);
        let layout = over(ThisMac { load, ..mac() }, &[], 900.0);
        assert_eq!(said(figure(&layout, Figure::Cpu))[3], "Web page in an app");
    }
}

#[test]
fn a_session_is_named_with_its_project_where_the_panel_lists_several() {
    let works = vec![
        session("a", "shop", Some("fix"), State::Works),
        session("b", "atlas", None, State::Works),
    ];
    let shown = Shown { works, ..nothing() };
    let layout = laid_out_on(&shown, &Figures::after(mac(), None), &[], 900.0);
    assert_eq!(said(figure(&layout, Figure::Cpu))[3], "shop fix");
}

#[test]
fn without_a_holder_the_bar_stands_without_a_name() {
    let mut read = overview();
    read.holders = vec![held(By::Session(99), 4.6, 10)];
    let load = Load::Read(read);
    let layout = over(ThisMac { load, ..mac() }, &[], 900.0);
    let cpu = figure(&layout, Figure::Cpu);
    assert_eq!(said(cpu), ["CPU", "12.8", "/ 18 cores"], "it has ended");
    let bar = cpu.bars[0];
    assert!(bar.named.abs() < 1e-9 && bar.others > 0.7);
}

#[test]
fn a_key_goes_through_every_row_and_a_low_screen_scrolls() {
    let layout = over(mac(), &[Group::Ports], 900.0);
    let stops: Vec<Name> = layout
        .stops()
        .iter()
        .map(|stop| stop.part.name.clone())
        .collect();
    let figures = [Figure::Cpu, Figure::Memory, Figure::Disk, Figure::Heat].map(Name::Figure);
    assert_eq!(stops[1..5], figures);
    assert_eq!(stops[5], Name::Group(Group::Ports));
    assert!(
        stops[6..10]
            .iter()
            .all(|name| matches!(name, Name::Unfolded(Group::Ports, _)))
    );
    assert_eq!(stops[10..], [Name::Window, Name::Quit]);

    let low = over(mac(), &[Group::Ports], 260.0);
    assert!((low.height - 260.0).abs() < 1e-9);
    assert!(low.rows.content > low.rows.frame.size.height);
}

#[test]
fn a_program_without_ports_unfolds_nothing() {
    let mut read = overview();
    read.ports = Some(vec![]);
    let load = Load::Read(read);
    let layout = over(ThisMac { load, ..mac() }, &[Group::Ports], 900.0);
    let ports = part(&layout, &Name::Group(Group::Ports));
    assert_eq!((said(ports), &ports.press), (vec!["0 ports"], &None));
    assert_eq!(part(&layout, &Name::Well).frame.size.height, 180.0);
}
