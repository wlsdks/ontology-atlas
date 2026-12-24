// Follows the commands of one shell text in the order they run, so a guard knows every state a command
// could run in: the folder, and the names with a value. A `cd` moves the next command for certain only
// where it surely ran in the same shell. After one behind `&&`, in a branch or in a loop, both folders
// stay possible; one in a pipe, a `(...)` or the background moves nothing.

const MOST_STATES = 64;
const LOOP = /^(?:for|select|while|until)$/;
const CLOSES = { fi: /^if$/, done: LOOP, esac: /^case$/, '}': /^\{$/ };

const labels = new WeakMap();
/** The names and values as one text. A value only running it tells counts as none. */
function labelOf(values) {
  if (!labels.has(values)) labels.set(values, JSON.stringify([...values].filter(([, value]) => value !== null)));
  return labels.get(values);
}

/** Several lists of possible states as one, each state once. */
export function either(...lists) {
  const found = [...new Set(lists.flat())];
  if (found.length < 2) return found;
  const distinct = [...new Map(found.map((state) => [`${state.folder}\n${labelOf(state.values)}`, state])).values()];
  if (distinct.length > MOST_STATES) throw new Error('it could run in too many folders to judge; split it, or name the folder with `git -C`');
  return distinct;
}

/**
 * Runs `run(command, states, { previous, from })` for each command with the states it could start in,
 * and returns the possible states at the end. `from` is the word after its keywords. `run` answers `{ yes, no }`: the states after the command where it
 * succeeds and where it fails. A function's body is run where it stands and again at each call.
 */
export function follow(commands, start, run) {
  /** The bodies by name: `{ from: { at, signs, words }, to, apart }`, `apart` for one in brackets. */
  const functions = new Map();
  const running = new Set();
  const { yes, no } = walk({ from: { at: 0, signs: 0, words: 0 }, to: commands.length - 1 }, start);
  return either(yes, no);

  function walk({ from, to }, entry) {
    const open = [];
    /** Where `return` or `exit` leaves. */
    const left = [];
    let now = entry;
    // Where no command arrives (after `exit`) a command is still judged, in the states before.
    let latest = entry;
    let last = { yes: entry, no: entry };
    let list = listFrom(entry);
    let defining = null;
    let place = from;

    /** A list is `a && b | c` up to `;`: `yes` and `no` are what its earlier parts leave, `done` what the current part does. */
    function listFrom(states) {
      return { start: states, stage: states, done: null, piped: false, turned: false, yes: [], no: [] };
    }

    function settled() {
      let { yes, no } = list.done ?? { yes: now, no: now };
      // zsh runs the last command of a pipe in the shell itself, bash does not.
      if (list.piped) yes = no = either(list.stage, yes, no);
      if (list.turned) [yes, no] = [no, yes];
      return { yes: either(list.yes, yes), no: either(list.no, no) };
    }

    function endList() {
      if (list.done) {
        last = settled();
        now = either(last.yes, last.no);
      }
      list = listFrom(now);
    }

    function begin(kind) {
      open.push({ kind, entry: now, list, ends: [], condition: now, defines: defining, from: place, used: false, pattern: kind === 'case', falls: [] });
      defining = null;
      list = listFrom(now);
      last = { yes: now, no: now };
    }

    /** What a branch, a `case` or a loop leaves. A loop that moves is run once more from where its first turn ends. */
    function after({ kind, entry: before, ends, condition, from: first }) {
      let states = either(before, ends, now, condition);
      const start = commands[first.at];
      if (LOOP.test(kind) && states.length > before.length && !running.has(start)) {
        running.add(start);
        const again = walk({ from: first, to: place.at }, states);
        states = either(states, again.yes, again.no);
        running.delete(start);
      }
      return { yes: states, no: states };
    }

    /** Leaves the innermost open part with what it did, or with a function defined. */
    function leave(outcome) {
      const { defines, kind, from: first, entry: before, list: around } = open.pop();
      if (defines) functions.set(defines, { from: first, to: place.at - (kind === '(' ? 1 : 0), apart: kind === '(' });
      now = before;
      list = around;
      list.done = defines ? { yes: before, no: before } : outcome;
    }

    function closeBracket() {
      const top = open.at(-1);
      if (top?.kind === 'case') {
        top.pattern = false;
        now = either(top.entry, top.falls);
        list = listFrom(now);
      } else if (top?.kind === '(' && !top.list.done) leave({ yes: top.entry, no: top.entry });
      else if (top?.kind === '(') {
        // The brackets of `name()`, `name=(...)` or `*(.)`: the command before them goes on.
        ({ entry: now, list } = open.pop());
        if (top.used || top.before.includes('=')) return;
        defining = top.before;
        list.done = null;
      }
    }

    function operator(sign, before) {
      const top = open.at(-1);
      if (top?.kind === 'case' && top.pattern && sign !== ')') return;
      if (sign === '\n' && !list.done) return;
      if (sign === '(') {
        begin('(');
        open.at(-1).before = before;
      } else if (sign === ')') closeBracket();
      else if (sign === '|' || sign === '|&') {
        now = list.stage;
        Object.assign(list, { piped: true, done: null });
      } else if (sign === '&') {
        // zsh puts only the last part of `a && b &` in the background, bash the whole list.
        now = either(list.start, list.yes, list.no, list.stage);
        last = { yes: now, no: now };
        list = listFrom(now);
      } else if (sign === '&&' || sign === '||') {
        const { yes, no } = settled();
        now = sign === '&&' ? yes : no;
        list = { ...listFrom(now), start: list.start, yes: sign === '||' ? yes : [], no: sign === '&&' ? no : [] };
      } else {
        endList();
        if (top?.kind !== 'case' || sign === ';' || sign === '\n') return;
        top.ends.push(...now);
        top.falls = sign === ';;' ? [] : now;
        top.pattern = true;
      }
    }

    /** Reads the keywords a command starts with. Returns the index of its program, or null when there is none. */
    function program({ words, live }) {
      let at = place.words;
      for (; at < words.length && live[at] === words[at]; at += 1) {
        const top = open.at(-1);
        const word = words[at];
        place = { ...place, words: at };
        if (Object.hasOwn(CLOSES, word) && CLOSES[word].test(top?.kind)) {
          endList();
          leave(word === '}' ? last : after(top));
        } else if (word === 'if' || word === '{' || word === 'case' || LOOP.test(word)) {
          begin(word);
          if (word === 'case') return null;
          if (word === 'for' || word === 'select') break;
        } else if (word === 'then' && top?.kind === 'if') top.condition = now;
        else if ((word === 'else' || word === 'elif') && top?.kind === 'if') {
          top.ends.push(...now);
          now = top.condition;
          list = listFrom(now);
        } else if (word === 'do' && LOOP.test(top?.kind)) {
          now = either(top.entry, now);
          top.condition = now;
          list = listFrom(now);
        } else if (word === '!') list.turned = !list.turned;
        else if (word === 'function') {
          defining = words[at + 1] ?? null;
          at += 1;
        } else if (word !== 'time' && word !== 'coproc') break;
      }
      return at > place.words && at >= words.length ? null : at;
    }

    /** What a call of `name` leaves beside `outcome`; a function defined in a pipe or a bracket may not be there. */
    function called(name, outcome) {
      const body = functions.get(name);
      if (!body || running.has(name)) return outcome;
      running.add(name);
      const { yes, no } = walk(body, latest);
      running.delete(name);
      return body.apart ? outcome : { yes: either(outcome.yes, yes), no: either(outcome.no, no) };
    }

    for (let { at, signs } = from; at <= to; at += 1, signs = 0) {
      const command = commands[at];
      for (; signs < command.between.length; signs += 1) {
        place = { at, signs: signs + 1, words: 0 };
        operator(command.between[signs], commands[at - 1]?.words.at(-1) ?? '');
      }
      place = { at, signs, words: at === from.at ? from.words : 0 };
      if (open.length > 0) open.at(-1).used = true;
      const first = open.at(-1)?.kind === 'case' && open.at(-1).pattern && command.words[0] !== 'esac' ? null : program(command);
      if (now.length > 0) latest = now;
      let outcome = run(command, latest, { previous: commands[at - 1], from: first ?? 0 });
      if (first === null) continue;
      const name = command.words.slice(first).find((word) => !/^\w+(?:\[.*\])?\+?=/s.test(word));
      if (/^(?:exit|return|break|continue)$/.test(name)) {
        for (const { ends } of [{ ends: left }, ...open]) ends.push(...latest);
        outcome = { yes: [], no: [] };
      }
      if (defining && name !== undefined) {
        // zsh takes one command as a body too: `name() command`.
        functions.set(defining, { from: { ...place, words: first }, to: at, apart: false });
        defining = null;
        outcome = { yes: latest, no: latest };
      }
      list.done = now.length === 0 ? { yes: [], no: [] } : called(name, outcome);
    }
    endList();
    return { yes: either(last.yes, left), no: either(last.no, left) };
  }
}
