import { useTranslations } from "use-intl";
import { shortPath, type TileFact } from "../../model/tile-facts";
import { useAgeWords } from "../now/now-parts";

export interface TileFactWords {
  text: string;
  mono: boolean;
}

/** A tile's fact as the line it draws: a path in mono; a drift's ink is the tile's folded corner alone. */
export function useTileFactWords(): (fact: TileFact) => TileFactWords {
  const t = useTranslations("projectPages.detail");
  const ageOf = useAgeWords();
  return (fact) => {
    switch (fact.kind) {
      case "drift":
        return {
          text: t("tileDrift", {
            doc: fact.documentAgo === null ? t("driftUnknown") : ageOf(fact.documentAgo),
            code: fact.gone ? t("driftGone") : fact.codeAgo === null ? t("driftUnknown") : ageOf(fact.codeAgo),
          }),
          mono: false,
        };
      case "no-definition":
        return { text: t("toCheckMarkNoDefinition"), mono: false };
      case "path":
        return { text: shortPath(fact.path), mono: true };
      case "changed":
        return { text: t("tileChanged", { ago: ageOf(fact.agoDays) }), mono: false };
      case "elements":
        return { text: t("capabilityElementCount", { count: fact.count }), mono: false };
      case "no-path":
        return { text: t("tileNoPath"), mono: false };
    }
  };
}
