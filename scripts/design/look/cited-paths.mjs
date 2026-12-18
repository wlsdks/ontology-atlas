/**
 * Every file or folder the notes cite, as written: a note's `path:`, and an `elements:` entry that is
 * a file's path. A fake that makes up Git's answers dates these; one it left out would read as gone.
 * @param {string[]} texts
 */
export function citedPaths(texts) {
  const found = texts.flatMap((text) => {
    const head = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n?/g, "\n"))?.[1] ?? "";
    const own = /^path:[ \t]*["']?([^"'\n]+?)["']?[ \t]*$/m.exec(head)?.[1];
    const elements = /^elements:[ \t]*\[([^\]]*)\]/m.exec(head)?.[1].split(",").map((entry) => entry.trim()) ?? [];
    return [own, ...elements.filter((entry) => /\/[^/]+\.\w+$/.test(entry))];
  });
  return [...new Set(found.filter(Boolean))];
}
