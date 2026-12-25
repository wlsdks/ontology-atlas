/** What a cut could take for something else: more than one line, a command inside another, a text that follows. */
const IS_READ_WHOLE = /[\n`]|<<|\$\(/;

/** A one-line command cut before each `&&`, `||`, `;` and `|` outside quotes; joined again it is the command, letter for letter. */
export function commandSteps(command: string): string[] {
  if (IS_READ_WHOLE.test(command)) return [command];
  const steps: string[] = [];
  let quote = '';
  let from = 0;
  for (let at = 0; at < command.length; at += 1) {
    const letter = command[at]!;
    if (letter === '\\' && quote !== "'") at += 1;
    else if (quote) quote = letter === quote ? '' : quote;
    else if (letter === "'" || letter === '"') quote = letter;
    else if (letter === ';' || (letter === '|' && command[at - 1] !== '>') || (letter === '&' && command[at + 1] === '&')) {
      steps.push(command.slice(from, at));
      from = at;
      if (command[at + 1] === letter) at += 1;
    }
  }
  return quote ? [command] : [...steps, command.slice(from)].filter((step) => step !== '');
}
