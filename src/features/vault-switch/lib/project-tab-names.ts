const LONGEST_WHOLE = 22;
const KEPT_START = 11;
const KEPT_END = 10;

export interface NamedProject {
  name: string;
  path: string;
}

const isWordSign = (sign: string | undefined) => sign !== undefined && /[\p{L}\p{N}]/u.test(sign);

/** From the word in which `signs` parts from the name most like it; `null` where that says nothing. O(n · length). */
function fromWhereItParts(signs: readonly string[], others: readonly (readonly string[])[]): string | null {
  const parts = Math.max(...others.map((other) => signs.findIndex((sign, index) => sign !== other[index])));
  if (parts < 0) return null;
  let start = parts;
  while (start > 0 && isWordSign(signs[start - 1])) start -= 1;
  // A word so long that the sign it differs by would be cut off again.
  if (parts - start > LONGEST_WHOLE / 2) start = parts;
  const rest = signs.slice(start);
  return `…${rest.length < LONGEST_WHOLE ? rest.join('') : `${rest.slice(0, LONGEST_WHOLE - 2).join('')}…`}`;
}

/** The names for a row with no room for whole ones: cut in the middle, or before the word that tells two of them apart. O(n² · length). */
export function shortNames(names: readonly string[]): string[] {
  const signs = names.map((name) => Array.from(name));
  const cut = signs.map((all, index) =>
    all.length <= LONGEST_WHOLE ? names[index]! : `${all.slice(0, KEPT_START).join('')}…${all.slice(-KEPT_END).join('')}`,
  );
  const apart = cut.map((label, index) => {
    const alike = signs.filter((_, other) => other !== index && cut[other] === label);
    return alike.length === 0 ? label : (fromWhereItParts(signs[index]!, alike) ?? names[index]!);
  });
  return apart.map((label, index) => (apart.indexOf(label) === apart.lastIndexOf(label) ? label : names[index]!));
}

/** The folders above the one the project is called after: its map may lie in a folder of the project. */
function foldersAbove({ name, path }: NamedProject): string[] {
  const folders = path.split(/[\\/]/).filter(Boolean);
  const named = folders.lastIndexOf(name);
  return folders.slice(0, named === -1 ? -1 : named);
}

/** The whole name of each project: equal ones take as many folders above them as tell them apart. O(n² · depth). */
export function projectNames(projects: readonly NamedProject[]): string[] {
  return projects.map((project) => {
    const above = foldersAbove(project);
    const namesakes = projects.filter((other) => other !== project && other.name === project.name).map(foldersAbove);
    if (namesakes.length === 0) return project.name;
    const lead = (folders: readonly string[], count: number) => folders.slice(-count).join('/');
    let count = 1;
    while (count < above.length && namesakes.some((other) => lead(other, count) === lead(above, count))) count += 1;
    return [...above.slice(-count), project.name].join('/');
  });
}
