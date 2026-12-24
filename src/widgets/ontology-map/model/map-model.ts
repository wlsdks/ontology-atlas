/**
 * The model every view of the map is drawn from, as Rust makes it of the folder: this file asks for
 * it, gives its concepts the names the screen draws, and keeps the last one while the next is on
 * its way.
 */
import { useEffect, useReducer, useState } from "react";
import { sharesItem } from "@/shared/lib/identity/keep-if-equal";
import { askMapModel, type MapModelAnswer } from "@/shared/lib/open-vault/view-layout/map-model-client";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import type { DialCapability, DialDomain, DialModel, DialProject } from "../dial/dial-shapes";

export type MapNodes = readonly MapConcept[];
export type MapEdges = readonly MapRelation[];

/** Where a model comes from: Rust in the app, the program beside the tests. `only` names the concepts it is made of. */
export type MapModelSource = (nodes: MapNodes, edges: MapEdges, only?: readonly string[] | null) => Promise<DialModel> | DialModel;

/** Rust's answer in the shape the map draws. O(concepts + relations). */
export function dialModelOf({ reply, about }: MapModelAnswer, only: readonly string[] | null = null): DialModel {
  const labels = new Map(about.graph.nodes.map((node) => [node.id, node.label] as const));
  const label = (id: string) => labels.get(id) ?? id;
  const domains = reply.domains.map((d): DialDomain => ({ id: d.id, label: label(d.id), capabilityIds: d.capabilities, directElementIds: d.elements, capabilityCount: d.capabilityCount, elementCount: d.elementCount }));
  // Names are admitted and discs painted in these maps' order: the capabilities in the folder's, the elements by id.
  const inFolderOrder = [...reply.capabilities].sort((a, b) => about.places.get(a.id)! - about.places.get(b.id)!);
  const capabilityById = new Map(inFolderOrder.map((c): [string, DialCapability] => [
    c.id,
    { id: c.id, label: label(c.id), domainId: c.domain, elementIds: c.elements, needsAcross: c.needsAcross, usedAcross: c.usedAcross },
  ]));
  const elements: { id: string; capabilityId: string | null; domainId: string }[] = [];
  for (const d of domains) for (const id of d.directElementIds) elements.push({ id, capabilityId: null, domainId: d.id });
  for (const c of inFolderOrder) for (const id of c.elements) elements.push({ id, capabilityId: c.id, domainId: c.domain });
  elements.sort((a, b) => (a.id < b.id ? -1 : 1));
  const domainOf = new Map<string, string | null>();
  const capabilityOf = new Map<string, string>();
  for (const d of domains) domainOf.set(d.id, d.id);
  for (const c of inFolderOrder) domainOf.set(c.id, c.domain);
  for (const { id, capabilityId, domainId } of elements) {
    domainOf.set(id, domainId);
    if (capabilityId !== null) capabilityOf.set(id, capabilityId);
  }
  for (const id of reply.loose) domainOf.set(id, null);
  const flows = reply.flows.map(({ a, b, ab, ba }) => ({ key: `${a}\0${b}`, a, b, ab, ba, total: ab + ba, relatesOnly: ab + ba === 0 }));
  const alone = reply.project === null ? [] : [{ project: reply.project, domains: reply.domains.map((d) => d.id), listed: [] }];
  const projects = (reply.grounds.length > 0 ? reply.grounds : alone).map((ground): DialProject => ({ id: ground.project, label: label(ground.project), domainIds: ground.domains, listedIds: ground.listed }));
  return {
    about,
    only,
    order: reply.order,
    ownLinks: new Map(reply.domains.map((d) => [d.id, d.ownLinks] as const)),
    projectId: reply.project,
    projectLabel: reply.project === null ? "" : label(reply.project),
    projects,
    projectOf: new Map(reply.grounds.flatMap((ground) => ground.domains.map((id) => [id, ground.project] as const))),
    firstLeads: reply.firstLeads,
    domains,
    domainById: new Map(domains.map((d) => [d.id, d] as const)),
    capabilityById,
    domainOf,
    capabilityOf,
    flows,
    capabilityDependencies: reply.dependencies.map(({ from, to }) => ({
      from,
      to,
      fromDomain: capabilityById.get(from)!.domainId,
      toDomain: capabilityById.get(to)!.domainId,
    })),
    capabilityRelates: reply.related,
    conceptRelations: reply.relations,
    orphanIds: reply.loose,
    dependents: new Map(reply.domains.map((d) => [d.id, d.dependents] as const)),
  };
}

interface Asked {
  edges: MapEdges;
  answer: Promise<DialModel>;
  model: DialModel | null;
}

const askedByNodes = new WeakMap<MapNodes, Asked>();

function askedFor(nodes: MapNodes, edges: MapEdges): Asked {
  const hit = askedByNodes.get(nodes);
  if (hit?.edges === edges) return hit;
  const asked: Asked = { edges, model: null, answer: askMapModel({ nodes, edges }).then((answer) => (asked.model = dialModelOf(answer))) };
  askedByNodes.set(nodes, asked);
  asked.answer.catch(() => {
    if (askedByNodes.get(nodes) === asked) askedByNodes.delete(nodes);
  });
  return asked;
}

/**
 * The model of what the map draws, asked of Rust once for each pair of lists; a part of it is asked
 * each time. Rejects as `askMapModel` does, and a failed one is asked again next time.
 */
export const askRustForMapModel: MapModelSource = (nodes, edges, only = null) =>
  only ? askMapModel({ nodes, edges }, only).then((answer) => dialModelOf(answer, only)) : askedFor(nodes, edges).answer;

/** The model of these lists when Rust has answered it. */
function answerOf(nodes: MapNodes, edges: MapEdges): DialModel | null {
  const hit = askedByNodes.get(nodes);
  return hit?.edges === edges ? hit.model : null;
}

/**
 * The model of what the map draws, `null` until the first answer. While the next one is on its way,
 * or when Rust gives none, the last of the same folder stays, so a save blanks nothing.
 */
export function useMapModel(nodes: MapNodes, edges: MapEdges): DialModel | null {
  const answered = nodes.length === 0 ? null : answerOf(nodes, edges);
  const [last, setLast] = useState<DialModel | null>(null);
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  if (answered !== null && answered !== last) setLast(answered);
  useEffect(() => {
    if (nodes.length === 0) return;
    const asked = askedFor(nodes, edges);
    if (asked.model !== null) return;
    let cancelled = false;
    asked.answer.then(() => {
      if (!cancelled) redraw();
    }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [nodes, edges]);
  return answered ?? (last && sharesItem(last.about.graph.nodes, nodes) ? last : null);
}
