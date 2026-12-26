/** Letters a shell reads as more than themselves outside quotes. */
const NEEDS_QUOTES = /[\s"'`$\\*?[\]{}()<>|&;#~!]/;
/** Those it still reads so between double quotes. */
const NEEDS_SINGLE_QUOTES = /["`$\\!]/;

/** The ways to write `folder` whole that mean that folder and nothing else. */
const writtenOf = (folder: string): string[] => [
  ...(NEEDS_QUOTES.test(folder) ? [] : [folder]),
  ...(NEEDS_SINGLE_QUOTES.test(folder) ? [] : [`"${folder}"`]),
  ...(folder.includes("'") ? [] : [`'${folder}'`]),
];

/** A command without the step into the task's own folder it begins with, which says nothing new there. */
export function withoutOwnFolder(command: string, folder: string): string {
  if (folder === '') return command;
  const start = writtenOf(folder).map((written) => `cd ${written} && `).find((each) => command.startsWith(each));
  const rest = start === undefined ? '' : command.slice(start.length).trimStart();
  return rest === '' ? command : rest;
}
