/** What the organization map draws, shaped as the `organization_map` command answers it. */

export type OrganizationMapDocumentType = 'unit' | 'role' | 'system' | 'work' | 'decision' | 'commitment' | 'goal';

export type OrganizationMapBasis = 'seen' | 'written' | 'said';

/** Where the layout kept room for a title: beside the mark, facing away from its hub, or under it (a hub's title and caption). */
export type OrganizationMapTitleSide = 'right' | 'left' | 'below';

/**
 * What a unit's hub captions. Its subtree is every document whose home is the unit or a unit below
 * it, other than the unit itself; a child unit counts as a unit.
 */
export interface OrganizationMapUnit {
  /** The unit its first standing `part_of` names, when that is a unit of the folder. */
  parent: string | null;
  subtree: Record<OrganizationMapDocumentType, number>;
  /** Documents of the subtree with a line leaving them whose accounts differ. */
  differs: number;
  /** Documents of the subtree with an expected relation nobody answered. */
  notKnown: number;
  pastDue: number;
}

export interface OrganizationMapDocument {
  slug: string;
  type: OrganizationMapDocumentType;
  title: string;
  /** World position the layout gave it; a document already shown keeps the one it was shown at. */
  x: number;
  y: number;
  home: string | null;
  /** Relations the folder expects of it with no answer yet: one stub, however many. */
  notKnown: string[];
  pastDue: boolean;
  /** How many lines meet it. */
  degree: number;
  /**
   * Where the layout kept room for its title (`title_bounds` in the map-layout crate). The command
   * always sends it; optional so a document made by hand in a test need not.
   */
  titleSide?: OrganizationMapTitleSide;
  /**
   * The top-level unit whose family it stands in (a top unit's own slug), or none without a home:
   * the family is lit as one place, and a line between two families is drawn faint.
   */
  family?: string | null;
  /**
   * The group the layout stood it in: its family, or the loose group of documents with no unit
   * round the one they stand with; none when it stands alone. In a folder with more than
   * `BETWEEN_GROUP_LINES_AT_REST_MAX` lines between groups those lines rest undrawn.
   */
  group?: string | null;
  /** A unit's parent and what its hub captions; absent on every other document. */
  unit?: OrganizationMapUnit;
}

export interface OrganizationMapLink {
  from: string;
  says: string;
  to: string;
  /** In the order seen, written, said; the first present sets the stroke. */
  bases: OrganizationMapBasis[];
  differs: boolean;
}

export interface MapPoint {
  x: number;
  y: number;
}

export interface MapPosition extends MapPoint {
  slug: string;
}
