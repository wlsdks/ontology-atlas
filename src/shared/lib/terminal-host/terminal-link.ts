export interface TerminalLink {
  write(text: string): Promise<void>;
  /** Whether a line typed now goes to the shell as a command; `null` where the system does not say. */
  awaitsLine(): Promise<boolean | null>;
  resize(cols: number, rows: number): void;
  drawn(bytes: number): void;
  /** Output until `stop`; an empty array is the end of the program. `onSize`, before any of it, is the size it was drawn for. */
  listen(onSize: (cols: number, rows: number) => void, onBytes: (bytes: Uint8Array) => void, onProblem: (problem: unknown) => void): () => void;
}
