import type { JobWork } from '../model/job-work';

/** Changes what is on screen of the open job: words typed, a panel opened. */
export type ChangeWork = (change: (work: JobWork) => JobWork) => void;
