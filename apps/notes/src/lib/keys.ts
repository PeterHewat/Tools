/** The parts of a keyboard event the shortcut check reads. */
export interface KeyLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Mod-Alt-N. Off Mac it checks `key` only: on Windows AltGr arrives as Ctrl+Alt, and a layout
 * that types `ń` there must not start a new note. On Mac, Option is a compose key, so `key` may
 * not be `n` with Cmd+Option; the physical key (`code`) counts too.
 */
export function isNewNoteKey(e: KeyLike, mac: boolean): boolean {
  const isN = e.key === "n" || e.key === "N";
  if (mac) return e.metaKey && e.altKey && (isN || e.code === "KeyN");
  return e.ctrlKey && e.altKey && isN;
}
