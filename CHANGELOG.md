# Changelog

All notable changes to this project are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this project uses [semantic versioning](https://semver.org/spec/v2.0.0.html).

There was no changelog before this file, and the project was not under version
control until it was added — so for `1.0.0` and everything before it, treat the
"Security" and "Fixed" entries below as a summary of what the code always
claimed to do, not as a list of regressions that were shipped and later patched.

## [Unreleased]

### Added

- **Export one age group from the Teams tab.** Beside "Export all teams", a tab for a
  single age group (U11 to ELITE) now has its own export button. It downloads only that
  group's teams as `team-library-<age>.csv`, with the same columns and crest file names as
  the full export, so the file imports back the same way.

- **The field operator page shows the table of the group playing on its field.** Under the
  queue, the operator phone now shows the live standings of that field's group (Radball or
  custom tournament), read-only. When two groups share one field, both tables are shown.
  When the field has no game on it, the group pinned to the field is shown.

- **The Infos wall can show the live score board of every playing field.** The
  Infos picker now offers *Scores* alongside the logo, clock, tables and schedule. That page
  shows each field's game with its teams, score and running clock side by side, so both games
  stay visible at the same time. It reads each field's own run, so parked tournaments keep
  their scores.

- **Each playing field has its own display text size.** Settings → Appearance →
  *Display text size* now shows one 75–150% slider per field instead of one slider for the
  whole hall. Field 1 can be larger than Field 2, the combined display scales each field's
  board with that field's own size, and a field without a saved size follows the hall-wide
  value so older snapshots keep their look.

- **The host can change the font and letter spacing on the hall displays.** Settings →
  Appearance has a new *Display font and spacing* panel with common PC fonts — System,
  Arial, Calibri, Segoe UI, Verdana, Tahoma, Trebuchet MS, Times New Roman, Georgia,
  Courier New and Consolas — and letter spacing choices Tight, Normal, Wide and Extra
  wide. The choices travel with the settings, so every connected display repaints with
  the next delta and keeps the same look after a reload.

- **The admin can change the team order of a group table on the Results tab.** Each group
  table has up and down buttons on every row, and a group with a host-set order shows an
  *Automatic order* button to return to the order computed from the results. The new order is
  saved with the tournament, sets the table order and the published ranking, and feeds every
  later round that reads a group place. It also settles the group's ties, so the rows no longer
  ask for a decision match. The buttons only show for the admin on the Results tab; display
  boards and spectator screens stay read-only.

### Changed

- **The half or break label on the scores display now sits in each field line.**
  "1st half", "2nd half", "Timestopp" and the break label moved from the corner beside the
  clock (single-field board) and from the clock box (combined boards) to the right end of the
  field line, still right-aligned. The clock stays centred across the top of the board.

- **Each selectable display screen now has its own stylesheet.** Scores, Pause, Logo,
  Clock, Standings and Schedule each live in their own file under `src/frontend/styles/`,
  with rules scoped under that screen's root class. The shared page layout and the parts
  used by several screens stay in `display-base.css`; the bracket poster styles moved to
  `bracket.css`. A change to one screen can no longer change another screen.

- **Ending the halftime pause now happens in two steps.** At halftime the button says
  *End pause*. It brings the score board back with the second half ready but the clock
  stopped; the button on the score board then says *Start second half* and starts the
  clock. The same applies to the Space key on the operator page.

- **The single-field scores display follows the new wall layout.** The clock now sits
  centered across the top with the half or break at the right end of the field line above
  it, the two team crests flank the score in the
  middle, and both team names sit in a wide row below the score, one per half of the
  board, each centred under its own crest. Each part stays in its own grid cell: long
  names wrap and end inside their half, the result line gets its own line under the names,
  and the score is capped to the board width, so text cannot overlap the clock, crests,
  score or names at any display text size.

- **The big point add and subtract buttons are now on the host dashboard too.** The host field
  card uses the same big point keys as the field operator page, sized so each team's keys fill
  their half of the row. The match controls beside them (*Timestopp*, end half, start second
  half, undo/redo and the rest) are a little larger than before, but smaller than the point keys.

### Fixed

- **The Pause screen stays on the wall at large text sizes.** Text size settings up to
  150% pushed the lower lines of the Pause screen (the break clock, the notice, the next
  fixture) past the bottom edge on a short projector. Every line on that screen now has a
  height bound as well as a text size, the crest and gaps give way on short screens, team
  names wrap between words instead of splitting mid-word, and an overlong notice starts at
  the top instead of losing its first lines.

- **The place numbers in the saved statistics no longer touch the panel edge.** The
  final places list inside the saved statistics dialog now has the same inner inset and
  roomy place badge as the public list, so 1st, 2nd and 3rd sit clear of the border.

- **The Logo screen of a field display names the tournament on that field.** With two
  tournaments loaded on two fields, the Logo screen showed one name on every field. A
  single-field display now reads its own field's tournament name, so Field 1 and Field 2
  each show the event loaded on them.

- **The field row of the display console stays visible with one field.** In a hall with one
  field, the host lost the choice between the field, *All fields* and *Infos* in the display
  console. The row is now always there; with one field, *All fields* means that field.

- **The clock on the score board sits farther from the top edge.** More space above the
  time keeps it clear of the board's edge on roomy and short screens alike.

- **The half label on the score board is larger and has space from the corner.** The word
  for the first half, second half or break stays in the top-right corner, now with a clear
  gap to the board edges and a size that scales with the display.

- **Team names on the display are no longer cut off at the bottom.** Letters with a long
tail such as g, j or y were clipped by the tight line height of the named boxes. The
line height now leaves room for the full letters on the score board, the row board and
under the score.

- **Removing a middle field no longer leaves a ghost field in connected browsers.** The live
  update did not carry the dropped last field id, so a browser kept showing the old last field
  (for example *Field 3* after removing *Field 2*). Any action on it failed with *Field 3 does
  not exist*. The update now removes that stale field from every client.

- **A cleared field can be removed after a finished match was played on it.** A finished match
  keeps the field it was played on for the result sheet, and the removal check treated that old
  link as a match still on the field, so it refused with *still named by a match*. Removing a
  field now drops that link from finished and cancelled matches, while an unfinished match that
  still names a removed field still blocks the removal.

- **The half-end horn now sounds at 00:00 instead of up to a second late.** The operator phone
  rings the horn from its own clock anchor when the half runs out, instead of waiting for the
  server's twice-a-second timer sweep and the WebSocket message; the server's time-up event still
  arrives afterwards and is ignored as a duplicate. The horn clip is loaded once on the first tap
  and reused, so playback starts without a load delay. The countdown also rounds up now, so
  00:00 appears exactly when the time is up rather than for the last whole second before it.

- **The half-end horn sounds once at the end of each half.** On a field playing a
  parked tournament run, the time-up event and the halftime event could get different
  dedupe keys, so the horn played at 0:00 and again when the break started. The key now
  uses the period stored on the event and the match in the field's own run.

- **A finished 0:0 game stays in the results and match history.** Starting, playing and
  finishing a goalless game adds no score action, so the real-match check treated it as an
  unplayed fixture and hid it from the Results tab, Games → Played, statistics and exports.
  A finished game with both teams now counts as played even with an empty score history.

- **Custom tournaments and manual schedules now allow draws from the start.** The setup
  wizard creates them with draws enabled, so a level group game or league fixture can be ended
  as a draw instead of forcing a winner. Custom round and final-place games still require an
  explicit winner and no longer show a draw button the server would refuse.

- **Reaching halftime puts the pause notice up on the field display, and a pause keeps the score board.**
  At the break between the halves the field's own display switches to the pause screen, and
  starting the second half brings the score board back. Pausing a running half with
  *Timestopp / Zeitstopp* leaves the board up, holds the clock and shows *Timestopp / Zeitstopp*
  in amber above it. The display screen picker on the host and operator pages follows the same
  switch, including when the field plays a parked tournament run.

- **The pause screen keeps long team names apart from the score.** A long name on
  the pause display now wraps inside its own side of the duel instead of spilling into the
  score. In the *Up next* row, *vs / gegen* stays centred between the two names, including
  the middle of the row when a name wraps.

- **A saved group table is rebuilt when the tournament loads.** The stored tables and published
  rankings of a custom tournament are derived data, so the server now recomputes them from the
  matches at load and after a backup restore. A snapshot saved with a stale *Decision match
  required* label clears as soon as the app starts, without waiting for the next result.

- **A settled tie in a custom group always clears its *Decision match required* label.** When
  both shootouts of a three-way tie were answered and the row order did not change, the stored
  table was not refreshed because only its tied flag had changed. The table comparison now also
  checks the rank, the status and the note, so the label clears as soon as the tie is settled.

- **A three-way tie in a custom group clears after its two shootouts.** The group table
  marked a team as *Decision match required* whenever it was level with any other team and had
  no direct shootout against that team. In a three-way tie the host only plays the two adjacent
  pairs, so the outer pair kept both of its rows marked after the ranking was already settled.
  A row is now marked only while it belongs to a shootout pair that is still open.

- **The public page fits a phone screen.** On a narrow screen the four field tabs sit in
  two rows of two, so the Final places tab is no longer clipped at the edge. The Final
  places rows wrap instead of being cut off at the panel edge, and the Schedule table
  becomes one card per game — number, round and score on top, both teams below, the field
  underneath — so no column is pushed off to the right. The *Right now* box also stacks:
  the two team names take the top line, and the field, score, clock and state sit below
  instead of overlapping the names.

- **Game scores on the Results page have their own column and line up.** The scores used to sit
  inside the game cell with no heading, so each score floated wherever the team names ended and
  the rows looked ragged. They now have a right-aligned *Score* column, so every result stacks in
  one line, with the half-time score and any badges beside it.

- **The end-match dialog finds the real team names on a background tournament.** When a field
  ran its own tournament and the host opened *Verlängerung* from that field, the dialog read the
  team names from the other, focused tournament and showed *TBD vs TBD* for both sides. It now
  reads the state of the field that holds the match, so the real team names show again.

- **A field page keeps the mirror's `?syncId=` when you reload it.** The field links dropped the
  query, so switching to a field and pressing reload sent the page back to the default mirror
  (`hall-1`) and showed "No public data for tournament \"hall-1\" yet". Field chips, the brand
  link and the not-found link now carry the query.

- **The public Final places tab no longer invents an order before any placement game.** When
  the mirror carried no decided places, the tab fell back to the results ranking, which numbers
  every team 1..n even in a draft. It now shows "Not decided yet" until a placement game decides
  a place (or, in a knockout, until a champion exists).

- **The host's *Clear field* button no longer fails without a word.** When the field held a
  running match the host confirmed the dialog and nothing happened: the server refuses to clear
  a live field, but the dialog hid the refusal. The dialog now shows the reason ("The game
  \"Group stage\" is still running. End or reset it before clearing Field 1.") and stays open.

- **The game numbers in the schedule and the results count 1, 2, 3 again.** The `#`
  column took a fixture's number from the playing order while the rows were listed live
  games first, so a hoisted game printed "2, 1, 3, 4". Each row now shows its place in
  the list it is printed in.

- **A long tournament name no longer breaks the field name on the host page.** In the
  Playing fields panel and in the field head, the name label took all the space and the
  field name (“Field 1”) was left with a few pixels, so it broke into one letter per line.
  The tournament label now gives space back and ends with dots when the name is long; point
  at it to read the full name. The field name also no longer breaks inside a word.

### Added

- **The Home page shows a QR code for the public Cloudflare page.** When Public Sync is on and
  has an endpoint and tournament ID, the host sidebar shows a QR code and a copyable link to
  `https://<worker>/?syncId=<tournament>`. When Public Sync is off, a hint points to the setting.

- **The single-field scores board names the half above the time.** It now shows a small
  "1st half" / "2nd half" label over the clock — "Break" at halftime and "Extra time" in
  overtime — the same words the combined field rows and the score sheets already used. The
  label is gone once the game is finished, when the winner line takes its place.

### Changed

- **The public site switches fields with a slide and shows the live clock in the schedule.**
  Clicking another field in the field menu slides the page content in from that side. The big
  display block at the top of a field page is gone; instead the schedule shows the timer and the
  half (1st half, 2nd half, half-time break, Verlängerung) beside the score of the game in play.

- **Finished-tournament statistics now keep the group tables.** Completing an event used to save
  only the overall participant rows. The archived statistics now include each Radball or custom
  group table (group name, phase name, and every row with rank, games, wins, draws, losses, goals,
  goal difference, points and status). The statistics dialog of a finished event shows them under
  *Group statistics*.

- **The host dashboard offers "Complete tournament" when all games are over.** The Tournament
  tab had this button, but the desk did not. When every game on the open field tab is finished or
  cancelled, a banner on the dashboard shows the same button and files the event on the Finished
  shelf.

- **The 4 Meterschießen button on the field card asks for confirmation.** It used to record the
  shootout with one tap, so a stray click changed the match. Like the Verlängerung button, it now
  opens a dialog that names both teams and the score, and only the confirm button records it.

- **The public final-places rows have a little more room.** The place badge sits a few pixels
  further from its border, and the flush panel now insets the whole list, so the numbers no
  longer touch the panel edge.

- **The public website has one simple menu: the fields.** The four route links and the
  tournament drop-down are gone. Each field shows the tournament playing on it; picking a
  field opens one page with the live board and tabs for schedule, results, final places and
  team standings. A shared field goes to the tournament with a game running on it. The site
  opens directly on the first field; there is no separate field chooser page.

- **Team logos on the scores display are bigger and sit without a frame.** The pale box behind
  each crest read as part of the logo at projector distance. The single-field board now draws
  the crest up to 132 px and the field rows up to 120 px, with no background, padding or rounded
  corners under it. Standings tables and the host screens keep the small framed crest.

### Fixed

- **The team library picker in the tournament wizard keeps its age buttons.** They used to vanish
  when the current age group held no squad, which left no way to reach U11 or U13 at all. The
  buttons now always stay, name the number of squads per group, and say when one group is empty.
  A squad with no riders also no longer shows a stray " & ", and a button label that carries a long
  field name wraps inside the button instead of running out of it.
- **The public Display page now shows the games waiting for each field.** It drew only the game on
  a field and nothing else, so the hall could not see what came next. Each board now lists the
  next fixtures for its field (the field's own queue first, then the shared games), and the
  public mirror now carries each player's home field so the queues can be built at all.
- **The public *Standings & Schedule* screen keeps the games still in the queue.** A group's
  schedule was filtered to the fixtures already on its field, and a fixture that is still waiting
  has no field yet — so the wall showed the one game in play and nothing else, with a progress
  line reading "0 of 1 played". The schedule now takes the group's own fixtures plus whatever sits
  on its field.

### Changed

- **A reload of the public site costs one mirror request.** The page itself is the only request
  left: the WebSocket now opens with a `hello` frame that carries the whole tournament state, so a
  page load no longer asks `/api/state` as well. The crest list is not requested at all any more,
  because the public mirror holds no crest files and the page draws the same empty list for free. A
  page whose socket stays silent for three seconds still reads the state over HTTP once, and an
  older Worker that greets without a state keeps working. A tab that comes back into view with a
  live socket no longer buys a fresh snapshot, because a 60-second `ping` proves the socket is
  still delivering; only a dead socket refetches. The minute is deliberate: each ping wakes the
  mirror and writes one log event, so a slower ping keeps the Cloudflare log small. Updates still
  arrive live.

- **A burst of changes leaves the host PC as one request.** A goal often comes with a clock start,
  a timeout and a card inside a second, and each change used to leave on its own. The public sync
  now waits a quarter of a second for the burst to finish, then sends the whole run as one batch.
  The spectator sees the change with that small delay and nothing else changes.

- **The crest list no longer costs a request on every website load.** The public site does not ask
  for it at all: the mirror holds no crest files, so the list is empty there by definition. The
  browser was also told not to use its cache for `/api/logos`, so the five-minute cache on the
  Worker answer never helped; a load of the local app now keeps that answer for up to an hour, and
  only *Refresh logos* goes to the server again.

- **The public mirror costs far fewer Cloudflare requests.** The page files (scripts, styles,
  icons) no longer run through the Worker: `run_worker_first` now covers only the API and the
  WebSocket paths, so every file is served straight from static assets. A spectator applies a
  live score straight from the WebSocket frame -- the change travels inside it -- instead of
  fetching it with a second request, and the ten-second state poll is gone. A reconnect or a
  sequence gap costs one catch-up call that returns the whole current state. The host PC now
  sends a run of queued changes as one batch ingest instead of one request per change, so a
  busy tournament day stays well under the free daily limit. Live updates are unchanged.

### Added

- **A game in the custom tournament sequence can be dragged to its place.** In the group-games
  step, with the custom sequence switched on, each game now carries a ⠿ handle: click and hold
  it (or touch and hold on a phone), and the row follows the pointer while a line shows where
  it will land. The order applies when the pointer is released, and the ↑/↓ buttons stay as a
  backup. A drag moves across group borders, just like the arrows.

- **The team library takes the same name in two age groups.** A name had to be unique across the
  whole library, so a club could not file *RV Plattenhardt I* under U11 and again under U13. The
  name is now unique inside one age group only: the add form, the edit form, the CSV import and the
  restored file all accept the second squad, and still refuse a second copy in the same group.

- **The public website can have its own language.** Settings → Public Sync has *Website language*:
  English, Deutsch, or *Like the hall*. The choice is published with the mirror and changes only the
  spectator site; the hall's own language and every local screen stay as they are. *Like the hall*
  is the default, so an untouched install publishes one language everywhere.

- **The team library can be exported, logo names included.** *Export all teams* on the Teams tab
  downloads every squad as one CSV file -- name, club, both players, age group and crest file name
  -- and importing that file on another device restores them all, crests still attached by name.
  The bulk import now reads that trailing logo column, which it used to drop silently, so a crest
  chosen in the add form survives the move. The image files themselves stay in the host's logos
  folder and are not part of the export; copy that folder across with the same file names and the
  pictures show again, and without it the squads import with the default crest.

### Changed

- **The Standings tab is gone; Results carries the group tables and the final places.** The group
  statistics showed in both places, so the tab that only repeated them is removed, together with
  its page and its `/standings` route. A Radball competition now shows its tables on Results even
  with one group, because that table is the whole competition and had no other home. A custom
  tournament shows the same tables always -- no switch hides them -- and its final places panel
  sits on Results too, with the tables for more than one group and on its own for one group, where
  the generic participant statistics now stand. The wall screens named *Standings* are unchanged.

- **The Node floor is 26, the current LTS line.** Only the number moved, not the code: the
  declaration lives in five places — `engines.node`, the README's requirement and its install
  troubleshooting, the launcher's version check and `AGENTS.md` — and CI now runs 26 in both
  jobs so it tests the runtime the docs tell a venue PC to install. `@types/node` follows to 26
  so the typings match. The application needed no change: the server already compiles to
  CommonJS at ES2022, and `node:sqlite` has been available unflagged since 22.13, so the SQLite
  driver that ships is the one that now runs. The desktop build is untouched — it runs on
  Electron 33's own bundled Node 20.18, not on this floor.

- **The host queue names the group a game counts for.** A group game of a custom tournament all
  sit in one "Group stage" round, so with more than one group the row now reads
  "Group stage · Group A". The 10-team format keeps its "Group A · Round 3" rows unchanged, and a
  one-group tournament shows no group at all.

### Added

- **A *Custom tournament sequence* switch in the group-games step.** Two groups that share a playing
  field normally play block by block — all of Group 1, then all of Group 2. The switch appears
  exactly then, and replaces the per-group lists with one ordered list of every group game (group
  and field on each row) whose ↑/↓ move a game across the group border, so Field 1 can alternate
  Group 1 and Group 2. It authors the flat list the engine already stores as `state.matchOrder` — no
  protocol or state change. Regenerating a group's round-robin keeps that group's block where it
  was instead of pushing it to the end.
- **An *Infos* wall (`/display/infos`).** A display of its own, listed in the console's *Field* row
  beside the field pages and *All fields*, and switched from the same tile grid a field uses — but
  only between the screens a field can show minus the score board and the pause notice: crest,
  wall clock, tables, schedule, and *Standings & Schedule*. That last one is the default, so an
  untouched wall takes turns through the crest, the clock, the tables and the running order on the
  same 15-second beat as the field rotation. The choice is stored per wall, survives a reload, and
  a field operator's control link cannot change it.
- **A half-end horn on the field operator's phone.** Drop `horn.mp3` into a `sounds` folder beside
  the app (or pass `--sound-dir`); the operator panel plays it when the first half ends and when
  the second half's clock runs out. Ending the match itself stays silent. The file is served by the
  backend from the host's own folder, so no build or upload is needed, and a missing file or blocked
  autoplay is silent.
- **Groups in a Custom Tournament can be filled from the team library.** Each group has a *Load from
  team library* picker that copies the picked squads' name, club and crest into its roster as if they
  had been typed by hand. Squads already placed in any group are marked as taken and skipped, so a
  team still plays in exactly one group. The list's bottom fade only appears when the list really
  scrolls, so the last squad's card is not greyed over by the buttons below it.

- **Custom-tournament rounds are *All Fields* on multi-field events.** Games authored under Rounds are
  no longer pre-loaded onto a field at creation and are offered to both fields' queues, so whichever
  desk is free can take the next semifinal or final. Group games keep their own field pins.
- **The host dashboard now has a *Places* panel under the queue.** It replaces the manual schedule
  list there and shows only the places that have actually been handed out — place and team, with the
  crest — so the desk can see who finished where. Fixture editing stays available from the bracket
  header's Add button.
- **The queue shows which place a game decides.** A small badge beside a fixture in the host and
  operator queue reads e.g. *1 / 2 place*, *3 / 4 place* or *Platz 9 / 10* for a Radball placement
  game. It uses the same place metadata as the result sheet; games that only advance a team get no badge.
  On a two-field event those games also move into the *Gemeinsam · beide Plätze* / *Shared · either field*
  section, so either operator can load a final or a placement game instead of it being stuck in one
  field's queue. A game already on a field still belongs to that field.
- **The setup wizard now lists each team as its own row.** The roster step shows an editable card per
  team (name, club or players, seed and crest) with add/remove buttons, instead of one large CSV text
  field. The library picker and CSV import still fill those rows.
- **Teams can be marked sick / *krank* instead of being removed.** Tick *Sick / Krank* on a roster row
  at creation, or use the new *Absent teams* panel on the Results page during the event. A sick team
  stays in the draw for balance and every one of its games is finished immediately at 0:5 against it;
  the opponent advances normally and the result counts as an ordinary loss in the standings. Games
  already finished keep their score, and marking the team fit again only affects games still to play.
- **The field card's *4 Meterschießen* button only marks the game, it does not finish it.** Pressing
  it saves the score currently on the board as the shootout score with no popup; the match keeps
  running and is finished through the usual flow. Match history then shows a *4 Meterschießen*
  badge beside the score and that score as an extra parenthesized score, alongside the final,
  half-time and extra-time scores. Radball's attempt-by-attempt shootout is unchanged.
- **Match history marks games that played extra time.** A small *Verlängerung* badge sits beside
  the score on those rows, in front of the final, half-time and extra-time scores.
- **A drawn match can be replayed as a played Verlängerung.** The operator's finish overlay now
  offers a *Play extra time / Verlängerung spielen* button on a draw. It reopens the match, keeps
  the regulation score on record, runs a fresh half with the clock labelled *Verlängerung* and
  puts the match back on its field. Once that half is finished, Results → Match history shows the
  extra-time goals as a third score beside the half-time score. The end dialog's *Verlängerung*
  panel no longer asks for typed goals either — it starts the same played half. Both buttons and
  the engine now share one `canPlayOvertime` rule: a one-half game at full time can go into extra
  time too, instead of being refused for having no "second period". **Extra time is one full half**
  of the game: a seven-minute one-half game gets seven minutes (07:00), not a fraction of it.
  The dialog and event log print the length as a clock (07:00) instead of a bare seconds number.
  **Extra time no longer rewrites the match's clock shape.** It rebases the current half instead
  of turning a two-half game into one 14-minute period, so a reset restores the normal 7-minute
  halves instead of showing the whole match as the first half. Its length now comes from the
  **configured match duration**, not a clock the operator retyped mid-game: a clock shortened to
  15 seconds can no longer shrink the Verlängerung to 8 seconds. The extra half's clock is set to
  that length as well, so the board actually counts the full seven minutes.

### Changed

- **A break can now be set to 00:00.** The old ten-second floor was a preference, not a timer
  limit: zero shows a stopped 00:00 break and the host still decides when to start the second half.
  The wizard, the Settings clock panel and the field card's break editor all accept it.
- **The wizard's *Match* step now fills its width.** The two clocks (one half and the halftime break)
  sit side by side, with the scoring buttons and the two next-match switches beneath them. Both
  clocks used to be stacked in the left column, which left the scoring field alone in a tall right
  column with a large empty area under it. The same controls, in the same order.
- **The setup wizard's clock settings now read “Halbzeit 2 mal” with the time for one half.** The entered
  half is doubled into the match total the engine stores, so a 07:00 entry gives two seven-minute
  halves. Directly below it the wizard sets the halftime break, using the same break length the
  match clock already observes. The review step prints both values.
- **The text size on the displays is now a setting.** Settings → Appearance has a 75–150% slider that
  scales the text on every hall screen — score boards, pause, clock, standings and schedule — on all
  connected screens at once. At 100% nothing changes from the sizes the projector layout was drawn for.
- **Ending the first half and starting the second sit beside the clock button on the field card.**
  *End 1st half* was previously all the way at the end of the control row, past Undo, Redo and Reset,
  while *Start second half* was up next to the break clock. Both now occupy the same slot immediately
  to the right of the clock button (*Zeitstopp*), so the host always finds the next half in the same place.
- **The finish panel on the operator's field control now *loads* the next match instead of starting it.**
  The *Start next match* button is now *Load next match / Nächstes Match laden*: it places the next ready
  fixture on this field only. Starting it is still a separate tap on the field's start button, so the
  teams can be checked before the clock runs.
- **The display score boards no longer mark the leading team.** The green frame and the
  *Leading / Führt* caption are gone from both the arena layout and the full-width rows; the two teams
  are shown the same way, so the score itself tells who is ahead. The field card's leading highlight
  on the host screens is unchanged.
- **The display header no longer prints the round and match number.** The line that read
  *Match 1 · Match 1* on a handwritten schedule (and *Round 3 · Match 1* on a bracket) is gone from
  both the hall display and the public display; the field name remains.
- **The scores display no longer prints the *On field / Playing* state badge.** The field name is the
  only thing in the board header beside a match; an empty field still says *No match*. The badge stays
  on the host and operator screens and in the results list.
- **The team panels on the host dashboard are more compact.** Each panel now puts the name with its
  crest underneath on the left and the score on the right, with tighter padding; the freed width goes
  to the clock in the middle, which is drawn larger. The crest is now the larger one and the name sits
  at the top of the group.
- **The *vs / gegen* on the pause screen's next match sits in the middle.** The two team names flank
  it in equal columns, so a short name beside a long one no longer pushes the separator off centre.
- **A game placed on a field but not started reads *On field / Auf dem Platz*, not *Scheduled*.** The
  match-state badge now agrees with the shared state label; *Scheduled* remains only for a tournament
  that is still a draft.
- **The pause display shows only the game on the field: the two teams and the score.** The
  *Standings* heading, the *Field 1/2/3* label, the tournament name and the *Rank · MP · Pts* record
  underneath each team name are gone from the wall; the real tables and the field name remain
  everywhere else.
  The lines have more breathing room, with a wider gap between the notice and the game. The pause screen
  now also shows the next fixture on that field below the duel — the same row the host marks *Up next* — so
  the hall can see what to get ready for while the game is stopped.
- **A new tournament is set up by field count, not by field names.** The wizard's Fields step has
  a simple count control: a fresh event always plays on the first N fields of the hall, so the
  fixtures can no longer be authored for one set of fields and dealt onto another. The shelf's
  *Load* dialog still lets the host choose exactly which fields to play a saved setup on; those
  chosen fields now travel with the setup all the way to the create command, and the setup's group
  pins are translated in order (Group 1 → Field 2, Group 2 → Field 3) instead of both being pushed
  onto the first chosen field. Saved setups keep the count from their wizard; shelves written
  before it existed still load with all of theirs.
- **Results, Standings and All games can each show any running tournament.** When more than one
  event is parked on the host's fields, a *View tournament* picker in the page header selects
  which one the report is about. One event on several fields appears only once; the choice is
  remembered on the device, so moving between the three pages keeps the same event in view.
- **The *Next available match* panel is gone from the host dashboard's side rail.** The queue
  below the field card still shows ready fixtures with their assign buttons, and the operator's
  phone keeps its own next-match hint.
- **The Bracket tab is gone from the navigation.** The bracket is still fully available as a
  *Show bracket* switch on the Results tab, which reveals it as a panel below the statistics.
  A Radball event keeps its own competition tab; the `/bracket` link still resolves for saved
  bookmarks and printouts.

### Added

- **The public site can show several running tournaments.** The mirror publishes every tournament
  parked on a field as a named view, and the visitor picks one from a dropdown in the header. A
  manual schedule shows its standings and full schedule; a custom tournament adds a group picker
  and shows that group's table and the fixtures on its field. All choices stay on the device —
  the public site remains read-only. Older snapshots without views still show the one tournament.
- **Finished tournaments keep their statistics.** When an event is filed on the Finished shelf,
  its final results table is archived with the entry. Click the tournament name or *Statistics*
  on its card to see the standings from the day it ended, even after the event has been replaced.
  Older finished entries filed before this change have no archived numbers.
- **A club logo can be dropped into the logos folder for the Logo display.** Put a file named
  `club.png` (or `club.svg`; `logo.*` works too) in the same folder the team crests use and the
  Logo screen shows it instead of the uploaded tournament logo. Settings → Appearance shows the
  folder path, a preview and a refresh button. Existing uploads still work as a fallback.
- **The clock now says which half it is counting.** A label above the time reads *1st half*,
  *2nd half*, *Break* or *Extra time*, on the host and operator field cards and on the hall and
  public display boards. The break is amber and extra time is blue, but the word always carries
  the meaning.
- **Custom tournaments can make the teams change sides at half-time.** The Fields step has a
  *Teams change sides after the first half* option; when it is on, every match swaps its two teams
  on the score cards as the second half starts. The scores stay with the teams that earned them,
  the half-time score and bracket places are untouched, and the swap is written to the event log.
  An arrow under the clock on the host and operator field cards changes sides by hand at any time.
  The option is saved with the setup and older snapshots load with side changes off.
- **Manual schedules can make the teams change sides at half-time too.** The same *Teams change
  sides after the first half* switch is now on the Fields step of the manual schedule wizard. It
  applies to every fixture in the event, including ones added later from the dashboard, and uses
  the same half-time flip and hand-swap arrow as a custom tournament. Saved setups keep the choice
  on the shelf.
- **Results shows a table for each group of a multi-group tournament.** A Radball competition or a
  custom tournament with more than one group now renders its official group standings below the
  games, so the hall can see the table that produced a result without switching tabs. A *Group
  statistics* switch hides them when only the fixture list is wanted. Formats with no groups are
  unchanged.
- **The break clock can be held from the field operator panel.** At halftime the card's clock is
  the break countdown; a *Timestopp / Zeitstopp* button beside *Start second half* now holds it
  (the time left is stored and the countdown freezes) and resumes it on the next tap. The button
  turns amber whenever the clock it controls is stopped, matching the clock on the wall. The held
  time travels through the public mirror and survives a reload. Starting the second half still
  clears the break.

- **A field operator can assign queued matches to their own field.** Every ready, unassigned
  fixture in an operator panel now carries an *Assign to <this field>* button, using the same
  command as the host dashboard. Only that field's button appears — an operator on Field 1 cannot
  send a game to Field 2. Field operators have the scheduling permission needed to use it;
  spectators still cannot.

- **Several tournaments can now run in parallel, each on its own fields.** Loading an event onto
  a subset of fields no longer replaces the ones already running elsewhere: the outgoing event is
  parked under every field it plays on, the new one is registered under its own fields, and a
  shared `runId` keeps the copies of one event in step. Every field keeps its own current match
  assignment too, so the host tabs, the operator pages and each `/display/<n>` screen show that
  field's own tournament while another one is in focus. The Cloudflare mirror still follows the
  focused field. `tournament.create` now also rejects `fieldNames` in a setup's settings, the
  wizard's field step only offers a *Play this tournament on* choice, and a saved setup's old
  fixture pins and participants' home fields are remapped onto the chosen fields.

- **Loading a saved setup asks which fields to play it on.** Clicking *Load* on a saved tournament
  (or a built-in example) now opens a *Choose the fields* dialog with a checkbox per host field;
  the tournament is created only after the host confirms. The choice becomes the event's
  `fieldIds`, and the usual replace confirmation still follows when a tournament is already open.

- **Field labels now carry the tournament name.** The host's field tabs, the field list and the
  field card header show a badge with the tournament played on that field, so two events on two
  fields can be told apart at a glance.

- **Background fields now advance independently (phase 2 of field assignment).** Commands carry
  the field that owns their match; the store briefly swaps that field's parked tournament into
  the live slices, runs the unchanged engine, parks it back and restores the focused tournament
  without a visible flicker. The 500 ms clock sweep does the same for every field, so a match on
  Field 2 can run out while the desk is watching Field 1. Whole-state commands (create, reset,
  demo, import, run switching) stay direct. The host, operator and display pages now follow each
  field's own run; the public mirror still follows the focused field. A field can host only one
  tournament at a time.

- **Fields can hold parked tournaments, with one-tap switching (phase 1 of field assignment).**
  The host dashboard's *Fields & tournaments* panel lets you park the live tournament on a field,
  park a second one on another field, and switch between them in one tap. Switching parks the
  current event first, so no scores are lost; parked runs are deep copies stored in the snapshot,
  broadcast in deltas and validated on restore. This was phase 1; phase 2 above added background
  command routing and phase 3 added true parallel events with independent matches per field.

- **Public Sync settings in the Host interface.** A new Settings tab enables or disables
  publishing, sets the Cloudflare Worker URL and tournament ID, stores or replaces the ingestion
  credential in `access.json`, and shows the mirror's connection state, last successful sync,
  pending count and last error. Host-only API routes trigger a full snapshot or stop publishing
  entirely; local tournament status stays separate and local functionality is unaffected.

- **A separate display choice for the public website.** The Display panel now has a *Public
  website* selector beside the field and "All fields" controls. It picks what the spectator
  site's Display page shows — scores, pause, logo, clock, standings, schedule or rotation —
  independently of the hall's projectors, so switching one never moves the other. The choice is
  an admin command, travels in the public projection, and is defaulted to *Scores* for older
  snapshots and agents. The public Display page now also draws the score boards itself for that
  choice; it previously rendered an empty box because the shared screen view only handles the
  non-board screens.

- **The Tournament page has a Finished shelf and a shorter name.** The top-bar tab is now just
  *Tournament*, and its three categories are *Create new*, *Load saved* and *Finished*. When an
  event reaches COMPLETED, the host files the setup it was created from on the Finished shelf
  automatically (dated, deduplicated and shared through the normal shelf delta), so a past
  tournament can be loaded and run again instead of being retyped. The wizard now sends that
  setup with `tournament.create`, and older events without one are left alone.

- **Visitors can switch between standings and the schedule themselves.** The *Public website*
  selector now offers *Standings & Schedule (switchable)*: the host picks it once and the
  spectator gets two tabs on the big screen, with their choice remembered in local storage.
  It is a public-only screen value (`switch`) — no command is sent — and the hall's own display
  catalogue is unchanged.

- **Public spectator frontend.** A second Vite entry builds `public.html` with a separate
  `PublicTournamentProvider`. It reads the public snapshot from the Cloudflare API, opens the
  public WebSocket, applies incremental events without a reload, reconnects with backoff and
  refetches a snapshot on a sequence gap. It reuses the existing scoreboard, display, bracket,
  games, results and standings components; only spectator routes exist, no credentials or
  command code, and the local app is untouched. The Worker serves this as the public site and
  no longer serves the local app's HTML.

- **Outbound Public Sync Agent.** An optional, off-by-default agent publishes a read-only
  public projection of the tournament to a Cloudflare Worker. It subscribes to store deltas,
  projects only an explicit allowlist, writes envelopes to a durable SQLite outbox
  (`public-sync.sqlite` in the data directory), and sends them with outbound HTTPS POST. Queues
  survive restarts, failed requests retry with exponential backoff, a successful acknowledgement
  is required before a row is removed, and sequence gaps trigger a fresh snapshot. The local
  Host, Operator and offline behaviour is unchanged; no inbound connection or command path is
  introduced. Configured with `PUBLIC_SYNC_ENABLED`, `PUBLIC_SYNC_ENDPOINT`,
  `PUBLIC_SYNC_TOURNAMENT_ID` and `PUBLIC_SYNC_TOKEN` (see README §10.2).

- **Final places in a custom tournament are no longer awarded from a draw.** A placement game
  that is level after regulation now needs a *Verlängerung* one half long; the host records its
  goals in the end-match dialog and they are added to the score. If that is level too, a
  shootout winner must be chosen before the place is assigned. Both steps are enforced by the
  engine, and a warning on the host desk, the games tab and the results tab points to the open
  games. Group games can still draw as before.

- **Secure remote access through a standard Cloudflare Tunnel.** Two optional environment
  variables, `PUBLIC_ORIGIN` (the exact public HTTPS origin, validated at start-up) and
  `PUBLIC_HOST_ACCESS` (default `true`, set to `false` to keep the host interface local). The
  existing HTTP cross-site and WebSocket upgrade checks now accept the configured public
  origin alongside the LAN names; public requests never inherit loopback's automatic admin,
  so remote visitors stay spectators and admin tokens are ignored when Host access is
  disabled. Field operators, their PIN, LAN QR codes and local administration are unchanged.
  See README §10.1 for the Windows tunnel configuration.

- **An "All games" tab shows the whole run at a glance.** The games on a field
  right now come first, the fixtures still to come sit in the middle, and the
  played games are at the bottom, newest first. All three blocks use the same
  score-sheet rows as the Results tab, so a game reads the same everywhere.
- **Played games can be corrected from the Results tab's match history.** Every
  history row has a "Correct score" button for the host, opening the same
  correction dialog the field card uses; the played block of the new games tab
  has it too. As on the field, a correction is refused once a later game has
  already progressed.
- **Level groups in a custom tournament now need a 4-metre shootout.** When
  teams finish a group on the same number of points *and* the same goal
  difference, the group's ranking stays unpublished and every game waiting on
  it stays out of the match queue. A different goal difference decides the
  place on its own. A
  warning on the host desk opens a queue of the open pairs; the host picks who
  won the 4-metre shootout for each, and the ranking, the later rounds and the
  final places are re-derived immediately. Ending the event is refused while a
  pair is still open, and the answers survive a reload and a reset like the
  rest of the derived results.
- **A new tournament format: "Custom tournament" (Eigenes Turnier).** For events
  that are not a bracket and not a league: the host builds the structure itself
  in the wizard. Any number of groups (each with its own roster, optionally
  pinned to a playing field), the group games that open the event -- one press
  generates a full round-robin per group, single or home-and-away, and every
  game can be edited, moved or removed like a manual-schedule fixture -- and
  then any number of further rounds whose games pick their sides as
  *references* instead of teams: "1st from Group A", "3rd from Group B",
  "winner of Semifinals #1". A game can be marked as deciding final places
  (winner 9th, loser 10th), and the standings page collects the resulting
  ranking with the champion on top. Everything is authored before the event
  starts -- group places make that possible, because a reference fills itself
  in as soon as the group has played -- and a corrected result re-derives every
  round game that was waiting on it. The host desk reads the structure back
  (groups, rounds, final places), and a game that has not started can still be
  removed from there; everything else about the structure lives in the wizard,
  where the whole event is one replaceable draft.

- **A "Random order" button for the manual schedule.** Writing the fixtures by
  hand and then wanting them in a different order meant shuffling rows with the
  arrow buttons one place at a time. The schedule step now has a Random order
  button that puts the whole list into a random order in one press. It never
  acts on its own: the order the host typed stands until the button is pressed.
  Each fixture moves as a whole, so a round label and a pinned field stay with
  the match they were typed for, and a pressed shuffle can be undone the same
  way as any other draft edit. Two matches or more to shuffle, and the wizard
  keeps it away from the single-fixture list where it would have nothing to do.

- **Saved setups travel as a file.** The shelf of saved setups lived and died
  with one installation: rebuilding the scoreboard at the next venue, or on a
  new PC, meant retyping every event by hand, because the full backup moves a
  whole scoreboard and the read-only exports are not meant to come back in.
  Every card on the shelf (New tournament page) now carries its own download
  button that saves that one setup as `saved-tournament-<name>-<date>.json`,
  and the shelf has the matching import: a picked file is filed onto the shelf
  of *any* installation — the setups there
  are filed alongside what that host already has, nothing on the shelf is
  replaced, and no tournament or setting is touched. Ids and save dates travel
  with the file, so exporting a shelf and importing it back onto the host it
  came from is a no-op; on a second host the same file files everything, and a
  label that would collide gets a numbered suffix instead of refusing. Setups
  that could never create a tournament are skipped rather than failing the
  whole file, and the shelf's own cap still applies.

- **Every saved setup now also lives on disk as its own file.** The shelf's
  export and import meant clicking through a browser download and a file
  picker per setup; moving the shelf to another PC meant doing that for every
  card. The server now mirrors the shelf to a `setups/` folder in the data
  directory (reachable from the desktop app's *Help → Open data folder*):
  each setup is `saved-tournament-<name>.json` there, in the exact same
  portable format the per-card export produces. Every shelf change rewrites
  the folder — a save, a rename or an import updates the file in place, a
  removal takes the file with it, a restore or a wipe brings the folder back
  in step, and a restart rebuilds anything missing — so setups filed before
  this feature get their files on the first start, too. The file names are
  stable, so re-saving a setup overwrites
  its file instead of piling up dated copies. The mirror only ever removes
  files it wrote itself (they carry a marker), so a file copied in by hand is
  never destroyed. To move setups to another PC: copy the files into that
  PC's `setups/` folder and press the shelf's new **From data folder** button
  there — the import runs only on that press, files everything the folder
  holds onto the shelf, consumes the copies once their setups are safely
  filed, and reports what it found (imported, skipped, unreadable) as a toast
  in the device's language, naming the folder it looked in; a server that
  answers without a result is reported as an outdated server rather than
  silently read as "nothing found".

- **The pause notice on a field's screen shows that field's game.** "PAUSE" on its
  own told the hall that the game stopped and nothing else — and a hall waiting
  for the teams to come back is exactly the moment the people in it want to know
  where the game stands. The pause screen now shows **the game that is being
  played**: the two teams, the live score between them, and each team's place in
  the table it belongs to, with its record underneath. It is the game on *that
  display's* field, because two fields run two groups in parallel and the other
  group's race is not the race the people in front of this screen are watching.
  Not the whole table either: a break lasts a couple of minutes, and the other
  teams in the group are not what the room is asking about. The standing is the
  server's own ranking, recomputed after every result — nothing is counted on
  the projector. A knockout has no groups, so the tournament table stands in
  for them. The notice, the countdown and the game are one centred picture
  rather than a notice at the top of the wall and a game floating in the middle
  of it, and the sizes answer to the screen's height as well as its width — a
  projector is wide and short, and a picture scaled to the width alone leaves
  the wall half empty.

- **The results list no longer puts a finished game between two running ones.**
  The list was sorted by one timestamp, but the two kinds of game carry
  different ones: a finished game is dated by when it *ended* and a running one
  by when it *started*. A game that started before another ended therefore sank
  below it, and a game that ended between two running ones landed between
  them — so the games on a field were scattered through the list instead of
  being together at the top of it, which is where the page has always meant to
  put them. The list is now ordered by what each game *is*: **the games being
  played right now at the top, then the games waiting to be played, and the
  games that have been played at the bottom** — the sheet read from the live
  end of the tournament back to where it started.

- **Each game shows the score it had at the break, beside its final one.** A
  result is reported as its two halves as well as its final whistle, so the
  results tab now prints "5 : 3 (2 : 1)" — the bracket is the score at
  half-time, in the dimmer weight, so the final one stays the headline. The
  half-time score is kept by the engine when the match reaches its break, by
  whichever way it got there (the clock running out or the host calling it), so
  a game that was called early reports the score it really stood at rather than
  a number derived from a clock that never ran out. A game that finished 0 : 0
  also shows its result now: a goalless draw that happened is not the same as
  a fixture that was never played, and the results tab used to leave the first
  one blank.

- **The break between the two halves counts itself down.** A match in two halves
  stops at its break, and until now the pause had no clock of its own: the match
  clock was stopped at zero and the hall saw a "PAUSE" notice with nothing on
  it. The break now starts a countdown of two minutes — the length the host
  sets in *Settings → Scoring → Clock*, so a hall can make it one minute or
  five — and it runs on the wall under the PAUSE headline, on the host's field
  card and on the operator's phone, which is where the people waiting for the
  teams to come back are looking. The countdown **stops at zero** rather than
  starting the second half by itself: the teams have to be back on their feet
  first, and that is the host's call — the same rule the app already follows
  when a match clock runs out. Ending the pause early is the *Start second
  half* press, which is there and now has a clock to cut short. The countdown
  is an anchor like every other clock in the app: the server publishes the
  moment the break ends and each screen counts down on its own.

- **A field's screen says PAUSE while its match is at the break.** A match in two
  halves stops at its break — by the clock running out, or by the host calling
  it — and the hall has to be told that the game stopped, so the field's own
  screen puts the pause notice up for the duration of the break. The score
  board comes back by itself when the second half starts, because the screen
  was never changed: only what is drawn on it, so the rule cannot leave a field
  stuck on the pause notice — a match that is cancelled, finished or taken off
  the field is no longer at the break. A screen the host put there on purpose
  — the wall clock, the club crest, the tables — keeps that picture: the break
  does not take over a screen the host chose. The combined display shows every
  field at once and therefore never takes one field's break onto the whole
  wall, because the other field may still be playing. The host's console says
  the same thing at the same moment: the lit tile and the "now shows" line name
  the picture that is on the wall, not the setting behind it, so the switch is
  visible from the desk without looking at the projector. The break never
  writes to the setting, so it cannot leave a field on the pause notice — and
  a message typed during the break is saved against the screen the field is
  *set* to, so the board still comes back when the second half starts.

- **The host can call the break without ending the match.** A match in two halves
  reaches its break by itself — the clock runs out, the board says *Halftime*, and
  the second half starts on the next press. But a hall decides when the break
  comes: the coach waves the teams over early, the second half has to start
  before the first one has run its full length, or the hall simply wants the
  break now. **End 1st half** sits next to *End match* on the host dashboard and on
  the operator's phone, and does only that: the match goes to the break, the clock
  on the wall reads zero — exactly as it does when the clock runs out on its own —
  the score is kept, and the match is **not** over: *Start second half* puts the
  second half on with a full clock of its own. The
  button exists only while the first half is under way. A match in one half has no
  break to go to, and the second half is the last period of the match, so ending
  it is ending the match — which *End match* does, with the winner still to be
  decided. Nothing about the automatic break changed: the clock reaching the end
  of a period still stops the clock and puts the match at halftime on its own.

- **The clock on the field operator panel can be set by typing, not only by
  the minute.** −1m and +1m reach the lengths a hall plans for, but not the ones
  it decides on mid-event — a shortened half because the next group is already
  warming up, a longer one because a decision has to be settled. While the time
  is stopped the clock itself is the button: tap it and the number becomes a box
  (`6` for six minutes, `6:30` for six and a half), Enter saves, Escape cancels.
  The box holds the time the field **still has**, so it opens on exactly the
  number already on the wall — retype 8:56 and it stays 8:56, type 4:00 and the
  clock reads 4:00 — and never turns a half-way clock into a full one the moment
  it is touched. (An earlier pass prefilled the length of the half, which made
  the box jump from 8:56 to a full 9:00 on open: the first thing the control did
  was contradict what it had just shown.) A number that cannot be read leaves the
  box open and flagged instead of closing on a length nobody meant, and the box
  closes by itself if the match on the field is swapped or the time starts
  again, so a draft typed for one game can never land on the next. Once the time
  runs the clock is plain text again, so nothing can move the ground under a
  running game. The two stepper tooltips now say "half" too, which is what they
  have always moved.

- **Each field display can now show something different.** Every playing field
  owns its TV page (`/display/1`, `/display/2`, ...), and the host dashboard
  carries a console for them: the console edits the screen of the field the
  host has open, so a tap cannot land on the wrong field and the other field's
  TV is no longer out of reach, and a field operator's display dialog switches
  their own field's TV (switching another field's is refused). Per-field choices
  fall back to the combined value until set, survive restarts and backups, and a
  TV that reconnects lands on the right screen.

- **The projector can be switched between the scores and five other hall
  screens, from either dashboard.** The display has always drawn one thing: a
  flip-score board per field. Between games a hall needs the projector to say
  something else — that the event is paused, whose crest this is, what the clock
  says, where everyone stands, and what is being played next — and the only way
  to get that was to point a laptop at it. The host's side rail and the field
  operator's header now carry a six-way switcher (Scores, Pause, Logo, Clock,
  Standings, Schedule), and the pause and logo screens carry one optional line
  the host types. The choice is an ordinary settings value, not a second
  channel: every screen follows it, and a projector that reconnects lands on the
  right screen. Operators are allowed to switch it, because the person who can
  see the match has gone to half-time is the operator at the field and walking
  to the desk to put "Pause" on the wall is the friction this removes;
  `display.setScreen` is an operator command that writes the settings slice.
  The score board is the default, so a hall that never touches the switcher sees
  exactly what it always saw.

  **The switcher itself was rebuilt, because the names were not enough.** It was
  a native dropdown in the host's side rail: closed by default, so all six
  possibilities sat behind one click, and the six words — "Tabellen",
  "Spielplan", "Spielstand" — are the sort of thing a volunteer cannot tell
  apart before they have seen the projector. The field that was about to change
  was named in faint 12px capitals above the dropdown, and only the field whose
  tab was open could be reached at all. The console now shows the pictures: one
  tile per screen, each carrying a wireframe of what that screen looks like on
  the wall — two score panels and a clock for the board, a wide slab for the
  pause notice, the club crest, the clock face, the table with its header band,
  the running list with its result boxes — beside the screen's name, so the
  choice is made by recognising the screen rather than by trusting a word.

  **The console answers two questions, and it keeps them apart.** "Which field?"
  and "which screen?" were the same kind of square button in the same
  three-column grid, so a two-field hall showed three chips above six tiles and
  the whole panel read as a 3 × 3 box of buttons: the host could not tell at a
  glance which row changed the field and which changed the picture on the wall.
  The field is now a row of round pills under a *Field* label, the screen a grid
  of picture tiles under a *Screen* label, and a line between the two says what
  is on the wall right now — *Field 1 now shows Pause* — so "what is up there"
  and "what I am about to put there" can never be mistaken for one another.

  **The console edits the field the host is on, and says which one that is.**
  The dashboard already answers the field question: the tab at the top of the
  page is the field the host is working on. So the console does not ask it a
  second time — it offers that field and, as the only other choice, *All
  fields*, which puts every TV on the same picture in a single tap (the move a
  host makes when the hall pauses for the presentation and again when it
  starts). The field row follows the tab, and *All fields* does not follow the
  host to the next field: a tap on a screen tile has to change the field the
  host is on, or a tile meant for one field would quietly change both. Fields
  that disagree say so and name each field's picture instead of lighting a tile
  that means nothing. A refused command is now said out loud rather than dropped
  in silence, so a screen that did not move says why. The field operator gets the
  same tiles with bigger pictures and labels, because there is one field to
  choose and the phone is the only thing in the hand.

- **A tagged version publishes its own Windows installer.** Until now the installer only
existed as a build artifact attached to a workflow run, which expires after 30 days and is
only reachable from the Actions tab; getting one meant a source tree, Node.js and
`npm run dist:win`. Pushing a tag (`git tag v1.0.0 && git push origin v1.0.0`, README §12.1)
now builds it and publishes it as a GitHub Release. The workflow runs the same checks CI
runs, because `ci.yml` watches branches and a tag commit would otherwise never be tested,
and it refuses to go on unless the tag names the version in `package.json` — a release
labelled `v1.2.0` that contains a 1.1.0 installer is worse than no release, and the filename
cannot show it. The release notes are the changelog section for that version, extracted by
`scripts/changelog-section.mjs`; a missing or empty section stops the release instead of
publishing a download page with nothing to read, which is what tagging with the entries still
under `## [Unreleased]` used to produce. A suffixed tag such as `v1.0.0-rc.1` is marked as a
pre-release so it never becomes *Latest*. Publishing uses the runner's own `gh`, so no
third-party action is trusted with a token that can write to the repository.

- **English and German.** Settings → Language switches the whole hall at once,
  because the setting travels in the ordinary settings delta: one tap on the host
  and every phone, tablet and projector repaints. Each device can also pick its own
  language without writing to the host, so one phone cannot change the language
  everybody else is reading. German is the point rather than a courtesy: the age
  classes are `U11`..`ELITE`, the presets are named after BDR championships, the
  clubs are `RV <Ort> I/II`, and "Feld" is not the word a sports hall uses for a
  playing surface. Brand terms stay untranslated. See `docs/ARCHITECTURE.md` §6.

- **A manual schedule format: pick the teams, then write the matches yourself.**
  Format → *Manual schedule* keeps step 3 exactly as it is for a knockout — one
  roster per field — and replaces the draw step with a schedule builder: one card
  per fixture, two team dropdowns, a round name and an optional playing field.
  There is no power of two, no byes and no rounds you did not ask for, so three
  teams can play three matches and the same pairing can meet twice. Matches that
  share a round name sit together on the board. The roster is the pool: only the
  teams you pick actually play, and the step tells you who is still unplayed.
  The schedule stays editable while the event runs — the host dashboard gets a
  schedule panel with *Add match*, and each fixture can be re-teamed, renamed,
  re-pinned or taken back off the list. Nothing advances by itself and nothing
  crowns a champion: finishing the last fixture is not the same as ending the
  event, so the host ends it deliberately. `tests/manual-schedule.test.ts`
  holds that line, because the one thing this format must never do is invent a
  result — a side emptied by a roster edit leaves the fixture waiting rather
  than handing the other team a walkover.
- **The team library is now reachable from every roster step.** The picker above
  the roster box was Radball-only, so a manual schedule — the one format whose
  whole premise is picking squads off your own shelf — was the one place you had
  to retype them. It now appears wherever the roster is a list of participants,
  writing `name, club` into the box the same way it always wrote
  `team, player 1, player 2` for Radball. A squad's crest now survives the copy
  into a knockout as well, which it could not before: the generic roster had no
  column to put it in, so the crest column is new and the two- and three-column
  hand-typed form is byte for byte what it was.
- **Creating a match is now two dropdowns and one button.** Each fixture used to
  arrive as a blank card carrying four controls — a round name, both teams, a
  field — so adding a match meant filling in things the format does not need. The
  schedule step now opens with a single strip: pick Team A, pick Team B, press
  *Add match*, and the pair is committed and the strip clears ready for the next
  one, with focus back on the first dropdown so a whole fixture list can be typed
  without touching the mouse. Round and field are still there, one disclosure away
  on the card they belong to, and both default to something workable — a fixture
  added with neither becomes a real match. The pickers sit on one line with a
  "vs" between them instead of stacked, which halves the height of every card.
- **The schedule is a list, not a grid.** The fixture cards were laid out in a
  multi-column grid, so on a normal desk two matches sat side by side and read as
  two independent things rather than as an order. They now run one per row, full
  width, each row carrying its number, the pairing and the move/remove controls
  on a single line — so scrolling the list is scrolling the running order, and the
  ↑ ↓ buttons sort something you can actually see. The quick-add strip is capped
  to the same measure as the list, so the strip and the fixtures it adds line up.
  Below 720px the row stacks again rather than squeezing three buttons and two
  dropdowns onto a phone.

### Fixed

- **The field boxes and the field list show the real teams, not *TBD vs TBD*.** Both read the
tournament the server had in focus when they looked a match's participants up, so a field running a
parked event only ever found `TBD`; the names now come from the same per-field view the match itself
comes from, so every field shows the teams actually playing on it.
- **Groups & rounds shows the places of the tournament whose field is open.** The panel read the live
  tournament instead of the open field's view, so with two custom tournaments running side by side it
  always listed the same final places whichever field tab was selected. It now follows the selected
  field and shows that event's groups, rounds and placement results.
- **Removing a playing field takes the field the desk has selected, not the last one in the list.**
  Field ids are positions, so the old remove button only ever shortened the name list from the tail: with
  matches out, removing the field you were looking at could refuse because *another* field was busy, or
  quietly delete the free field at the end. Removing now deletes exactly that position, moves every later
  field down one and carries its name, match, operator lock, roster/group pins and control token with it.
  The removed field itself has to be free; a busy field after it simply slides up. The same applies to the
  per-row *Remove* in Settings → Fields.
- **Match History now shows the score phases in playing order.** The final whistle comes first with
  a proper tooltip, followed by the score at half-time, the score at the end of regulation, the score
  at the end of extra time (taken from the Verlängerung history entry or the score captured before
  shootout goals were typed, not from the final board), and the shootout. The shootout phase now
  prints the score on the board after the 4-metre goals -- the same board the score buttons update --
  instead of a winner label or the score captured before those goals were typed.
- **Editing the break clock no longer looks like it saved when it did not.** An unparseable entry or a
  break outside the clock's 10-second-to-1-hour range keeps the editor open and explains the problem;
  a command the server refuses now shows the reason instead of silently closing the box.
- **The setup wizard's *Add team* button works again in the groups and field rosters.** The new blank
  row was written to the roster's CSV form, where the parser drops nameless lines on the next render,
  so nothing appeared. The row editor now keeps visible rows locally and only reloads them when the
  CSV changes from outside — a saved setup or a different field tab.
- **A finished Custom Tournament's Statistics now show the teams' final places.** The placement-game
  ranking is archived with the results when the event is filed, so the Finished card's dialog lists
  every decided place instead of numbers derived from wins and names. The `#` column uses the same
  ranking as well.
- **The pause screen shows the game again when a field is running a parked tournament.** The notice
  read the live state, but a parked event's matches live in that field's own state view, so no game
  was found and the screen fell back to the word PAUSE alone. The game, score, break countdown and
  next-match line now come from the field's view, the same one the score board uses.
- **Editing the clock during the break now changes the break, not the half.** The field card shows
  the break countdown at halftime, but tapping that clock opened the match-length editor: it showed
  the length of a half (a completely different number) and its save rewrote the half's length, so
  the break kept counting down exactly as before. The editor now opens on the time the board shows
  and a new `break.setTime` command moves the break's own anchor, keeping a held break held. Just
  like a half, the break clock is editable only while it is stopped: hold it from the field card
  before retyping it. The configured break length in Settings → Scoring → Clock still applies to
  future breaks only.
- **The second half always starts on the configured match length.** An edited clock -- either the old
  break editor or a clock retyped while the first half was paused -- rewrote the period length, and
  *Start second half* reused that value verbatim. That is why the new half could open at 5:15, 4:15
  or 0:30 instead of the configured 5:00. Each match now keeps the half length it was set up with
  (including a length typed into a handwritten schedule before kickoff); the second half restores
  that length, while a clock correction made during play still changes only the half in progress.
- **The change-of-ends choice survives saving and re-loading a setup.** A one-click shelf load
  created the event from the loaded setup but filed it with the wizard's still-empty draft, so the
  setup kept on the host (and later on the Finished shelf) lost *Teams change sides after the
  first half* along with the rest of that draft. The loaded draft is now the one filed. Filing a
  completed event also reads the choice from the event that was actually played, so an older
  Finished card picks it up too.
- **Loading a saved tournament onto several fields keeps each field's fixtures.** The shelf's field
  picker built the create command from the loaded setup but took the field list from the wizard's
  stale on-screen form, so choosing fields 1 and 3 could create the event on 1 and 2 and deal its
  games onto the wrong fields. The chosen fields now travel with the setup, a fixture pin to an
  unselected field is dropped before the command is sent, and mid-event scheduling no longer puts
  this event's fixtures onto a field belonging to a different tournament.

### Added

- **The field card's clock can be edited while the timer is stopped.** Tapping the time in the
  host-style field panel (also on the operator page) opens the same `mm:ss` editor the operator
  screen used to have, with a single tap to set the time left in the half. It is amber while
  stopped, so it reads as editable.

- **The queue marks the match after the one on the field as Up next / Als nächstes.** It gets an
  amber badge and an amber row so the operator can see what to get ready for without counting
  down the list. On a ready match the badge replaces the *Ready / Bereit* badge instead of
  doubling up with it. Works on both the host dashboard and the operator page.

- **A venue device can control without scanning a QR code.** Settings → Security has a new
  *Control without QR* switch (off by default). When enabled, a tokenless browser on the venue
  LAN gets host control on the WebSocket and the matching HTTP APIs, so the *read-only session*
  banner on the operator page disappears and the scoring buttons work. Requests through the
  public origin stay read-only regardless of the switch, and the host PC's loopback admin is
  unchanged.

### Changed

- **Fields are managed in the field list, and tournaments declare where they play.** The separate
  *Fields & tournaments* side panel is gone. The existing *Spielflächen / Playing fields* panel now
  has add/remove buttons, and the setup wizard's field step has a *Play this tournament on*
  checklist. The chosen field ids are stored on the tournament, validated and sanitised, and the
  host dashboard only shows tabs for those fields (falling back to all fields when none are set).

- **Removed the caption under clocks.** The small *"Halbzeit 2/2 · Herunterzählen"* line under the
  time on the host-style field panel and on the score board (local and public) was noise; the
  clock itself and its editable state on the field panel remain.

- **The field queue now sits directly under the control panel on the operator page.** It is its
  own *Feld 1 · Queue (11)* panel below the host-style field card, with one-tap assignment. The
  side rail keeps only the Display screen and Recent actions sections.

- **The clock button always reads *Timestopp* / *Zeitstopp*.** It still switches between pausing
  and resuming — the icon shows which action it will take — but its label no longer changes to
  *Pause* while the clock is running. While the match is stopped it now carries the same amber
  colour as the paused clock on the wall.

- **The field operator page shows the host dashboard's exact field panel.** The main area now
  renders the same `FieldCard` as `/host` — the *Feld 1 · Match 1 · Match 1* header, score block,
  scoring buttons, clock and field action buttons — instead of a separate operator-only layout.
  Its actions open the same assign / correct / override / unassign / finish dialogs. The queue and
  display panels remain beside it, and the duplicate page header was removed.

- **The field operator page now uses the host page's panels.** Its header is the same field
  title bar (*Feld 1 · Match 1 · Match 1*), and its side rail holds a single panel named after
  the field (*Feld 1* / *Field 1*) with three sections: the queue (*Queue (11)*, with one-tap
  assignment), **Display screen** and **Recent actions**. It is visible on phones too instead of
  hiding behind the shortcuts toggle. The operator's Display screen section never shows the
  *Public website* setting, even for an admin; the host page still does.

- **The operator's scoring buttons are wider raised rectangles.** They now use the same shape
  and treatment as the field controls on the host desk, with a comfortable minimum width and
  wrapping rows, so an increment is easier to find and hit on a phone.

- **The pause screen no longer shows the display tools in the bottom corner.** The field
  switcher, contrast and fullscreen cluster is only rendered on the score board; a pause
  notice (or any other single-message screen) now keeps the whole frame to itself.

- **Reaching the end of the first half no longer starts the break by itself.** The clock now
  stops at zero and waits: the hall decides when the teams change over. The existing **End 1st
  half** button is the only way into the break, and once it has been pressed the main control
  becomes **Start second half**. The resume button is disabled while the clock is out of time.

- **The clock's resume button is now called *Timestopp* / *Zeitstopp*.** Both translations of
  `action.resume` were changed together, so the host dashboard and the operator screen use the
  same wording in English and German.

- **The display's schedule leads with the games being played now.** The running
  order used to be one long table, so a hall viewer had to hunt for the current
  game among the finished ones. A "Right now" band above the table now names the
  teams, field and live score of every game on a field, and their rows in the
  table are tinted so they stay findable when the band scrolls away.
- **All three clock styles show what is on the fields.** The hall clock listed
  the running games under the time, but the other two dresses dropped them —
  a clock screen that said nothing about the hall it hangs in. The digital
  clock prints the same running-game rows under its readout as the hall clock
  does, and the wall clock stands them beside it: the first field's game in a
  card on the left, the second's on the right, the face staying dead centre
  whichever sides are empty. Every game reads the same way in all three styles:
  the field's name sits over its box, one team name flanks each side of the
  live score, and the game's own clock runs centred under it — and on a wall
  too narrow for three columns the wall clock's games stack under the face
  instead.

- **The wall clock is drawn like a wall clock.** The analog clock screen was a
  circle with twelve dashes and three sticks through the middle — no numbers, no
  minute track, nothing for the eye to anchor on — so at projector size it read
  as a sketch rather than a clock. The face now carries the hours as numerals, a
  thin tick per minute on the rim with the hour marks bolder, and hands with the
  short tails a real clock's hands have on the far side of the pin; the centre
  pin picks the second hand's amber up. The clock tile in the display screen
  picker shows the same idea in miniature, hands at ten past ten so both are
  clear of the numbers.

- **Filing a team in the library needs only a name.** The two players were
  required everywhere a squad could be entered — the add form, the edit form and
  every row of a pasted list — so a host who wanted to file a squad before its
  duo was known had to invent names or not file the team at all. The name is the
  only required field now, in the form ("Optional — the two players can be added
  later") and in the bulk list, and the table shows a dash for a squad whose
  players are still open. What is typed is what is stored: a half-known pair
  reads as "Anna & —" instead of being refused, and a squad filed without its
  players survives the restart instead of being silently deleted by the snapshot
  sanitiser. A Radball tournament still asks for the pair when the squad is
  copied onto the roster — that boundary is the competition rule, not the
  library's.

- **Starting is faster: the launcher rebuilds only what changed, and a fresh
  bundle no longer drags in the build toolchain.** `Start-Scoreboard.bat` used to
  run the full install check and the full `npm run build` whenever anything was
  out of date — an edit to one page cost a server build that had nothing to do
  with it. The build check is per side now (`scripts/needs-build.mjs client` /
  `server`): a frontend edit rebuilds the client, a backend edit rebuilds the
  server, and a shared one rebuilds both. The checks also run before any install,
  and a start that finds the bundle fresh installs only the three runtime
  packages (`--omit=dev`) instead of the full dev toolchain — Electron,
  electron-builder and Vitest — which turns the first start on a venue PC from a
  minute or more of downloading into a few seconds. A start that finds the bundle
  stale still installs everything the build needs, so the flow heals itself.

- **The server build is incremental, and it still rebuilds when it must.**
  `build:server` runs `tsc --incremental` through a small wrapper —
  `scripts/build-server.mjs` — because an incremental build trusts its buildinfo
  blindly: when the buildinfo says "up to date" tsc emits nothing even if output
  files have gone missing, and the launcher would then "successfully" rebuild
  nothing. The wrapper drops the buildinfo whenever the entry point it vouches
  for is gone, which turns that case back into a full emit, and it stamps
  `dist/server` after every successful run so a rebuild that had nothing to
  emit — a source mtime that moved without its content changing — still re-arms
  the launcher's check instead of leaving that side stale on every start. The
  launcher's staleness stamp for the server side is the newest file under
  `dist/server` rather than one fixed file, because an incremental emit
  rewrites only the files that changed.

- **The desktop app shows a window while the server boots.** The packaged shell
  used to create its first window only after the embedded server had finished
  starting, so the better part of a second of double-click read as nothing
  happening. The host window opens onto a dark placeholder immediately, and the
  dashboard loads into it the moment the server is listening.

- **The QR library loads when it is first used, not at boot.** Rendering QR codes
  still happens locally; the ~75 ms the module cost every server start now lands
  on the first dashboard load instead, which is the moment the first QR code is
  actually wanted.

- **The two group tables in the 10-team tournament tree are league tables now,
  not two columns of numbers in a wide box.** The card that holds a group is as
  wide as the panel it sits in, and five rows of names stretched across it left a
  void the eye read as a mistake: the goal difference and the points sat in the
  far corner, and the strip above them named only those two, so the table looked
  like a layout that had given up halfway across. The width now carries the
  group's own figures — **played, won, drawn, lost, goal difference and points**,
  the same columns, in the same short labels (MP, W, D, L, GD, PTS) and with the
  same tooltips, as the official table on the Standings page, so the two read as
  one table at two sizes. The header strip names every column across the whole
  width, the position is a plain label in the table's own index column instead of
  a filled chip that read as a button, and the two squads that go through carry
  the mark on the position *and* on the points — the position is what a volunteer
  is told, the points are what they check. The table keeps the width its labels
  need and the card scrolls it sideways on a phone, the way the official table
  does; on the hall screen and the host's laptop there is nothing to scroll.
  Nothing else about the tree moved: same panels, same cards, same final-phase
  ladder, same position wires, same data.

- **The Platz-Bedienung is a referee slate that fits the device in your hand, not a
  stretched phone screenshot on a PC.** The old layout was one centred 860px
  column whose player cards flexed to fill whatever height the window offered, so
  the same empty rectangle sat inside each card on every screen — a phone had a
  void between the score and the +1/+2/+3 row, a laptop had two enormous blank
  boxes, and a phone held sideways cut the transport off below the fold. Bands are
  now sized by their content and centred, so leftover height becomes breathing
  rhythm. A wide screen (from 1180px) grows the main column and adds a right rail —
  the same side, and the same width class, as the host dashboard's — carrying the
  keyboard legend permanently instead of behind a toggle, plus the next ready
  match; the rail collapses behind the existing toggle on narrow screens. A short
  landscape becomes a two-column compact slate (cards left, clock and transport
  right, 46px keys), and short portrait windows tighten instead of scrolling. The
  field name and round clip instead of wrapping mid-word, the header keeps its
  badge cluster on one line, and **Undo/Redo are real buttons now** — the operator
  spec always listed them, but they existed only as the U and R hotkeys, which a
  phone in one hand cannot press. Nothing else moved: same routes, same commands,
  same 44px floor, same dark/light themes, same mark-plus-label states.

- **On a PC the Platz-Bedienung now fills the screen instead of floating in it.**
  The first pass left the wide layout as a centred island: the bands stopped at
  roughly two thirds of the window height, the rail panels floated in the void
  beside them, and a 1920px monitor showed two thirds empty screen. The console now
  takes the viewport. The clock band grows to absorb the height the cards do not
  need — a tall bordered well with the largest numerals on the screen and −1m/+1m
  centred beside them — and the rail gains a third panel with the match's own
  scoring log (time, player, delta, running score, newest first), the same rows the
  host's field card already shows for the same match, so the desk operator can see
  what was scored and when without leaving the operator screen. The panel absorbs
  the rail's leftover height and scrolls internally; below 1180px the rail stays
  behind the existing toggle and carries all three panels with it. Tall phones
  (701–860px) compress only their rhythm so a hint line can never push a control
  off the screen, the lock and read-only panels flow inline instead of stacking in
  a short landscape, and read-only sessions sit on one screen in both orientations.

- **The documented Node floor is 22.12, up from 22.5.** The floor is set by npm, not by
  the app: Node 22.5 to 22.11 bundle an npm that cannot install this project (below), so
  the version the README asks for, `engines.node` and the launcher's own check all say
  22.12 now, and `Start-Scoreboard.bat` says why when it finds something older. 22.12 is
  also the oldest release `oxlint` accepts, which is what the install warning on 22.5 was
  about.

- **README §3 opens with the one-command Windows start.** `Start-Scoreboard.bat` was the
  fastest way to a running scoreboard and the manual never mentioned it, so a Windows user
  downloading the repository had to find the file, guess what it would do and learn from
  the source. Section 3.1 now says exactly what the starter checks, installs, builds and
  opens, that the first start needs one internet connection, and which flags it accepts;
  the manual route and the desktop build follow it as 3.2 to 3.4.

- **The manual schedule's match creation is its own step.** It used to share the
  *Spielplan* panel with the clock, the scoring buttons and the auto-assign
  switches, so the host picked their fixtures underneath a wall of unrelated
  controls. The format's wizard is now seven steps rather than six: *Veranstaltung,
  Format, Plätze, Teilnehmer, Spielplan, Match, Übersicht* — the fixtures on their
  own step, and the duration, scoring and next-match behaviour on the one after.
  Every other format keeps its six steps and is untouched. `lastStepOf(format)` is
  the one place the count lives, and everything else reads the ceiling from it,
  so a format gaining a step is one change rather than seven.

- **`PORT` now reaches the backend, not only the dev proxy.** `npm run dev` binds
  the backend to the port persisted in the settings while `vite.config.mts`
  proxied `/api`, `/logos` and `/ws` to `PORT` or 3000 — on a checkout whose
  settings say 3051, every dev-client request went nowhere until `PORT=3051` was
  set by hand and silently ignored anyway. The backend now honours `PORT` for
  the dev session (never writing it back into the persisted settings), so
  `PORT=3051 npm run dev` points both halves of the stack at the same server.

- **Roughly one hundred interface strings that nothing could ever show are
  gone.** The catalogue carried 97 English keys — and their German lines — that
  no code references: leftovers from removed screens and renamed features
  ("Firewall & connection check", "Back to the host dashboard", print
  navigation, …). TypeScript derives the key set from the English catalogue, so
  a key that *is* used somewhere is a compile error, and the catalogue came
  through the sweep at 3075 lines.

### Fixed

- **Match history no longer prints a fourth, derived score.** A game decided by a 4-metre shootout
  showed the final score, the half-time score, the second half *and* the shootout. The second half
  was a computed `regulation − half-time` pair that repeated points already in the final score; it
  is gone. The row now shows the final score, the half-time score, a played extra time when there
  was one, and the shootout.
- **A stale field QR no longer leaves a local device in a read-only session.** Loading a tournament
  rotates the operator tokens, so a phone that scanned an earlier event's code was told its link
  was invalid and stayed a spectator. The browser now drops that dead token and reconnects with
  none, which on the venue LAN is full host control; through the public origin it stays read-only.
- **A game on Field 2 no longer shows up in Field 1's queue.** A match already sitting on a field
  belongs to that field alone. The queue had been falling back to the roster-based home-field
  guess even for assigned matches, so a custom tournament's final-round game could be listed under
  both fields when its teams were registered on Field 1.
- **A manual schedule starts with its first fixture again.** Old field pins saved in a setup could
  decide which game was loaded on the field (e.g. Game 3 instead of Game 1) and left every other
  fixture pinned to Field 1, so the queue showed several *Scheduled* rows and the *Up next* marker
  landed in the wrong place. Loading now drops the stale pins and deals the fixtures onto the
  chosen fields in the host's order: the first game is on the field, the second is *Up next*, and
  the rest wait as *Ready*.
- **A manual schedule only offers the fields it plays on.** The per-fixture *Field* dropdown and
  the *Participants* / *Draw* field tabs in the wizard now list just the fields selected in
  *Play this tournament on*, instead of every field configured on the host. Unchecking a field
  also clears any fixture pins that pointed at it. The host dashboard still shows all configured
  fields.
- **The button that edits a saved tournament now says *Modify* / *Bearbeiten*.** It opens the
  wizard to change the setup; it never only renamed it, which is what the old *Rename* label
  suggested. The separate pencil icon keeps the *Rename* label for the actual rename action.
- **Fields with a parked tournament are no longer marked *Not used by this tournament*.** The badge
  now resolves the event from that field's run, so a field playing a background event shows its
  name instead of being mistaken for an unused one. The host tabs, the field list and every
  `/display/<n>` screen read the parked run's own current match, so all fields keep showing their
  games while a different event is in focus.
- **Choosing one of three fields no longer hides the others or leaves old tournaments on them.**
  The host dashboard always shows every configured field, with a *Not used by this tournament*
  badge on the ones the current event does not play. Fixture pins and home fields saved in a
  setup are moved onto the chosen fields when it loads, and the old per-field run bank is cleared
  so a field cannot keep showing a replaced event. **Every participant now gets a home field**
  inside the chosen set — previously one without a saved field was left unassigned, so the queue
  only showed the one match sitting on the field and the rest appeared just in the schedule.
- **Loading a tournament no longer rewrites the host's playing fields.** `tournament.create`
  rejects `fieldNames` in its settings and never applies names from the setup; existing fields are
  left exactly as the host made them. The wizard's field step is now read-only apart from the
  *Play this tournament on* checkboxes, and its `fieldIds` must name fields that already exist.
- **Field numbers follow the field list after adding or removing a field.** Names that are just
  the built-in *Field / Feld / Platz N* labels are renumbered to their new positions, so removing
  field 1 no longer leaves "Field 2" sitting on field 1. Names the host typed are kept as they are.

### Changed

- **Verlängerung and 4 Meterschießen are available in every game.** Both sit in the field card's
  control row beside Zeitstopp / Start, and the match-end dialog offers them as optional panels too,
  regardless of format: *Verlängerung* records extra-time goals in any
  level match (stored on the match, with older custom-tournament snapshots migrated) and re-bases
  the clock on one half, which counts down from there while whole-match time keeps accumulating.
  It is only offered once the second half (or a one-half game's only half) reads 0:00 — the button
  and the engine share the same rule, so it cannot be used early;
  *4 Meterschießen* opens a shootout-winner pick. A tied game can also be finished straight away by
  picking a winner — no Verlängerung or shootout is forced — but a tied place is never recorded as
  a draw. Radball decision matches keep their official 4-metre attempt panel.
- **The field boxes at the top of the host dashboard are proper score sheets now.** Each one reads
  field, matchup, score and clock in one glance, with the operator and tournament below a divider.
  A running box is tinted green, a paused one amber, an idle one dashed, and the selected one keeps
  the brand edge; the state badge still spells out the state in words.
- **No QR code is needed to control the scoreboard any more.** Every device on the venue LAN
  gets full host control as soon as it opens a page; the *Control without QR* switch and the
  `allowOpenControl` setting are gone. The field QR links still work, but they are optional.
  Requests through the public link remain read-only spectators, and a `readOnly` hint on a
  display still downgrades that screen. Treat the venue WLAN as trusted.

### Fixed

- **Changing sides now keeps the score buttons and the leading marker with their team.** The swap
  only turned the two name cards around, so the buttons underneath still scored for the other
  team, and the green lead stayed on the old side. Every score view now uses the same swapped
  order and keeps each team's canonical A/B side for commands and the lead.
- **Reset restores the full half time again.** An edited clock or a recorded Verlängerung left a
  shortened period length behind, so Reset came back with a random short clock — and the next
  second half started short for the same reason. Reset now clears the extra time and restores the
  configured match length (the host default, or the Radball competition length) before zeroing the
  clock.
- **Controls on Field 2 work again when one custom tournament spans two fields.** Commands aimed
  at a background field were executed but their match delta was suppressed, so the desk kept
  showing the old score and the buttons looked dead. The background-field update now carries the
  changed match (and related slices) in its delta.
- **Loading a tournament onto one field now removes parked runs that needed it.** A custom
  tournament spanning Fields 1 and 2 used to stay parked on Field 2 when a manual schedule took
  over Field 1, where it could no longer function. All copies of that run are now cleared;
  tournaments on disjoint fields keep running in parallel.
- **The Tournament page offers a *Complete tournament* button once every fixture is decided.** A
  manual schedule never completes itself, so finishing all its games left the event RUNNING and
  nothing reached the Finished shelf. The one press that marks it complete and files it now sits
  next to the shelf tabs, instead of only in Settings.
- **A completed event parked on a non-focused field now reaches the Finished shelf.** The
  auto-filing check only watched the tournament currently in focus, and `setup.finish` always
  filed that one too. Both now consider every field run and target the field holding the finished
  event; the shelf change is included in the background-field delta so every screen sees it.
- **The operator's scoring keys now fill their team's half of the field card.** The +/− buttons
  kept their 44px minimum and sat bunched at the left, leaving most of the half empty. They now
  share the column evenly, so two, three or four configured keys nearly fill the half and stay
  easy to hit one-handed.
- **The score display no longer has a control box in the bottom corner.** The floating cluster
  with *All fields*, the field buttons, the contrast and fullscreen toggles covered part of the
  board on a TV. The display is a read-only screen again: switch fields by opening `/display`,
  `/display/1` or `/display/2` directly, and set brightness/invert from the host or the browser.
- **A field operator can change the clock style again.** The *Clock style* selector in the
  operator's Display panel sent the host-only `settings.update` command, so every choice was
  refused with *Only the host interface can perform this action.* It now sends a dedicated
  `display.setClockStyle` command with operator permission, like the screen switch beside it.
  Spectators are still refused, and invalid styles are still rejected by validation.
- **The wall clock no longer hangs a lone game off one side.** With only one field in use,
  the game's standing sat on the left and left the right half of the wall empty, which read as
  a broken board. It now moves under the clock face; with two fields in use the standings still
  sit one on the left and one on the right. The narrow-wall fallback now really stacks the face
  above the games instead of pushing it into an implicit side column.
- **A restored match can no longer keep a short break clock.** Restoring or loading a snapshot
  only cleared the running anchor at HALFTIME; it did not restore the invariant that the first
  half is over and the match's elapsed time is one full half. A stale value could therefore
  start the second half at 0:33. Load now repairs that (and a base ahead of the accumulator),
  and `match.startSecondHalf` refuses a match already in its second half.
- **The second half no longer starts with a random amount of time left.** Timers are anchors:
  the server stamps `anchorAt` from the host PC's clock, but every browser interpolated with
  its own `Date.now()`. A tablet whose clock was 2:48 ahead started a five-minute half at
  2:12, and one 4:30 ahead at 0:30 — which is why it looked device-dependent. The `serverTime`
  already carried on hello, timer, pong and delta messages is now turned into a clock offset
  and used by every clock hook (including the wall clock and break countdown) on both the
  local and public sites.
- **`match.setTimer` no longer rewinds a running clock.** It replaced `anchorAt` with a fresh
  timestamp without folding the already-played segment into `elapsedMs`, erasing that time and
  delaying auto-expiry by the same amount. The elapsed segment is now folded in first, using
  the engine's `now`.
- **A stale running anchor cannot eat the break.** `startSecondHalf` now stops the timer before
  taking the new half's base, so a leftover `running` flag can no longer fold the break into
  the clock (2:48 of break → 2:12 left, 4:30 → 0:30).
- **The public spectator clock reads the correct second half.** The projection dropped
  `periodStartElapsedMs` and hydration hard-coded it to zero, so a public board showed 0:00
  for the whole second half. The field is now published and used; older agents default to zero.
- **The public site no longer gets stuck on "Public API unavailable / Connecting…".** The
  read-only client stored the browser's native `fetch` as an object method, so calling it bound
  the wrong receiver and threw *Illegal invocation* on the first request; the error was swallowed
  into a generic offline message. `fetch` is now wrapped in an arrow, transient failures are
  retried with a short backoff, the loading state keeps the navigation visible and offers a Retry
  button, and the Worker tolerates an older agent that has not published the new display setting.

- **Editing a paused clock now lands on the number typed.** The operator box asks for the time
  left in the current half, but `durationForTimeLeft()` added the time already played only once
  to the *whole-match* total, which the engine then splits across two halves — so with 2:38
  played, typing 5:0 came back as 3:41 and 4:00 as 2:41. The played time is now restored once per
  half. The seconds field also stopped fighting the typist: the editor no longer appends a zero
  mid-entry (which turned `5:05` into an invalid `5:005`); one digit after the colon keeps the
  phone shorthand (`6:3` = 6:30), two digits are taken exactly.

- **The public site now follows the host's language.** `useI18n()` read the language from the
  local `live` client only, which the spectator site does not have — so every public screen fell
  back to English even when the host had switched to German. The public snapshot's language is
  now bridged into the shared hook, so all spectator screens repaint together when the host
  changes it (a device's own saved override still wins, as on the local app).

- **Public standings now show the groups and their real names.** The mirror published the
  tables but not the group or phase identity, and hydration put every competition into a fake
  Radball slice with no phases — so the public standings screen said *No groups in this
  competition yet* while the tables were in the snapshot. Group and phase metadata is now
  projected and hydrated into `custom` for custom tournaments and `radball` otherwise; older
  snapshots still fall back to a single generated phase instead of a blank page.

- **Results: the top blocks are spaced apart again and the `#` column starts at 1.** The
  generic results page used a plain scroll container, so its header sat flush against the
  first panel while the Radball branch used the 16px stack; both branches now use the same
  stack. The results builder also reserved places 1–3 unconditionally, so a running event
  with no champion yet numbered its first participant "4". It now fills the first free
  places, leaving 1/2/3 to a decided champion, runner-up and third-place winner.
- **A custom tournament no longer strands the next round on a field.** When a
  group's ranking is held back — because a level group is waiting for its
  4-metre shootout, or because a corrected group game was reopened — the games
  reading that group's places stay "vs TBD" until it is settled again. The
  warning now appears on the games and results tabs as well as the host desk,
  the standings name the group that needs a shootout, and a game that loses a
  side is taken off its field instead of sitting there half-finished.
- **A corrected game no longer disappears from match history.** Correcting a
  finished score deliberately reopens the match so its winner can be confirmed
  again. Its history row now stays put with the new score and a "needs finishing"
  marker, and the row's button becomes "End match" so it can be closed right
  there. The game also stays in the "already played" block of the games tab.
- **Saving a custom tournament no longer claims it has no participants.** The
  shelf's roster check still read the per-field rosters, which the custom wizard
  never fills -- its teams are typed into the groups. A complete custom setup
  was therefore refused with "at least 2 participants" on save, and dropped
  again when the shelf was read back from disk. Both checks now count the group
  rosters, and the load list shows the right participant count too.
- **The host desk now puts live work first.** The next ready match stays in
  the side rail, QR links start collapsed, and both field tabs show their clock
  and connected operator. The two finish actions now say whether the host is
  choosing a winner or finishing from the score; dashboard scoring targets meet
  the 44px touch floor, and the statusbar keeps routine health cues separate
  from diagnostics. Display labels use the documented type step, and the error
  fallback follows the selected theme.
- **Tournament status highlights follow the scorer's-table borders.** Shootout,
  standings, schedule and selected-row states no longer use thick one-sided
  accent bars; their full borders, labels and fills preserve the state cues.
- **A crash on one screen no longer blanks the whole screen.** There was no
  error boundary: a single render error took the entire page down to a white
  wall, with no way back except a reload nobody was there to perform. Every
  screen now falls back to a bilingual "display error / reload" panel instead.
  Alongside it, the three dereferences a weird state could reach were made
  null-safe: the host dashboard's activity feed and a dialog standing open on
  a field another device removed, and the landing page's field names when a
  restored backup carries a match naming a field no state has (the restore
  now drops that ghost at the source, too).
- **An app update no longer risks blanking the spectator walls.** The new
  build's service worker forced every open screen to reload immediately — and
  if the backend was restarting at that moment, the fresh page could not load
  its assets, replacing a gracefully reconnecting wall with a blank one. The
  reload now waits until the server answers before switching over.
- **A failed save is no longer silent.** Snapshot writes that fail (disk
  full, drive removed, file locked) kept the event running with the failure
  visible only in a console. The host now gets a toast the first time a
  streak of failed saves begins, and a restore whose snapshot cannot be
  written is refused outright — swapping the previous state back — instead of
  answering "ok" while the disk keeps the old tournament.
- **One scoreboard per data directory.** Starting the app twice on the same
  data (double-clicking the bat twice looks exactly like "it didn't open")
  silently produced two working scoreboards on :3000 and :3001 fighting over
  one database. A lock file now refuses the second start with a readable
  error (`--allow-multiple` for the deliberate exception), and a dead
  holder's stale lock is taken over rather than blocking forever.
- **Closing the bat's console window with ✕ now saves.** The window close
  (and Windows logoff) killed the process inside the save debounce, losing
  the last seconds of score changes. SIGHUP now flushes like Ctrl+C does.
- **Prototype-keyed ids can no longer corrupt the process.** A legal command
  such as `team.update` or `setup.save` with id `"__proto__"` used to write
  onto `Object.prototype` itself or file a phantom, undeletable shelf entry
  whose label then blocked its name forever. Ids are refused at the wire, the
  engines look entries up as own properties, and a hand-edited backup file
  loses its ghost keys on restore instead of poisoning the records.
- **Bracket and competition guards for out-of-order admin actions.** Re-pairing
  a Radball fixture by hand (or un-pairing it into a silent cancellation) is
  refused — the competition owns those pairings; cancelling a fixture that
  already feeds a played round is refused like reset and correction always
  were; shrinking the fields under a pinned Radball group is refused instead
  of quietly dissolving the one-group-per-field structure; a bracket draw
  order is treated as an instruction (unknown ids, duplicates and wrong
  lengths are refused rather than becoming silent byes or a fresh draw); a
  shootout can only be recorded while its match is actually running; and
  completing a tournament with unresolved tie decisions is refused instead of
  publishing a championless sheet that flips back to RUNNING on the next
  result.
- **Smaller robustness fixes.** A non-number `autoBackupIntervalMin` in a
  hand-edited state file used to arm the backup timer every millisecond; 200
  idle WebSocket sockets from one device could hold every slot against real
  screens (per-IP cap of 16 now applies, host PC exempt); two manual backups
  written in the same second shared one filename and could tear each other's
  file; and the client-side file pickers cap what they read into memory so a
  mis-picked huge file cannot strangle a low-RAM tablet.

- **Correcting a finished knockout match re-derives the bracket.** `match.correct`
  on a FINISHED match un-finished it — cleared the winner, reopened the state —
  but never walked the tree afterwards, so a corrected semifinal left the final
  holding the team that had *lost*. The host could then start the final with the
  wrong side in it, and correcting a decided final left a COMPLETED tournament
  with no champion until some unrelated event happened to re-run completion.
  The correction path now resolves the bracket and re-evaluates the tournament
  the same way `match.reset` always has. A regression test replays exactly that
  semifinal.

- **Removing a playing field now reaches every connected screen.** The engine
  marked the field as changed, but a removed field has no live entry to send, so
  `buildDelta` dropped it silently and the delta protocol had no way to say
  "gone": every dashboard, display and operator page kept the ghost field —
  tabs, queues, dead links — until the browser happened to reload. `Delta`
  carries `removedFieldIds` now, the client deletes on it, and restoring a
  backup or wiping the tournament reports whatever vanished the same way, so
  no wholesale replacement leaves ghosts behind.

- **Adding a Radball team over the wire works.** `participant.add` validated
  `players` and `logo` — and then the dispatcher built the engine call without
  them, so every Radball add failed its own two-players rule and a crest was
  silently dropped on every other format. `participant.update` strips `logo` no
  more: the engine has always applied it, the validator just threw it away
  first. The roster validators also refuse at the engine's own ceiling
  (256 participants) instead of letting 512 through to a mid-apply error.

- **A manual schedule keeps preloading after a team's first game.** The busy
  check that keeps a team off two fields at once counted *finished* fixtures —
  which keep their field — as still occupying the team, so once Team A had
  played on Field 1, no later A fixture was ever auto-preloaded again, for the
  rest of the event. Only live and assigned fixtures occupy a team now, the
  same set the live assignment guard has always used.

- **Renaming a manual-schedule round moves the whole queue with it.** The
  rename renumbered every match after the new boundary, but only the renamed
  one was marked on the mutation — the delta kept the old `round` values on
  the wire and clients sorted their queues by numbers the server no longer
  had, until a full reload quietly fixed it.

- **A qualification final round produces a fixture for every pair.** The
  ranking-matches mode drew its round names from a fixed four-entry list, so
  an event with more than eight qualifiers silently stopped generating
  matches — five teams qualified, four fixtures. Names are generated from the
  pair index now (5th, 7th, 9th, …), so any qualifier count works.

- **Reactivating a cancelled Radball fixture reopens its group.** The
  CANCELLED branch of `match.reset` re-derived the bracket and stopped there,
  leaving the standings marks and qualification stale until the next
  unrelated recalculation — and it unlocked the fixture, discarding the pin
  that keeps Radball groups from being re-derived. It recalculates now and
  leaves the pin alone.

- **The standings no longer re-announce themselves.** `recalculateRadball`
  captured each team's previous standing *after* it had already replaced the
  tables with fresh, unmarked rows, so every recompute of a completed group
  read "open" as the before-state: one goal anywhere re-fired the other
  group's TEAM_ADVANCED and TEAM_ELIMINATED lines into the audit log and the
  activity feed. The previous marks are read before the replacement now, so
  only genuine transitions are announced.

- **A refused command no longer fails silently.** The server answers a refused
  action only through the command's ack — no notification is broadcast — so
  the buttons that never looked at the result left the host staring at an
  unchanged screen: generate bracket, auto-assign, demo, complete tournament,
  the backup switch, the operator's clock toggle. They all surface the refusal
  now, and the reset dialog stays open with the typed text when the
  confirmation is mistyped instead of closing on a no-op.

- **The setup wizard parses each roster once per keystroke instead of three
  times.** The effective setup, the field badges and the library picker each
  re-split every CSV blob on every character typed. The parsed rows now feed
  all three, and the one CSV splitter the two files shared lives in one place.

- **The hall reads German where the pages hardcoded English.** About twenty
  strings across the host dashboard, the print sheet, the standings, results,
  the Radball decision card, the World Cup page, the QR panel and the
  shootout panel are in the catalogue now, with proper German — including the
  10-team page's champion banner, which claimed "all ten places assigned"
  even for a twelve-team event and now names the real count.

- **The WebSocket sends to a stalled client are bounded.** A phone whose TCP
  window wedges keeps answering pings at the OS level, so nothing reaped it —
  but its send buffer grew for the whole event. A socket holding more than a
  megabyte of undrained deltas is dropped, and its own reconnect + resync
  does the repair.

- **A retried tap no longer pays twice.** The de-duplication lookup ran after
  the rate token was spent, so a double-fired command over a flaky connection
  both got its cached answer and pushed a burst of score taps closer to the
  ceiling. Retries are answered first now, tokens spent on new commands only.

- **The SQLite audit log prunes itself.** The JSON driver self-compacts, but
  the SQLite driver — the one normally in use — kept every row of every past
  event until someone clicked Prune. The retention policy runs at startup and
  hourly now, for both drivers alike.

- **The cross-site defence covers reading as well as writing.** The Host and
  Origin anchor guarded only mutating methods, so a DNS-rebound page on the
  host PC — same-origin for the browser by construction — could *read* the
  admin side: `GET /api/links` answers with the admin token and every
  operator token. The anchor now applies to every `/api` method, and the
  WebSocket upgrade applies it too: a browser cannot open a socket without an
  Origin, and one that names a host the server does not answer for is refused
  before it can be greeted as admin. Reading a logo from the folder also
  refuses symlinks now, the rule the listing already applied, so the served
  set and the documented one agree.

- **A damaged SQLite file falls back without holding it open.** The handle
  stayed open across the fallback to JSON, which on Windows keeps the file
  locked against a later repair or delete.

- **A restore body is the only large one.** The 12 MB body limit sat on every
  POST route; everything except the backup restore now stops at 256 KB, the
  same cap WebSocket commands have, so one LAN peer cannot feed megabyte
  bodies to the single event loop that also scores the hall.

- **The desktop shell follows a network change.** The navigation guard and
  "Copy join address" froze the LAN address at startup; an IP re-assigned
  mid-event sent every in-app navigation to the system browser and copied a
  dead URL. Both read the server's live network info now, and a host window
  whose first load fails shows a readable error instead of the boot page
  forever.

- **The diagnostic scripts fail loudly instead of hanging.** `smoke-radball10`
  and `queue-trace` waited on `open` with no error handler, so a wrong URL
  meant a silent hang; both time out with a readable message, and
  `queue-check` names a missing build or an error response instead of
  throwing a stack.

- **Empty states say what they are.** The World Cup page's explainer counted
  an empty group as one team; a failed logo fetch is no longer cached as "no
  logos" for the whole session; and the one test whose title claimed more
  than its assertions now says what it does.

- **The host dashboard's status bar keeps its rows together.** The bar at the
  bottom of the host page was one long queue of items that wrapped wherever the
  width ran out, and a narrower window spent its second row on a single
  stranded item — "Uptime 1 min" on a line of its own — while
  "state #… / updated …" sat right-aligned on a third. The live items, the
  faint diagnostics and the state group are separate groups now that move to
  the next line as blocks, and wrapped rows pack from the left instead of being
  stretched edge to edge, so every row reads as one sentence rather than two
  unrelated clusters of text. The German interface fits on one row on a
  1920×1080 host as well: the save state reads "Gespeichert" instead of the
  page-length "Alle Änderungen gespeichert", and the state group is translated
  now — it was hardcoded English ("state #…, updated …") in every language.

- **The links under the QR codes on the start page were folded over five and nine
  lines.** A URL is one long word, so a browser breaks it wherever it runs out of
  room — through a hostname, through a token — and the address under each QR code
  in the gallery came out as a wall of fragments: a link with the host's token in
  it took **nine** lines, and the tile it sat in grew taller than the screen it
  was on. Three things changed. The address now breaks at the places a person
  would break it — after the scheme, after each path segment, before the
  fragment — and never mid-word. The gallery asks for tiles twenty rem wide and
  takes as many as fit, so the narrow rail gets one roomy column instead of two
  crushed ones, and the address has the tile's whole width with the *Copy link*
  hint underneath it rather than stealing a fifth of the row. And the address in
  a tile is one or two lines: the host's own link, the longest of them, is two.
  The side rail is no longer than it was — the tiles lost more height to the
  shorter addresses than the single column cost. The same component is used for
  the QR dialog on the host dashboard and for each field's operator code, and
  both are fixed by the same change.

- **The league's tournament tree was laid out around a phase band that was twice
  as wide as the groups under it.** A phase's groups are lanes that *stack*, one
  under the other, but the band's width was the **sum** of their widths: with two
  groups the "Group stage" header stretched over twice the space the groups
  occupied, and the next phase — the final round — stood a whole band's worth of
  nothing further to the right. The band is now as wide as its widest lane, the
  lanes are centred in it, and the tree closes up: a two-group Radball league is
  a third narrower on the poster than it was, and the final round sits where it
  belongs, next to the group stage it is fed by. A group with fewer fixtures
  than its neighbour no longer hangs off the band's left edge.

- **The qualification chips did not line up with the fixtures they came from.**
  A chip is the leaf a team's path leaves the tree by, and it was drawn across
  the lane's whole width — 46px further left than the fixtures above it, reaching
  into the round gutter the labels live in. A chip now starts and ends where the
  fixtures it qualifies from start and end, so "these teams are through" is
  read off the same column as "these are the games".

- **The round tick in a lane's gutter was glued to the lane's own border.** The
  gutter is 46px wide and the tick was drawn at the lane's very edge, 18px from
  the fixtures it labels, while the lane's header sat 12px in. The tick's box
  now comes from the layout, like everything else on the poster, and sits in the
  gutter where the layout says the gutter is.

- **The Final lane said "Final" twice.** A lane whose header already names its
  single round — the Final lane is both — drew a round tick that repeated the
  header's own word, and kept a 46px gutter for it. The comparison now ignores
  case and works on the meaning rather than on the two strings, because the
  engine writes its round names in English ("Final") and the catalogue's name
  for the final is translated ("Finale") — so the German tree said "Finale" over
  a gutter that said "Final". Such a lane now draws no tick, and is exactly as
  wide as the match it holds.

- **The champion plate sat flush against the right edge of the poster.** Every
  other element on the poster keeps a margin; the crown, being last, had none.
  It keeps the poster's own padding now.

- **Panels in the side rail were cut off at the bottom instead of scrolling.** The
  rail is a flex column with a height limit and its own scrollbar, and its
  children were free to shrink — so when the column was taller than the rail,
  the panels were squeezed to fit instead of the rail scrolling, and a panel
  hides its own overflow: the bottom rows of the field list, the completed
  results and the activity feed were simply gone, with nothing to say so. On the
  home page the join card and the QR gallery were cut the same way. The rail's
  panels now keep their height and the rail scrolls, which is what its
  scrollbar was always for: a panel the host has to scroll to is a panel they
  can read whole.

- **The two team cards on a wide field operator panel sat in the left half of
  the screen.** The cards carry `flex: 0 0 auto`, which is what a stacked phone
  layout wants — each card then fills the column. Once the layout put them side
  by side on a landscape screen the same rule shrank both of them to whatever
  their own content needed, so a pair of name-width cards huddled at the left
  edge while the clock panel underneath spanned the full width and the right
  half of the top band stayed empty. The two cards now share the row, each
  taking half of it, so the pair is exactly as wide as the panel below and the
  +1/+2/+3/− keys grow from a name's width to the room they were given. A long
  club name wraps inside its half rather than pushing the row wider than the
  panel it is meant to match. Nothing moves on a phone, where the cards are
  stacked and already filled the width.

- **The projector's seven-segment numbers stood open at every corner.** The
  single-field board draws its score and clock as authored segment geometry, and
  the segment offsets were still the ones for a 0.5em-wide digit with a 0.16em
  stroke. The digit box has since grown to 0.58em with a 0.1em stroke, so the
  horizontal bars stopped about two thirds of a stroke short of the verticals and
  left a 17px diagonal gap at each corner of a 0 or an 8: at projector scale the
  outer strokes of a number floated free of its top and bottom bars, which reads
  as a broken glyph rather than a seven-segment digit. Every edge is now derived
  from `--segment-thickness` — a bar's pointed end reaches the centre line of the
  bar it meets and each taper is half a stroke long, so the two 45-degree edges
  fall on one straight line and the mitre closes — which holds at any digit size
  or stroke weight. The digit box, the stroke weight and the segment style are
  unchanged. Closing the corners also puts ink on the digit box's own edges, so
  the gap between glyphs became the entire clearance between two numbers and
  neighbouring digits read as one run of bars; that gap goes from 0.08em to
  0.12em, and the clock's column (which exists to hold a five-glyph readout at
  its own display size) follows from 460px to 480px so the wider clock keeps its
  margin instead of ending up 5px off the column rules at 1920x1080. That left
  each number as one unbroken run of bars — how a solid glyph reads, not how a seven-segment
  one does. Every bar therefore retracts `--segment-gap` (`--segment-thickness /
  10`) at both ends, along its own axis, which splits each shared mitre line into
  two parallel edges with 0.014em of background between them — about 3px on a
  1080p score and 1px on its clock — while the digit box, the stroke weight, the
  digits' outer ink bounds and the chamfered outline stay exactly where they
  were.

  Verified by
  measuring the rendered segments and reading back the corner pixels in a
  headless browser at 1920x1080, 1600x900, 1366x768, 1280x720, 1024x768 and
  390x844, with both a single-digit and a two-digit score, and by reading the
  luminance profile across all six joints of a fully lit 8 — no background at any
  lit joint before the hairline, a 3px dip after it.

- **Hurried −1m taps silently shortened both halves, with no way back.** The
  operator's −1m/+1m steppers moved the *whole* match, so each tap shortened
  the half on screen by only thirty seconds -- inviting repeat taps until a
  2x7min ELITE match played 4:30 halves -- and Reset kept the drifted lengths
  while zeroing everything else, so the shortened halves resurfaced as a full
  clock. The steppers now move the half on screen by a full minute, and Reset
  puts a Radball match back on its configured length (age class / reduced
  time; decision matches get their single half back). Generic knockout matches
  keep their durations, which a host may have customized deliberately.
  `tests/radball-timers.test.ts` pins all three behaviours.

- **The Turnierleitung hid things, cut things off and lied about time.** Six
  defects, all found by driving the real dashboard through a headless browser at
  five viewports and reading the boxes back: the topbar's nav strip shrank below
  its items and silently clipped them — on a phone five of the nine destinations
  (Bracket, Results, New tournament, Teams, Settings) were unreachable without
  knowing to scroll an unmarked strip; the side rail's rows let their short
  labels shrink first, so field names read `FIEL...` and activity timestamps
  `15:46:...`; the queue squeezed "Team Charlie vs Team Alpha" into 70 pixels on
  a phone, mid-word; the copyable LAN address trailed off into an ellipsis
  instead of showing what the host has to read out loud; the statusbar wrapped
  with `state #` and the update age stranded at the *left* edge under a right-
  hand row; and `relativeTime` passed its age to `Intl.RelativeTimeFormat` with
  the wrong sign, so every age in the app read as a *future* time — the status
  bar reported "updated in 40 minutes" for a state last changed 40 minutes ago,
  in both languages. The nav now drops to its own full-width row below 1180px
  and becomes the icon strip on a phone (every destination one tap away, the
  name kept as label and tooltip), compact rows let only the flexible middle
  shrink, the queue's actions take their own line under the match on a phone,
  addresses wrap in full, the status bar travels as two groups so a wrapped line
  lands on the right, and the sign is pinned by `tests/util.test.ts`. A seventh,
  dev-only defect: the dev client never proxied `/logos`, so every crest came
  back as the SPA's HTML and drew a broken image in front of every score.

- **A copied Platz-Bedienung link was a read-only session, while the QR code
  next to it was not.** Scanning the QR landed on `/field/<n>#t=…` and granted
  operator rights; copying the link beside it silently dropped the fragment, so
  the pasted URL opened `/field/<n>` as a spectator and every score button was
  gone. The copy button and the print dialog's "Open" button now hand over the
  exact URL the QR encodes, token included — one link, one permission, whatever
  device it reaches. The token still travels only in the fragment, which no
  browser sends to a server, and the app still strips it from the address bar
  after storing it on that device; spectator links never carry one at all. If the
  operator PIN is set, the copied link asks for it exactly like the QR does.

- **CI failed on every push because the install silently did nothing.** Node 22.5 bundles
  npm 10.8.2, and that npm dies part way through `npm ci` — "Error: Exit handler never
  called!" — yet exits 0, having never written `node_modules/.bin`. The install step stayed
  green while the next step failed with `tsc` "is not recognized", which names the one part
  of the toolchain that was fine. The workflow now runs Node 24, which completes the same
  install with 132 links, and a new step fails by name if `node_modules/.bin` ever comes up
  empty again. Node 24 also provides `node:sqlite` without a flag, so CI exercises the
  storage driver the app actually ships instead of the JSON fallback.
- **`flush()` could return before the audit log was on disk.** Event appends are fired
  without being awaited so that a score change never waits for a disk write, and with
  SQLite the write happens synchronously inside that call — which is exactly why the gap
  was invisible. The JSON driver queues the write instead, so `flush()` returned with the
  last `MATCH_STARTED`, `SCORE_UPDATED` and `MATCH_FINISHED` entries still in flight: the
  persistence test read eight events where twelve existed, and the quit path's "flushed"
  backup could miss the tail of the audit log. `flush()` now awaits the append queue too.
- **The SQLite driver test failed on a runtime the app supports.**
  `uses SQLite when the runtime provides it` asserted SQLite unconditionally, but Node 22.5
  to 22.12 keep `node:sqlite` behind `--experimental-sqlite`, and there the app deliberately
  falls back to the JSON driver. The check now skips on those runtimes, the way the
  durability tests already did, instead of failing a supported configuration.
- **The launcher could skip the build it needed.** `scripts/needs-build.mjs` answered
  "stale" with exit code 0 and "up to date" with 1 — the code a crash exits with — so a
  check that could not run was read as "nothing to do" and `Start-Scoreboard.bat` started
  a server whose `dist/` did not exist. Exit code 0 now means up to date and anything else
  means rebuild. The script also resolves its own directory with `fileURLToPath` instead of
  `import.meta.dirname`, which does not exist before Node 20.11 and made the check itself
  the thing that crashed there. `tests/needs-build.test.ts` pins both directions.
- **The launcher's dependency check could be fooled.** It only looked for `express`, so an
  install without the build tools (`npm install --omit=dev`, or a first start interrupted
  halfway) passed the check and failed later inside `npm run build`. It now requires
  `express`, `vite` and `typescript`, and it compares `node --version` against the
  documented minimum, naming the version it found rather than letting an older runtime
  fail somewhere the reason is invisible.
- **The launcher's first run read like a failed install.** `npm install` front-loaded 28
  vulnerabilities, ten deprecation notices and the "install scripts not covered" warnings
  before the build even started. The audit summary and the funding notice concern the build
  tooling, never the scoreboard — the server runs on `express`, `qrcode` and `ws`, and
  `npm audit --omit=dev` is clean — so the starter installs with
  `--no-audit --no-fund --loglevel=error`. Errors still print, and a hand-typed
  `npm install` still shows everything.
- **Vite loads its config as ESM.** `vite.config.ts` went through Vite's deprecated
  CJS API, so every build printed "The CJS build of Vite's Node API is deprecated" —
  one more line a first-time user reads as a failure. As `vite.config.mts` the config
  loads as ESM, the notice is gone, and the build output is only the build. The
  staleness check and `tests/build-stamp.test.ts` follow the new name.
- **Batch files now arrive on Windows as batch files.** `Start-Scoreboard.bat` was committed
  with LF endings and the repository had no `.gitattributes`; a GitHub ZIP download hands
  out the committed bytes without checkout conversion, so the one file a Windows user
  double-clicks was the one file with the wrong endings for Windows. It is committed with
  CRLF and marked `-text` so nothing converts it back, over a `* text=auto` default for the
  rest of the tree.

- **The schedule step's refusal was a red banner over the panel.** "Add at least
  one match to the schedule" was set as a full-width banner above the wizard —
  shadow, padding, red background — which pushed the schedule builder, the
  duration and the scoring buttons down and separated the host from the one
  button that lifts it. The empty schedule was also a faint hint, so a host
  arriving on the step saw nothing that said what to do. It is now a dashed panel
  with the instruction in it, and the refusal is one red line directly under
  *Add match*, naming that button. The roster step's banner gets the same
  treatment, so neither displaces the list it is about.
- **A step's complaint stayed on screen after it was fixed.** Any edit now retires
  it, so a host who corrects the offending row is not still being nagged about it
  on the next press of *Next*.
- **The roster step's refusal was a count with nothing under it.** "Please fix 5
  problems in the list" appeared as a banner above the whole wizard — pushing the
  step down and reading as an application failure — while the roster panel it
  pointed at listed nothing at all, because it was showing one field's rows while
  the check ran over every field. A row on Field 4 while you were looking at
  Field 1 therefore produced a number and no way to act on it. The panel now
  lists every problem in the whole roster, each one named by the field and line it
  lives in; a duplicate now says where the first copy was entered rather than
  "line 1" with nothing to compare it to; the message moved inside the roster
  panel, directly above the rows it is about; and the list scrolls in place rather
  than growing the step, so a wall of errors cannot push the roster box off the
  screen.

- **The language switch did nothing.** The per-device override was held in a
  `useState` inside `useI18n`, so every component that called the hook got its
  own independent copy: tapping "Deutsch" re-rendered the two buttons and nothing
  else, while the rest of the app kept reading its own empty value and falling
  back to English. From the user's side that is indistinguishable from a
  translation that does not work. The override is now a module-level store read
  through `useSyncExternalStore` — the shape `live` and `useLive` already use — so
  one setter reaches every caller and they re-render together. The store is
  exported so the test can assert that property directly, because a test which
  only exercised the catalogue would have passed against broken wiring.
- **The settings page showed two language controls**, a hall-wide switch stacked
  above a per-device one, neither labelled as to which was which — which is why
  one of them appeared dead. There is now one row of buttons: the host's choice
  writes the setting and repaints every screen, anybody else sets it for their own
  device only, and an override shows a single button to drop back to the host's
  language so it is never a trap.

- **HTTP rate limiting.** Every endpoint was reachable from any device on the
  venue WLAN with nothing stopping a flood, and Express and `ws` share one event
  loop with the heartbeat, the timer anchors and the snapshot writes — so one
  laptop looping on `/api/network` could stop scoring for the entire hall. A token
  bucket now sits in front of everything, keyed by remote address and mounted
  *before* the body parser so an oversized request is refused on its headers.
  Sized for a real event, not for the internet.
- **`noUncheckedIndexedAccess` for the server.** Both tsconfigs are now on it for
  `src/backend` and `src/shared`, which surfaced two real latent crashes (below)
  and made ~90 previously-invisible index lookups explicit.

- **Every match on a knockout bracket was drawn twice**, at identical coordinates
  and with duplicate React keys: the lane-guarded placement was kept *and* an
  unconditional `poster.cards.map` was left further down the same parent. League
  brackets were worse — `TreeLane` had already placed each card, so the stray map
  drew every match a second time on top of the first. Only the layout data was
  ever tested, and it was correct; the duplication lived purely in the JSX.
- **A control link for a field the tournament does not have crashed the WebSocket
  hub.** Operator tokens live in `access.json`, deliberately outside tournament
  data, and their per-field entries are never pruned — so a printed `/field/5#t=…`
  QR code from an eight-field event still resolved after the host ran a two-field
  one, and restoring an older backup did the same. `greet()` read
  `state.fields[fieldId].controlledBy` unguarded, on a path that had already
  greeted the client: the phone believed it was connected, the field was never
  claimed, and nothing was logged. Such a link is now downgraded to spectator with
  a notice naming the real reason.
- **A match naming a deleted field failed the whole CSV export.** `matchesCsv`
  dereferenced `state.fields[match.fieldId].name` with no guard — while
  `participantsCsv` in the same file already did it defensively — and the export
  route is unauthenticated, so one stale `fieldId` returned a 500 for every
  spectator who asked for the file.
- **A fatal fault no longer leaves the server running.** Registering an
  `uncaughtException` handler overrides Node's default of printing and exiting, so
  the previous handler — which only logged — turned a crash into a server that
  kept broadcasting from `store.state` in an unknown state. It now flushes and
  exits. On an event that is the honest outcome: the host sees a closed window and
  restarts onto the last valid snapshot, instead of a wedged process losing the
  rest of the event.
- **`store.apply()` no longer deep-clones the event log.** The rollback pre-image
  grew for the whole tournament as `events` filled toward `MAX_EVENTS`, on every
  score tap. The engine never mutates an event in place and events are appended
  only after the operation returns, so the log is now held by reference; measured
  30–61% off the command path on a realistic mid-event state.
- **The rules-of-hooks scan now sees a one-line early return.** It only recognised
  `if (...) {` followed by a `return` on the next line, so the ~120 single-line
  guards in the tree were invisible — including the case it was written for. It
  also could not see a line that was nothing but a hook call, and it wrongly
  reported `something.useThing()`.

- **A queue row's coloured ring lost a piece of its outline when the browser was
  zoomed below 100%.** At 90% and 80% a CSS pixel is smaller than a device pixel,
  and the 1px `border-color` ring that marks a READY or on-field match is snapped
  onto a grid it cannot fill: measured at 0.8 device pixels, the *bottom* run of
  the ring rounded away to roughly a quarter of its ink on the unlucky rows while
  the left and right runs kept most of theirs, so the outline read as broken at
  exactly the corner where the eye checks it. The ring is now drawn twice — the
  border, plus a `box-shadow` ring one pixel inside — but only under
  `@media (max-resolution: 0.99dppx)`: the second band snaps from a different
  phase and holds wherever the first one faded, taking the bottom run from 27% of
  its ink back to 75% at 80% zoom (and from 23% to 74% at 67%), on the software
  raster and on ANGLE alike. At 100% and above the query is false and the row's
  paint is byte-for-byte what it was.

- **Group standings now break points ties by goal difference.** The table
  computed goal difference *after* sorting by it — every row still carried its
  initial 0 when the comparator ran, so the effective order was points, goals
  scored, draw order, and a team with +2 never ranked above a team with +1 on
  the same points. The same backwards cascade sat inside the head-to-head
  table, so it silently disagreed with the documented §9/§10 rules everywhere
  the ranking mattered: qualification cuts, decision-match demands and the
  champion of a lone group.

- **A team that plays in a Radball group can no longer be removed from the
  roster.** Nothing stopped it: the group kept the removed team in its member
  list, the table grew a permanent "Unknown" row, and in the ten-team format
  the frozen group ranking resolved final-phase slots onto an id that could
  never be filled again — the tournament could not complete. The engine now
  refuses with the same wording as the "already has results" guard: reset the
  tournament to remove them.

- **Regenerating a bracket can no longer leave stale field pointers behind it.**
  The draw rebuild deleted every match without freeing the fields, so every
  field that had been showing a match skipped the documented "pick up the first
  match you own" opening-round assignment — silently, until someone assigned by
  hand. And the command is refused for a Radball competition now, where it used
  to lay a knockout over the group stage and leave standings and final phase
  pointing at matches that no longer existed.

- **A manual schedule cannot be double-booked through a pinned fixture any
  more.** The fixtures a host pinned to fields were assigned without the
  "team already on another field" check every other path enforces, so a payload
  with one team pinned to two fields started both matches. A pin that cannot be
  honoured now falls back to the queue instead of quietly breaking the rule.

- **Correcting a finished score keeps the match where the engine can see it.**
  The correction reset the match to READY but kept its old field link, which
  dropped it out of every queue (they all require an empty field) while the
  operator screens still listed it there — invisible to auto-assign forever. It
  follows the same field handling as a reset now.

- **Resetting a match clears a decided shootout.** A reset left the 4-metre
  decision in place, the next attempt was refused ("already decided") and a
  level re-finish silently re-applied the old winner.

- **Hand-set participants on a bracket match stay hand-set.** Setting the two
  sides overwrote only the names; the slot sources underneath kept pointing at
  the feeders, and the next resolve re-filled the slots the host had just
  cleared. The override rewrites the sources, exactly as editing a single slot
  always did.

- **A twelve-team league's final-phase order is accepted.** The payload
  validators only knew the ten-team keys, so the wizard's own
  "11th / 12th place" order was refused at creation and at every reorder — and
  the reorder engine normalised against a five-team group, dropping the match
  from the queue. The validators accept the generalised shape now and the
  engine normalises against the competition's real group size.

- **Qualification reliably refuses an unresolved tie.** The guard filtered for
  a status that freshly built rows never carry, so it could never fire;
  protection now comes from the same tie detection the table screen uses.

- **A shootout decision is stamped from the engine's clock, not the wall** — a
  purity fix that also makes the timestamp testable.

- **The host diagnostics show real CPU usage.** The "cpu" figure was the
  process's cumulative CPU-seconds mislabelled as a percentage — after an hour
  at half load it read 1800%. It is a delta over wall time now.

- **The audit log can no longer lose events to a concurrent prune.** The prune
  rewrote the event file outside the write queue the appends are serialised
  through, so a prune racing a debounced save could truncate events that were
  just appended and desynchronise the line counter that drives compaction. It
  queues through the same chain now.

- **The operator PIN survives a refused settings patch untouched.** The PIN was
  written to disk *before* the settings were applied; if the engine refused the
  patch (a field still in use, say), the settings rolled back but the PIN had
  already changed. It is written after the apply now.

- **A cleared tournament reaches the connected screens immediately.** The wipe
  saved and emitted nothing, so every open display kept rendering the old
  competition until it happened to resync. It broadcasts the same full snapshot
  a restore does.

- **The last field releases are persisted before the storage closes.** Quitting
  closed the WebSocket server and the database without waiting for the sockets'
  close events — the field-release each client's disconnect triggers — so a
  release could land in a closed database and surface as a spurious "snapshot
  save failed". Shutdown now waits (capped at a fraction of a second per
  client) before the final flush.

- **A mid-response error no longer leaves a browser hanging.** The last-resort
  error handler returned without ending the response when the headers had
  already gone out, so the request sat open until the client's own timeout.

- **The results table's game numbers stopped rebuilding the whole fixture list
  per row** — an O(n²) sort per render on a page that repaints on every delta.
  The numbers now come from one map per render, as the wall display already
  did.

- **The Electron shell's navigation guard works in development.** Under a dev
  URL the guard's origin set was never populated, so in-app navigations
  (display routes, `window.open` popups) were pushed to the system browser
  instead of opening inside the app.

- **The protocol smoke scripts dial the real default port.** Their fallback was
  `127.0.0.1:39411`, a port that matches nothing in this repository since the
  beginning; bare `node scripts/queue-check.mjs` now talks to the documented
  :3000, and `needs-build.mjs` no longer lists a root `index.html` that has not
  existed since the Vite root moved into `src/frontend`.

### Added (1.0.0)

- **A World Cup preset for any even roster of 4 or more 2er squads**, not just
  ten. The shape is unchanged and now derived from the group size: two equal
  groups, one per playing field, each a single round robin so every position is
  decided by a result; ranks 1–2 of each group into cross-group semifinals; the
  third-place match; the Radball Final; and one placement match for every other
  pair of positions. Two groups of N therefore have N−2 placement matches and
  decide all 2N places — twelve teams play 30 preliminaries and 8 final-phase
  matches, 38 in all, with places 1–12. The ten-team World Cup is the N=5 case
  and is unchanged. Covered by a full twelve-team walk-through: preliminary
  counts, the rules panel, and a final ranking with twelve places each awarded
  by a match.
- **Operator PIN throttling.** Wrong PIN attempts are counted per remote address
  with an escalating lockout, instead of being checked only when a socket sends
  its `hello` — which the command rate limiter never saw. Previously a single
  connection could try the whole four-digit space at line rate, and reconnecting
  reset the allowance.
- **Linting** via `oxlint`, with `npm run lint` / `npm run lint:fix`. `npm run
  check` now runs typecheck + lint + tests.
- **Continuous integration** (`.github/workflows/ci.yml`) on `windows-latest`,
  including a check that the built client bundle contains no remote references —
  the offline-first promise is now verified rather than assumed.
- **`.editorconfig`** and [`docs/LINTING.md`](docs/LINTING.md).
- **Security headers** on every response: Content-Security-Policy (no inline
  script, no framing), `X-Content-Type-Options`, `Referrer-Policy` and
  `Permissions-Policy`. The theme bootstrap moved out of `index.html` into
  `public/theme-boot.js` so the policy does not need `unsafe-inline`.
- **A changelog.** This file.
- **`tests/build-stamp.test.ts`**, pinning the build fingerprint that drives the
  service worker cache invalidation.

### Security

- **The operator PIN is hashed with scrypt** and a per-install random salt,
  replacing a single unsalted SHA-256 round with a hard-coded prefix. Identical
  PINs previously hashed identically across every install, making the entire
  four-digit space enumerable offline in milliseconds. Hashes written by earlier
  versions are still accepted and are upgraded transparently on first use.
- **`access.json` is written atomically** (temp file, `fsync`, rename) through a
  serialised write queue, and a shadow copy `access.json.bak` is kept. The file
  holds the only copy of the operator tokens, so a power cut mid-write used to be
  indistinguishable from "no credentials configured" — which silently rotated
  every control link halfway through an event.
- **A damaged `access.json` is no longer overwritten.** It is moved aside as
  `access.unreadable-<timestamp>.json` before fresh credentials are issued, so the
  original can still be recovered by hand.
- **Cross-site request defence on every mutating `/api` route.** Requests are
  rejected when `Sec-Fetch-Site` says cross-site, when the `Origin` does not match
  the `Host` actually reached, or when a JSON content type is absent. Without
  this, any page open in a browser on the host PC could reach admin-only
  endpoints (including the log prune and the backup writer) with a plain HTML
  form, because loopback connections are granted admin without a token.
- **PIN generation now uses a CSPRNG** (`randomInt`) instead of `Math.random`.

### Fixed

- **Generating the 10-team final phase no longer reports itself as a failure.**
  Clicking *Generate final phase* creates seven unplayed matches, and that
  immediately raised a red "the final ranking is not complete" banner listing six
  problems — every place undecided because nothing had been played yet, so the
  host read a successful generation as a broken one. An issue now means the
  ranking cannot be *completed*: an unplayed match counts only once nothing is
  left to play and a place still has no team. A squad in two places, or a match
  the structure needs that does not exist, were and still are faults. The
  `VALIDATION_FAILED` activity event no longer fires on a normal tournament
  either. The tournament is still never marked complete over a place that cannot
  be filled (§36), which is now pinned by a test that *cancels* the 9th/10th
  match instead of relying on an unplayed one.
- **The World Cup preset no longer refuses a roster that is not ten teams.** The
  engine, the command validator, the setup wizard and the format page all read
  the group size off the competition instead of comparing against a literal, so
  a twelve-team event is described as twelve teams — "2 groups × 6 teams", "30
  preliminary + 8 final-phase = 38 matches", "places 1–12" — rather than
  reciting the ten-team case. The final phase is generated from the group count,
  so a twelfth place is decided by a real 11th/12th placement match.
- **Rebuilds now reach the screens that are already connected.** The service
  worker's cache name was a literal in `public/sw.js`, and `public/` is copied
  verbatim, so nothing knew a rebuild had happened: `activate` never ran for it
  and every browser kept rendering the previous bundle out of the cache,
  including assets the host had stopped serving. The symptom was a host that
  changed something in the interface while every phone silently kept showing the
  old version, with no error anywhere. The cache name is now stamped with the
  build's own fingerprint, and a worker that takes over tells open screens to
  reload. One hard refresh was previously the only cure.
- **Every command is now atomic.** `TournamentStore.apply()` snapshots the live
  state and rolls it back if the engine throws. Previously an operation that
  failed part-way left the server's state half-mutated, broadcast no delta and
  wrote nothing to disk — so the host, every connected screen and the saved file
  silently disagreed. `store.state` keeps its identity on both the success and
  the failure path, so cached references stay live.
- **Automatic backups are pruned.** The scheduled writer created a file every
  interval and never rotated the directory, so `data/backups/` grew without
  bound — a long-running event would eventually fill the disk. One development
  checkout had accumulated 185 backups against a documented limit of 20.
- **Backups are pruned by write time, not file name.** The three filename
  prefixes sort lexicographically into separate blocks, so the previous order
  deleted the automatic safety-net backups first and kept stale manual ones.
- **A corrupt SQLite snapshot no longer becomes an empty tournament.** The
  previous snapshot is kept in a `snapshot_shadow` table and used as a fallback.
  Previously a single unreadable blob was reported as "nothing stored", and the
  next save overwrote the only copy of the event with an empty state.
- **Restoring a backup no longer rewinds the event sequence.** The audit log is
  keyed by `seq`, so restoring a typical older backup re-used sequence numbers
  and silently overwrote newer audit rows. Clearing the tournament had the same
  problem.
- **Async Express routes forward their rejections.** Express 4 does not catch a
  rejected promise from an async handler, so a failure in `/api/history`,
  `/api/qr`, `/api/backup`, `/api/restore` or `/api/access/rotate` became an
  unhandled rejection instead of an error response.
- **Three light-theme contrast failures in the 10-team tree.** The position tags
  (A1–A5) were `--brand-ink` on `--surface-3`, which is white ink on a light grey
  fill and measured **1.23:1**; the top-two points figures were the same white
  ink on a white card at **1:1**, so the two numbers that decide who goes
  through were the two you could not see; and the "Now" key was live green on a
  green-tinted well at **4.19:1**, under the 4.5 floor. `--brand-ink` is ink for
  the brand colour and does not change between themes, so all three now use
  tokens that invert. All 20 audited tree colours pass in both themes.
- The Now/Next rows inherited the global `p { max-width: 70ch }` reading-measure
  cap, clamping them to 483px inside a 553px card so the live well stopped
  short of the card edge.

### Removed

- **The World Cup's group assignment is gone: the group is the field a team was
  registered on.** Teams entered on Field 1 are Group A and teams entered on
  Field 2 are Group B, which the format already pinned them to, so the two-column
  drag-and-arrow editor, the seeded/random group draw and the `manualGroupOrder`
  payload that carried it (with the `seeded`/`seedValue` knobs that fed the
  draw) were a second answer to a question the home field had answered — and the
  two could disagree, with a team listed in one group and playing its fixtures in
  the other. The wizard now shows the two groups read-only, the
  rosters step marks each field tab with the group it is, and the roster itself
  is the split. `tenTeamGroups` is gone from saved setups and the built-in
  example (which already put five teams on each field), and the engine refuses a
  team with no home field or on a third field instead of placing it somewhere the
  host did not ask for. A saved setup that cannot form two equal groups is still
  refused at save time, in the host's own terms: "Hall has 6 and Side has 4".
- **The "Final ranking 1–10" panel is gone from the Competition tab.** Places
  1–10 are no longer listed anywhere in the interface. The panel was the only
  place showing them, so if you want them back they now need a home — the
  Standings tab is the natural one. `finalRankingRows` still derives them and is
  covered by tests, so restoring the list is a component over an existing
  function.

### Changed

- **The Results tab lists games newest round first**, so the fixture on a field
  right now is at the top of the list rather than at the bottom of a 46vh scroll
  box, and the list reads the same way as the match history below it. The `#`
  column is still the game's number in playing order, so game 20 at the top
  reads "20". `competitionFixtures` itself is unchanged — "what do we call next"
  is answered from it and still comes from the front of the queue.
- **A standalone `/standings` page, tabbed beside Competition and Results.** The
  official group tables moved off the Results tab onto their own route and nav
  item, because they answer a different question ("where does everyone stand",
  not "what has been played") and sharing a page with a twenty-row fixture list
  meant neither was findable. Radball only — a knockout is ranked by its
  bracket, so the tab is hidden for that format and typing the address explains
  why it is empty. Results is back to being just the games.
- The 10-team tournament tree, visually: the standings are column-sized rather
  than auto-laid-out (the squad name took 40% of the row and the two figures 37%,
  neither labelled), the goal-difference and points columns now carry labels, the
  final-phase ladder no longer stretches a panel around ~300px of nothing, the
  field each group plays on is a label with a live dot instead of loose dim text,
  and the Now/Next rows fill their card.
- The gutter between the two 10-team tree panels is wide enough to show the
  position wires again. Removing the dashed connector had left the panels one
  step apart, and the wires are painted behind both opaque panels, so the only
  place they can be seen is that gap. At the old width the wire's two 10px end
  stubs overlapped and the line collapsed into a few pixels against the border.
  The stubs are now capped at half the available run, so the path cannot invert
  however narrow the gutter gets.
- The dashed **"Group positions"** connector between the preliminary round and
  the final phase in the 10-team Radball tree is gone. It was the one part of the
  tree drawing a dependency the position wires above it already draw, and once
  the two group cards stacked it was a rule running down the full height of an
  otherwise empty gutter. The dependency is still stated by the wires and by each
  ladder row's own "waiting:" note.
- The two group cards in the 10-team Radball tree now **stack one above the
  other** instead of sitting side by side. Sharing the panel width squeezed both
  name columns down to a column of initials; stacked, each card gets the full
  width and the two groups read down the page in the order they are played.
- The assign button in a field queue row is now labelled **"Add to Field 1"**
  (with the field's configured name) instead of showing the bare field number,
  so the action is readable without hovering. Its tooltip names the match too.
- Internal dependencies of `TournamentStore.apply()` now include a structured
  clone of the tournament state per command. Scoring is human-paced, so the cost
  is not observable, and the exchange buys atomicity for every current and future
  command.

### Fixed

- **Public sync updates the selected tournament's scores again.** The Worker's incremental
  materializer accepted `views` but never applied them, so the chooser kept the last full
  snapshot while the rest of the public state moved on — a point awarded on the host was visible
  in the raw mirror state but not on the page. Changes to a parked field run now refresh the
  views as well.

## [1.0.0]

- First release. Two playing fields with independent participants, score, clock
  and operator; single and double elimination with byes and a third-place match;
  live WebSocket delta sync; host / operator / spectator roles with QR joining;
  SQLite storage with a crash-safe JSON fallback; CSV, JSON and printable
  report exports; a Windows desktop build via Electron.
