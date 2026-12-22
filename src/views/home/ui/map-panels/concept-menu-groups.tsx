import {
  AlignLeft,
  Copy,
  FileText,
  GitBranch,
  Maximize2,
  MessageCircle,
  Orbit,
  PencilLine,
  Plus,
  Route,
  Trash2,
} from "lucide-react";
import type { useTranslations } from "use-intl";

import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { ConceptEditMode, DetailActionItem } from "@/widgets/ontology-map";

interface ConceptMenuConcept {
  documentAddress: AppAddress | null;
  /** Another document that names a concept without one of its own. */
  mentionDocumentAddress: AppAddress | null;
  meaningEditAddress: AppAddress | null;
}

/** An act the concept or the folder cannot take is null, and its row is not drawn. */
interface ConceptMenuActs {
  openFullDetail: () => void;
  enterRealm: (() => void) | null;
  createLinked: (() => void) | null;
  edit: ((mode: ConceptEditMode) => void) | null;
  askAgent: () => void;
  copyHandoff: (() => void) | null;
  findPath: () => void;
}

/**
 * The map's right-click menu for one concept: every act the concept's panel offers, under the name it
 * has there, and the path search, which only the map starts.
 */
export function conceptMenuGroups(
  concept: ConceptMenuConcept,
  acts: ConceptMenuActs,
  t: ReturnType<typeof useTranslations<"topology">>,
  tEdit: ReturnType<typeof useTranslations<"conceptPanel.edit">>,
): DetailActionItem[][] {
  const size = { size: ICON_SIZE.md, "aria-hidden": true } as const;
  const { edit } = acts;
  const row = (testId: string, label: string, icon: DetailActionItem["icon"], onSelect: (() => void) | null | undefined): DetailActionItem[] =>
    onSelect ? [{ testId: `map-context-menu-${testId}`, label, icon, onSelect }] : [];
  const link = (testId: string, label: string, icon: DetailActionItem["icon"], address: AppAddress | null, title?: string): DetailActionItem[] =>
    address ? [{ testId: `map-context-menu-${testId}`, label, icon, address, title }] : [];
  return [
    [
      ...(concept.documentAddress
        ? link("document", t("nodeDatasheet.actionDocument"), <FileText {...size} />, concept.documentAddress)
        : link(
            "mention-document",
            t("nodeDatasheet.actionMentionDocument"),
            <FileText {...size} />,
            concept.mentionDocumentAddress,
            t("nodeDatasheet.actionMentionDocumentTip"),
          )),
      ...row("full-detail", t("nodeDatasheet.openFullDetail"), <Maximize2 {...size} />, acts.openFullDetail),
      ...row("realm", t("realm.enterAction"), <Orbit {...size} />, acts.enterRealm),
    ],
    [
      ...link("edit", t("nodeDatasheet.actionEditRelations"), <GitBranch {...size} />, concept.meaningEditAddress),
      ...row("create-linked", t("nodeDatasheet.actionCreateLinked"), <Plus {...size} />, acts.createLinked),
      ...row("rename", tEdit("rename"), <PencilLine {...size} />, edit && (() => edit("rename"))),
      ...row("describe", tEdit("describe"), <AlignLeft {...size} />, edit && (() => edit("describe"))),
      ...row("delete", tEdit("delete"), <Trash2 {...size} />, edit && (() => edit("delete"))),
    ],
    [
      ...row("ask-agent", t("nodeDatasheet.actionAskAgent"), <MessageCircle {...size} />, acts.askAgent),
      ...row("handoff", t("nodeDatasheet.actionCopyHandoff"), <Copy {...size} />, acts.copyHandoff),
      ...row("path", t("nodeDatasheet.actionPath"), <Route {...size} />, acts.findPath),
    ],
  ];
}
