# Tasks

Purpose: a to-do list where some tasks must wait for others, kept in separate projects. It shows
what can be done now, in one project or across all of them, and ticking a task off brings
forward the ones that were waiting on it. It is designed for a phone first and keeps everything
in the one browser it is used in.

## Model

- A **project** holds tasks and has a name. Projects are independent: a task waits only on tasks
  in its own project. Two projects that keep needing to wait on each other are really one.
  There is always at least one project. The first visit opens an empty project called "Tasks",
  and deleting the last project leaves a new, empty "Tasks" in its place.
- A **task** has a title (never empty), an optional note, a done state (with when it was ticked)
  and the tasks it comes **after** (its prerequisites). The links form a directed acyclic graph.
  A link that would create a loop cannot be made, so the app never has to report one.
- A task is **ready** when it is not done and every task it comes after is done. Otherwise it is
  **blocked** and names what it is still waiting on. Only direct links count: once a task is
  done, what came before it no longer holds up what comes after it.
- **Done records what happened.** Links decide what the app offers next, not what may be ticked:
  a blocked task can be ticked too, since work does get done out of order. Reopening a task
  changes that task alone. Of the tasks directly after it, those that are done stay done, and
  those that are not wait for it again. Tasks further on are untouched: with A, then B, then C,
  and A and B done, reopening A leaves C ready, because B is still done. A task is usually
  reopened after a mistaken tick or because it needs more work, and neither undoes the work that
  followed it. Reopening that work too would throw away ticks and leave no record of which ones.
- Deleting a task that is not done passes its links on: the tasks that came after it now come
  after whatever it came after. Deleting a done task only removes it, since what came after it
  already had what it waited for.

There is one kind of link. A switch making each task in a project wait for the one above was
considered and left out: beside it, a link made by hand would either repeat what the order
already says or make a loop, and the project could no longer hold tasks that run side by side.
Chains are quick to type instead (see [Adding tasks and links](#adding-tasks-and-links)).

### Order

A project has one order, and it can always be followed from top to bottom: a task is never above one
it comes after. New tasks are placed to keep it that way. When a link makes a task come after one
below it, the task moves down to just below that one. Any tasks that come after it and would then be
above it move down with it, keeping their order, and nothing else moves. Done tasks keep their place
in the order, and the rule holds for them too, so a reopened task is back where it was.

The order is the person's priority among the ready tasks, and only a ready task can be moved. It is
dragged by its handle within Ready. The handle is also a button: with it focused, Arrow Up and Arrow
Down move the task one place, and focus stays on the handle so it can be moved again. Move to top in
the task's editor puts it first. Moves count only the ready tasks listed in the view: Arrow Up puts
the task directly above the listed ready task above it, passing any tasks in between. Of the tasks
it passes, only those that would break the order go with it, keeping their order. The tasks it comes
after, directly or in turn, go up with it to just above it, and the tasks that come after it go down
with it to just below it. A task it comes after that is not done cannot go up with it, since that
task's own place is held by what it waits on. So the move stops just below it and says why: a drag
or an arrow key in the status line ("Paint walls comes after Buy paint"), Move to top in the editor
("Comes after Buy paint"). That happens only when a task was ticked out of order. Moving down never
stops: the tasks that come after the moved one go down with it, even the listed task it was meant to
pass. Blocked and done tasks that a move passes stay where they are unless the order forces them
along. Blocked tasks take their places from their links, and can be moved once they are ready.

The graph logic (the ready set, the loop check, keeping the order through links and moves and
passing links on when a task is deleted) is plain functions over plain data in `model.ts`, with
tests, as in the SVG app.

## Screen

The header holds the project switcher, a `.ui-menu` named after the open project. It lists the
projects by name, with **All projects** above them once there are two or more. It creates projects
(a new one opens at once), renames and deletes the open project, and holds Export and Import. In All
projects it has no Rename or Delete. The theme switch and Help sit at the end, and Help is a
`.ui-dock` as in every app. There is no Settings menu, because the app has no preferences beyond
what it remembers. The project's name is cut short with an ellipsis at every width, and the header
never wraps. "‹ Tools Tasks" reduces to "‹" at 425px and narrower (catalog `compactHeader`),
measured as the width where a 15-letter name ("Home renovation") no longer fits in full beside the
words.

- **Ready**, which a project opens on: the ready tasks, then a **Blocked** section with each
  task's "after …", then a **Done** section, both folded at first. Each section keeps the
  project's order, except Done, which shows the most recently ticked first. An empty project
  says to add a task below, and a project with nothing ready says so above Blocked.
- **All projects**: what can be done now, everywhere. It shows every project's ready tasks under
  the project's name, with projects in name order and each group in its project's order. A
  project with nothing ready is left out, and when nothing is ready anywhere the view says so.
  Ticking works as it does in a project. Tapping a project's name opens that project, and
  tapping a task's title opens its project with the task's editor open. This view only shows
  and ticks: it has no quick-add, no moves and no Blocked or Done sections. If projects are
  deleted until one is left, that project opens.

## Ticking

A row is three controls: the tick box at its start, the title, which opens the editor, and, on a
ready task, the drag handle at its end. Each is a full-size tap target. All three sit on the row's
first line; a title that wraps or an "after …" line adds height below it.

Ticking is the most frequent action. On a phone, a row that moves under the finger gets the
wrong task ticked. So a ticked row stays where it is, struck through and at the same height, and
cannot be dragged.

The view settles three seconds after the last tick or untick, counting only time with no finger
down and no scrolling. It settles at once when the person opens a task, adds one, or changes
project or view; opening a task settles every row but its own, which stays where it was shown
(even ticked, in Ready) until its editor closes. Folding a section does not settle it. When it settles, every task moves to the
section it now belongs in: done tasks into Done (or out of All projects),
tasks that became ready into Ready, and reopened tasks and the tasks waiting on them again into
Blocked. The row at the top of the screen stays where it is while rows above it leave or arrive.
Rows move without animation when the system asks for reduced motion.

Until the view settles, ticking a row again undoes its tick exactly, unless another tab has changed
it since; then the tap is a new tick or untick. A status line at the bottom of the view, just above
the quick-add field where there is one, says what the latest tick unlocked: "Unlocked: Paint walls,
Sand walls and 3 more" (up to three names, then two and a count). For a reopened task, it says which
tasks wait for it again: "Waiting again for Buy paint: Paint walls". In All projects it names the
project too: "Unlocked in Home: …". A tick that unlocks nothing leaves the line empty. A drag or
arrow-key move that stops early says so on the same line. The line is a polite live region, so
screen readers hear it too, and it clears when the view settles.

Missing the line loses nothing. What a tick unlocked is in Ready once the view settles, and a
task in Done can be reopened at any time. So there is no undo button and no time limit to beat.
Deleting a task or a project asks first.

## Adding tasks and links

Making a link never needs a long press, a drag or a drawn graph. A chain is built by typing, and
any other link is a search in the task's editor.

- The **quick-add** field at the bottom of a project stays above the on-screen keyboard (it follows
  `visualViewport`, in `keyboard.ts`). Enter adds the task and keeps the keyboard open. Enter on an
  empty field does nothing. A task added without a tag is ready and goes at the end of the project.
- **Add next step** in a task's editor closes the editor and puts an "after Buy paint" tag in the
  quick-add field. The task added comes after Buy paint and goes directly below it. The tag then
  moves to the new task, so typing several steps in a row builds a chain. Removing the tag (its
  close button, or Backspace in the empty field) goes back to adding ready tasks. The tag is dropped
  when its task is deleted or the project or view changes, and it is not kept across a reload.
  Ticking its task keeps it.
- While the quick-add field has focus, the tasks added in it stay shown where they were placed,
  blocked ones too, each marked with what it comes after, and the newest is scrolled into view.
  They take their sections when the field loses focus. So a chain can be watched as it is typed,
  rather than vanishing into a folded Blocked section.
- **After…** in a task's editor opens a search of the project's tasks. A task that would make a
  loop is listed with "comes after this" and cannot be picked. The search offers "Add 'Paint'"
  unless a task that can be picked has exactly that title, ignoring case and spaces at either
  end. Choosing it adds a new task, directly above, that this task then comes after. That is the
  quick way to add a step that was forgotten. The new task waits on nothing; linking it further
  is another After…. The editor also lists the task's links and removes them.

## Editing a task

Tapping a task's title opens its editor in place, one task at a time. Opening it moves neither the
tick box nor the title: the row's first line stays as it was, with the title now a field in the
same place and font (no box of its own, only a line under it) and a close button where the drag
handle was. Everything else opens below it:

```
[✓]  Charlie                                [×]
     Note
     after (Alpha ×) (Bravo ×)
     [↳] [🔗] [⤒]                          [🗑]
```

- The note, one line that grows with what is typed.
- The task's links, as "after" and a chip for each task it comes after, whose × removes the link.
  It is left out when the task comes after nothing.
- A row of icon buttons, each a 44px target named in its tooltip and to screen readers: Add next
  step, After…, Move to top (only on a ready task listed with others, and unusable when it is
  first already) and, apart at the far end, Delete.

While it is open, the quick-add field is hidden and the field being typed in is kept above the
on-screen keyboard. The row stays where it is while the editor is open, even if an edit moves the
task to another section. Closing the editor settles the view.

It is not a `.ui-dock` side panel: `bindDock` gives one panel to one button and reopens it on
reload, which suits Help but not a different task each time. Editing in the row also keeps the
person in the project on a phone.

## Help

Help explains what ready and blocked mean, how to build a chain and add a forgotten step, what the
editor's icon buttons do, and how to order tasks: by dragging, with the arrow keys on a focused
handle, or with Move to top. It also says that tapping a ticked row again undoes the tick until the
view settles, that a blocked task can still be ticked, and that deleting an unfinished task passes
its links on.

## Storage

Projects and tasks are kept in IndexedDB (database `tools-tasks`, one record per project), the split
SVG uses and Notes plans. A change shows on screen only once it is saved. If a tick, an added task,
a link or a delete cannot be saved, the screen stays as stored and says so.

The tab's draft (sessionStorage, `readDraft`) keeps the open project or All projects, so a reload
shows the same thing. The preferences in localStorage (`tools.tasks.prefs`) keep the project a new
tab opens on (the one last opened) and which of Blocked and Done are unfolded in each project's
Ready view. Each change is made to the project as stored, read and written in one transaction, so a
change saved in another tab is never written over. Each save tells the app's other open tabs
(`BroadcastChannel`), which reload what they show; a tab also reloads it when it is shown again or
restored from the back-forward cache. The app calls `navigator.storage.persist()`.

Browser storage is not a backup, so **Export** writes every project as one JSON file carrying a
format version. **Import** checks the whole file first: its version, links to tasks that are
missing or in another project, loops, and an order that breaks the rule. If any of it is wrong,
it adds nothing and names what is wrong. Imported projects and tasks get new IDs, so importing
the same file twice gives two copies. A project whose name is taken gets the first free number:
"Home (2)", then "Home (3)". An import into a new install replaces the empty "Tasks" project of
the first visit: it does so while that is the only project, is named "Tasks" and has no tasks,
which never loses anything, so no flag is stored for it.

The format has no migration until the app is released: a change to it fails closed and tells
the person to clear the app's storage. That screen still offers to download what is stored, as
it is, so clearing it loses nothing.

## Scope boundaries

One device and one person. Out of scope: sync, accounts, sharing, assignees, due dates,
reminders and notifications, recurring tasks, time estimates and critical-path scheduling,
Gantt charts, and links between projects.

## Later

- A read-only graph view for wide screens, drawn in layers, exportable as SVG or PNG with
  `renderPng`.
- A share link carrying one project in its URL, to move it to another device.
- Subtasks shown nested under a parent, if the flat list proves too long.
- Delete a project's done tasks at once, if Done grows long.
- A Goal view: Focus on a task to show only what still stands in its way, if large projects with
  several goals call for it.
