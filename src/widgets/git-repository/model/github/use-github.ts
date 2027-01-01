import { createContext, use, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import type { CheckRun, DeployedEnvironment, GithubFailure, GithubPlace, GithubRunJobs } from "@/shared/contract/git-history";
import { askGithubDeployment, askGithubDeployments, askGithubRun, askGithubRuns, githubPlace, setGithubFollow, type Asked } from "@/shared/lib/git/repository/github";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { holdFor } from "@/shared/lib/scheduling/delays";

import { useGithubFollow } from "./use-github-follow";

/** What of GitHub is asked: the runs, the deployments, the jobs of one run or whether the deployments of a commit arrived. */
export type GithubSubject = "runs" | "deployments" | `run:${string}` | `arrival:${string}`;

interface SeenRun {
  jobs: GithubRunJobs;
  /** As the list told of the run then: once the list tells otherwise, these jobs are out of date. */
  standing: string;
}

const NO_RUNS: ReadonlyMap<string, SeenRun> = new Map();
const NOTHING_OPEN: ReadonlySet<string> = new Set();
const NO_FAILURES: ReadonlyMap<GithubSubject, GithubFailure> = new Map();
const NOTHING_ASKED: ReadonlySet<GithubSubject> = new Set();

const standingOfRun = ({ state, startedAt, endedAt }: CheckRun) => [state, startedAt, endedAt].join(" ");
const isAhead = (moment: string | null | undefined, nowMs: number) => moment != null && Date.parse(moment) > nowMs;

/**
 * What GitHub answered about this repository. Reading it asks GitHub nothing; a request comes from a press that calls
 * one of the `ask` functions, one after another and none tried twice, or from Rust where the person switched on that
 * Atlas follows this repository. `standing` is another one whenever the
 * repository was read again, for the page's own commits are laid beside the answer.
 */
export function useGithub(vaultPath: string | null, standing: unknown) {
  const keyOf = (part: string) => vaultPath && `${vaultPath}:git-github-${part}`;
  const [place, rememberPlace] = useArrivalMemory<GithubPlace | null>(keyOf("place"), null);
  const [seenRuns, rememberRuns] = useArrivalMemory<ReadonlyMap<string, SeenRun>>(keyOf("runs"), NO_RUNS);
  const [openRuns, rememberOpen] = useArrivalMemory<ReadonlySet<string>>(keyOf("open"), NOTHING_OPEN);
  const [failures, rememberFailures] = useArrivalMemory<ReadonlyMap<GithubSubject, GithubFailure>>(keyOf("failures"), NO_FAILURES);
  const [asking, setAsking] = useState(NOTHING_ASKED);
  /** When the newest answer came in while the person was here. */
  const [arrivedAt, setArrivedAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const shownVault = useRef(vaultPath);
  const reads = useRef(0);
  /** Reads the place, and answers how to show it: what else changes with it lands in the same breath. */
  const read = useCallback(async (): Promise<() => void> => {
    if (vaultPath === null) return () => {};
    reads.current += 1;
    const mine = reads.current;
    const answer = await githubPlace(vaultPath);
    return () => {
      if (answer !== null && mine === reads.current && shownVault.current === vaultPath) rememberPlace(answer);
    };
  }, [vaultPath, rememberPlace]);
  useEffect(() => {
    shownVault.current = vaultPath;
    return () => {
      shownVault.current = null;
    };
  }, [vaultPath]);
  useEffect(() => void read().then((show) => show()), [read, standing]);

  const failedUntil = [...failures.values()].find((failure) => failure.kind === "limited" && isAhead(failure.resetsAt, nowMs));
  const limit = place?.limit ?? null;
  const limitedUntil = failedUntil?.kind === "limited" ? failedUntil.resetsAt : limit?.left === 0 && isAhead(limit.resetsAt, nowMs) ? limit.resetsAt : null;
  const onLimitOver = useEffectEvent(() => {
    setNowMs(Date.now());
    rememberFailures(new Map([...failures].filter(([, { kind }]) => kind !== "limited")));
  });
  useEffect(() => {
    if (limitedUntil === null) return undefined;
    return holdFor(onLimitOver, Date.parse(limitedUntil) - Date.now() + 1);
  }, [limitedUntil]);

  const latestFailures = useRef(failures);
  const latestRuns = useRef(seenRuns);
  const latestAnswer = useRef(place?.answer ?? null);
  useEffect(() => {
    latestFailures.current = failures;
    latestRuns.current = seenRuns;
    latestAnswer.current = place?.answer ?? null;
  }, [failures, seenRuns, place]);
  const underWay = useRef<ReadonlySet<GithubSubject>>(NOTHING_ASKED);
  const turn = useRef<Promise<unknown>>(Promise.resolve());

  const settle = (subject: GithubSubject, failure: GithubFailure | null) => {
    const others = [...latestFailures.current].filter(([key]) => key !== subject);
    latestFailures.current = new Map(failure === null ? others : [...others, [subject, failure]]);
    rememberFailures(latestFailures.current);
    setNowMs(Date.now());
  };

  /** Answers whether GitHub did. A second press while the first is under way does nothing. */
  const ask = async (subject: GithubSubject, send: (vault: string) => Promise<{ failure: GithubFailure | null; land?: () => void }>): Promise<boolean> => {
    if (vaultPath === null || underWay.current.has(subject)) return false;
    const mark = (next: ReadonlySet<GithubSubject>) => {
      underWay.current = next;
      setAsking(next);
    };
    mark(new Set([...underWay.current, subject]));
    const mine = turn.current.then(() => send(vaultPath));
    turn.current = mine;
    const { failure, land } = await mine;
    const show = await read();
    if (shownVault.current === vaultPath) {
      show();
      land?.();
      settle(subject, failure);
    }
    mark(new Set([...underWay.current].filter((each) => each !== subject)));
    return failure === null;
  };
  const failureOf = <Answer,>(answer: Asked<Answer>): GithubFailure | null => ("ok" in answer ? null : answer);

  const askRuns = () =>
    ask("runs", async (vault) => {
      const answer = await askGithubRuns(vault);
      return { failure: failureOf(answer), land: () => "ok" in answer && setArrivedAt(answer.ok.askedAt) };
    });
  const askDeployments = () => ask("deployments", async (vault) => ({ failure: failureOf(await askGithubDeployments(vault)) }));
  const askRun = (run: CheckRun, again = false) =>
    ask(`run:${run.id}`, async (vault) => {
      const answer = await askGithubRun(vault, run.id, again);
      const land = () => {
        if ("ok" in answer) keepRun(run, answer.ok);
      };
      return { failure: failureOf(answer), land };
    });
  const keepRun = (run: CheckRun, jobs: GithubRunJobs) => {
    latestRuns.current = new Map([...latestRuns.current, [run.id, { jobs, standing: standingOfRun(run) }]]);
    rememberRuns(latestRuns.current);
  };
  const askArrivals = (hash: string, environments: readonly DeployedEnvironment[]) =>
    ask(`arrival:${hash}`, async (vault) => {
      for (const { id } of environments) {
        const failure = failureOf(await askGithubDeployment(vault, id));
        if (failure !== null) return { failure };
      }
      return { failure: null };
    });

  const jobsOf = (run: CheckRun): GithubRunJobs | null => {
    const seen = seenRuns.get(run.id);
    return seen?.standing === standingOfRun(run) || (seen !== undefined && seen.jobs.askedAt > (place?.answer?.askedAt ?? "")) ? seen!.jobs : null;
  };
  /** Opens the jobs of a run, which are asked for where they are not known yet. */
  const openRun = (run: CheckRun) => {
    rememberOpen(new Set([...openRuns, run.id]));
    if (jobsOf(run) === null && limitedUntil === null) void askRun(run);
  };
  const isFollowed = place?.isFollowed === true;
  const nextAskAt = useGithubFollow({
    vaultPath,
    isOn: isFollowed,
    openRuns,
    onOff: () => void read().then((show) => show()),
    onAsked: async ({ about, failure }) => {
      const runId = about.kind === "jobs" ? about.runId : null;
      const show = await read();
      // Rust holds those jobs by now, so this asks GitHub nothing.
      const jobs = runId === null || failure !== null || vaultPath === null ? null : await askGithubRun(vaultPath, runId);
      if (shownVault.current !== vaultPath) return;
      show();
      const run = Object.values(latestAnswer.current?.commits ?? {}).flatMap(({ runs }) => runs).find(({ id }) => id === runId);
      if (jobs !== null && "ok" in jobs && run !== undefined) keepRun(run, jobs.ok);
      const sentTo = about.kind === "arrival" ? place?.deployments?.environments.find(({ id }) => id === about.deploymentId)?.hash : undefined;
      if (about.kind === "arrival") {
        if (sentTo !== undefined) settle(`arrival:${sentTo}`, failure);
      } else settle(about.kind === "jobs" ? `run:${about.runId}` : about.kind, failure);
    },
  });
  const [isSwitching, setSwitching] = useState(false);
  /** Answers whether the switch stands as it was asked to. */
  const setFollowed = async (isOn: boolean): Promise<boolean> => {
    if (vaultPath === null || isSwitching) return true;
    setSwitching(true);
    const isKept = await setGithubFollow(vaultPath, isOn);
    const show = await read();
    if (shownVault.current === vaultPath) show();
    setSwitching(false);
    return isKept;
  };
  const foldRun = (run: CheckRun) => rememberOpen(new Set([...openRuns].filter((id) => id !== run.id)));

  return {
    place,
    repository: place?.origin.kind === "github" ? place.origin.repository : null,
    /** The address of the repository names GitHub, or a host of the person's own SSH settings. */
    hasPlace: place?.origin.kind === "github" || place?.origin.kind === "unclear",
    limit,
    limitedUntil,
    failures,
    arrivedAt,
    isAsking: (subject: GithubSubject) => asking.has(subject),
    askRuns,
    askDeployments,
    askRun,
    askArrivals,
    jobsOf,
    isRunOpen: ({ id }: CheckRun) => openRuns.has(id),
    openRun,
    foldRun,
    /** Atlas asks by itself while the page shows this repository. */
    isFollowed,
    /** When Atlas asks next by itself, while that is known. */
    nextAskAt,
    isSwitching,
    setFollowed,
  };
}

export type Github = ReturnType<typeof useGithub>;

const GithubAnswer = createContext<Github | null>(null);
/** Over the whole of Git: its sidebar, History and an opened commit wear the one answer. */
export const GithubProvider = GithubAnswer.Provider;
export const useGithubAnswer = (): Github | null => use(GithubAnswer);

/** What stands otherwise than it did in the answer before, by its key; nothing on the first look. */
export function useNews(version: string | null, standings: ReadonlyMap<string, string>): ReadonlySet<string> {
  const [seen, setSeen] = useState({ version, standings, news: NOTHING_OPEN });
  if (seen.version === version) return seen.news;
  const news = new Set([...standings].flatMap(([key, standing]) => (seen.standings.get(key) === standing ? [] : [key])));
  setSeen({ version, standings, news });
  return news;
}
