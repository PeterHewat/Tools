/** One note as the store keeps it. Times are milliseconds since 1970; text has `\n` line ends. */
export interface NoteRecord {
  id: string;
  title: string;
  text: string;
  created: number;
  updated: number;
  rev: number;
  /** Listed above the other notes, whatever the sort. */
  pinned: boolean;
}

/** The note pane's view on a wide screen. */
export type View = "edit" | "split" | "preview";

/** The note pane's view on a phone, where there is no room for both. */
export type PhoneView = "edit" | "preview";
