//! What Atlas says about each goal's measures (`docs/specs/2026-12-05-organization-measures.md`,
//! "What Atlas says about a measure"): from the folder as it is on `today`, each measure's
//! readings, its baseline, its standing target, a verdict and the cautions that say how far that
//! verdict can be trusted. The standing rule is the signals' own; nothing here decides a standing
//! answer a second way.

use std::collections::{BTreeSet, HashMap, HashSet};

use serde::{Serialize, Serializer};

use crate::document_judgement::{Claim, MeasureClaim};
use crate::folder_read::FolderRead;
use crate::folder_reading::{DocumentReference, Reading};
use crate::shape::{Basis, Day, DocumentType, MeasureWord, fact_name_key};
use crate::signals::{SignalDocument, speakers_with_one_holder, standing_of};

/// The goal relation a balancing measure is read from.
const PULLS_AGAINST: &str = "pulls_against";

/// A reading's or a target's value: a whole number is written as one (`14`), any other as the
/// shortest decimal that reads back the same (`11.2`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MeasureValue(pub f64);

/// The largest whole number a double holds exactly.
const EXACT_WHOLE: f64 = 9_007_199_254_740_992.0;

impl Serialize for MeasureValue {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let Self(value) = *self;
        if value.fract() == 0.0 && value.abs() <= EXACT_WHOLE {
            #[expect(
                clippy::cast_possible_truncation,
                reason = "a whole number within 2^53, checked here, is exact"
            )]
            let whole = value as i64;
            serializer.serialize_i64(whole)
        } else {
            serializer.serialize_f64(value)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasureReading {
    pub value: MeasureValue,
    pub when: String,
    pub basis: Basis,
    pub by: Option<String>,
    /// The title of the role `by` names.
    pub by_title: Option<String>,
    pub sample: Option<u32>,
    pub source: String,
    pub quote: String,
    /// The earliest reading.
    pub baseline: bool,
}

/// Which side of its value a target is met on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TargetBound {
    AtMost,
    AtLeast,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasureTarget {
    pub bound: TargetBound,
    pub value: MeasureValue,
    pub judged: Option<String>,
    pub basis: Basis,
    pub by: Option<String>,
    pub by_title: Option<String>,
    pub when: String,
    pub source: String,
    pub quote: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum MeasureVerdictKind {
    NoReadings,
    NoTarget,
    NotYet,
    NotReadSince,
    Met,
    NotMet,
    CannotSay,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct MeasureVerdict {
    pub kind: MeasureVerdictKind,
    /// The place in `readings` of the reading the verdict speaks of: the judged reading for
    /// `met`, `not-met` and `cannot-say`, the latest otherwise; absent for `no-readings`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reading: Option<usize>,
    /// How far that reading is outside the target, for `not-met` and for a `not-yet` whose latest
    /// reading is outside; absent when it is at or inside the target.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gap: Option<MeasureValue>,
}

/// How many digits follow the decimal point in a value's shortest writing.
fn decimals(value: f64) -> i32 {
    let written = format!("{value}");
    written.split_once('.').map_or(0, |(_, fraction)| {
        i32::try_from(fraction.len()).unwrap_or(0)
    })
}

/// How far `value` is outside a target of `goal`, or `None` at or inside it. The difference is
/// rounded to the decimals the two numbers were written with, so `11.2` against `10` is `1.2`
/// and not the double's `1.1999999999999993`; a difference that rounds to nothing, past those
/// decimals, is kept unrounded, so a reading outside its target never reads as 0 away from it.
fn outside_by(bound: TargetBound, value: f64, goal: f64) -> Option<MeasureValue> {
    let inside = match bound {
        TargetBound::AtMost => value <= goal,
        TargetBound::AtLeast => value >= goal,
    };
    if inside {
        return None;
    }
    let difference = (value - goal).abs();
    let scale = 10f64.powi(decimals(value).max(decimals(goal)).min(15));
    let gap = (difference * scale).round() / scale;
    Some(MeasureValue(if gap.is_finite() && gap > 0.0 {
        gap
    } else {
        difference
    }))
}

/// A line under the chart: what the sources above call a failure of the comparison. Listed in
/// this order; the first six turn a would-be `met` into `cannot-say`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum MeasureCaution {
    NotDefined,
    DefinitionsDiffer,
    TargetsDiffer,
    DefinitionChanged {
        date: String,
    },
    OneReading,
    BaselineSaid {
        role: Option<String>,
        #[serde(rename = "latestBasis")]
        latest_basis: Basis,
    },
    ReadingsDiffer {
        date: String,
    },
    SmallSample {
        sample: u32,
    },
    NoBalance {
        /// The other goal's title.
        goal: String,
    },
}

impl MeasureCaution {
    /// Whether this caution leaves a judged reading unable to say `met`.
    pub fn blocks_met(&self) -> bool {
        matches!(
            self,
            Self::NotDefined
                | Self::DefinitionsDiffer
                | Self::TargetsDiffer
                | Self::DefinitionChanged { .. }
                | Self::OneReading
                | Self::BaselineSaid { .. }
        )
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationMeasure {
    /// The name written first.
    pub name: String,
    /// What is counted: the standing definition's value, the first by date when two stand.
    pub counted: Option<String>,
    pub unit: Option<String>,
    pub target: Option<MeasureTarget>,
    /// By day, then by their order in the file; only the days on or before today.
    pub readings: Vec<MeasureReading>,
    /// The days of definitions dated after the baseline and on or before the latest reading.
    pub definition_changes: Vec<String>,
    pub verdict: MeasureVerdict,
    pub cautions: Vec<MeasureCaution>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasuredGoal {
    pub slug: String,
    pub title: String,
    pub measures: Vec<OrganizationMeasure>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationMeasures {
    /// The goals with at least one measure, in the folder's order.
    pub goals: Vec<MeasuredGoal>,
    pub goals_without: Vec<DocumentReference>,
}

/// One measure's claims on one goal, by word, in the document's order.
#[derive(Default)]
struct MeasureClaims<'a> {
    name: &'a str,
    definitions: Vec<&'a MeasureClaim>,
    readings: Vec<&'a MeasureClaim>,
    targets: Vec<&'a MeasureClaim>,
}

/// The measures of a goal's measure claims, one per name by the fact name's sameness key, in the
/// order each name is first written. A name whose every claim is ruled out is no measure.
fn measure_claims(claims: &[MeasureClaim]) -> Vec<MeasureClaims<'_>> {
    let mut measures: Vec<(String, MeasureClaims<'_>)> = Vec::new();
    for claim in claims {
        let key = fact_name_key(&claim.name);
        let at = if let Some(at) = measures.iter().position(|(held, _)| *held == key) {
            at
        } else {
            measures.push((
                key,
                MeasureClaims {
                    name: &claim.name,
                    ..MeasureClaims::default()
                },
            ));
            measures.len() - 1
        };
        let Some((_, measure)) = measures.get_mut(at) else {
            continue;
        };
        match claim.word {
            MeasureWord::Measure => measure.definitions.push(claim),
            MeasureWord::Reading => measure.readings.push(claim),
            MeasureWord::AtMost | MeasureWord::AtLeast => measure.targets.push(claim),
        }
    }
    measures
        .into_iter()
        .map(|(_, measure)| measure)
        .filter(|measure| {
            measure
                .definitions
                .iter()
                .chain(&measure.readings)
                .chain(&measure.targets)
                .any(|claim| claim.claim.ruled_out.is_none())
        })
        .collect()
}

/// What the measures read of the folder beside each goal's own claims.
struct FolderContext<'a> {
    folder: &'a FolderRead,
    today: &'a Day,
    one_holder: HashSet<&'a str>,
}

impl<'a> FolderContext<'a> {
    /// The claims of `group` that stand on `day`, with one answer at a time or each standing for
    /// itself, by the signals' rule; a claim dated after `day` has not been said yet.
    fn standing_on(
        &self,
        group: &[&'a MeasureClaim],
        one_at_a_time: bool,
        day: &str,
    ) -> Vec<&'a MeasureClaim> {
        let said: Vec<&'a MeasureClaim> = group
            .iter()
            .copied()
            .filter(|claim| claim.claim.when.as_str() <= day)
            .collect();
        let claims: Vec<&Claim> = said.iter().map(|claim| &claim.claim).collect();
        let status = standing_of(
            &claims,
            one_at_a_time,
            &HashMap::new(),
            day,
            &self.one_holder,
        );
        said.into_iter()
            .zip(status)
            .filter(|(_, why)| why.is_none())
            .map(|(claim, _)| claim)
            .collect()
    }

    fn standing(&self, group: &[&'a MeasureClaim], one_at_a_time: bool) -> Vec<&'a MeasureClaim> {
        self.standing_on(group, one_at_a_time, self.today.as_str())
    }

    fn role_title(&self, by: Option<&str>) -> Option<String> {
        let read = self.folder.document(by?)?;
        read.document.text("title").map(str::to_string)
    }
}

/// A text that sorts after every date before `day` and before `day` itself, so that the claims
/// standing on it are those standing the day before. Dates are `YYYY-MM-DD` and end in a digit.
fn just_before(day: &str) -> String {
    let mut bytes = day.as_bytes().to_vec();
    if let Some(last) = bytes.last_mut() {
        *last = last.saturating_sub(1);
    }
    String::from_utf8(bytes).unwrap_or_default()
}

/// Whether two definitions count the same thing: the same text and the same unit.
fn counts_the_same(left: &MeasureClaim, right: &MeasureClaim) -> bool {
    left.claim.answer == right.claim.answer && left.unit == right.unit
}

/// Whether two targets ask the same: the same bound, value and judged day.
fn sets_the_same_target(left: &MeasureClaim, right: &MeasureClaim) -> bool {
    left.word == right.word && left.number == right.number && left.judged == right.judged
}

/// By day, then by the order in the file.
fn by_day(claims: &mut [&MeasureClaim]) {
    claims.sort_by(|left, right| {
        (left.claim.when.as_str(), left.claim.index)
            .cmp(&(right.claim.when.as_str(), right.claim.index))
    });
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The measure of `claims` on a goal; `unbalanced` holds the titles of the goals that pull
/// against it and have no measure.
fn measure(
    context: &FolderContext<'_>,
    claims: &MeasureClaims<'_>,
    unbalanced: &[String],
) -> OrganizationMeasure {
    let today = context.today;
    let mut definitions = context.standing(&claims.definitions, true);
    by_day(&mut definitions);
    let mut targets = context.standing(&claims.targets, true);
    by_day(&mut targets);
    let mut standing_readings: Vec<&MeasureClaim> = context.standing(&claims.readings, false);
    by_day(&mut standing_readings);
    let readings: Vec<(&MeasureClaim, f64)> = standing_readings
        .into_iter()
        .filter_map(|claim| Some((claim, claim.number?)))
        .collect();

    let counted = definitions.first().copied();
    let target = targets.first().and_then(|claim| {
        let bound = match claim.word {
            MeasureWord::AtMost => TargetBound::AtMost,
            MeasureWord::AtLeast => TargetBound::AtLeast,
            MeasureWord::Measure | MeasureWord::Reading => return None,
        };
        Some((bound, claim.number?, *claim))
    });
    let baseline = readings.first();
    let latest = readings.last();

    let definition_changes: Vec<String> = match (baseline, latest) {
        (Some((first, _)), Some((last, _))) => claims
            .definitions
            .iter()
            .filter(|claim| claim.claim.ruled_out.is_none())
            .filter(|claim| {
                let when = claim.claim.when.as_str();
                when > first.claim.when.as_str() && when <= last.claim.when.as_str()
            })
            .filter(|claim| {
                let before =
                    context.standing_on(&claims.definitions, true, &just_before(&claim.claim.when));
                !before.is_empty() && !before.iter().any(|held| counts_the_same(held, claim))
            })
            .map(|claim| claim.claim.when.as_str())
            .collect::<BTreeSet<_>>()
            .into_iter()
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    };

    let mut cautions = Vec::new();
    if definitions.is_empty() && (!readings.is_empty() || target.is_some()) {
        cautions.push(MeasureCaution::NotDefined);
    }
    let distinct_definitions: BTreeSet<(&str, Option<&str>)> = definitions
        .iter()
        .map(|claim| (claim.claim.answer.as_str(), claim.unit.as_deref()))
        .collect();
    if distinct_definitions.len() > 1 {
        cautions.push(MeasureCaution::DefinitionsDiffer);
    }
    if let Some(first) = targets.first()
        && targets
            .iter()
            .any(|claim| !sets_the_same_target(claim, first))
    {
        cautions.push(MeasureCaution::TargetsDiffer);
    }
    for date in &definition_changes {
        cautions.push(MeasureCaution::DefinitionChanged { date: date.clone() });
    }
    if readings.len() == 1 {
        cautions.push(MeasureCaution::OneReading);
    }
    if let (Some((first, _)), Some((last, _))) = (baseline, latest)
        && first.claim.basis == Basis::Said
        && last.claim.basis != Basis::Said
    {
        cautions.push(MeasureCaution::BaselineSaid {
            role: context.role_title(first.claim.by.as_deref()),
            latest_basis: last.claim.basis,
        });
    }
    let mut values_of_day: Vec<(&str, Vec<f64>)> = Vec::new();
    for (claim, value) in &readings {
        match values_of_day.last_mut() {
            Some((day, values)) if *day == claim.claim.when.as_str() => values.push(*value),
            _ => values_of_day.push((claim.claim.when.as_str(), vec![*value])),
        }
    }
    for (day, values) in &values_of_day {
        let first = values.first().copied().unwrap_or_default();
        if values.iter().any(|value| *value != first) {
            cautions.push(MeasureCaution::ReadingsDiffer {
                date: (*day).to_string(),
            });
        }
    }
    if let Some(sample) = latest
        .and_then(|(claim, _)| claim.sample)
        .filter(|sample| *sample < 10)
    {
        cautions.push(MeasureCaution::SmallSample { sample });
    }
    for goal in unbalanced {
        cautions.push(MeasureCaution::NoBalance { goal: goal.clone() });
    }

    let latest_at = readings.len().checked_sub(1);
    let verdict = match (latest_at, target) {
        (None, _) => MeasureVerdict {
            kind: MeasureVerdictKind::NoReadings,
            reading: None,
            gap: None,
        },
        (Some(latest_at), None) => MeasureVerdict {
            kind: MeasureVerdictKind::NoTarget,
            reading: Some(latest_at),
            gap: None,
        },
        (Some(latest_at), Some((bound, goal, claim))) => {
            let judged = claim
                .judged
                .as_deref()
                .filter(|judged| *judged <= today.as_str());
            let judged_reading = judged.and_then(|judged| {
                readings
                    .iter()
                    .position(|(reading, _)| reading.claim.when.as_str() >= judged)
            });
            match (judged, judged_reading) {
                (Some(_), Some(at)) => {
                    let value = readings.get(at).map_or(0.0, |(_, value)| *value);
                    let gap = outside_by(bound, value, goal);
                    let kind = if gap.is_some() {
                        MeasureVerdictKind::NotMet
                    } else if cautions.iter().any(MeasureCaution::blocks_met) {
                        MeasureVerdictKind::CannotSay
                    } else {
                        MeasureVerdictKind::Met
                    };
                    MeasureVerdict {
                        kind,
                        reading: Some(at),
                        gap,
                    }
                }
                // The judged day has passed with nothing read on or after it; on that day itself
                // a reading may still come.
                (Some(judged), None) if judged < today.as_str() => MeasureVerdict {
                    kind: MeasureVerdictKind::NotReadSince,
                    reading: Some(latest_at),
                    gap: None,
                },
                // Not judged, and still worth saying where the latest reading stands.
                _ => MeasureVerdict {
                    kind: MeasureVerdictKind::NotYet,
                    reading: Some(latest_at),
                    gap: readings
                        .get(latest_at)
                        .and_then(|(_, value)| outside_by(bound, *value, goal)),
                },
            }
        }
    };

    OrganizationMeasure {
        name: claims.name.to_string(),
        counted: counted.map(|claim| claim.claim.answer.clone()),
        unit: counted.and_then(|claim| claim.unit.clone()),
        target: target.map(|(bound, value, claim)| MeasureTarget {
            bound,
            value: MeasureValue(value),
            judged: claim.judged.clone(),
            basis: claim.claim.basis,
            by: claim.claim.by.clone(),
            by_title: context.role_title(claim.claim.by.as_deref()),
            when: claim.claim.when.clone(),
            source: claim.claim.source.clone(),
            quote: claim.claim.quote.clone(),
        }),
        readings: readings
            .iter()
            .enumerate()
            .map(|(at, (claim, value))| MeasureReading {
                value: MeasureValue(*value),
                when: claim.claim.when.clone(),
                basis: claim.claim.basis,
                by: claim.claim.by.clone(),
                by_title: context.role_title(claim.claim.by.as_deref()),
                sample: claim.sample,
                source: claim.claim.source.clone(),
                quote: claim.claim.quote.clone(),
                baseline: at == 0,
            })
            .collect(),
        definition_changes,
        verdict,
        cautions,
    }
}

/// The measures of every goal of `folder` on `today` (`YYYY-MM-DD`): goals in the folder's order,
/// as the overview lists them. Per measure, a sort of its claims and, for each definition dated
/// inside its readings, the standing rule over its definitions again: quadratic in definitions.
pub fn organization_measures(folder: &FolderRead, today: &Day) -> OrganizationMeasures {
    let documents: Vec<SignalDocument<'_>> = folder
        .documents
        .iter()
        .map(|read| SignalDocument {
            slug: &read.slug,
            kind: read.judgement.kind,
            claims: &read.judgement.claims,
        })
        .collect();
    let context = FolderContext {
        folder,
        today,
        one_holder: speakers_with_one_holder(&documents, today),
    };
    let reading = Reading::new(folder, today);
    let goals: Vec<(usize, &str, Vec<MeasureClaims<'_>>)> = folder
        .documents
        .iter()
        .enumerate()
        .filter(|(_, read)| read.judgement.kind == Some(DocumentType::Goal))
        .map(|(at, read)| {
            (
                at,
                read.slug.as_str(),
                measure_claims(&read.judgement.measure_claims),
            )
        })
        .collect();
    let measured: HashSet<&str> = goals
        .iter()
        .filter(|(_, _, measures)| !measures.is_empty())
        .map(|(_, slug, _)| *slug)
        .collect();
    let pulls: Vec<(&str, Vec<&str>)> = goals
        .iter()
        .map(|(at, slug, _)| (*slug, reading.standing_answers(*at, PULLS_AGAINST)))
        .collect();
    let mut result = OrganizationMeasures {
        goals: Vec::new(),
        goals_without: Vec::new(),
    };
    for (_, slug, measures) in &goals {
        let title = folder.title_of(slug).to_string();
        if measures.is_empty() {
            result.goals_without.push(DocumentReference {
                slug: (*slug).to_string(),
                title,
            });
            continue;
        }
        // The goals this one pulls against or that pull against it, in the folder's order. Each
        // other goal's check scans the goal list again: G * (G + P) per goal, cubic in goals.
        let unbalanced: Vec<String> = pulls
            .iter()
            .filter(|(other, targets)| {
                let pulls_with = targets.contains(slug)
                    || pulls
                        .iter()
                        .any(|(from, targets)| from == slug && targets.contains(other));
                *other != *slug && pulls_with && !measured.contains(other)
            })
            .map(|(other, _)| folder.title_of(other).to_string())
            .collect();
        result.goals.push(MeasuredGoal {
            slug: (*slug).to_string(),
            title,
            measures: measures
                .iter()
                .map(|claims| measure(&context, claims, &unbalanced))
                .collect(),
        });
    }
    result
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_document::OrganizationDocument;
    use crate::overview::overview;
    use crate::shape::day;
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-12-20";
    const LEAD: &str = "organization/roles/lead";
    const ANALYST: &str = "organization/roles/analyst";
    const GOAL: &str = "organization/goals/faster";
    const OTHER_GOAL: &str = "organization/goals/payouts";
    const NAME: &str = "days to decide";

    /// One claim's lines: `says`, the measure's name, `value`, seen on `when`, and `extra` keys,
    /// each of which replaces the key it names.
    fn claim(says: &str, value: &str, when: &str, extra: &[(&str, &str)]) -> String {
        let mut fields: Vec<(String, String)> = [
            ("says", says),
            ("name", NAME),
            ("value", &format!("\"{value}\"")),
            ("basis", "seen"),
            ("when", when),
            ("source", "sources/notes.md"),
            ("quote", "\"words that were read\""),
        ]
        .into_iter()
        .map(|(key, value)| (key.to_string(), value.to_string()))
        .collect();
        for (key, value) in extra {
            match fields.iter_mut().find(|(held, _)| held == key) {
                Some(field) => field.1 = (*value).to_string(),
                None => fields.push(((*key).to_string(), (*value).to_string())),
            }
        }
        fields
            .iter()
            .enumerate()
            .map(|(at, (key, value))| {
                format!("{}{key}: {value}\n", if at == 0 { "  - " } else { "    " })
            })
            .collect()
    }

    fn said_by(by: &'static str) -> [(&'static str, &'static str); 2] {
        [("basis", "said"), ("by", by)]
    }

    fn definition(when: &str) -> String {
        claim(
            "measure",
            "days from receipt to decision",
            when,
            &[("unit", "days")],
        )
    }

    fn reading(value: &str, when: &str) -> String {
        claim("reading", value, when, &[])
    }

    fn at_most(value: &str, judged: &str) -> String {
        claim("at_most", value, "2026-10-01", &[("judged", judged)])
    }

    fn document(kind: &str, title: &str, claims: &[String]) -> String {
        format!(
            "---\ntype: {kind}\ntitle: {title}\nsummary: S.\nclaims:\n{}---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
            claims.concat()
        )
    }

    fn held_by(person: &str) -> String {
        format!(
            "  - says: held_by\n    value: {person}\n    basis: written\n    when: 2025-06-01\n    source: sources/notes.md\n    quote: \"{person} leads\"\n"
        )
    }

    /// A folder of two roles, the goal holding `claims` and `more` documents, judged without a
    /// problem.
    fn folder_of(claims: &[String], more: &[(&str, String)]) -> FolderRead {
        let mut documents = vec![
            (LEAD, document("role", "Claims lead", &[held_by("Dana")])),
            (ANALYST, document("role", "Analyst", &[held_by("Rui")])),
            (GOAL, document("goal", "Faster refunds", claims)),
        ];
        documents.extend(more.iter().map(|(slug, text)| (*slug, text.clone())));
        let read = documents
            .into_iter()
            .map(|(slug, text)| {
                (
                    slug.to_string(),
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )
            })
            .collect();
        let folder = judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        );
        let problems: Vec<_> = folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.problems)
            .collect();
        assert!(problems.is_empty(), "{problems:?}");
        folder
    }

    /// The one measure of the goal holding `claims`.
    fn measure_of(claims: &[String]) -> OrganizationMeasure {
        measure_with(claims, &[])
    }

    fn measure_with(claims: &[String], more: &[(&str, String)]) -> OrganizationMeasure {
        let measures = organization_measures(&folder_of(claims, more), &day(TODAY));
        let goal = measures.goals.into_iter().find(|goal| goal.slug == GOAL);
        let mut measures = goal.map_or_default(|goal| goal.measures);
        assert_eq!(measures.len(), 1);
        measures.remove(0)
    }

    fn verdict(measure: &OrganizationMeasure) -> (MeasureVerdictKind, Option<usize>) {
        (measure.verdict.kind, measure.verdict.reading)
    }

    use MeasureVerdictKind::{CannotSay, Met, NoReadings, NoTarget, NotMet, NotReadSince, NotYet};

    /// A measure met and trusted: defined, read on 1 November and 5 December, at most 10 judged
    /// on 1 December.
    fn met() -> Vec<String> {
        vec![
            definition("2026-10-01"),
            reading("14", "2026-11-01"),
            claim("reading", "9", "2026-12-05", &[("sample", "40")]),
            at_most("10", "2026-12-01"),
        ]
    }

    fn replaced(claims: &[String], from: &str, to: &str) -> Vec<String> {
        claims.iter().map(|claim| claim.replace(from, to)).collect()
    }

    #[test]
    fn a_measure_with_no_reading_says_no_readings_and_names_no_reading() {
        let none = measure_of(&[definition("2026-10-01"), at_most("10", "2026-12-01")]);
        assert_eq!(verdict(&none), (NoReadings, None));
        let one = measure_of(&[
            definition("2026-10-01"),
            at_most("10", "2026-12-01"),
            reading("9", "2026-12-02"),
        ]);
        assert_ne!(one.verdict.kind, NoReadings);
    }

    #[test]
    fn readings_without_a_standing_target_say_no_target_of_the_latest() {
        let claims = [
            definition("2026-10-01"),
            reading("14", "2026-11-01"),
            reading("12", "2026-11-20"),
        ];
        assert_eq!(verdict(&measure_of(&claims)), (NoTarget, Some(1)));
        let mut targeted = claims.to_vec();
        targeted.push(at_most("10", "2027-01-31"));
        assert_eq!(verdict(&measure_of(&targeted)), (NotYet, Some(1)));
        let ruled_out = claim(
            "at_most",
            "10",
            "2026-10-01",
            &[("judged", "2027-01-31"), ("ruled_out", "2026-11-02")],
        );
        let mut ruled = claims.to_vec();
        ruled.push(ruled_out);
        assert_eq!(verdict(&measure_of(&ruled)), (NoTarget, Some(1)));
    }

    #[test]
    fn a_target_not_judged_yet_or_never_judged_says_not_yet_of_the_latest() {
        let later = replaced(&met(), "judged: 2026-12-01", "judged: 2027-01-31");
        assert_eq!(verdict(&measure_of(&later)), (NotYet, Some(1)));
        let never = replaced(&met(), "    judged: 2026-12-01\n", "");
        assert_eq!(verdict(&measure_of(&never)), (NotYet, Some(1)));
        assert_eq!(verdict(&measure_of(&met())), (Met, Some(1)));
    }

    #[test]
    fn on_the_judged_day_itself_with_nothing_read_yet_the_verdict_is_still_not_yet() {
        let claims = [
            definition("2026-10-01"),
            reading("14", "2026-11-01"),
            reading("12", "2026-11-20"),
            at_most("10", TODAY),
        ];
        assert_eq!(verdict(&measure_of(&claims)), (NotYet, Some(1)));
        let mut read_today = claims.to_vec();
        read_today.push(reading("9", TODAY));
        assert_eq!(verdict(&measure_of(&read_today)), (Met, Some(2)));
    }

    #[test]
    fn a_reading_a_month_before_the_judged_day_never_stands_in_for_it() {
        let before = [
            definition("2026-10-01"),
            reading("14", "2026-10-20"),
            reading("9", "2026-11-01"),
            at_most("10", "2026-12-01"),
        ];
        assert_eq!(verdict(&measure_of(&before)), (NotReadSince, Some(1)));
        let mut eight_days_after = before.to_vec();
        eight_days_after.push(reading("9.5", "2026-12-09"));
        eight_days_after.push(reading("30", "2026-12-15"));
        let measure = measure_of(&eight_days_after);
        assert_eq!(verdict(&measure), (Met, Some(2)));
        assert_eq!(measure.readings[2].when, "2026-12-09");
    }

    #[test]
    fn the_judged_reading_inside_the_target_is_met_and_outside_it_not_met_on_either_bound() {
        assert_eq!(verdict(&measure_of(&met())), (Met, Some(1)));
        let at_the_line = replaced(&met(), "value: \"9\"", "value: \"10\"");
        assert_eq!(measure_of(&at_the_line).verdict.kind, Met);
        let over = replaced(&met(), "value: \"9\"", "value: \"10.5\"");
        assert_eq!(verdict(&measure_of(&over)), (NotMet, Some(1)));
        let at_least = replaced(&met(), "says: at_most", "says: at_least");
        assert_eq!(verdict(&measure_of(&at_least)), (NotMet, Some(1)));
        let at_least_met = replaced(&at_least, "value: \"9\"", "value: \"10\"");
        assert_eq!(measure_of(&at_least_met).verdict.kind, Met);
    }

    #[test]
    fn a_reading_outside_the_target_says_by_how_much_and_one_inside_says_nothing() {
        let gap = |claims: &[String]| measure_of(claims).verdict.gap.map(|MeasureValue(gap)| gap);
        // Judged and outside: 10.5 against at most 10.
        let over = replaced(&met(), "value: \"9\"", "value: \"10.5\"");
        assert_eq!(gap(&over), Some(0.5));
        assert_eq!(gap(&met()), None);
        // Not judged yet: the latest reading still says where it stands, in the decimals written.
        let waiting = [
            definition("2026-10-01"),
            reading("14", "2026-11-01"),
            reading("11.2", "2026-11-20"),
            at_most("10", "2027-01-31"),
        ];
        assert_eq!(verdict(&measure_of(&waiting)), (NotYet, Some(1)));
        assert_eq!(gap(&waiting), Some(1.2));
        let mut inside = waiting.to_vec();
        inside.push(reading("10", "2026-11-25"));
        assert_eq!(verdict(&measure_of(&inside)), (NotYet, Some(2)));
        assert_eq!(gap(&inside), None);
        // The other bound: 64 against at least 80.
        let under = replaced(
            &replaced(&waiting, "says: at_most", "says: at_least"),
            "value: \"10\"",
            "value: \"80\"",
        );
        assert_eq!(gap(&under), Some(68.8));
    }

    #[test]
    fn a_difference_past_fifteen_decimals_keeps_its_unrounded_size_and_one_at_the_line_has_none() {
        // Fifteen decimals is where rounding stops: `0.0000000000000001` over `0` rounds to 0.
        let past = 0.000_000_000_000_000_1;
        assert_eq!(
            outside_by(TargetBound::AtMost, past, 0.0),
            Some(MeasureValue(past))
        );
        assert_eq!(
            outside_by(TargetBound::AtMost, 0.000_000_000_000_01, 0.0),
            Some(MeasureValue(0.000_000_000_000_01))
        );
        assert_eq!(outside_by(TargetBound::AtLeast, 80.0, 80.0), None);
        assert_eq!(
            outside_by(TargetBound::AtLeast, 79.5, 80.0),
            Some(MeasureValue(0.5))
        );
    }

    #[test]
    fn a_measure_met_and_trusted_has_no_caution() {
        assert_eq!(measure_of(&met()).cautions, []);
    }

    /// The cautions of `claims` and its verdict.
    fn cautions_of(claims: &[String]) -> (Vec<MeasureCaution>, MeasureVerdictKind) {
        let measure = measure_of(claims);
        (measure.cautions, measure.verdict.kind)
    }

    #[test]
    fn with_no_standing_definition_the_count_is_not_defined_and_met_cannot_be_said() {
        let undefined: Vec<String> = met().into_iter().skip(1).collect();
        assert_eq!(
            cautions_of(&undefined),
            (vec![MeasureCaution::NotDefined], CannotSay)
        );
        let only_defined = measure_of(&[definition("2026-10-01")]);
        assert_eq!(only_defined.cautions, []);
    }

    #[test]
    fn two_standing_definitions_from_two_sources_differ_and_met_cannot_be_said() {
        let mut two = met();
        two.push(claim(
            "measure",
            "days from request to payment",
            "2026-10-02",
            &[("unit", "days"), ("source", "sources/other.md")],
        ));
        let measure = measure_of(&two);
        assert_eq!(measure.cautions, [MeasureCaution::DefinitionsDiffer]);
        assert_eq!(measure.verdict.kind, CannotSay);
        assert_eq!(
            measure.counted.as_deref(),
            Some("days from receipt to decision"),
            "the first by date"
        );
        let mut agreeing = met();
        agreeing.push(definition("2026-10-02"));
        assert_eq!(cautions_of(&agreeing), (vec![], Met));
    }

    #[test]
    fn a_speakers_newer_definition_replaces_their_older_one_and_since_replaces_every_older_one() {
        let older = claim("measure", "days from request", "2026-10-01", &said_by(LEAD));
        let newer = claim("measure", "days from receipt", "2026-10-05", &said_by(LEAD));
        let mut claims: Vec<String> = met().into_iter().skip(1).collect();
        claims.extend([older.clone(), newer]);
        let measure = measure_of(&claims);
        assert_eq!(measure.counted.as_deref(), Some("days from receipt"));
        assert_eq!(
            (measure.cautions.as_slice(), measure.verdict.kind),
            (&[][..], Met)
        );
        let other_speaker = claim(
            "measure",
            "days from receipt",
            "2026-10-05",
            &said_by(ANALYST),
        );
        let mut two_speakers: Vec<String> = met().into_iter().skip(1).collect();
        two_speakers.extend([older.clone(), other_speaker]);
        assert_eq!(
            measure_of(&two_speakers).cautions,
            [MeasureCaution::DefinitionsDiffer]
        );
        let since = claim(
            "measure",
            "days from receipt",
            "2026-10-05",
            &[("since", "2026-10-05")],
        );
        let mut replaced_by_since: Vec<String> = met().into_iter().skip(1).collect();
        replaced_by_since.extend([older, since]);
        assert_eq!(measure_of(&replaced_by_since).cautions, []);
    }

    #[test]
    fn a_definition_dated_between_the_baseline_and_the_latest_reading_is_a_change_and_blocks_met() {
        let mut changed = met();
        changed.push(claim(
            "measure",
            "days from receipt to payment",
            "2026-11-20",
            &[("since", "2026-11-20")],
        ));
        let measure = measure_of(&changed);
        assert_eq!(measure.definition_changes, ["2026-11-20"]);
        assert_eq!(
            measure.cautions,
            [MeasureCaution::DefinitionChanged {
                date: "2026-11-20".into()
            }]
        );
        assert_eq!(measure.verdict.kind, CannotSay);
        assert_eq!(
            measure.counted.as_deref(),
            Some("days from receipt to payment")
        );
        for outside in ["2026-11-01", "2026-12-06"] {
            let mut later = met();
            later.push(claim(
                "measure",
                "days from receipt to payment",
                outside,
                &[("since", outside)],
            ));
            let measure = measure_of(&later);
            assert_eq!(
                measure.definition_changes,
                Vec::<String>::new(),
                "{outside}"
            );
            assert_eq!(measure.verdict.kind, Met, "{outside}");
        }
    }

    #[test]
    fn a_definition_said_again_or_first_written_after_the_baseline_is_no_change() {
        let mut again = met();
        again.push(claim(
            "measure",
            "days from receipt to decision",
            "2026-11-20",
            &[("unit", "days"), ("source", "sources/other.md")],
        ));
        let measure = measure_of(&again);
        assert_eq!(measure.definition_changes, Vec::<String>::new());
        assert_eq!(cautions_of(&again), (vec![], Met));

        let written_late: Vec<String> = met()
            .into_iter()
            .skip(1)
            .chain([definition("2026-11-20")])
            .collect();
        let measure = measure_of(&written_late);
        assert_eq!(measure.definition_changes, Vec::<String>::new());
        assert_eq!(cautions_of(&written_late), (vec![], Met));

        // The neighbour: the same text in another unit is a change.
        let mut other_unit = met();
        other_unit.push(claim(
            "measure",
            "days from receipt to decision",
            "2026-11-20",
            &[("unit", "hours"), ("since", "2026-11-20")],
        ));
        let measure = measure_of(&other_unit);
        assert_eq!(measure.definition_changes, ["2026-11-20"]);
        assert_eq!(measure.verdict.kind, CannotSay);
    }

    #[test]
    fn two_standing_targets_that_ask_differently_differ_and_the_first_by_date_is_the_target() {
        let mut two = met();
        two.push(claim(
            "at_most",
            "12",
            "2026-10-02",
            &[("judged", "2026-12-01"), ("source", "sources/other.md")],
        ));
        let measure = measure_of(&two);
        assert_eq!(measure.cautions, [MeasureCaution::TargetsDiffer]);
        assert_eq!(measure.verdict.kind, CannotSay);
        let target = measure
            .target
            .as_ref()
            .map(|target| (target.value.0, target.when.as_str()));
        assert_eq!(target, Some((10.0, "2026-10-01")));

        let mut agreeing = met();
        agreeing.push(claim(
            "at_most",
            "10",
            "2026-10-02",
            &[("judged", "2026-12-01"), ("source", "sources/other.md")],
        ));
        assert_eq!(cautions_of(&agreeing), (vec![], Met));
        let mut other_day = met();
        other_day.push(claim(
            "at_most",
            "10",
            "2026-10-02",
            &[("judged", "2026-12-02"), ("source", "sources/other.md")],
        ));
        assert_eq!(
            cautions_of(&other_day),
            (vec![MeasureCaution::TargetsDiffer], CannotSay)
        );
    }

    #[test]
    fn a_definition_or_target_dated_after_today_does_not_stand_yet() {
        let mut later_target = met();
        later_target.push(claim(
            "at_least",
            "100",
            "2026-12-21",
            &[("since", "2026-12-21"), ("judged", "2026-12-01")],
        ));
        let measure = measure_of(&later_target);
        let target = measure
            .target
            .as_ref()
            .map(|target| (target.bound, target.value.0));
        assert_eq!(target, Some((TargetBound::AtMost, 10.0)));
        assert_eq!(measure.verdict.kind, Met);

        let mut later_definition = met();
        later_definition.push(claim(
            "measure",
            "days from receipt to payment",
            "2026-12-21",
            &[("since", "2026-12-21")],
        ));
        let measure = measure_of(&later_definition);
        assert_eq!(
            measure.counted.as_deref(),
            Some("days from receipt to decision")
        );
        assert_eq!(measure.cautions, []);

        // The neighbour: the same target dated today stands and replaces the older one.
        let mut today_target = met();
        today_target.push(claim(
            "at_least",
            "100",
            TODAY,
            &[("since", TODAY), ("judged", "2026-12-01")],
        ));
        let measure = measure_of(&today_target);
        let target = measure
            .target
            .as_ref()
            .map(|target| (target.bound, target.value.0));
        assert_eq!(target, Some((TargetBound::AtLeast, 100.0)));
    }

    #[test]
    fn a_single_reading_is_nothing_to_compare_with_and_blocks_met() {
        let single: Vec<String> = met()
            .into_iter()
            .filter(|claim| !claim.contains("value: \"14\""))
            .collect();
        let measure = measure_of(&single);
        assert_eq!(measure.cautions, [MeasureCaution::OneReading]);
        assert_eq!(verdict(&measure), (CannotSay, Some(0)));
        assert!(measure.readings[0].baseline);
    }

    #[test]
    fn a_said_baseline_beside_a_seen_latest_value_blocks_met_and_names_the_role() {
        let said = replaced(
            &met(),
            "value: \"14\"\n    basis: seen\n",
            "value: \"14\"\n    basis: said\n    by: organization/roles/lead\n",
        );
        let measure = measure_of(&said);
        assert_eq!(
            measure.cautions,
            [MeasureCaution::BaselineSaid {
                role: Some("Claims lead".into()),
                latest_basis: Basis::Seen
            }]
        );
        assert_eq!(measure.verdict.kind, CannotSay);
        assert_eq!(measure.readings[0].by_title.as_deref(), Some("Claims lead"));
        let both_said = replaced(
            &said,
            "value: \"9\"\n    basis: seen\n",
            "value: \"9\"\n    basis: said\n    by: organization/roles/lead\n",
        );
        assert_eq!(cautions_of(&both_said), (vec![], Met));
    }

    #[test]
    fn two_values_on_one_day_differ_and_on_two_days_never_do_and_neither_blocks_met() {
        let mut same_day = met();
        same_day.push(reading("9.5", "2026-12-05"));
        let measure = measure_of(&same_day);
        assert_eq!(
            measure.cautions,
            [MeasureCaution::ReadingsDiffer {
                date: "2026-12-05".into()
            }]
        );
        assert_eq!(verdict(&measure), (Met, Some(1)));
        let mut agreeing = met();
        agreeing.push(reading("9.0", "2026-12-05"));
        assert_eq!(cautions_of(&agreeing), (vec![], Met));
        let folder = folder_of(&met(), &[]);
        assert_eq!(overview(&folder, &day(TODAY)).accounts_differ, []);
        assert_eq!(measure_of(&met()).readings.len(), 2);
    }

    #[test]
    fn a_latest_value_on_under_ten_cases_is_said_and_does_not_block_met() {
        let small = replaced(&met(), "sample: 40", "sample: 9");
        assert_eq!(
            cautions_of(&small),
            (vec![MeasureCaution::SmallSample { sample: 9 }], Met)
        );
        let ten = replaced(&met(), "sample: 40", "sample: 10");
        assert_eq!(cautions_of(&ten), (vec![], Met));
    }

    fn pulls_against(to: &str) -> String {
        format!(
            "  - says: pulls_against\n    to: {to}\n    basis: written\n    when: 2026-10-01\n    source: sources/notes.md\n    quote: \"the two goals pull apart\"\n"
        )
    }

    #[test]
    fn a_goal_pulling_against_one_with_no_measure_lacks_a_balance_either_way_and_met_still_holds() {
        let payouts = |claims: &[String]| (OTHER_GOAL, document("goal", "Hold payouts", claims));
        let mut pulling = met();
        pulling.push(pulls_against(OTHER_GOAL));
        let measure = measure_with(&pulling, &[payouts(&[])]);
        let no_balance = MeasureCaution::NoBalance {
            goal: "Hold payouts".into(),
        };
        assert_eq!(measure.cautions, std::slice::from_ref(&no_balance));
        assert_eq!(measure.verdict.kind, Met);
        let pulled = measure_with(&met(), &[payouts(&[pulls_against(GOAL)])]);
        assert_eq!(pulled.cautions, [no_balance]);
        let measured = claim("reading", "3", "2026-11-01", &[("name", "payout total")]);
        let balanced = measure_with(&pulling, &[payouts(&[measured])]);
        assert_eq!(balanced.cautions, []);
    }

    #[test]
    fn a_marked_caution_leaves_a_judged_reading_outside_the_target_not_met() {
        let over_and_undefined: Vec<String> = replaced(&met(), "value: \"9\"", "value: \"11\"")
            .into_iter()
            .skip(1)
            .collect();
        assert_eq!(
            cautions_of(&over_and_undefined),
            (vec![MeasureCaution::NotDefined], NotMet)
        );
    }

    #[test]
    fn readings_go_by_day_then_file_order_and_only_those_standing_on_or_before_today() {
        let measure = measure_of(&[
            definition("2026-10-01"),
            reading("12", "2026-11-20"),
            reading("14", "2026-11-01"),
            reading("13", "2026-11-20"),
            reading("8", "2026-12-30"),
            claim(
                "reading",
                "99",
                "2026-11-05",
                &[("ruled_out", "2026-11-06")],
            ),
            claim("reading", "98", "2026-11-06", &[("until", "2026-12-01")]),
        ]);
        let readings: Vec<(f64, &str, bool)> = measure
            .readings
            .iter()
            .map(|reading| (reading.value.0, reading.when.as_str(), reading.baseline))
            .collect();
        assert_eq!(
            readings,
            [
                (14.0, "2026-11-01", true),
                (12.0, "2026-11-20", false),
                (13.0, "2026-11-20", false)
            ]
        );
    }

    #[test]
    fn targets_of_either_bound_stand_one_at_a_time_and_the_newer_since_wins() {
        let mut claims = met();
        claims.push(claim(
            "at_least",
            "8",
            "2026-11-15",
            &[("since", "2026-11-15"), ("judged", "2026-12-01")],
        ));
        let measure = measure_of(&claims);
        let target = measure
            .target
            .as_ref()
            .map(|target| (target.bound, target.value.0));
        assert_eq!(target, Some((TargetBound::AtLeast, 8.0)));
        assert_eq!(measure.verdict.kind, Met);
    }

    #[test]
    fn names_are_one_measure_across_case_and_spacing_in_the_order_first_written() {
        let folder = folder_of(
            &[
                claim("reading", "3", "2026-11-01", &[("name", "payout total")]),
                definition("2026-10-01"),
                claim(
                    "reading",
                    "14",
                    "2026-11-01",
                    &[("name", "\"Days  To DECIDE\"")],
                ),
                claim(
                    "reading",
                    "4",
                    "2026-11-02",
                    &[("name", "\"payout total\"")],
                ),
            ],
            &[(OTHER_GOAL, document("goal", "Hold payouts", &[]))],
        );
        let measures = organization_measures(&folder, &day(TODAY));
        let goal = &measures.goals[0];
        let names: Vec<(&str, usize)> = goal
            .measures
            .iter()
            .map(|measure| (measure.name.as_str(), measure.readings.len()))
            .collect();
        assert_eq!(names, [("payout total", 2), (NAME, 1)]);
        assert_eq!(
            measures.goals_without,
            [DocumentReference {
                slug: OTHER_GOAL.into(),
                title: "Hold payouts".into()
            }]
        );
        let only_ruled_out = folder_of(
            &[claim(
                "reading",
                "3",
                "2026-11-01",
                &[("ruled_out", "2026-11-02")],
            )],
            &[],
        );
        let measures = organization_measures(&only_ruled_out, &day(TODAY));
        assert!(measures.goals.is_empty());
        assert_eq!(measures.goals_without.len(), 1);
    }

    #[test]
    fn the_answer_is_camel_case_with_whole_numbers_written_whole_and_no_reading_when_none() {
        let measure = measure_of(&[
            definition("2026-10-01"),
            reading("14", "2026-11-01"),
            claim("reading", "11.2", "2026-11-20", &[("sample", "412")]),
        ]);
        let json = serde_json::to_value(&measure).unwrap();
        assert_eq!(json["readings"][0]["value"].to_string(), "14");
        assert_eq!(json["readings"][1]["value"].to_string(), "11.2");
        assert_eq!(json["readings"][1]["sample"], 412);
        assert_eq!(json["readings"][0]["byTitle"], serde_json::Value::Null);
        assert_eq!(json["definitionChanges"], serde_json::json!([]));
        assert_eq!(
            json["verdict"],
            serde_json::json!({ "kind": "no-target", "reading": 1 })
        );
        let none = serde_json::to_value(measure_of(&[definition("2026-10-01")])).unwrap();
        assert_eq!(
            none["verdict"],
            serde_json::json!({ "kind": "no-readings" })
        );
        let caution = serde_json::to_value(MeasureCaution::BaselineSaid {
            role: None,
            latest_basis: Basis::Written,
        })
        .unwrap();
        assert_eq!(
            caution,
            serde_json::json!({ "kind": "baseline-said", "role": null, "latestBasis": "written" })
        );
        let bound = serde_json::to_value(TargetBound::AtMost).unwrap();
        assert_eq!(bound, "at_most");
        assert_eq!(
            serde_json::to_value(MeasureValue(-3.0))
                .unwrap()
                .to_string(),
            "-3"
        );
    }
}
