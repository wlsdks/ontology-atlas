import { deriveOntologyFromVault, resolveStaticVaultSource } from "@/entities/docs-vault";
import type { TreeInputEdge, TreeInputNode } from "../containment-tree";

export interface BoardGraph {
  nodes: TreeInputNode[];
  edges: TreeInputEdge[];
}

/** The repository's own folder. */
export function dogfoodGraph(): BoardGraph {
  const derivation = deriveOntologyFromVault(resolveStaticVaultSource("dogfood").manifest);
  const kinds = new Set(["project", "domain", "capability", "element"]);
  const nodes = derivation.nodes
    .filter((n) => kinds.has(n.kind))
    .map((n) => ({
      id: n.id,
      label: n.displayLocales?.ko ?? n.display ?? n.title,
      kind: n.kind as TreeInputNode["kind"],
    }));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = derivation.edges
    .filter((e) => ids.has(e.from) && ids.has(e.to))
    .map((e) => ({
      source: e.from,
      target: e.to,
      kind: (e.type === "contains" ? "contains" : "depends") as TreeInputEdge["kind"],
      relationType: e.type,
    }));
  return { nodes, edges };
}

export function syntheticGraph(capabilityCount: number, domainCount: number): BoardGraph {
  const nodes: TreeInputNode[] = [{ id: "project:p", label: "합성 프로젝트", kind: "project" }];
  const edges: TreeInputEdge[] = [];
  const words = ["결제", "재고 동기화", "알림 발송", "권한", "보고서 생성기", "검색 색인", "배송 라벨"];
  for (let d = 0; d < domainCount; d++) {
    nodes.push({ id: `domain:d${String(d).padStart(2, "0")}`, label: `도메인 ${d}`, kind: "domain" });
    edges.push({ source: "project:p", target: `domain:d${String(d).padStart(2, "0")}`, kind: "contains", relationType: "contains" });
  }
  for (let c = 0; c < capabilityCount; c++) {
    const d = c % (domainCount + 2) >= domainCount ? 0 : c % domainCount;
    const id = `capability:c${String(c).padStart(4, "0")}`;
    nodes.push({ id, label: `${words[c % words.length]} ${c}`, kind: "capability" });
    edges.push({ source: `domain:d${String(d).padStart(2, "0")}`, target: id, kind: "contains", relationType: "contains" });
    for (let e = 0; e < (c * 7) % 9; e++) {
      const elementId = `element:e${c}-${e}`;
      nodes.push({ id: elementId, label: `요소 ${c}-${e}`, kind: "element" });
      edges.push({ source: id, target: elementId, kind: "contains", relationType: "contains" });
    }
    if (c > 3) {
      const t = `capability:c${String((c * 13) % c).padStart(4, "0")}`;
      edges.push({ source: id, target: t, kind: "depends", relationType: "depends_on" });
    }
  }
  return { nodes, edges };
}
