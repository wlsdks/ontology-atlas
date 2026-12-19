import type { CDPSession } from "@playwright/test";

/**
 * The event listeners something still holds, counted in a heap snapshot. `Memory.getDOMCounters` counts
 * listener objects in memory instead, so it also reads replaced ones nothing has swept yet: one render
 * of the map gives about 43 elements a new click handler, and their old ones stay in that count a while.
 */
export async function heldListeners(cdp: CDPSession): Promise<number> {
  const chunks: string[] = [];
  const keep = ({ chunk }: { chunk: string }) => chunks.push(chunk);
  cdp.on("HeapProfiler.addHeapSnapshotChunk", keep);
  await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  cdp.off("HeapProfiler.addHeapSnapshotChunk", keep);
  const { snapshot, nodes, strings } = JSON.parse(chunks.join("")) as {
    snapshot: { meta: { node_fields: string[]; node_types: [string[], ...unknown[]] } };
    nodes: number[];
    strings: string[];
  };
  const { node_fields: fields, node_types: types } = snapshot.meta;
  const [type, name] = [fields.indexOf("type"), fields.indexOf("name")];
  const [native, listener] = [types[0].indexOf("native"), strings.indexOf("EventListener")];
  let held = 0;
  for (let at = 0; at < nodes.length; at += fields.length) {
    if (nodes[at + type] === native && nodes[at + name] === listener) held += 1;
  }
  return held;
}

export async function liveInstances(cdp: CDPSession, constructorName: string, where = "true"): Promise<number> {
  await cdp.send("HeapProfiler.collectGarbage");
  const { result: prototype } = await cdp.send("Runtime.evaluate", { expression: `${constructorName}.prototype` });
  const { objects } = await cdp.send("Runtime.queryObjects", { prototypeObjectId: prototype.objectId! });
  const { result: count } = await cdp.send("Runtime.callFunctionOn", {
    objectId: objects.objectId!,
    functionDeclaration: `function () { return this.filter((item) => ${where}).length; }`,
    returnByValue: true,
  });
  await cdp.send("Runtime.releaseObject", { objectId: objects.objectId! });
  await cdp.send("Runtime.releaseObject", { objectId: prototype.objectId! });
  return count.value as number;
}
