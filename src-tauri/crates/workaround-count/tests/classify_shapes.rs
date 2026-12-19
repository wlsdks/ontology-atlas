//! The classifier's promises one case at a time: a deferral moved behind a helper still counts
//! at its caller (criterion 3a), a disable over the shape it forbids counts once, what is
//! legitimate stays uncounted, and every row of `shapes.json` is read and can be found.

use std::collections::BTreeSet;

use workaround_count::classify::rules::read;
use workaround_count::classify::{Legitimate, Verdict, classify_file, deferrals};
use workaround_count::shapes;

const FILE: &str = "src/widgets/example/ui/Example.tsx";

/// The shapes counted in `source`, in line order.
fn shapes_in(source: &str) -> Vec<String> {
    shapes_at(FILE, source)
}

fn shapes_at(path: &str, source: &str) -> Vec<String> {
    classify_file(path, source)
        .into_iter()
        .map(|finding| finding.shape)
        .collect()
}

#[test]
fn classify_a_focus_moved_into_a_helper_counts_at_its_caller() {
    let inline = "export function Panel({ el }: { el: HTMLElement }) {\n  useEffect(() => {\n    requestAnimationFrame(() => el.focus());\n  }, [el]);\n}\n";
    let local = "function focusLater(el: HTMLElement) {\n  requestAnimationFrame(() => el.focus());\n}\nexport function Panel({ el }: { el: HTMLElement }) {\n  useEffect(() => {\n    focusLater(el);\n  }, [el]);\n}\n";
    let shared = "import { nextFrame } from '@/shared/lib/scheduling/frames';\nexport function Panel({ el }: { el: HTMLElement }) {\n  useEffect(() => {\n    nextFrame(() => el.focus());\n  }, [el]);\n}\n";
    let passed = "function later(run: () => void) {\n  return requestAnimationFrame(() => run());\n}\nexport function Panel({ el }: { el: HTMLElement }) {\n  useEffect(() => {\n    later(() => el.focus());\n  }, [el]);\n}\n";
    for source in [inline, local, shared, passed] {
        assert_eq!(shapes_in(source), ["focusLater"], "{source}");
    }
    let local_finding = classify_file(FILE, local);
    assert_eq!(
        local_finding[0].line, 6,
        "counted where focusLater is called"
    );
    assert_eq!(local_finding[0].text, "focusLater(el);");

    let twice = "function focusLater(el: HTMLElement) {\n  requestAnimationFrame(() => el.focus());\n}\nfocusLater(a);\nfocusLater(b);\n";
    assert_eq!(
        shapes_in(twice),
        ["focusLater", "focusLater"],
        "each caller counts"
    );
}

#[test]
fn classify_a_disable_over_the_shape_it_forbids_counts_once() {
    let folded = "export async function read() {\n  // eslint-disable-next-line no-restricted-syntax -- the row keeps its placeholder\n  return load().catch(() => null);\n}\n";
    let found = classify_file(FILE, folded);
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].shape, "swallowed");
    assert_eq!(found[0].line, 3);

    let other_rule =
        "useEffect(() => {\n  // eslint-disable-next-line react-hooks/exhaustive-deps\n}, []);\n";
    let found = classify_file(FILE, other_rule);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].shape, "lintOff");
    assert_eq!(
        found[0].rule.as_deref(),
        Some("react-hooks/exhaustive-deps")
    );
}

#[test]
fn classify_each_shape_from_its_callback() {
    let cases = [
        ("queueMicrotask(() => setOpen(true));", "stateLater"),
        (
            "requestAnimationFrame(() => { if (live) setDrawn(true); });",
            "stateLater",
        ),
        ("setTimeout(() => setReady(true));", "stateLater"),
        (
            "requestAnimationFrame(() => setWidth(box.getBoundingClientRect().width));",
            "waitLayout",
        ),
        (
            "requestAnimationFrame(() => requestAnimationFrame(show));",
            "waitLayout",
        ),
        (
            "setTimeout(() => list.scrollIntoView(), 120);",
            "focusLater",
        ),
        (
            "setTabs((prev) => { queueMicrotask(() => store.write(prev)); return prev; });",
            "waitStore",
        ),
        (
            "let tries = 0;\nconst land = () => {\n  if (input.isConnected) return input.select();\n  if (tries++ < 30) requestAnimationFrame(land);\n};\nrequestAnimationFrame(land);",
            "retryFrames",
        ),
        ("const p = load().catch(() => undefined);", "swallowed"),
        ("const p = load().catch(() => {});", "swallowed"),
        ("try { go(); } catch {}", "emptyCatch"),
        ("/* eslint-disable no-console */", "lintOff"),
    ];
    for (source, shape) in cases {
        let found = shapes_in(source);
        assert!(
            found.contains(&shape.to_string()),
            "{source}: {found:?}, wanted {shape}"
        );
    }
}

#[test]
fn classify_leaves_legitimate_timing_and_text_uncounted() {
    let cases = [
        // A delay bound to a name is the point of the wait.
        "setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);",
        // A literal lifetime that only sets state is a lifetime, not a hop.
        "setTimeout(() => setNotice(null), 1500);",
        // A coalesced measure.
        "const schedule = () => { if (frame === 0) frame = requestAnimationFrame(measure); };",
        // An animation loop counts no tries.
        "const tick = (now: number) => { draw(now); frame = requestAnimationFrame(tick); };\nframe = requestAnimationFrame(tick);",
        // A callback this file does not write.
        "export function later(run: () => void) { requestAnimationFrame(run); }",
        // A failure the handler reports, a catch that says why it is empty.
        "load().catch((error) => report(error));",
        "try { go(); } catch {\n  // Private mode: nothing is kept.\n}",
        // The words inside a string.
        "const script = 'try{x()}catch(e){}; // eslint-disable-line';",
        "const loop = createFrameLoop((now) => box.getBoundingClientRect());",
    ];
    for source in cases {
        let source = if source.contains("createFrameLoop") {
            format!(
                "import {{ createFrameLoop }} from '@/shared/lib/scheduling/frame-loop';\n{source}"
            )
        } else {
            source.to_string()
        };
        assert_eq!(shapes_in(&source), Vec::<String>::new(), "{source}");
    }
    let helper_body = "export function nextFrame(run: () => void) { requestAnimationFrame(() => run()); }\nrequestAnimationFrame(() => el.focus());";
    assert_eq!(
        deferrals("src/shared/lib/scheduling/frames.ts", helper_body)
            .into_iter()
            .map(|d| d.verdict)
            .collect::<Vec<_>>(),
        [
            Verdict::Legitimate(Legitimate::TimingHelperBody),
            Verdict::Legitimate(Legitimate::TimingHelperBody)
        ]
    );
}

#[test]
fn classify_one_line_counts_once() {
    let source = "requestAnimationFrame(() => requestAnimationFrame(() => input.focus()));";
    assert_eq!(shapes_in(source).len(), 1);
}

#[test]
fn classify_reads_every_shape_row_and_finds_each() {
    let mut cases = String::new();
    cases.push_str("queueMicrotask(() => setOpen(true));\n");
    cases.push_str("requestAnimationFrame(() => input.focus());\n");
    cases.push_str("requestAnimationFrame(() => setWidth(box.offsetWidth));\n");
    cases.push_str(
        "setTabs((prev) => { queueMicrotask(() => store.write(prev)); return prev; });\n",
    );
    cases.push_str(
        "let tries = 0;\nconst land = () => { if (tries++ < 3) requestAnimationFrame(land); };\n",
    );
    cases.push_str("load().catch(() => null);\n");
    cases.push_str("try { go(); } catch {}\n");
    cases.push_str("// eslint-disable-next-line no-console\n");
    let found: BTreeSet<String> = shapes_in(&cases).into_iter().collect();
    for row in shapes() {
        assert!(read(row).is_ok(), "{:?}", read(row).err());
        assert!(
            found.contains(&row.id),
            "no case finds shapes.json row {}",
            row.id
        );
    }
}

#[test]
fn classify_counts_shipped_code_only() {
    let source = "requestAnimationFrame(() => input.focus());";
    assert_eq!(shapes_at("src/a.tsx", source), ["focusLater"]);
    assert!(!workaround_count::classify::is_counted_file(
        "src/a.test.tsx"
    ));
}
