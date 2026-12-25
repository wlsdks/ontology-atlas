const UNSEEN = /[\p{Cc}\p{Cf}\p{Co}\p{Default_Ignorable_Code_Point}]/gu;
const LONGEST = 600;

/** What Atlas says of a fix, as an agent may read it: it names files and a command that the repository or an agent wrote. */
export const plainLine = (text: string) => {
  const line = [...text.split(/\s+/u).join(' ').replace(UNSEEN, '').replaceAll('`', "'").trim()];
  return line.length > LONGEST ? `${line.slice(0, LONGEST).join('')}…` : line.join('');
};
