import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';

const [LEAST, MOST, USUAL] = [4, 14, 11];

/** The last word of a name with the mark before it, so that a cut never falls inside that word. */
function endOf(name: string): number {
  const word = name.length - Math.max(...['-', '/', '_', '.'].map((mark) => name.lastIndexOf(mark)));
  return word >= LEAST && word <= MOST ? word : USUAL;
}

/** A folder's or branch's name whose middle gives way before its last word. */
export const WholeName = ({ name }: { name: string }) => <MiddleCut name={name} keepEnd={endOf(name)} />;
