import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';

/**
 * The agents Atlas installs and signs in from nothing. The screen offers the setup card only for
 * these, so it never draws a press Rust would refuse.
 */
export const SETS_UP_IN_APP: ReadonlySet<string> = new Set(AGENT_PROGRAMS.filter(program => program.signsInApp).map(program => program.id));
