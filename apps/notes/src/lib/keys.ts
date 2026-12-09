/** The parts of a keyboard event the shortcut check reads. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Mod-Alt-N. Checks `key`, not the key code: on Windows AltGr arrives as Ctrl+Alt, and a layout
 * that types `ń` there must not start a new note.
 */
export function isNewNoteKey(e: KeyLike, mac: boolean): boolean {
  return (mac ? e.metaKey : e.ctrlKey) && e.altKey && (e.key === "n" || e.key === "N");
}
