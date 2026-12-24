export type ResourceSize = 's' | 'm' | 'w';

/** Every length in px. */
export interface ResourceForm {
  bar: number;
  ports: number;
  /** A port's row at its tallest. */
  portRow: number;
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
  s: { bar: 44, ports: 400, portRow: 64, name: 196, sessionRow: 34, denseSessionRow: 34, outsideRow: 28, kinds: 1, outsidePrograms: 3 },
  m: { bar: 72, ports: 536, portRow: 64, name: 258, sessionRow: 40, denseSessionRow: 32, outsideRow: 32, kinds: 3, outsidePrograms: 5 },
  w: { bar: 168, ports: 736, portRow: 72, name: 340, sessionRow: 60, denseSessionRow: 60, outsideRow: 44, kinds: 3, outsidePrograms: 5 },
};

const BYTES_PER_GB = 1024 ** 3;
export const gigabytes = (bytes: number): number => bytes / BYTES_PER_GB;

/** `null` below 0.1 GB, which one decimal cannot tell. */
export const memoryText = (bytes: number | null): string | null => (bytes === null || gigabytes(bytes) < 0.1 ? null : `${gigabytes(bytes).toFixed(1)} GB`);
