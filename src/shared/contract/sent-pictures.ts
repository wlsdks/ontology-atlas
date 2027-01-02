// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** A picture that a message names, while Atlas keeps it, and no other file. */
    talk_picture: { kind: 'fetch'; input: TalkPictureInput; output: TalkPictureOutput; code: never };
    /** How many pictures of messages Atlas keeps on this computer, and their size. */
    talk_pictures_held: { kind: 'fetch'; input: TalkPicturesHeldInput; output: TalkPicturesHeldOutput; code: 'talk-pictures-held-unread' };
  }
  interface Acts {
    /** Keeps a pasted picture in a private folder of the app, for an agent to read and the conversation to show again. */
    talk_picture_keep: { kind: 'act'; input: TalkPictureKeepInput; shown: null; did: TalkPictureKept; code: 'talk-picture-keep-no-picture' | 'talk-picture-keep-not-kept' };
    /** Deletes every picture of a message that Atlas keeps. */
    talk_pictures_delete: { kind: 'act'; input: TalkPicturesDeleteInput; shown: null; did: null; code: 'talk-pictures-delete-not-all' };
  }
}

/**
 * A size in bytes; its field ends in `Bytes`.
 */
export type ByteSize = number;

/**
 * How many.
 */
export type Count = number;

export type TalkPictureInput = {
/**
 * As a message names it.
 */
file: string, };

export type TalkPictureKeepInput = {
/**
 * Its bytes in Base64.
 */
picture: string, };

export type TalkPictureKept = { file: string,
/**
 * No other one has it while Atlas runs.
 */
number: number, };

export type TalkPictureOutput = { "kind": "shown", mediaType: string,
/**
 * Its bytes in Base64.
 */
picture: string, } | { "kind": "gone" };

export type TalkPicturesDeleteInput = Record<symbol, never>;

export type TalkPicturesHeldInput = Record<symbol, never>;

export type TalkPicturesHeldOutput = { pictures: Count, sizeBytes: ByteSize, };
