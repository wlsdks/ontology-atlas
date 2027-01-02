const PICTURES_DELETED_EVENT = 'ontology-atlas:pictures-deleted';

/** Settings holds no part of a conversation, so it tells whoever shows pictures instead of loading it. */
export const tellPicturesDeleted = (): void => void window.dispatchEvent(new Event(PICTURES_DELETED_EVENT));

/** For as long as the page stands, where there is one. */
export const onPicturesDeleted = (forget: () => void): void => globalThis.window?.addEventListener(PICTURES_DELETED_EVENT, forget);
