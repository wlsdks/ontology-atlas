import { expect, it } from 'vitest';
import { startWorkClock } from '../../../../../tests/helpers/work-clock';
import {
  FOLDER_PICTURE_MAX_DOCUMENTS,
  FOLDER_PICTURE_READ_BATCH,
  readFolderPicture,
  type FolderPictureIo,
} from './read-folder-picture';

/*
 * The cost of one listed folder's idle read, counted: the bridge calls and documents the read
 * multiplies. The CPU time of the parse and the picture is printed for the record, not asserted;
 * the bridge's own time is the app's and is not in this process.
 */

const BODY = `${'A paragraph of prose about the concept, long enough to be a real note. '.repeat(48)}\n`;

function document(index: number): [string, string] {
  if (index === 0) return ['project.md', `---\nkind: project\ntitle: Shop\n---\n\n${BODY}`];
  if (index <= 20) return [`domains/d${index}.md`, `---\nkind: domain\ntitle: Domain ${index}\ndomain: project\n---\n\n${BODY}`];
  if (index <= 320) return [`capabilities/c${index}.md`, `---\nkind: capability\ndomain: d${(index % 20) + 1}\nrelates: [c${index + 1}]\n---\n\n# Capability ${index}\n\n${BODY}`];
  return [`elements/e${index}.md`, `---\nkind: element\ndomain: c${(index % 300) + 21}\n---\n\n# Element ${index}\n\n${BODY}`];
}

function folderOf(count: number) {
  const files = Object.fromEntries(Array.from({ length: count }, (_, index) => document(index)));
  const calls = { walk: 0, readTexts: 0 };
  const io: FolderPictureIo = {
    walk: async () => {
      calls.walk += 1;
      return { truncated: false, entries: Object.entries(files).map(([relativePath, text]) => ({ relativePath, lastModified: 1, size: text.length })) };
    },
    readTexts: async (_root, paths) => {
      calls.readTexts += 1;
      return paths.map((relativePath) => ({ relativePath, text: files[relativePath], lastModified: 1, error: null }));
    },
    pause: async () => {},
  };
  return { io, calls };
}

it.each([100, 1480, FOLDER_PICTURE_MAX_DOCUMENTS])('reads a folder of %i documents in one walk and one call per batch', async (count) => {
  const { io, calls } = folderOf(count);
  await readFolderPicture('/vault', { stopped: () => false, io });
  const times: number[] = [];
  for (let run = 0; run < 5; run += 1) {
    const measured = folderOf(count);
    const spent = startWorkClock();
    const read = await readFolderPicture('/vault', { stopped: () => false, io: measured.io });
    times.push(spent());
    expect(read.outcome).toBe('read');
    expect(read.work.documents).toBe(count);
  }
  const median = times.sort((a, b) => a - b)[2];
  console.info(`idle folder read, ${count} documents (${Math.round(BODY.length / 1024)} KB each): ${calls.walk + calls.readTexts} bridge calls, ${median.toFixed(1)} ms CPU`);
  expect(calls.walk).toBe(1);
  expect(calls.readTexts).toBe(Math.ceil(count / FOLDER_PICTURE_READ_BATCH));
});
