/** What the organization map draws, shaped as the `organization_map` command answers it. */

export type OrganizationMapDocumentType = 'unit' | 'role' | 'system' | 'work' | 'decision' | 'commitment' | 'goal';

export type OrganizationMapBasis = 'seen' | 'written' | 'said';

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
