/** Counts the documents whose frontmatter is read, so a test can say how many one edit judged. */
export function watchDocumentReads() {
  let read = new Set<object>();
  return {
    watched<Doc extends object>(doc: Doc): Doc {
      return new Proxy(doc, {
        get(target, key, receiver) {
          if (key === 'frontmatter') read.add(target);
          return Reflect.get(target, key, receiver);
        },
      });
    },
    /** How many documents were read since the last call. */
    documentsRead(): number {
      const count = read.size;
      read = new Set();
      return count;
    },
  };
}
