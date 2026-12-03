/** One task in a project. */
export interface Task {
  id: string;
  /** Never empty; kept trimmed. */
  title: string;
  /** Free text, empty when there is none. */
  note: string;
  /** When it was ticked (ms since the epoch), or null while it is not done. */
  doneAt: number | null;
  /** IDs of the tasks in the same project it comes directly after, without duplicates. */
  after: string[];
  /**
   * Short names grouping the task (a place, a trade). The spelling is the one first used in the
   * project; the same name in another case is the same tag. Empty when it has none.
   */
  tags: string[];
}

/**
 * A project and its tasks. The array order is the project's order, top to bottom, done tasks
 * included and keeping their place: a task is never above one it comes after.
 */
export interface Project {
  id: string;
  name: string;
  tasks: Task[];
}
