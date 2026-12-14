# Tasks

Purpose: a to-do list where some tasks must wait for others, kept in separate projects. It shows
what can be done now, in one project or across all of them, and ticking a task off brings
forward the ones that were waiting on it. It is designed for a phone first and keeps everything
in the one browser it is used in.

## Model

- A **project** holds tasks and has a name. Projects are independent: a task waits only on tasks
  in its own project. Two projects that keep needing to wait on each other are really one.
  There is always at least one project. The first visit opens an empty project called "My tasks",
  and deleting the last project leaves a new, empty "My tasks" in its place.
- A **task** has a title (never empty), an optional note, a done state (with when it was ticked),
  the tasks it comes **after** (its prerequisites) and any number of **tags**. The links form a
  directed acyclic graph.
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
dragged by its handle within Ready, open or closed: an open task folds to its title while it is
dragged, so it passes the others a row at a time, and opens out again where it lands. The handle is
also a button: with it focused, Arrow Up and Arrow Down move the task one place, and focus stays on the handle so it can be moved again. Move to top in
the task's editor puts it first. Moves count only the ready tasks listed in the view: Arrow Up puts
the task directly above the listed ready task above it, passing any tasks in between. Of the tasks
it passes, only those that would break the order go with it, keeping their order. The tasks it comes
after, directly or in turn, go up with it to just above it, and the tasks that come after it go down
with it to just below it. A task it comes after that is not done cannot go up with it, since that
task's own place is held by what it waits on. So the move stops just below it and says why: a drag
or an arrow key in the status line ("Paint walls needs Buy paint"), Move to top in the editor
("Needs Buy paint"). That happens only when a task was ticked out of order. Moving down never
stops: the tasks that come after the moved one go down with it, even the listed task it was meant to
pass. Blocked and done tasks that a move passes stay where they are unless the order forces them
along. Blocked tasks take their places from their links, and can be moved once they are ready.

The graph logic (the ready set, the loop check, keeping the order through links and moves and
passing links on when a task is deleted) is plain functions over plain data in `model.ts`, with
tests, as in the SVG app.

## Screen

The header stays at the top of the window however far the list scrolls, so the projects, Tags and
Help are always one tap away. It holds the project switcher, a `.ui-menu` named after the open project. It lists the
projects by name, with **All projects** above them once there are two or more. It creates projects
(a new one opens at once), renames and deletes the open project, and holds Export and Import. In All
projects it has no Rename or Delete. The theme switch and Help sit at the end, and Help is a
`.ui-dock` as in every app. There is no Settings menu, because the app has no preferences beyond
what it remembers. The project's name is cut short with an ellipsis at every width, and the header
never wraps. "‹ Tools Tasks" reduces to "‹" at 425px and narrower (catalog `compactHeader`),
measured as the width where a 15-letter name ("Home renovation") no longer fits in full beside the
words.

- **To do**, which a project opens on: the tasks that can be done now, each with the tasks
  that need it ("unlocks …"), then a **Blocked** section
  with what each task needs ("needs …"), then a **Done** section. Each is a section that folds. To do starts
  open and the other two start folded. Each section keeps the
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

A row is four controls: the drag handle at its start, the tick box, the title, which opens the
editor, and a chevron at its end, which opens and closes it. The handle
shows on a ready task in To do; on any other row its column is kept empty, so every tick box and title line up. The chevron is the same button open or
closed: it turns over and never moves, so a second press on the same spot undoes the first. Nothing
on a row deletes; that is only in the editor. Each control is a full-size tap target;
the handle's column is narrower, 32px, and the row's full height. All four sit on the row's one
line, with the title centred on the tick box. Its note follows on that line when there is room
left, and is left out when the title takes the line. Its tags close that line as small pills, taking
at most half of it. What a blocked task waits on, "needs …", takes a second line under the title,
and the two lines are centred on the tick box together, so a row with it is no taller than a row
without. A To do row, in a project or in All projects, uses that line for the
tasks not done that need it, "unlocks …", the same ones its editor's Unlocks field holds. In a chain
that is the next step, never the whole chain. A task that needs two others is named by both, and its
own row says "needs …" both; only the status line, once a task is ticked, says what became ready. Either line is cut short with an ellipsis when it does not fit. Opening a task leaves its title where it was.

Ticking is the most frequent action. On a phone, a row that moves under the finger gets the
wrong task ticked. A redraw that arrives while a row's button is held down (the open task saved as
focus leaves it, a change from another tab) waits until just after the release, so a tap on a
tick box, a title or a chevron is never lost with the button it pressed. So a ticked row stays where it is, struck through and at the same height, and
cannot be dragged. What each row's second line names, "needs …" or "unlocks …", is also kept as it
was at the last settle, with a task done since struck through, so a tick never adds or takes away
a line and moves a title: a ticked row still says what it unlocks. A task being edited keeps the line it
was opened with until its editor closes. A second tap in the same place within half a second does
nothing when another row has come under it, so a double tap never ticks two tasks.

The view settles three seconds after the last tick or untick, counting only time with no finger
down and no scrolling. It settles at once when the person adds a task, closes one, or changes
project or view. Opening a task does not settle it, since rows leaving above would move the one
opened: they go when its editor closes. A task opened from All projects stays where it was shown
(even ticked, in To do), while the project's other rows settle. Folding a section does not settle it. When it settles, every task moves to the
section it now belongs in: done tasks into Done (or out of All projects),
tasks that became ready into To do, and reopened tasks and the tasks waiting on them again into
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
any other link is picked in the task's editor, in its Needs or Unlocks field.

- The **quick-add** field at the bottom of a project stays above the on-screen keyboard (it follows
  `visualViewport`, in `keyboard.ts`). Like every text field in Tasks it is a textarea one line
  tall (`one-line.ts`): over an `<input>`, a phone's keyboard adds a bar of saved passwords, cards
  and addresses that no attribute removes. Enter adds the task and keeps the keyboard open. The new row is scrolled into view and lit
  for a moment, fading, so it is plain which row to tap to give it a note, tags or links. Enter on an
  empty field does nothing. A task added without a tag is ready and goes at the end of the project.
- **Add a chain of steps** in a task's editor closes the editor and puts a "chain after Buy paint"
  tag on a line of its own above the quick-add field, whose hint becomes "Next in the chain", so a long title leaves the field its full width. The task
  added comes after Buy paint, so it goes straight to Blocked, directly below Buy paint if that is
  blocked too. Blocked unfolds if it was folded, and the new task is scrolled into view. The tag then
  moves to the new task, so typing several steps in a row builds a chain. Removing the tag (its
  close button, or Backspace in the empty field) goes back to adding ready tasks. The tag is dropped
  when its task is deleted or the project or view changes, and it is not kept across a reload.
  Ticking its task keeps it.
- **Needs** and **Unlocks** in a task's editor work as its tags do: fields holding a
  chip for each task this one needs (comes after), and for each task that needs it, with × to
  remove the link (or Backspace in the empty field, for the last). Focus then goes to the next chip's ×. Focusing one lists the
  project's other tasks, and typing narrows the list, marking the part that matches. A task that
  would make a loop is listed with "needs this" (under Needs) or "this needs it" (under Unlocks)
  and cannot be picked; one already linked on that side is not listed. The list offers "Add
  'Paint'" unless a task that can be picked has exactly that title, ignoring case and spaces at
  either end. Under Needs, that adds a new task directly above, which this task then needs: the
  quick way to add a step that was forgotten. Under Unlocks, it adds a new task below the last task that already
  needs this one (directly below this one when none does), so steps added one after another keep
  the order they were typed in; the new task needs this one. The new task is linked to nothing else. Unlocks adds one step at a time,
  each needing this task, so several are branches, not a chain; a chain is typed with Add a chain of steps.
  Leaving the field, or closing the task, keeps what was typed without Enter: the whole title of a
  task links it, and one no task's title holds is added as a new step. Part of some task's title
  may be a search given up, so it is left in the field and adds nothing.

## Tags

A tag is a short name, such as a place or a trade, and a task can have several. It groups tasks.
It does not make one wait on another: that is still a link, and links stay inside the project.

The editor adds and removes them. The chips sit on a line the same height as the title, with a
line under it, so adding one does not move the rows below; Backspace in the empty field
removes the last chip. Focusing the field lists the tags already used in the project, the first
spelling of each, and typing narrows that list, marking the part that matches. Enter adds the
highlighted one. Leaving the field keeps what was typed. A name the project has not used is added
as typed. The same name in another case, or differing only by accents, is the same tag.
The closed row shows them at the end of the title's line, cut short when they do not fit.

**Tags** in the header, shown once the open view has a tag, filters what is on screen. It names
every chosen tag, cut short when the header runs out of room. Each chosen tag stays selected. A task is
shown only when it has every one of them, in To do, Blocked
and Done alike: a finished task stays in Done, hidden only when it lacks a chosen tag. Nothing
chosen shows the whole view. All projects uses the same filter, over every project's tags. A task
added while a filter is on is given those tags, so it appears in the list. The task being edited
stays put even if its tags no longer match. The choice is kept for the tab, with the open view.

In a project the same menu renames and deletes a tag. Rename changes it on every task, and a new
name that matches another tag merges the two. Delete takes it off every task. All projects does
not: the same spelling in two projects is two tags.

## Editing a task

Tapping a task's title opens its editor in place, one task at a time. The title becomes a field with a
line under it, and the row keeps its handle, tick box and chevron where they were. The notes, the tags and the
links open below, each with the same line:

```
[⠿] [✓]  Charlie                            [⌃]
     Notes
     [Tags     (cellar ×) (electrical ×) Add a tag]
     [Needs    (Alpha ×) (Bravo ×) Add a step]
     [Unlocks  (Delta ×) Add a step]
     [Add a chain of steps] [⤒]             [🗑]
```

- The notes, one line that grows with what is typed.
- The task's tags, as chips inside the field. See [Tags](#tags).
- What the task needs and what it unlocks, as chips in the Needs and Unlocks fields. Each of the
  three chip fields starts with its name, muted and capitalised as a label; the closed row's
  "needs Alpha, Bravo" stays lowercase, since it follows the title. Chips that do not fit wrap
  onto more lines beside the name, so none is cut off; one too long for a whole line ends in an
  ellipsis.
- A row of buttons, each a 44px target: Add a chain of steps, in words since a phone shows no
  tooltip to explain an icon, and wide enough that the row is full on a 320px phone; then Move to top (only on a ready task listed with others, and unusable when it
  is first already) and, apart at the far end, Delete, both icons named in their tooltips and to
  screen readers.

While it is open, the quick-add field is hidden and the field being typed in is kept above the
on-screen keyboard. The row stays where it is while the editor is open, even if an edit moves the
task to another section. A tap outside the task closes the editor, as do its chevron and
Escape; the tick box and handle on that same task do not, nor does selecting text with a drag that
ends outside it. When another tab deletes the open task, the editor closes and the alert line says so. Closing the editor settles the view.

It is not a `.ui-dock` side panel: `bindDock` gives one panel to one button and reopens it on
reload, which suits Help but not a different task each time. Editing in the row also keeps the
person in the project on a phone.

## Help

Help explains what ready and blocked mean, how to build a chain and add a forgotten step, what the
editor's icon buttons do, and how to order tasks: by dragging, with the arrow keys on a focused
handle, or with Move to top. It also says that tapping a ticked row again undoes the tick until the
view settles, that a blocked task can still be ticked, that a row's chevron opens
and closes it, and that deleting an unfinished task passes its links on.

## Storage

Projects and tasks are kept in IndexedDB (database `tools-tasks`, one record per project), the split
SVG and Notes use. A change shows on screen only once it is saved. If a tick, an added task,
a link or a delete cannot be saved, the screen stays as stored and says so.

The editor's title and notes are saved when typing pauses for 600 ms and when the field is left.
Text that cannot be saved stays in the editor, which opens again if it was being closed, and the
next change or leaving the field tries again. The tab's draft has it too, written as the page goes,
since a save started then may never finish: the tab saves it when it opens again, leaving alone a
field changed in another tab meanwhile. Closing the tab while some text could not be saved asks
first.

The tab's draft (sessionStorage, `readDraft`) keeps the open project or All projects, so a reload
shows the same thing. The preferences in localStorage (`tools.tasks.prefs`) keep the project a new
tab opens on (the one last opened) and which of To do, Blocked and Done are unfolded in each
project; a change is made to what is stored, so two tabs never undo each other's. Each change is made to the project as stored, read and written in one transaction, so a
change saved in another tab is never written over. Each save tells the app's other open tabs
(`BroadcastChannel`), which reload what they show; a tab also reloads it when it is shown again or
restored from the back-forward cache. The app calls `navigator.storage.persist()`.

Browser storage is not a backup, so **Export** writes every project as one JSON file carrying a
format version. **Import** checks the whole file first: its version, links to tasks that are
missing or in another project, loops, and an order that breaks the rule. If any of it is wrong,
it adds nothing and names what is wrong. Imported projects and tasks get new IDs, so importing
the same file twice gives two copies. A project whose name is taken gets the first free number:
"Home (2)", then "Home (3)". An import into a new install replaces the empty "My tasks" project of
the first visit: it does so while that is the only project, is named "My tasks" and has no tasks,
which never loses anything, so no flag is stored for it.

Stored projects and export files carry a format version. A change to the format bumps it and
reads the version before, so projects stored and files exported earlier keep opening. A record
or file from a newer version of the app is refused: the store shows a screen that names what it
cannot read and offers to download what is stored, as it is, so clearing it loses nothing.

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
