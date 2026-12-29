import type {
  DeploymentArrival, GithubDeployments, GithubFailure, GithubPlace, GithubRunJobs, GithubRuns,
} from "@/shared/contract/git-history";
import { call, type Reply } from "@/shared/lib/atlas-client/call";
import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";

/** What GitHub answered, or why there is no answer. */
export type Asked<Answer> = { ok: Answer } | GithubFailure;

type Read<Answer> = { kind: "answered"; ok: Answer } | { kind: "failed"; why: GithubFailure };

function asked<Answer>(reply: Reply<Read<Answer>>): Asked<Answer> {
  if (reply.kind === "failed") return { kind: reply.failure.code === "deadline-passed" ? "unreachable" : "unreadable" };
  return reply.value.kind === "answered" ? { ok: reply.value.ok } : reply.value.why;
}

/** What is known without asking GitHub; `null` on the website and where the folder could not be read. */
export async function githubPlace(vaultPath: string): Promise<GithubPlace | null> {
  if (!nativeInvoke()) return null;
  const reply = await call("git_github_place", { vaultPath });
  return reply.kind === "ok" && reply.value.kind === "read" ? reply.value.place : null;
}

/** One request, so only on a press. */
export async function askGithubRuns(vaultPath: string): Promise<Asked<GithubRuns>> {
  return asked(await call("git_github_runs", { vaultPath }));
}

/** The run's jobs: from memory where they were asked before, else one request. `again` asks anew of a run that had not ended. */
export async function askGithubRun(vaultPath: string, runId: string, again = false): Promise<Asked<GithubRunJobs>> {
  return asked(await call("git_github_run", { vaultPath, runId, again }));
}

/** One request, so only on a press. */
export async function askGithubDeployments(vaultPath: string): Promise<Asked<GithubDeployments>> {
  return asked(await call("git_github_deployments", { vaultPath }));
}

/** One request, so only on a press. The answer also stands in that environment's `arrival` from then on. */
export async function askGithubDeployment(vaultPath: string, deploymentId: string): Promise<Asked<DeploymentArrival>> {
  return asked(await call("git_github_deployment", { vaultPath, deploymentId }));
}
