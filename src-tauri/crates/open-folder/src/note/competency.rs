use answer_format::collation::sort_text_by;

/// The source paths a project's `## Competency answers` block names, in English order.
pub(super) fn evidence_paths(body: &str) -> Vec<String> {
    let mut paths = project_source::competency_evidence_paths(body);
    sort_text_by(&mut paths, |path| path);
    paths
}
