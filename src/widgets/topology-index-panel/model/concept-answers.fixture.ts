import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import type { NameFilterRequest } from "@/shared/lib/open-vault/open-vault-protocol";
import type { NameFilterReply } from "@/shared/lib/open-vault/tauri-open-vault";

interface AskedFilter {
  request: NameFilterRequest;
  answer: () => void;
  refuse: (code: string) => void;
}

/**
 * The answering side the INDEX tests stand in for Rust: a concept is kept when its title or id holds
 * the query. It answers at once unless `hold` is set, refuses with `failWith`, and records each question.
 */
export const conceptAnswers = {
  /** The open folder, whose change drops what is held. */
  folder: "a",
  nodes: [] as readonly KnowledgeGraphNode[],
  hold: false,
  failWith: null as string | null,
  asked: [] as AskedFilter[],
  reset(nodes: readonly KnowledgeGraphNode[]) {
    this.folder = "a";
    this.nodes = nodes;
    this.hold = false;
    this.failWith = null;
    this.asked = [];
  },
};

function keptBits(query: string): Uint8Array {
  const folded = query.toLowerCase();
  const bits = new Uint8Array(Math.ceil(conceptAnswers.nodes.length / 8));
  conceptAnswers.nodes.forEach((node, position) => {
    if (`${node.title} ${node.id}`.toLowerCase().includes(folded)) bits[position >> 3]! |= 1 << (position & 7);
  });
  return bits;
}

export function filterConceptNamesFake(request: NameFilterRequest): Promise<NameFilterReply> {
  return new Promise((resolve, reject) => {
    const count = conceptAnswers.nodes.length;
    const answer = () => resolve({ stamp: request.stamp, count, bits: keptBits(request.query) });
    const refuse = (code: string) => reject(codedFailure(code));
    conceptAnswers.asked.push({ request, answer, refuse });
    if (conceptAnswers.failWith) refuse(conceptAnswers.failWith);
    else if (!conceptAnswers.hold) answer();
  });
}

// The real state changes only with the insight, so the fake keeps one object per node list.
const revisionStates = new WeakMap<object, unknown>();
export function revisionStateFake() {
  const known = revisionStates.get(conceptAnswers.nodes);
  if (known) return known;
  const state = {
    status: "acknowledged",
    revision: { identity: { openId: 1, revision: 1 }, nodes: conceptAnswers.nodes, documents: [], projects: [], renew: async () => false },
  };
  revisionStates.set(conceptAnswers.nodes, state);
  return state;
}
