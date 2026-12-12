import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RELEASE_FACTS_FILES } from "../../../scripts/download/release-facts-files.mjs";

const RELEASE_WORKFLOW = ".github/workflows/release-macos.yml";
const PROMOTE_WORKFLOW = ".github/workflows/promote-release.yml";
const GENERATED_FACTS = "src/views/download/model/macos-release.generated.ts";
const TEMP_FACTS = '"$RUNNER_TEMP/macos-release.generated.ts"';
const FACTS_ARTIFACT = "ontology-atlas-release-facts-${{ env.RELEASE_TAG }}";
/** The generating command as a step runs it; a comment naming the command does not match. */
const GENERATE_FACTS = 'pnpm download:release-facts -- --tag="${RELEASE_TAG}"';

/** The command that copies one generated file into the handoff, and the path the upload names for it. */
const handoffCopy = (file: string) => `cp ${file} "$RUNNER_TEMP/${path.basename(file)}"`;
const handoffPath = (file: string) => `\${{ runner.temp }}/${path.basename(file)}`;

/** The paths an `actions/upload-artifact` step uploads, from its one-line or block `path:`. */
function uploadedPaths(uploadBody: string): string[] {
  const block = /^          path: \|\n((?:            .+\n?)+)/m.exec(uploadBody);
  if (block) return block[1].split("\n").map((line) => line.trim()).filter(Boolean);
  const single = /^          path: (.+)$/m.exec(uploadBody);
  return single ? [single[1].trim()] : [];
}

/** The facts handoff of a workflow hands off exactly the generator's files, each copied after it ran. */
function assertHandsOffEveryFactsFile(source: string, label: string): void {
  const upload = /      - name: Upload protected release facts handoff\n[\s\S]*?(?=\n      - name: |\n  [A-Za-z0-9_-]+:\n|$)/.exec(source);
  expect(upload, `${label}: facts handoff upload`).not.toBeNull();
  expect(uploadedPaths(upload![0]).sort(), `${label}: uploaded paths`).toEqual(RELEASE_FACTS_FILES.map(handoffPath).sort());
  const generatedAt = source.indexOf(GENERATE_FACTS);
  expect(generatedAt, `${label}: facts generation`).toBeGreaterThan(-1);
  expect(source.indexOf(GENERATE_FACTS, generatedAt + 1), `${label}: one facts generation`).toBe(-1);
  for (const file of RELEASE_FACTS_FILES) {
    const copyAt = source.indexOf(handoffCopy(file));
    expect(copyAt, `${label}: copies ${file} after generating it`).toBeGreaterThan(generatedAt);
    expect(copyAt, `${label}: copies ${file} before the upload`).toBeLessThan(upload!.index);
  }
}

type Step = { body: string; name: string; run: string };

function publishMacosJob(source: string): string {
  const heading = /^  publish-macos:\s*$/m.exec(source);
  expect(heading, `${RELEASE_WORKFLOW}: publish-macos job`).not.toBeNull();

  const afterHeading = source.slice(heading!.index + heading![0].length);
  const nextJob = /^  [A-Za-z0-9_-]+:\s*$/m.exec(afterHeading);
  return source.slice(heading!.index, nextJob ? heading!.index + heading![0].length + nextJob.index : source.length);
}

function steps(job: string): Step[] {
  const matches = [...job.matchAll(/^      - name: (.+?)\s*$/gm)];
  expect(matches.length, "publish-macos steps").toBeGreaterThan(0);

  return matches.map((match, index) => {
    const body = job.slice(match.index, matches[index + 1]?.index ?? job.length);
    const runMatch = /^        run:\s*(.*)$/m.exec(body);
    if (!runMatch) return { name: match[1], body, run: "" };

    if (runMatch[1] !== "|") return { name: match[1], body, run: runMatch[1] };
    const runStart = runMatch.index + runMatch[0].length;
    const runLines = body.slice(runStart).split("\n");
    const run = runLines
      .filter((line) => !line.trim() || line.search(/\S/) > 8)
      .map((line) => line.replace(/^ {10}/, ""))
      .join("\n");
    return { name: match[1], body, run };
  });
}

function stepWithRun(allSteps: Step[], pattern: RegExp): { index: number; step: Step } {
  const index = allSteps.findIndex((step) => pattern.test(step.run));
  expect(index, `step matching ${pattern}`).toBeGreaterThan(-1);
  return { index, step: allSteps[index] };
}

function stepWithBody(allSteps: Step[], pattern: RegExp): { index: number; step: Step } {
  const index = allSteps.findIndex((step) => pattern.test(step.body));
  expect(index, `step body matching ${pattern}`).toBeGreaterThan(-1);
  return { index, step: allSteps[index] };
}

function assertPublicationWriteBoundary(source: string): void {
  const job = publishMacosJob(source);
  const header = job.slice(0, job.indexOf("\n    steps:"));
  expect(header).toMatch(/^    environment: release\s*$/m);

  const allSteps = steps(job);
  const recheck = stepWithRun(allSteps, /desktop:release-source\s+--\s+--mode=pin\b/);
  const publish = stepWithRun(allSteps, /\bgh\s+release\s+edit\b/);
  const generate = stepWithRun(allSteps, /\bpnpm\s+download:release-facts\b/);
  const upload = stepWithBody(allSteps, /uses:\s*actions\/upload-artifact@/);
  const checkoutIndex = allSteps.findIndex((step) => /uses:\s*actions\/checkout@/.test(step.body));

  // `environment: release` gates this job; the admitted SHA is checked again before public release.
  expect(recheck.index).toBeLessThan(publish.index);
  expect(recheck.step.run).toMatch(/--tag="\$\{RELEASE_TAG\}"/);
  expect(recheck.step.run).toMatch(/--sha="\$\{RELEASE_SHA\}"/);

  // The generator runs at the admitted SHA and hands off exactly its inert generated files.
  expect(checkoutIndex).toBeGreaterThan(-1);
  expect(allSteps[checkoutIndex].body).toContain("ref: ${{ needs.admit-release.outputs.release_sha }}");
  expect(checkoutIndex).toBeLessThan(generate.index);
  expect(generate.index).toBeLessThan(upload.index);
  expect(generate.step.run).toContain(`cp ${GENERATED_FACTS} ${TEMP_FACTS}`);
  const copyAt = generate.step.run.indexOf(`cp ${GENERATED_FACTS} ${TEMP_FACTS}`);
  expect(generate.step.run.slice(copyAt)).not.toMatch(/\bgit\s+(?:switch|push)\b/);
  expect(upload.step.body).toContain(`name: ${FACTS_ARTIFACT}`);
  expect(uploadedPaths(upload.step.body).sort()).toEqual(RELEASE_FACTS_FILES.map(handoffPath).sort());
  expect(upload.step.body).toContain("if-no-files-found: error");
  expect(upload.step.body).toContain("retention-days: 7");

  // Protected main is never mutated from the release token. A locally authenticated
  // operator consumes the artifact in a normal PR, whose merge triggers Pages.
  const afterGenerate = allSteps.slice(generate.index + 1).map((step) => step.body).join("\n");
  expect(afterGenerate).not.toMatch(/\bgit\s+(?:switch|push)\b/);
  expect(afterGenerate).not.toMatch(/\bgh\s+pr\b/);
  expect(afterGenerate).not.toMatch(/\bgh\s+workflow\s+run\s+deploy-pages\.yml\b/);
}

describe("release facts publication write boundary", () => {
  const workflow = readFileSync(RELEASE_WORKFLOW, "utf8");

  it("generates admitted facts and uploads the protected-main handoff of the generated files", () => {
    assertPublicationWriteBoundary(workflow);
  });

  it("probe: rejects a release-token direct push to protected main", () => {
    const defect = workflow.replace(
      `cp ${GENERATED_FACTS} ${TEMP_FACTS}`,
      `cp ${GENERATED_FACTS} ${TEMP_FACTS}\n          git push origin HEAD:main`,
    );
    expect(() => assertPublicationWriteBoundary(defect)).toThrow();
  });

  it("probe: rejects uploading a broad workspace instead of the generated files", () => {
    const handoffPaths = `          path: |\n${RELEASE_FACTS_FILES.map((file) => `            ${handoffPath(file)}\n`).join("")}`;
    const defect = workflow.replace(handoffPaths, "          path: .\n");
    expect(defect).not.toEqual(workflow);
    expect(() => assertPublicationWriteBoundary(defect)).toThrow();
  });
});

describe("every release workflow hands off every file the facts generator writes", () => {
  for (const workflowPath of [RELEASE_WORKFLOW, PROMOTE_WORKFLOW]) {
    it(`${workflowPath} copies and uploads each generated facts file`, () => {
      assertHandsOffEveryFactsFile(readFileSync(workflowPath, "utf8"), workflowPath);
    });
  }

  it("probe: rejects a copy made before the facts are generated", () => {
    const source = readFileSync(RELEASE_WORKFLOW, "utf8");
    const [, moved] = RELEASE_FACTS_FILES;
    const defect = source
      .replace(`          ${handoffCopy(moved)}\n`, "")
      .replace(`          ${GENERATE_FACTS}\n`, `          ${handoffCopy(moved)}\n          ${GENERATE_FACTS}\n`);
    expect(defect).not.toEqual(source);
    expect(defect.indexOf(handoffCopy(moved))).toBeLessThan(defect.indexOf(GENERATE_FACTS));
    expect(() => assertHandsOffEveryFactsFile(defect, RELEASE_WORKFLOW)).toThrow();
  });

  it("probe: rejects a handoff that leaves one generated file behind", () => {
    const source = readFileSync(PROMOTE_WORKFLOW, "utf8");
    const [, dropped] = RELEASE_FACTS_FILES;
    const defect = source.replace(`${handoffCopy(dropped)}\n`, "").replace(`            ${handoffPath(dropped)}\n`, "");
    expect(defect).not.toEqual(source);
    expect(() => assertHandsOffEveryFactsFile(defect, PROMOTE_WORKFLOW)).toThrow();
  });
});
