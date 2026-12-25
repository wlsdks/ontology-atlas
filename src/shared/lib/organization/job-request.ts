/*
 * Held in memory between a press on a job's name and the arrival of Teach the AI, never in the
 * address: a reload, or Back and Forward, must not open the job again.
 */
let asked: { rootPath: string; jobPath: string } | null = null;

export function askForJob(rootPath: string, jobPath: string): void {
  asked = { rootPath, jobPath };
}

/** The job asked for in this folder, once. One asked for in another folder is let go. */
export function takeJobRequest(rootPath: string): string | null {
  const request = asked;
  asked = null;
  return request?.rootPath === rootPath ? request.jobPath : null;
}
