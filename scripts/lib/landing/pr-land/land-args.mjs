/** `pnpm pr:land`'s command line. */

const USAGE = 'usage: pnpm pr:land <number> [--repairs-main] [--flaky=<job>] [--allow-failing=<job>] [--timeout-minutes=<n>], or pnpm pr:ci <number>';

export function parseArgs(argv) {
  const args = { number: null, ci: false, repairsMain: false, timeoutMinutes: 180, allowFailing: [], flaky: [] };
  // A job's own name may hold a comma and a space: "Test Rust on Windows, part 1 of 3".
  const names = (arg, flag) => {
    const list = arg.slice(flag.length).split(/,(?! )/).map((name) => name.trim()).filter(Boolean);
    if (list.length === 0) throw new Error(`${flag.slice(0, -1)} must name at least one check context`);
    return list;
  };
  for (const arg of argv) {
    if (arg === '--' || arg === '') continue;
    if (arg === '--ci') args.ci = true;
    else if (arg === '--repairs-main') args.repairsMain = true;
    else if (arg.startsWith('--timeout-minutes=')) {
      args.timeoutMinutes = Number(arg.slice('--timeout-minutes='.length));
      if (!(args.timeoutMinutes > 0 && Number.isFinite(args.timeoutMinutes))) throw new Error(`--timeout-minutes must be positive; received ${arg}`);
    } else if (arg.startsWith('--allow-failing=')) args.allowFailing.push(...names(arg, '--allow-failing='));
    else if (arg.startsWith('--flaky=')) args.flaky.push(...names(arg, '--flaky='));
    else if (/^#?\d+$/.test(arg)) {
      if (args.number !== null) throw new Error('land one pull request per command');
      args.number = Number(arg.replace('#', ''));
    } else throw new Error(`unknown argument: ${arg}; ${USAGE}`);
  }
  if (args.number === null) throw new Error(`a pull request number is required; ${USAGE}`);
  return args;
}
