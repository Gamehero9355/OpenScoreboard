# Tournament Scoreboard

A local tournament control system for Windows: **one host PC runs everything**, every other
device (phone, tablet, laptop, TV) just opens a browser on the local Wi-Fi. No internet,
no cloud, no accounts, no app installation on client devices.

Designed for school tournaments, club events, sports days and fighting-game brackets —
anywhere you have two playing surfaces running at the same time and a hall full of people
who want to see the scores.

```
        Host PC (Windows)                      Venue WLAN
  ┌──────────────────────────────┐
  │  Tournament Scoreboard       │      ┌──────────────┐
  │  ├── local HTTP + WebSocket  │◀────▶│ Phone: Field 1│  score a match
  │  ├── tournament + bracket    │      ├──────────────┤
  │  ├── embedded SQLite         │◀────▶│ Tablet: Field 2│ score a match
  │  └── QR join links           │      ├──────────────┤
  └──────────────────────────────┘      │ TV: live board│  read-only
                                        └──────────────┘
```

---

## 1. What it does

| Area | What you get |
| --- | --- |
| Two playing fields | Field 1 and Field 2 with independent participants, score, clock, state, operator and history — plus a one-click swap |
| Bracket engine | Single or double elimination, byes, seeded or random draw, third-place match, automatic winner advancement |
| Live sync | WebSocket deltas: a score change appears on every connected screen in well under a second, no polling, no reload |
| Roles | Host (full control), field operator (one field only, optional PIN), spectator (read-only, cannot send a single command) |
| Joining | QR codes for the board, the bracket, the results page and each field control link; typing an IP address is optional |
| Offline first | All frontend assets are bundled and served locally, all data is stored locally, nothing is requested from the internet |
| Storage | SQLite when available, a crash-safe JSON log/database as a fallback; every important change is persisted immediately |
| Exports | CSV (results, match history, participants, event log), JSON backup/restore, printable PDF reports |
| Display modes | Combined board for a projector, per-field boards, a pannable/zoomable bracket view, a printable pack |
| Desktop app | Electron shell with a Start-menu entry, desktop shortcut, multi-monitor window placement and a Windows installer |

---

## 2. Requirements

* **Windows 10 or 11** (the app also runs on macOS and Linux for development)
* **Node.js 26 or newer** for running from source (`node --version`) — 26 is the current
  LTS line; older releases ship npm builds that can fail the install without saying so (see
  troubleshooting)
* A WLAN/router that allows devices to talk to each other (no client isolation)
* No internet connection required at any point

---

## 3. Install and start

### 3.1 The easy start (Windows: double-click)

Download the repository and double-click **`Start-Scoreboard.bat`** in the folder. It checks
Node.js, then asks whether the built app is older than the source and rebuilds only the part
that changed. The first start installs what is missing: with a fresh bundle that is just the
three runtime packages, and only a stale bundle pulls in the build tooling as well. Then it
starts the server and opens the dashboard in your browser. The window prints the address for
the phones and stays open while you play; `Ctrl+C` stops the server. It takes the same flags
as the manual start:

```bash
Start-Scoreboard.bat --demo --port 3200
```

The very first start needs an internet connection for `npm install`; after that the
scoreboard works entirely inside your own WLAN. The data lives in `data/` next to this file,
exactly as it does for the manual start below.

### 3.2 From source (development, also how the desktop build is produced)

```bash
npm install
npm run dev          # backend on :3000, Vite dev server on :5273
```

Open `http://127.0.0.1:3000` (or the Vite URL while developing) on the host PC.

### 3.3 Production start (host PC only)

```bash
npm run build        # builds the web interface into dist/client and the server into dist/server
npm start            # starts the local server, prints the LAN address and the QR hint
```

Useful flags:

```bash
node dist/server/backend/index.js --port 3200     # different port
node dist/server/backend/index.js --demo --open   # demo tournament + open the dashboard
node dist/server/backend/index.js --data-dir D:\Events\Scoreboard
node dist/server/backend/index.js --help
```

### 3.4 Desktop application

```bash
npm run desktop      # build + launch the Electron shell
npm run dist:win     # build the Windows installer: release/TournamentScoreboard-Setup-1.0.0.exe
```

The installer creates a Start-menu entry (**Tournament Scoreboard**) and an optional desktop
shortcut. Launching the app starts the local server automatically — there is no terminal
window to manage.

The released installer is built from the tag rather than here: **Releases** carries
`TournamentScoreboard-Setup-<version>.exe` for every tagged version (see §12.1). The two
commands above are for building one yourself, which needs the source tree and Node.js.

---

## 4. Connect phones and tablets

1. Start the app on the host PC. The dashboard header shows the **local network address**,
   for example `http://192.168.178.50:3000`.
2. Connect the other device to the **same Wi-Fi network**.
3. Either open that address in the browser, or simply scan a QR code.
4. Windows Firewall may ask once — allow the app on **private networks**. The app never
   changes firewall rules on its own.

If the address is wrong (a PC often has several network cards), open
**Settings → Network** and pick the address devices should use, or set it manually.

### QR codes

Each link has its own QR code and its own permissions:

| QR code | Opens | Rights |
| --- | --- | --- |
| Join the event | `/` | Spectator — board, bracket, results |
| Combined display | `/display` | Spectator — for the projector |
| Field 1 / Field 2 display | `/display/1`, `/display/2` | Spectator — one field, fullscreen |
| Bracket display | `/bracket` | Spectator |
| Results | `/results` | Spectator |
| Field 1 / Field 2 control | `/field/1`, `/field/2` | **Operator** — only that field, optionally PIN-protected |
| Host dashboard | `/host` | **Admin** — keep this one private |

Control links carry a token in the URL fragment (`#t=…`), which browsers never send to a
server and which the app strips from the address bar after storing it on that device.
Spectator QR codes are generated from read-only routes, so a scanned spectator link
literally has no way to send a score command.

---

## 5. Create a tournament

1. **Tournament** in the top bar.
2. Name the event.
3. Pick the format: single elimination (with optional third-place match) or double elimination.
4. Pick how many playing fields run at the same time (1–8) and name them
   (`Field 1 → Court A`).
5. Enter the participants **per field** — one per line as `name,team`, pasted from a
   spreadsheet or **Import CSV** into any field's roster. Duplicate names are flagged.
6. Draw the opening round: generate it automatically (seeded with a seed value or *Re-draw*,
   or purely random) or assign every player to a bracket slot yourself — the roster shows
   who registered on which field. An automatic draw keeps each field's players in their own
   half of the tree, so a roster entered per field opens against itself and only meets the
   other field later on. Then set match duration, score-button increments, and whether the
   next match should load automatically.
7. **Generate bracket & open dashboard.** Byes are placed automatically when the participant
   count is not a power of two (each field's byes go to its own best seeds), the opening
   matches are put on the field they belong to, and the bracket is deterministic — reloading
   a page never re-draws it.

You can also press **Demo** anywhere to build an eight-team tournament with two live matches —
the roster is dealt across both fields, so each field gets its own half of the bracket and its own
queue. It is the fastest way to try everything.

### 5.1 The team library (2er Radball)

Clubs and players only have to be typed once. **Teams** in the top bar is a library of 2er squads
sorted into the Radball age groups (U11, U13, U15, U17, U19, U23, Elite):

* Add a squad in the form at the top of the page, or **paste a list** —
  `team name, club, player 1, player 2, age group, logo` per line. Club, age group and the logo
  file name are optional, a header row is ignored, and a CSV file works too. **CSV template**
  downloads the column layout.
* **Export all teams** downloads the whole library as one CSV file, the crest file name of every
  squad included. Import that file on the new device and the squads come back with their logo
  names. The crest files themselves are not in the export: copy the `logos` folder to the new
  device as well, with the same file names, and the pictures show again. Without them the teams
  still import and show the default crest.
* The rail on the left filters by age group; the count on each tab says how many squads are filed
  there. The **Age group** cell in the table re-files a squad in one click — handy between seasons,
  when the same club moves from U15 to U19.
* The library lives on the host. It survives creating, replacing and resetting a tournament, a
  restart, and a restore.

During **Tournament → Radball teams**, step 4 starts from the library: choose an age group,
tick the squads taking part, and **Add … to Field 1** copies them into that field's roster as
roster lines. Anything already on the field is marked and left out, so you can add in two passes
without creating duplicates. The pasted lines stay fully editable — the library is a shortcut, not
a lock.

The age group in the library is a filing label. It does not change the age category a competition
plays under; that is still set in step 5, **Radball rules**.

Radball rosters are per field, and in the **World Cup** preset the field *is* the group: the teams
on Field 1 are Group A and the teams on Field 2 are Group B (that is what the field tabs are
badged with). There is no separate group assignment to make — the split is the roster you paste,
so both fields need the same number of teams. The rules step shows the two groups back before
anything is created; to move a team between groups, move its line to the other field's roster.

### 5.2 The custom tournament (Eigenes Turnier)

For events that are neither a bracket nor a league. Pick **Custom tournament** as the format and
the wizard walks the structure in order — all of it authored before the event starts:

1. **Groups** — add as many as you want (up to 8), name them, and type each group's roster
   (`name,team` lines, CSV import works). Every team plays in exactly one group. A group can be
   pinned to a playing field so its games queue for that field, like the World Cup groups do.
2. **Group games** — round 1. Per group: pick two teams, **Add**, or press **Generate
   round-robin** (single or home-and-away) and edit the result. Games move and delete like the
   manual schedule's fixtures. When two groups share a field, **Custom tournament sequence**
   appears under the groups: switch it on to order every group game yourself, so Field 1 can
   alternate Group 1 and Group 2 instead of playing one block after the other.
3. **Rounds** — as many as you want. Each round has a name; each game picks its two sides as
   references: a **team**, a **group place** ("Group A — 1st place"), or an **earlier game's
   winner/loser**. A game can also decide **final places** (winner 9th, loser 10th) — the final
   standings on the Results page collect those, champion included. A drawn group game is a
   normal result; a round game always needs a winner, because it feeds a place or a slot. A
   **final-place game that ends level is not finished**: it needs a *Verlängerung* one half
   long, and if that is level too a shootout decides the place (below).
4. Match length and scoring, then review and create.

Once the event runs, everything fills itself in: finish a group and its ranking publishes, the
round games waiting on "1st from Group A" pick up their teams, and a corrected group result
re-derives everything that was waiting on it. The host desk shows the structure read-only
(groups, rounds, final places); a game that has not started can be removed there, and anything
else about the structure is changed the same way it was written — in the wizard, by replacing
the tournament.

**Level final-place games.** A group game may end in a draw, but a game that awards final
places cannot: the server refuses to finish it while the score is level. A warning on the host
desk, the *All games* and the *Results* tab lists every open final-place game and opens its
end-match dialog. There the host records the goals scored in the **Verlängerung**, which lasts
one half of the game; those goals are added to the official score. If it is still level, the
dialog asks for a **shootout winner** before the place is assigned. Both steps are enforced on
the server, so neither a spectator nor a stale host screen can hand out a place from a draw.

---

## 6. Running the event: two fields at once

* **Host dashboard** — one tab per playing field with score buttons, clock, start/pause,
  undo/redo, reset, end first half and end match. Each tab shows the live score at a glance.
  Under the tab
  sits **that field's queue and nothing else**: its own matches first (the matches whose
  players registered on it), then — under the *Shared · either field* heading — the pairings
  that mix both fields, such as the final and the bronze match, which either field may play.
  Another field's matches are never listed there, so you always know which queue you are
  looking at. Use **Swap** to exchange the matches of two fields and **Auto-assign next** to
  give every free field its next own match.
* **Ending the first half early** — a match in two halves reaches its break by itself when
  the clock runs out, but a hall decides when the break comes: the coach waves the teams
  over, or the second half has to start before the first one has run its full length.
  **End 1st half** stops the clock at the end of the half and sends the match to the break —
  the wall reads zero, exactly as it does when the clock runs out on its own. The score is
  kept, the match is not over, and **Start second half** puts the second half on with a full
  clock of its own. The button only exists while the first half is under way — a match in one
  half has no break to go to, and the second half is the last period, so ending it is ending
  the match. It is on the host dashboard and on the operator's phone.
* **A field's screen says PAUSE while its match is paused or at the break.**
  When the first half ends — by the clock running out or by *End 1st half* — or
  the operator pauses a running half, the field's own screen (`/display/1`) puts
  the pause notice up, so the hall knows the game has stopped; the score board
  comes back by itself when the match resumes or the second half starts. The
  pause only takes over a screen that is showing the score board: a screen the
  host put on the wall clock, the club crest or the tables keeps that picture.
  The combined display (`/display`) shows every field at once and therefore
  never takes one field's break onto the whole wall — the other field may still
  be playing. The host's console says the same thing at the same moment: the
  lit tile and the "now shows" line name the picture that is on the wall, so the
  switch is visible from the desk without looking at the projector.
* **The break counts itself down.** When the first half ends, the pause starts a
  countdown — two minutes by default, and the length is a setting
  (*Settings → Scoring → Clock*), so a hall can make it one minute or five. It
  runs on the wall under the PAUSE headline, on the host's field card and on the
  operator's phone. It **stops at zero** and waits there: the second half is
  still started by the host, because the teams have to be back on their feet
  first. To end the pause early, press *Start second half* — that is what the
  button does.
* **The results tab** (`/results`) lists every game of the competition with its
  score. A game that reached its break also shows the score it stood at then,
  beside the final one — `5 : 3 (2 : 1)`, the bracket being the half-time
  score.
* **Which match belongs to which field** has two answers, and you never have to configure them.
  If you entered a roster per field (Setup → step 4 has one box per field), each field owns the
  matches played by *its* players. If a tournament has no field rosters — a quick draw or an
  imported list — each field runs a **section of the draw** instead: Field 1 the top half of the
  bracket and the semifinal it feeds, Field 2 the bottom half. A pairing that mixes the two (the
  final, the bronze match) shows up in both queues under *Shared · either field* and may be played
  on whichever field is free.
* **Field operator** — open `/field/1` (or the field-1 QR code) on the phone of the person
  running that field. Big touch targets, a big clock, `+1/+2/+3`, undo, *End 1st half* and
  *End match*.
  The first device to open a field claims it; a second device is told
  *"Field 1 is currently controlled"* and can take over deliberately.
  Put a `horn.mp3` in a `sounds` folder beside the app and that phone plays it when a half ends —
  at halftime and when the second half's clock runs out. Ending the match is the final whistle and
  stays silent. The wall and the host dashboard stay silent too; a missing file or a browser that
  blocks autoplay simply leaves the clock and the score as the cue.
* **Any screen** can be a display: `/display` for both fields, `/display/1`, `/display/2`,
  `/display/infos` for the information wall (the combined score board of all fields, or the crest,
  clock, tables and schedule chosen from the console's *Field* row; the default takes turns
  through the four info screens), `/bracket`, `/results`. They are read-only and update themselves.

Keyboard shortcuts on the operator screen: `Space` start/pause, `1` / `2` score, `U` undo,
`R` redo, `E` end match, `?` shortcut list, `Esc` close dialog.

---

## 7. How bracket advancement works

```
Quarterfinal 1  (Field 1)  A 5 : 3 B   →  Winner A advances
Quarterfinal 2  (Field 2)  C 4 : 2 D   →  Winner C advances
                    ↓ automatic
Semifinal 1                A  vs  C
```

* Ending a match writes the result, marks it finished, frees the field and pushes the winner
  into the correct slot of the next match — recursively, all the way to the final.
* A level score must be resolved by an explicit winner (or "record a draw" when draws are
  enabled), so the tree can never stall.
* **Manual override** (host dashboard → *Manual override*) forces participants into a match
  and pauses automatic propagation for that match.
* **Correct score** re-opens a finished match and repairs the result, as long as the next
  round has not started.
* If *Auto-assign the next match* is enabled (Settings → Fields), the field that just finished
  takes **its own** next match — Field 1's queue is never played on Field 2, even when a field
  is free. If a field has nothing of its own left, a shared match (the final, the bronze match)
  follows instead; the operator screen then shows it without anyone tapping.

---

## 8. Backup and restore

* **Settings → Backup → Download backup file** — a single JSON file with the tournament,
  bracket, every score action and the settings. This is the portable format.
* **Write backup to disk** — stores a timestamped file in `backups/` next to the database.
* **Restore** — pick a backup file, confirm, and the running tournament is replaced. A
  safety backup of the current state is written first, so a mistake is recoverable.
* Automatic backups run every 15 minutes by default (Settings → Backup), and
  rotate: the newest 20 files in `backups/` are kept, oldest first, chosen by
  write time rather than by file name.
* The host also keeps the live state in SQLite (`tournament.sqlite`) plus an append-only event
  log, so a crash or power cut restores the last valid state on the next start. The previous
  snapshot is kept alongside it as a fallback: if the newest one ever comes back unreadable,
  the tournament is recovered rather than silently reset to empty.

Data locations:

* Desktop app: `%APPDATA%\Tournament Scoreboard\data`
* From source: `./data` (override with `--data-dir` or `TOURNAMENT_DATA_DIR`)

---

## 9. Export

* Results, match history, participants and the event log as CSV.
* The full tournament as JSON (same format as a backup).
* **Finished tournaments get their own shelf.** The Tournament page has three
  categories: **Create new**, **Load saved** and **Finished**. When an event is
  marked complete, its setup is filed automatically under **Finished** with the
  date it ended, so the same tournament can be loaded and run again later. Filing
  is idempotent (two tabs cannot create two cards) and older events without a
  stored setup are simply skipped. Finished entries live in the same shelf file
  and `setups/` folder as ordinary saved setups.
* **Saved setups as a file.** On the Tournament page, every card on the
  shelf carries its own download button (▸ save that one setup as
  `saved-tournament-<name>-<date>.json`), and the shelf has the matching
  import: a file picked there is filed onto that host's shelf — nothing
  there is replaced, and the current tournament and settings are untouched.
  Settings → Export additionally downloads *every* setup as one
  `saved-tournaments-<date>.json`. To move a *running* tournament instead, use
  the backup file from §8 and restore.
* **Saved setups as their own files, automatically.** The shelf is also
  mirrored to a `setups/` folder in the data directory: every setup on the
  shelf lives there as `saved-tournament-<name>.json`, rewritten whenever the
  shelf changes (a restart also rebuilds anything missing) and removed when
  the setup is removed. The folder is reachable
  from the desktop app's *Help → Open data folder* menu entry. To move setups
  to another PC, copy the files into that PC's `setups/` folder and press
  **From data folder** on the shelf there (Settings → Export has it too).
  Files copied in are only read when the button is pressed, and they are
  removed once their setup is safely on the shelf; anything unreadable stays
  in place.
* Printable reports: **PDF** buttons open `/print/results`, `/print/bracket` or
  `/print/history` and use the browser's *Print → Save as PDF* — no server-side PDF library,
  no internet.

---

## 10. Security model

| Role | How you get it | What you can do |
| --- | --- | --- |
| Admin | Local access on the host PC, or the host QR link | Everything |
| Operator | The field-1/field-2 control link (optional PIN) | Score, start, pause, end — only on that field |
| Spectator | Any public URL, or no token at all | Read only; commands are rejected server-side |

* The server validates **every** command: name, payload shape, permission and field ownership.
* Control tokens live in `data/access.json`, deliberately outside the tournament data, so a
  shared tournament backup can never leak credentials.
* Tokens can be rotated individually (Settings → Security) when a tablet changes hands or a
  printed code goes missing; the old link stops working at once.
* Set an operator PIN for a real second factor: the link alone is then not enough to score.
* **Language**: English or German, chosen in **Settings → Language**. The host's choice follows to every phone, tablet and projector at once; and each device can pick its own without changing the hall.
* A spectator page cannot be turned into a controller from the browser — the read-only
  downgrade is applied on the server, not in the UI.

### 10.1 Secure remote access with Cloudflare Tunnel (optional)

The app stays entirely local. A standard Cloudflare Tunnel simply gives remote browsers a
public HTTPS address for the **same** local server — nothing is hosted in the cloud, no
router ports are opened, and no second backend is involved. `cloudflared` runs on the host PC
and dials out to Cloudflare; Cloudflare forwards requests back down the tunnel to the local
HTTP/WebSocket server.

| Item | Example |
| --- | --- |
| Public URL | `https://scoreboard.example.com` |
| Service type (tunnel) | `HTTP` |
| Local service | `http://localhost:3000` |
| WebSocket endpoint | `wss://scoreboard.example.com/ws` |

What becomes public: the spectator pages (`/`, `/bracket`, `/radball`, `/results`, `/games`,
`/display`, `/print`), `/api/state`, `/api/health` and `/ws`. Field control links
keep working remotely with their existing token and optional PIN. The host interface is
local-only by default (below).

#### Windows setup

1. Install the tunnel client: `winget install --id Cloudflare.cloudflared`.
2. Authenticate once: `cloudflared tunnel login`.
3. Create a tunnel: `cloudflared tunnel create scoreboard`.
4. Write `%USERPROFILE%\.cloudflared\config.yml` (replace the UUID and path with your own):

   ```yaml
   tunnel: 01234567-89ab-cdef-0123-456789abcdef
   credentials-file: C:\Users\You\.cloudflared\01234567-89ab-cdef-0123-456789abcdef.json
   ingress:
     - hostname: scoreboard.example.com
       service: http://localhost:3000
     - service: http_status:404
   ```

   Do **not** set `originRequest.httpHostOverride`: the server needs the public `Host` header
   to recognise which requests arrived through the tunnel. Leave WebSocket proxying at its
   default (enabled). The only local port used is the scoreboard's own port; you do not need
   to open another one.
5. Point DNS at the tunnel:
   `cloudflared tunnel route dns scoreboard scoreboard.example.com`.
6. Pin the scoreboard's port so the tunnel never follows an auto-port fallback:

   ```powershell
   node dist/server/backend/index.js --port 3000 --no-auto-port
   ```

7. Set the two environment variables **before** starting the scoreboard (PowerShell):

   ```powershell
   $env:PUBLIC_ORIGIN = "https://scoreboard.example.com"
   $env:PUBLIC_HOST_ACCESS = "false"
   npm start
   ```

   To make them permanent for this user:

   ```powershell
   setx PUBLIC_ORIGIN https://scoreboard.example.com
   setx PUBLIC_HOST_ACCESS false
   ```

   Example environment configuration (put this in your launcher, e.g. a `.bat`/PowerShell
   script; the app does not load `.env` files itself):

   ```text
   PUBLIC_ORIGIN=https://scoreboard.example.com
   PUBLIC_HOST_ACCESS=false
   PORT=3000
   ```

8. Start the tunnel: `cloudflared tunnel --config C:\Users\You\.cloudflared\config.yml run scoreboard`.
   For an always-on setup use a dashboard-managed tunnel and its service token:
   `cloudflared service install <TOKEN>`.

Open `https://scoreboard.example.com` to check the spectator view, and use
`http://127.0.0.1:3000/host` on the host PC for administration.

#### `PUBLIC_ORIGIN`

The exact public origin, scheme + hostname and nothing else:

* validated at start-up — a malformed value stops the server with a readable error;
* only `https://` is accepted (in every environment), with no credentials, path, query,
  fragment or non-default port, and not `localhost`/an IP address;
* when set, the HTTP cross-site check and the WebSocket upgrade check accept that exact
  origin *in addition to* the existing loopback/LAN names. `Sec-Fetch-Site`, the JSON
  content-type check and the local Host/IP list are unchanged;
* when unset, nothing changes: local/LAN behaviour is exactly as before, and remote
  hosts/origins are still rejected.

`X-Forwarded-Host`, `X-Forwarded-Proto` and arbitrary `Host`/`Origin` headers are never
trusted to grant anything. A public origin is accepted only when the `Host` names the
configured hostname *and* the `Origin` (or `Referer`) is exactly the configured HTTPS origin.

#### `PUBLIC_HOST_ACCESS`

Controls whether the Host interface may be reached through the public origin.

* Unset (backwards compatible) or `true`: an admin token works from the public URL as it
  always did from any reachable address — authentication is still required. Without a token
  a public visitor is a spectator, never an admin.
* `false` (recommended for a public tunnel): `/host` and the other management pages
  (`/setup`, `/teams`, `/settings`) return **403**, and every admin-only API endpoint
  (`/api/backup`, `/api/restore`, `/api/links`, `/api/system`, `/api/logs`, `/api/history`,
  `/api/prune`, `/api/access/rotate` and the restricted exports) is refused too — including
  direct requests that present a valid admin token. Live admin commands are downgraded as
  well. Field operators and spectators are unaffected.

This is enforced on the server for every request, not just by hiding links in the UI.
Because a tunnel's TCP connection comes from loopback, the server deliberately does **not**
treat a public request as the host PC: it uses the validated origin/Host pair (and Cloudflare's
own request markers, only to withhold privileges). Local browser access on the host PC keeps
its existing automatic admin.

#### Roles through the tunnel

| Who | How | Result |
| --- | --- | --- |
| Remote visitor, no token | Opens the public URL | Spectator; live scores and sync work, no commands |
| Remote field operator | Opens the field QR link (token in the URL fragment, PIN if set) | Scores only on that field, exactly as on the LAN |
| Remote admin | Admin token, only when `PUBLIC_HOST_ACCESS=true` | Full control as before |
| Host PC / LAN | `http://127.0.0.1:3000` or the WLAN address | Full host control, no token or QR code needed |

### Controlling without QR codes

Every device on the venue LAN has full host control as soon as it opens a page — no token in the
URL, no QR scan, and no setting to switch on. Open `/host` on a laptop, tablet or phone on the
WLAN and the *read-only session* notice is gone; the scoring buttons work straight away. The QR
codes still work and still hand a field phone its field-scoped operator link, but they are no
longer required to control anything.

This applies only to the local network. A visitor reaching the scoreboard through the public
link stays a read-only spectator even when the tunnel process itself connects from this PC; a
remote field operator still needs their QR link (and the PIN, if one is set). Treat the venue
WLAN as trusted: anyone who can join it can run the scoreboard.

No privilege is ever granted from Cloudflare headers or a remote IP address. `access.json`
is never served by any route. The frontend uses relative API paths and derives `wss:` from
`https:` automatically, so no local IP is baked into remote pages; QR codes keep advertising
the LAN address and continue to work exactly as before.

#### Local operation without Cloudflare

Nothing here is required for the normal offline setup. With both variables unset the server
behaves exactly as documented above in §4/§10: LAN QR codes, mDNS and the local host dashboard
are unchanged, and no code path needs internet access.

#### Troubleshooting remote access

* **`403` on a public page or API call** — check that `PUBLIC_ORIGIN` is exactly the
  browser's HTTPS origin (no trailing path/port), and that the tunnel does not rewrite the
  `Host` header (`httpHostOverride`). If you intended public Host access, set
  `PUBLIC_HOST_ACCESS=true`; otherwise use the local URL for administration.
* **The page loads but shows "Reconnecting"** — WebSockets must be allowed through the
  tunnel. Confirm the ingress entry is `service: http://localhost:3000`, that WebSockets are
  not disabled in Cloudflare, and that `wss://<public-host>/ws` reaches `/ws` locally. The
  client reconnects and resyncs automatically once the path works.
* **Local access still works, public does not** — the tunnel points at the wrong port. Start
  with `--port 3000 --no-auto-port` and make `config.yml` match. From the host PC,
  `curl http://127.0.0.1:3000/api/health` must answer before Cloudflare can.
* **A remote browser is treated as the host** — the request did not carry the public
  Host/Origin. Do not add `Cf-*` or `X-Forwarded-*` headers by hand; leave the default tunnel
  request headers in place.

### 10.2 Outbound public sync (Cloudflare Worker + Durable Object)

A second, independent option publishes a **read-only public mirror** to a Cloudflare Worker.
Unlike the tunnel in §10.1, this one needs no inbound path at all: the PC only ever makes
outbound HTTPS POST requests to the Worker, and Cloudflare has no way to connect back to the
scoreboard. The local app remains the authority and works exactly as before with the internet
unplugged.

Enable it with environment variables **before** starting the app (the app does not load
`.env` files):

```powershell
$env:PUBLIC_SYNC_ENABLED = "true"
$env:PUBLIC_SYNC_ENDPOINT = "https://your-worker.example.com/api/ingest"
$env:PUBLIC_SYNC_TOURNAMENT_ID = "hall-1"      # public channel id, 3-64 lowercase chars
$env:PUBLIC_SYNC_TOKEN = "<ingest secret>"     # set with wrangler secret put on the Worker
npm start
```

| Variable | Meaning |
| --- | --- |
| `PUBLIC_SYNC_ENABLED` | `true`/`false`; **off by default**. Off means no outbox file and no network calls. |
| `PUBLIC_SYNC_ENDPOINT` | Full HTTPS ingestion URL, ending in `/api/ingest`. No credentials, query or fragment. |
| `PUBLIC_SYNC_TOURNAMENT_ID` | The public channel id; the agent uses it as the Worker's `syncId`. |
| `PUBLIC_SYNC_TOKEN` | Bearer credential. Environment only — never in `access.json`, tournament data, the frontend bundle, logs or a committed config file. |
| `PUBLIC_SYNC_RETRY_BASE_MS`, `PUBLIC_SYNC_RETRY_MAX_MS` | Optional retry backoff bounds (defaults 1000 ms / 60000 ms). |

How it behaves:

* The agent subscribes to `TournamentStore` deltas. A pure allowlist in `src/shared/publicSync.ts`
  projects only public slices (tournament, fields, participant names, matches, standings,
  display settings and a curated activity window). Internal state — tokens, join links, local
  network details, operator identities, team library, saved setups, score history and notes —
  is never projected.
* Each envelope has a schema version, a unique event id, the tournament id and a monotonic
  local sequence. Envelopes are written to a durable SQLite outbox
  (`<data-dir>/public-sync.sqlite`) **before** any network call.
* Outbound HTTPS POST is the only network operation. A queued row is deleted only after
  Cloudflare answers `ok: true`; a duplicate acknowledgement counts as durable success.
  Failures retry with exponential backoff and survive restarts.
* A sequence gap, a stale snapshot or a recovery response makes the agent push a fresh full
  snapshot, which replaces older queued events.
* The store listener writes one small row and defers all I/O; scoring, operators, displays,
  Host pages and offline operation are unchanged. No command path exists on the Worker.

A separate **public spectator site** is built from `src/frontend/public/` into
`dist/client/public.html` and served by the Worker for `/`, `/display`, `/bracket`, `/games`
and `/results`. It has its own `PublicTournamentProvider`, fetches
`/api/state?syncId=…`, opens `/ws?syncId=…` and applies incremental events in place. The
`syncId` can be supplied as `?syncId=<tournament-id>` (default `hall-1`). It contains no
credentials, no Host/Operator routes, no controls and no command path; the local app and all
its routes are unchanged.

The snapshot carries a named **view** for the focused tournament and for every tournament
parked on a field. Visitors pick one from the *View tournament* dropdown; on a manual schedule
the *Standings & Schedule* screen shows the generated table and every fixture, and on a custom
tournament a second dropdown narrows the table and schedule to one group and its field. Older
snapshots without views keep showing the single tournament. All choices are saved on the device
only — the public site never sends a command.

What the public site's **Display** page shows is chosen in the Host's **Display panel**, in the
*Public website* row beside the field and "All fields" controls. That choice is independent of
the hall's projectors: the hall can stay on the clock while the website runs the score board.
It is an admin-only setting (`display.setPublicScreen`), is published with the ordinary settings
delta, and defaults to *Scores* when an older snapshot or agent does not carry it.

The Host can manage all of this from **Settings → Public Sync**: enable or disable publishing,
set the Worker URL and tournament ID, enter or replace the ingestion credential, see the mirror's
connection state, last successful sync, pending count and last error, queue a full snapshot, or
stop publishing entirely (which discards unsent public events). The credential is typed into a
password field, sent once to the local authenticated API and stored in `access.json` with the
other install secrets — never in tournament state, the frontend bundle or logs. Non-secret
settings live in `<data-dir>/public-sync.json`. A public visitor cannot reach any of these
screens or endpoints. Local scoring, operators, displays and every existing route are unchanged
whether publishing is on or off.

The Worker and its local setup are documented in `cloudflare/README.md`. Nothing is deployed
automatically.

---

## 11. Troubleshooting

**Phones cannot open the address**

1. Same Wi-Fi? Guest networks and "client isolation"/"AP isolation" block device-to-device
   traffic — turn that off or use another access point.
2. Check the address in the dashboard against the list in **Settings → Network**; a PC with
   VPN or several adapters can advertise the wrong one.
3. Allow the app through Windows Firewall on **private** networks (Settings → Network has a
   reminder). Do not disable the firewall completely.
4. Test from the host PC first: `http://127.0.0.1:<port>` must always work.

**A phone shows "Reconnecting"**

That is expected on a flaky WLAN. The app retries with backoff and resyncs the full state the
moment the link is back; nothing is lost because all state lives on the host.

**"Field 1 is currently controlled"**

Another device holds the field. Finish on that device, release it (host dashboard → Fields →
*Swap/Release*), or deliberately take over on the newer device.

**The score was entered wrong**

Type the correction on the operator screen (**Undo**), or use **Correct score** on the host
dashboard to set both numbers directly. Every change is in the scoring log and the event log.

**The tournament looks empty after a restart**

The host restores the last valid state automatically. If the database was damaged, restore the
newest file from `data/backups/` via **Settings → Backup → Restore**.

**"The web interface has not been built yet"**

Run `npm run build` (or `npm run dev` while developing) and reload.

**The install claims to be finished but `vite`/`tsc` "is not recognized"**

Older npm builds die part way through `npm install` — they print `Exit handler never
called!` — and still report success, so `node_modules` ends up without `node_modules/.bin`
and the next command finds no build tools. Update Node.js to 26 or newer
(`node --version`), delete `node_modules`, and run the starter again. `npm install` is the
step that fails, not the build.

**`npm run dist:win` stops at "Cannot create symbolic link"**

electron-builder's helper archive holds macOS symbolic links, and the 7-Zip it bundles cannot
create them without an elevated process, so the whole extraction fails over two `.dylib` files a
Windows build never uses. It is the tool cache, not the project: copy one of the numbered folders
it left behind (`%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\<number>`) to
`%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0` and run the command again.

**Port already in use**

The server automatically tries the next free port and prints the one it bound to. Pin a port
with `--port 3200` if you need a fixed address for a printed QR code.

**The first start prints npm warnings**

The starter installs with `--no-audit --no-fund` on purpose: that report is about the build
tooling (Electron, `electron-builder`, Vitest), never about the scoreboard. The server runs
on `express`, `qrcode` and `ws`, and `npm audit --omit=dev` reports no vulnerabilities.
Typing `npm install` by hand still shows everything.

**Diagnostics**

**Settings → Developer** shows the WebSocket state, reconnect count, clients per screen, the
round-trip of the last update and the host's log ring buffer — everything needed to diagnose
an event on the spot, without a terminal.

---

## 12. Project layout and development

```
src/shared/      types, protocol validation, command catalogue, stats, exports (no runtime deps)
src/backend/
  tournament/    bracket engine, tournament engine, scoring, match/field lifecycle,
                 team library, demo
  store/         state projection, autosave, event log, deltas to the WebSocket hub
  database/      SQLite driver + crash-safe JSON fallback behind one adapter
  network/       WebSocket hub, command dispatch, presence and conflict handling
  net/           LAN interface detection, QR generation, join links, mDNS
  auth/          tokens, scopes and the optional operator PIN
  http/          REST API, exports, backup/restore, static client
src/frontend/    React + TypeScript (no UI framework): pages, components, live client
electron/        desktop shell (server bootstrap, menus, multi-monitor windows)
tests/           engine, bracket, concurrency, persistence, protocol, access and team tests
```

```bash
npm run typecheck    # strict TS for client and server
npm run lint         # oxlint
npm test             # the full suite
npm run check        # typecheck + lint + tests (what CI runs)
npm run icons        # regenerate PWA icons and build/icon.ico
npm run dist:win     # Windows installer
```

### 12.1 Cutting a release

```bash
git tag v1.0.0
git push origin v1.0.0
```

The [release workflow](.github/workflows/release.yml) takes over from there: it runs the same
checks CI runs (`ci.yml` watches branches only, so the tag commit is verified here), refuses to
build unless the tag names the version in `package.json`, builds the installer and publishes it
with the changelog section for that version as the release notes. Those notes come from
[`scripts/changelog-section.mjs`](scripts/changelog-section.mjs), which stops the release when
this version has no section of its own — usually because the entries are still under
`## [Unreleased]` — rather than publishing a download page with nothing on it. A tag with a
suffix, such as `v1.0.0-rc.1`, is published as a pre-release so it never becomes *Latest*. To
retry a run that failed half way, use **Re-run all jobs** on the workflow run: it re-uses the
same tag instead of creating a second release.

See [docs/LINTING.md](docs/LINTING.md) for the lint rules and why no whole-file
formatter is used, and [CHANGELOG.md](CHANGELOG.md) for what changed.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data flow, the event/delta protocol
and the extension points.

---

## License

MIT.
