export type ResourceSize = 's' | 'm' | 'w';

/** Every length in px. */
export interface ResourceForm {
  bar: number;
  /** The card of the ports, with its edges. */
  ports: number;
  /** The plate of a server's bar, with its port numbers. */
  portPlate: number;
  /** The first line of a server's bar. */
  serverBar: number;
  /** Cells of apps in a row. */
  appCells: number;
  name: number;
  sessionRow: number;
  /** A session's row when more than five stand in the list. */
  denseSessionRow: number;
  outsideRow: number;
  /** Kinds of program named in a session's row. */
  kinds: number;
  /** Programs named outside sessions, and agents named in other folders. */
  outsidePrograms: number;
}

export const RESOURCE_FORM: Record<ResourceSize, ResourceForm> = {
  s: { bar: 44, ports: 424, portPlate: 130, serverBar: 48, appCells: 2, name: 168, sessionRow: 34, denseSessionRow: 34, outsideRow: 28, kinds: 1, outsidePrograms: 3 },
  m: { bar: 72, ports: 560, portPlate: 176, serverBar: 52, appCells: 3, name: 258, sessionRow: 40, denseSessionRow: 32, outsideRow: 32, kinds: 3, outsidePrograms: 5 },
  w: { bar: 168, ports: 760, portPlate: 176, serverBar: 52, appCells: 4, name: 340, sessionRow: 60, denseSessionRow: 60, outsideRow: 44, kinds: 3, outsidePrograms: 5 },
};

/** Programs over the ports, at the page's full width: the rows stay low, and names and kinds have the room they have in `m`. */
export const STACKED_PROGRAMS: ResourceForm = { ...RESOURCE_FORM.s, name: RESOURCE_FORM.m.name, kinds: RESOURCE_FORM.m.kinds };

/** The ground of a bar, where nothing is used. */
export const EMPTY_GROUND = 'linear-gradient(var(--color-overlay-2), var(--color-overlay-2)), var(--color-elevated)';

const BYTES_PER_GB = 1024 ** 3;
/** Of memory, which macOS counts in powers of two. */
export const gigabytes = (bytes: number): number => bytes / BYTES_PER_GB;

/** `null` below 0.1 GB, which one decimal cannot tell. */
export const memoryText = (bytes: number | null): string | null => (bytes === null || gigabytes(bytes) < 0.1 ? null : `${gigabytes(bytes).toFixed(1)} GB`);

const BYTES_PER_DISK_GB = 1_000_000_000;
/** Of a disk, which macOS counts in powers of ten, as Rust's rules for clearing do. */
export const diskGigabytes = (bytes: number): number => bytes / BYTES_PER_DISK_GB;
