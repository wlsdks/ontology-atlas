export interface TerminalLink {
  write(text: string): Promise<void>;
  resize(cols: number, rows: number): void;
  drawn(bytes: number): void;
  /** Output until `stop`; an empty array is the end of the program. `onSize`, before any of it, is the size it was drawn for. */
  listen(onSize: (cols: number, rows: number) => void, onBytes: (bytes: Uint8Array) => void, onProblem: (problem: unknown) => void): () => void;
}
