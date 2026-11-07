/**
 * Language catalogue.
 *
 * English and German, because the domain is German: Radball is a BDR-run sport,
 * the age classes are `U11`..`ELITE`, and the clubs are `RV <Ort> I/II`. A host
 * running a `BDR Deutsche Meisterschaft` is reading a German app with English
 * labels on it today, and "Undo"/"Correct score" is not what a volunteer calls
 * those buttons.
 *
 * Shape and rules:
 *
 *  - **One flat record per language**, keys are dotted paths (`nav.host`), so a
 *    missing translation is one `grep` away rather than a hunt through nested
 *    objects.
 *  - **English is the source of truth.** `Messages` is derived from `en`, so a
 *    key that exists only in German is a compile error rather than a silent
 *    blank on screen.
 *  - **No runtime framework, nothing fetched.** Every string ships in the
 *    bundle, which is what the offline-first promise requires -- an i18n library
 *    that pulls a locale file over the network would break it outright.
 *  - **`{name}` placeholders**, not a formatter library. Substituting one value
 *    into one string is all this app ever does.
 *  - **Brand terms stay put.** `Radball`, `RV <Ort>`, `U11`..`ELITE`, `BDR` and
 *    the ruleset ids are proper nouns; translating them would make the app
 *    disagree with the paperwork the host is holding.
 *  - **The engine's own sentences are here too.** Activity log lines and toasts
 *    are written by the server, so their English lives in
 *    `src/shared/eventMessages.ts` and is spread into `en` below; the German
 *    for each one sits in this file like every other string, which is what
 *    makes "the activity feed is still English" a failing test rather than a
 *    complaint.
 */
import { EVENT_TEXTS } from '../../shared/eventMessages';
import type { JsonValue } from '../../shared/types';

/** A language the app can run in. */
export type Locale = 'en' | 'de';

/** The two languages, in the order the switcher lists them. */
export const LOCALES: readonly Locale[] = ['en', 'de'] as const;

export const LOCALE_NAMES: Record<Locale, string> = {
  // Written the way each language names itself: a German host looking for
  // "Deutsch" should not have to read "German".
  en: 'English',
  de: 'Deutsch',
};

/** BCP 47 tag for `<html lang>` and `Intl` formatters. */
const INTL_TAG: Record<Locale, string> = { en: 'en-GB', de: 'de-DE' };

export const DEFAULT_LOCALE: Locale = 'en';

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */

const en = {
  /* --- application shell --- */
  'app.name': 'Tournament Scoreboard',

  /* --- navigation --- */
  'nav.home': 'Home',
  'nav.host': 'Host dashboard',
  'nav.field': 'Field operator',
  'nav.display': 'Display',
  'nav.bracket': 'Bracket',
  'nav.results': 'Results',
  'nav.radball': 'Radball',
  'nav.setup': 'New tournament',
  'nav.teams': 'Teams',
  'nav.settings': 'Settings',
  'nav.standings': 'Standings',
  'nav.settingsNetwork': 'Settings → Network',

  /* --- landing page --- */
  'home.demoCreated': 'Demo tournament created. Matches are on the fields.',
  'home.noAddress': 'No local network address detected.',
  'home.noAddressHint':
    'Devices will not be able to reach this host over Wi-Fi until the computer is connected to the venue network. Loopback (this PC) still works.',
  'home.wlanAvailable': 'Available to the WLAN',
  'home.wlanWaiting': 'Waiting for a network',
  'home.connected': 'Connected',
  'home.noNetwork': 'No network',
  'home.copyAddress': 'Copy address',
  'home.addressHint':
    'Open this address in the browser of any phone, tablet or laptop on the same Wi-Fi. Nothing to install — the interface is served directly from this PC. Field names, port and hostname live in',
  'home.thisDevice': 'This device',
  'home.connection': 'Connection',
  'home.onFieldsNow': 'On the fields now',
  'home.currentTournament': 'Current tournament',
  'home.status': 'Status',
  'home.pointsScored': 'Points scored',
  'home.queued': 'queued',
  'home.noLiveMatch': 'No match is on a field right now. Assign one from the',
  'home.dashboard': 'dashboard',
  'home.startEvent': 'Start an event',
  'home.choiceNewText': 'Name the event, enter or paste the participants, pick the format and generate the bracket.',
  'home.openExisting': 'Open existing tournament',
  'home.openExistingText':
    'The host remembers the running tournament. Restore a backup file from Settings → Backup.',
  'home.demoText': 'Eight teams, a full bracket and two live matches — the fastest way to test the whole system.',
  'home.readOnlyHint':
    'This device is read-only. Scan the host QR code (or open the host link on this PC) to control the tournament.',
  'home.firewallPanel': 'Firewall & connection check',
  'home.firewall1':
    'Windows may ask once for network access. Allow {app} on private networks. The app never changes your firewall rules by itself.',
  'home.firewall2':
    'Make sure the phone and this PC are on the same Wi-Fi and that the network is not set to “Guest” or isolated client mode.',
  'home.firewall3':
    'If the address does not open, check that the WLAN is not blocking device-to-device traffic, and try the other addresses listed in',
  'home.firewall4':
    'Everything works without internet. If your provider fails, the tournament continues — only the local Wi-Fi matters.',
  'home.noJoinLink': 'Waiting for the host to publish a join link.',
  'home.moreScreens': 'More screens',
  'home.hostOnly': 'Host only',
  'home.fieldCodeHint':
    'Each field’s operator code lives on its own field tab on the dashboard and is renewed with every tournament.',
  'home.fieldCodeHintGuest': 'Ask the host for the control link of the field you are running.',
  'home.allAddresses': 'All addresses on this host',
  'home.lastUpdate': 'Last update from host {time}',

  /* --- connection --- */
  'conn.connecting': 'Connecting',
  'conn.live': 'Live',
  'conn.reconnecting': 'Reconnecting',
  'conn.offline': 'Offline',

  /* --- roles --- */
  'role.admin': 'Host',
  'role.operator': 'Field operator',
  'role.spectator': 'Spectator',

  /* --- match lifecycle --- */
  'match.ready': 'Ready',
  'match.running': 'Running',
  'match.paused': 'Paused',
  'match.halftime': 'Halftime',
  /* The break between the two halves, and the countdown that runs on it. */
  'break.label': 'Break',
  'match.finished': 'Finished',
  'match.cancelled': 'Cancelled',
  'match.scheduled': 'Scheduled',
  'match.pending': 'Pending',
  'match.bye': 'Bye',
  'match.awaiting': 'Awaiting participants',
  /* --- why a match is still waiting (see `waitingReason`) --- */
  'match.waitingFor': 'Waiting for {what}',
  'match.waitingWinnerOf': 'the winner of {round} #{n}',
  'match.waitingLoserOf': 'the loser of {round} #{n}',
  'match.waitingGroupPlace': '{group} in {ordinal} place',
  'match.waitingFeeder': 'a feeder match',
  'match.waitingParticipant': 'a participant',
  'match.joinAnd': ' and ',

  /* --- match actions --- */
  'action.start': 'Start',
  'action.pause': 'Pause',
  'action.resume': 'Resume',
  'action.finish': 'End match',
  'action.chooseWinnerFinish': 'Choose winner & finish',
  'action.finishFromScore': 'Finish using score',
  'action.endHalf': 'End 1st half',
  'action.end': 'End',
  'action.reset': 'Reset',
  'action.undo': 'Undo',
  'action.redo': 'Redo',
  'action.correct': 'Correct score',
  'action.assign': 'Assign',
  'action.unassign': 'Clear field',
  'action.swap': 'Swap fields',
  'action.autoAssign': 'Auto-assign next',
  'action.override': 'Manual override',
  'action.save': 'Save',
  'action.cancel': 'Cancel',
  'action.close': 'Close',
  'action.add': 'Add',
  'action.remove': 'Remove',
  'action.edit': 'Edit',
  'action.rename': 'Rename',
  'action.replace': 'Replace',
  'action.continue': 'Continue',
  'action.back': 'Back',
  'action.import': 'Import',
  'action.delete': 'Delete',
  'action.print': 'Print',
  'action.apply': 'Apply',
  'action.copy': 'Copy',
  'action.copyHint': 'Click to copy',
  'action.hide': 'Hide',
  'action.show': 'Show',
  'action.selectAll': 'Select all',
  'action.clear': 'Clear',

  /* --- scoring --- */
  'score.points': '{n} points',
  'score.winner': 'Winner',
  'score.loser': 'Loser',
  'score.draw': 'Draw',
  'score.recordDraw': 'Record a draw',
  'score.side': 'Side {side}',
  'score.of': '{a} : {b}',
  'score.zero': '0',
  'score.leading': 'Leading',
  'score.endedAsDraw': 'Ended as a draw — nobody advanced from this match.',
  'score.eliminated': '{name} eliminated',

  /* --- clock --- */
  'clock.up': 'Counting up',
  'clock.down': 'Counting down',

  /* --- fields --- */
  'field.label': 'Field {n}',
  'field.count': 'Playing fields',
  'field.name': 'Field name',
  'field.queue': 'Queue',
  'field.completed': 'Completed',
  'field.activity': 'Activity',
  'field.free': 'Free',
  'field.shared': 'Shared · either field',
  'field.controlled': '{field} is currently controlled by {who}.',
  'field.assignTo': 'Assign to {field}',

  /* --- setup wizard --- */
  'setup.title': 'New tournament',
  'setup.step.name': 'Event',
  'setup.step.format': 'Format',
  'setup.step.fields': 'Fields',
  'setup.step.roster': 'Roster',
  'setup.step.rules': 'Rules',
  'setup.step.review': 'Review',
  'setup.name': 'Tournament name',
  'setup.format': 'Format',
  'setup.doubleElim': 'Double elimination',
  'setup.thirdPlace': 'Third-place match',
  'setup.draw': 'Draw',
  'setup.drawAuto': 'Automatic',
  'setup.drawManual': 'Assign yourself',
  'setup.seed': 'Seed value',
  'setup.duration': 'Match duration',
  'setup.increments': 'Scoring buttons',
  'setup.autoLoadNext': 'Load the next match automatically',
  'setup.autoAssignNext': 'Auto-assign the next match',
  'setup.create': 'Generate bracket & open dashboard',
  'setup.demo': 'Demo',
  'setup.enterName': 'Enter a tournament name.',
  'setup.importCsv': 'Import CSV',
  'setup.load': 'Load',
  'setup.saved': 'Saved setups',
  'setup.savedHint': 'Saved setup “{name}”. Load it any time to run this event again.',
  'setup.savedUpdated': 'Saved setup “{name}” updated.',
  'setup.savedUpdatedHint': 'Saved setup “{name}” updated. Load it any time to run this event again.',
  'setup.hostOnlyLede': 'Creating a tournament requires the host interface.',
  'setup.backToStart': 'Back to start',
  'setup.wholeNumber': 'Enter a whole number from 0 to 240.',
  'setup.editSaved': 'Edit saved setup',
  'setup.editExample': 'Edit example setup',
  'setup.createTitle': 'Create tournament',
  'setup.changingSaved':
    'Changing “{name}”. Nothing is created and the live tournament is left alone until you save.',
  'setup.changingExample':
    'Changing the “{name}” example. Saving files your version on the shelf; the example that ships with the app stays as it is.',
  'setup.loadHint': 'Start a new event from scratch, or open one you saved earlier and run it again.',
  'setup.createHint':
    'Fill in the event, then create it. Save it first if you want to run it again another day.',
  'setup.createOrLoad': 'Create or load a tournament',
  'setup.createNew': 'Create new',
  'setup.loadSaved': 'Load saved',
  'setup.draftSaved': 'Draft saved on this device · {time}',
  'setup.newSetup': 'New setup',
  'setup.discardChanges': 'Discard changes',
  'setup.saveToShelf': 'Save to shelf',
  'setup.saveChanges': 'Save changes',
  'setup.startNew': 'Start new',
  'setup.clearDraftTitle': 'Clear this draft and start a new tournament',
  'setup.saveSetup': 'Save setup',
  'setup.editingCopy': 'Editing a copy of the “{name}” example',
  'setup.editingSaved': 'Editing the saved setup “{name}”',
  'setup.eventNameLabel': 'Event name',
  'setup.savingAsks':
    'Saving asks for a shelf name and files this version as your own setup — the example that ships with the app is left untouched.',
  'setup.shelfNameLabel': 'Shelf name',
  'setup.editingChanges': 'Editing changes what a future Load creates.',
  'setup.backToSaved': 'Back to saved setups',
  'setup.draftRecovered': 'Draft recovered',
  'setup.draftRecoveredHint': 'Your unsent setup was restored from this device.',
  'setup.discard': 'Discard',
  'setup.stepOf': 'Step {n} of 6',
  'ph.cityOpen': 'City Open 2026',
  'setup.nameHint': 'Shown on the board, results, bracket and every connected phone.',
  'setup.competitionType': 'Competition type',
  'setup.formatAria': 'Tournament format',
  'setup.radballIntro': 'Radball 2er is a round-robin competition',
  'setup.radballIntroBefore':
    'Official 3/1/0 points, goal difference, decision matches and 4-meter shootouts. Pick the',
  'setup.radballIntroAfter':
    'preset for two equal groups on two fields, run in parallel, with a final phase that decides every place — the documented ten-team shape is two groups of five, and any even roster of four or more works the same way. The default preset creates one single-round-robin group and lets the group table decide the result.',
  'setup.worldCup': 'World Cup',
  'setup.thirdPlaceSwitch': 'Play a third-place match',
  'setup.thirdPlaceHint': 'Both semifinal losers meet for bronze.',
  'setup.doubleElimHint':
    'Every participant stays in until one champion remains or the lower bracket is eliminated.',
  'setup.fieldsPanel': 'Playing fields',
  'setup.fieldCountAria': 'Number of playing fields',
  'setup.fieldsHint':
    'Every field gets its own queue, operator screen and QR code. Names appear on the dashboard, phones and displays.',
  'setup.rostersTeams': '{field} teams',
  'setup.rostersParticipants': '{field} participants',
  'setup.startFromSaved': 'Start from your saved teams',
  'setup.manageLibrary': 'Manage library',
  'setup.desc.name': 'Name the event once; every connected screen inherits it.',
  'setup.desc.format': 'Choose the competition structure before entering any teams.',
  'setup.desc.fields': 'Set up the surfaces that can run at the same time.',
  'setup.desc.rosterRadball': 'Paste one 2er team per line: team name, player 1, player 2.',
  'setup.desc.roster': 'Paste one participant per line. Field tabs preserve each roster’s home block.',
  'setup.desc.rulesRadball': 'Start with the safe standard preset; reveal official variations only when needed.',
  'setup.desc.rules': 'Choose how the opening round is drawn and how the next match follows each result.',
  'setup.desc.rulesSchedule':
    'Lay out the matches you want: pick the two teams for each one, name the round it belongs to, and pin it to a field if it has one.',
  'setup.desc.match':
    'How long one match runs, how it is scored, and what happens to the next one when this one finishes.',
  'setup.desc.review': 'Check every consequential value before creating live fixtures.',
  'setup.formatRadballName': 'Radball 2er — round robin',
  'setup.totalDuration': 'Total match duration',
  'setup.durationPresets': 'Match duration presets',
  'setup.minutesShort': '{n} min',
  'setup.minutesAria': 'Minutes',
  'setup.secondsAria': 'Seconds',
  'setup.minusMinute': 'One minute less',
  'setup.plusMinute': 'One minute more',
  'setup.minusFiveSeconds': 'Five seconds less',
  'setup.plusFiveSeconds': 'Five seconds more',
  'setup.durationHint':
    'Every new match counts down from {time} total, with a halftime pause between halves.',
  'setup.unassignedField': 'Unassigned field',
  'setup.noField': 'no field',
  'setup.atLocation': '{field}, line {line}',
  'setup.roster.teamNamed': 'Team "{name}"',
  'setup.roster.playerNamed': 'Player "{name}"',
  'setup.err.duplicateAt': '{what} is already used at {where}. {rule}',
  'setup.err.teamName': 'Enter a team name in column 1.',
  'setup.err.teamNameLong': 'Team name must be 60 characters or fewer.',
  'setup.err.clubLong': 'The optional club must be 60 characters or fewer.',
  'setup.err.bothPlayers':
    'Enter both player names in columns 2 and 3 (team name, player 1, player 2).',
  'setup.err.samePlayer': 'Player 1 and player 2 must be different people.',
  'setup.err.playerLong': 'Player names must be 60 characters or fewer.',
  'setup.err.teamUnique': 'Each team name must be unique within a field.',
  'setup.err.playerUnique': 'Each player can appear only once within a field.',
  'setup.err.participantLong': 'Participant name is longer than 60 characters.',
  'setup.err.participantTeamLong': 'Team is longer than 60 characters.',
  'setup.err.duplicateParticipant': 'Already on the roster — first entered on {field}, line {line}.',
  'setup.err.rosterSummaryOne': 'Fix 1 roster issue: {message}',
  'setup.err.rosterSummaryMany': 'Fix {count} roster issues: {message}',
  'setup.err.rosterBeforeOne': 'One roster row still needs fixing. It is listed below.',
  'setup.err.rosterBeforeMany': '{count} roster rows still need fixing. They are listed below.',
  'setup.err.placeAll': 'Place all {count} participants before continuing.',
  'setup.err.duration': 'Match duration must be at least 10 seconds.',
  'setup.err.needTwoParticipants': 'Add at least 2 participants.',
  'setup.err.seedRange': 'Seed value must be a whole number from 0 to 2147483648.',
  'setup.err.nameRequired': 'Enter a tournament name.',
  'setup.err.fieldNamesLong': 'Field names must be 24 characters or fewer.',
  'setup.err.increments': 'Scoring buttons need 1–6 unique whole numbers other than zero.',
  'setup.err.radballTeams': 'A Radball competition needs at least 3 teams.',
  'setup.err.groupSize': 'Every group needs at least 2 teams. Use fewer groups.',
  'setup.err.bdrFive': 'The BDR Elite preset is defined for exactly 5 teams.',
  'setup.err.worldCupFields':
    'The World Cup format needs two playing fields: Group A on field 1, Group B on field 2.',
  'setup.err.minRest': 'Minimum rest must be a whole number from 0 to 240 minutes.',
  'setup.err.rankingGroups': 'Ranking matches need a group of at least 4 teams for every group.',
  'setup.err.wcAdrift':
    '{team} is registered on {where}. The World Cup format plays one group per field: Group A takes {a}, Group B {b}.',
  'setup.err.wcUneven':
    '{a} has {aCount} teams and {b} has {bCount}: both groups need the same number for the final phase, since every place is decided by an A-rank against the same B-rank.',
  'setup.err.wcTooSmall':
    'Each group needs at least 2 teams for a final phase; this roster gives {count} per group.',
  'setup.radballLabel.bdrPreset': 'BDR Elite — Final, 3rd and 5th place',
  'setup.radballLabel.worldCupOk':
    'World Cup — 2 × {size} round robin, then {phase} final-phase matches ({teams} teams)',
  'setup.radballLabel.worldCupBad':
    'World Cup — needs two equal groups of at least 2; this roster has {first} on one field and {second} on the other',
  'setup.radballLabel.standard': 'Standard group table',
  'setup.radballLabel.ranking': '{n} qualifiers from each group — Final, 3rd, 5th …',
  'setup.radballLabel.roundRobin': '{n} qualifiers from each group — final round robin',
  'setup.radballLabel.tableDecides': 'Group table decides',
  'setup.step.participants': 'Participants',
  'setup.step.radballTeams': 'Radball teams',
  'setup.step.radballRules': 'Radball rules',
  'setup.step.bracket': 'Bracket & match',
  'setup.step.schedule': 'Schedule',
  'setup.step.match': 'Match',
  'setup.libraryAddedOne': '1 team added to {field}.',
  'setup.libraryAddedMany': '{count} teams added to {field}.',
  'setup.librarySkipped': '{count} already on that field and left out.',
  'setup.err.noRows': 'No roster rows were found in that file.',
  'setup.err.nameToContinue': 'Enter a tournament name to continue.',
  'setup.err.chooseType': 'Choose a competition type.',
  'setup.err.nameFields': 'Give every playing field a name.',
  'setup.err.addRadballTeams': 'Add at least 3 Radball teams.',
  'setup.err.rosterToContinueOne': 'One roster row still needs fixing. It is listed below.',
  'setup.err.rosterToContinueMany': '{count} roster rows still need fixing. They are listed below.',
  'setup.err.create': 'The tournament could not be created.',
  'setup.err.update': 'This setup could not be updated.',
  'setup.err.save': 'This setup could not be saved.',
  'setup.err.cannotCreate':
    '“{label}” could not be created as it stands. Fix the highlighted step.',
  'setup.toastReadyOne': '{name} is ready. The first matches are assigned across 1 field.',
  'setup.toastReadyMany':
    '{name} is ready. The first matches are assigned across {count} fields.',
  'setup.noLibraryTeams': 'No teams are filed under {age} yet.',
  'setup.openLibrary': 'Open the team library',
  'setup.libraryStays': 'to add some — they stay on the host between tournaments.',
  'setup.libraryAgeAria': 'Library age group',
  'setup.libraryAgeTeams': '{age} teams',
  'setup.onFieldBadge': 'on {field}',
  'setup.addTeamsOneAria': 'Add 1 team to {field}',
  'setup.addTeamsManyAria': 'Add {count} teams to {field}',
  'setup.addToField': 'Add to {field}',
  'setup.fieldRostersAria': 'Field rosters',
  'setup.rosterLabelRadball': 'One 2er team per line: team name, player 1, player 2',
  'setup.rosterLabelParticipants': 'One participant per line: name, team, optional seed',
  'setup.rosterExample': 'Player One,Team A\nPlayer Two,Team B',
  'setup.wcRosterHint':
    'World Cup: each field is a group — {a} is Group A and {b} is Group B, so put the same number of teams on both.',
  'setup.rosterHintRadball':
    'Enter the team name once, then both player names. One line is one 2er team. Names may repeat across fields, but each field must contain each team and player only once.',
  'setup.rosterHintParticipants':
    'A numeric third column sets the seed. The same participant must not appear twice.',
  'setup.countTeams': '{n} teams',
  'setup.countParticipants': '{n} participants',
  'setup.importedCount': '{n} imported',
  'setup.onFieldCount': '{n} on {field}',
  'setup.fixTeamRows': 'Fix these team rows',
  'setup.fixRows': 'Fix these rows',
  'setup.lineIssue': 'Line {line}: {message}',
  'setup.moreIssues': '+{n} more',
  'setup.homeFieldHint':
    'Home-field tags stay with each team. Fixtures with two teams from one field prefer that field.',
  'setup.drawHintParticipants':
    'The manual draw can place each field roster separately, while automatic mode balances the whole roster.',
  'setup.replaceExample': 'Replace with example',
  'setup.radballRulesTitle': 'Radball rules',
  'setup.modeAria': 'Radball setup mode',
  'setup.modeStandard': 'Standard preset',
  'setup.modeWorldCup': 'World Cup (2 groups)',
  'setup.modeAdvanced': 'Advanced rules',
  'setup.ageCategory': 'Age category',
  'setup.ageAria': 'Radball age category',
  'setup.ageHint':
    '{desc} · {group} minute group matches · {decision} minute decision matches',
  'setup.reducedTimeLabel': 'Tournament reduced time',
  'setup.reducedTimeHint':
    'Every group match uses 2 × 5 minutes; decision matches use 1 × 5 minutes.',
  'setup.safePreset': 'Safe starting preset',
  'setup.safePresetHint':
    'One group, every team plays every other team once, no final round, no minimum rest. This setup is valid for any roster from 3 teams upward.',
  'setup.wcSummary':
    '{teams} teams · 2 groups of {size} · Group A on {a}, Group B on {b}',
  'setup.wcSummaryNoSize': 'World Cup format · Group A on {a}, Group B on {b}',
  'setup.wcExplainer':
    'Two equal groups, each a single round robin, so every position is decided by a result. The group is the field: {a} is Group A and {b} is Group B, so the teams are split by the roster they were entered on — there is nothing else to assign. Then the same final phase whatever the size: cross-group semifinals from the top two of each group, the third-place match, the Radball Final, and one placement match for every other pair of positions — down to 9th/10th in the ten-team case. A1–A{n} and B1–B{n} are the finished positions, so a corrected group result moves the final pairings with it.',
  'setup.wcNeedsTwo':
    'The World Cup format needs two equal groups of at least 2 teams, one per playing field.',
  'setup.minRestLabel': 'Minimum rest per team (minutes)',
  'setup.minRestHint':
    '0 disables it. Automatic assignment respects this window; a manual host assignment can override it.',
  'setup.groupsLabel': 'Groups',
  'setup.groupsAria': 'Number of groups',
  'setup.doubleLegLabel': 'Double round robin',
  'setup.doubleLegHint': 'Play every pairing once in each direction.',
  'setup.afterGroups': 'After the group stage',
  'setup.finalRoundAria': 'Radball final round',
  'setup.finalNone': 'Group table decides',
  'setup.finalRoundRobin': 'Final round robin',
  'setup.finalRanking': 'Ranking matches',
  'setup.rankingWarn':
    'Ranking matches qualify the top 4 from every group. Each group must contain at least 4 teams.',
  'setup.bdrPresetLabel': 'BDR Deutsche Meisterschaft 2er-Radball Elite preset',
  'setup.bdrPresetHint':
    'Exactly 5 teams: one single round robin, then Final, 3rd and 5th place matches.',
  'setup.bdrNeedsFive': 'The BDR Elite preset needs exactly 5 teams; this roster has {n}.',
  'setup.fewerGroups': 'Use fewer groups so every group has at least 2 teams.',
  'setup.incrementsHint': 'Comma separated, e.g. 1,2,3',
  'setup.incrementsUse': 'Use 1–6 unique whole numbers other than zero.',
  'setup.autoAssignHint': 'When a result lands, put the next eligible match on that field.',
  'setup.autoAssignHintShort': 'Keep each field supplied after a result.',
  'setup.autoLoadHint': 'The operator phone shows the next match automatically.',
  'setup.autoLoadHintShort': 'The operator phone advances without another tap.',
  'setup.drawModeAria': 'Bracket draw mode',
  'setup.drawAutomatic': 'Automatic draw',
  'setup.drawManualMode': 'Place manually',
  'setup.seededLabel': 'Seeded draw',
  'setup.seededHint':
    'Explicit seeds are protected; unseeded entries fill the remaining slots.',
  'setup.seedHint':
    'The same value always produces the same draw. Leave blank for a new random draw.',
  'setup.bracketSlots': '{slots} bracket slots · {byes} byes',
  'setup.homeBlocksHint': 'Home-field blocks are kept together before seeding.',
  'setup.drawFilterAria': 'Manual draw field filter',
  'setup.autoFill': 'Auto-fill {field}',
  'setup.shuffleField': 'Shuffle field',
  'setup.clearField': 'Clear field',
  'setup.placedCount': '{placed}/{total} placed',
  'setup.addParticipantsFirst': 'Add participants on the roster step first.',
  'setup.openingMatch': 'Opening match {n}',
  'setup.slot': 'Slot {n}',
  'setup.bye': '— bye —',
  'setup.stillUnplaced': 'Still unplaced: {names}',
  'setup.moreNames': ' (+{n} more)',
  'setup.reviewTitle': 'Review & start',
  'setup.reducedTimeShort': 'reduced time',
  'setup.officialDuration': 'official duration',
  'setup.roundRobinDouble': 'double',
  'setup.roundRobinSingle': 'single',
  'setup.roundRobinSuffix': 'round robin',
  'setup.reviewAfterGroups': 'After groups',
  'setup.reviewMatchTime': 'Match time',
  'setup.matchTimeValue': '{group} min group · {decision} min decision',
  'setup.reviewFinalPhase': 'Final phase',
  'setup.finalPhaseValue': '{n} matches · places 1–{places}, each decided by a match',
  'setup.groupSplit': 'Group split',
  'setup.reviewBracket': 'Bracket',
  'setup.bracketValue': '{slots} slots · {byes} byes · {mode}',
  'setup.seededShort': 'seeded draw',
  'setup.randomShort': 'random draw',
  'setup.placedManually': '{placed}/{total} placed manually',
  'setup.reviewDuration': 'Duration',

  /* --- the manual schedule --- */
  'setup.scheduleIntro':
    'No draw, no byes, no rounds you did not ask for. Pick the two teams for each match and it goes on the board exactly like that.',
  'setup.scheduleAdd': 'Add match',
  'setup.scheduleShuffle': 'Random order',
  'setup.scheduleShuffleHint':
    'Puts the matches below into a random order -- only when you press it, never on its own. A match keeps its round label and its field.',
  'setup.scheduleRemove': 'Remove this match',
  'setup.scheduleEmpty': 'No matches yet. Pick two teams above to add the first one.',
  'setup.scheduleMoveUp': 'Move earlier',
  'setup.scheduleMoveDown': 'Move later',
  'setup.scheduleRound': 'Round',
  'setup.scheduleDetails': 'Round & field',
  'setup.scheduleSameTeam': 'A team cannot play against itself.',
  'setup.matchNumber': 'Match {n}',
  'setup.schedulePickTeam': '— pick a team —',
  'setup.scheduleRoundPlaceholder': 'Group stage',
  'setup.scheduleUnplayed': 'Not in any match yet: {names}{more}',
  'setup.scheduleRoundHint':
    'Matches sharing a round name sit together on the board — “Group stage”, “Semifinals”, “Final”.',
  'setup.scheduleField': 'Field',
  'setup.scheduleFieldAny': 'Any field',
  'setup.scheduleRoundFallback': 'Match {n}',
  'setup.scheduleReview': 'Schedule',
  'setup.scheduleReviewValue': '{n} matches · {rounds} rounds',
  'setup.scheduleReviewValueOne': '1 match · {rounds} rounds',
  'setup.reviewRounds': 'Rounds',
  'setup.scheduleRosterHint':
    'Only the teams in your matches play. Enter everyone, then pick the pairings you want.',
  'setup.err.needOneMatch': 'The schedule is empty. Add the first match with the "Add match" button.',
  'setup.err.fillBothSides': 'Every match needs two teams.',
  'setup.err.unknownParticipant': '“{name}” is no longer on the roster. Pick both teams again.',
  'setup.err.tooManyMatches': 'A manual schedule holds at most {n} matches.',
  'dialog.removeMatchBody': '“{round}” is taken off the schedule. The result, if it has one, goes with it.',
  'dialog.removeMatchHint': 'The teams stay on the roster — only this fixture disappears.',
  'dialog.overrideRunning': 'This match is on a field right now. Reset it before changing its teams.',
  'host.scheduleAddHint': 'Write one more fixture into this schedule',
  'host.scheduleProgress': '{played} of {total} played',
  'setup.perMatch': '{time} per match',
  'setup.reviewScoring': 'Scoring',
  'setup.reviewNextMatch': 'Next match',
  'setup.autoSummary': 'Auto-assign {assign} · Auto-load {load}',
  'setup.on': 'on',
  'setup.off': 'off',
  'setup.reviewFirstStop': 'First stop',
  'setup.firstStopValue':
    'Dashboard with the first eligible fixture assigned to each free field',
  'setup.rosterDetails': 'Roster details',
  'setup.missingRider': 'Missing rider',
  'setup.noTeam': 'No team',
  'setup.noHomeRoster': 'No home roster — matches can still use this field.',
  'setup.replaceWarn': 'A loaded tournament will be replaced.',
  'setup.replaceWarnBody':
    '“{name}”, its results, assignments and current operator QR links will end. The next screen asks for explicit confirmation.',
  'setup.createDashboard': 'Create & open dashboard',
  'setup.createBracketDashboard': 'Create bracket & open dashboard',
  'setup.createScheduleDashboard': 'Create schedule & open dashboard',
  'action.next': 'Next',
  'common.yes': 'yes',
  'common.no': 'no',
  'dialog.replaceTitle': 'Replace loaded tournament?',
  'dialog.replaceConfirm': 'Replace tournament',
  'dialog.keepEditing': 'Keep editing',
  'dialog.replaceBody':
    '{name} and all of its scores, brackets or standings, results and field assignments will be removed from the live screens.',
  'dialog.replaceQr':
    'Every field operator QR link will be replaced. Already-open operator sessions are closed and must reconnect with the new link.',
  'dialog.replaceSame':
    'The same event starts again from scratch: no results, no bracket, no field assignments.',
  'dialog.replaceWith': 'It will be replaced by {name}, loaded ready to play.',
  'teams.err.nameColumn': 'Enter a team name in column 1.',
  'teams.err.nameLong': 'Team name must be 60 characters or fewer.',
  'teams.err.clubLong': 'The optional club must be 60 characters or fewer.',
  'teams.err.differentPlayers': 'Player 1 and player 2 must be different people.',
  'teams.err.playerNamesLong': 'Player names must be 60 characters or fewer.',
  'teams.err.duplicateName':
    '"{name}" appears on {count} lines. The library keeps one entry per team name.',
  'teams.lineSummary': 'Line {line}: {message}',
  'teams.lineSummaryMore': 'Line {line}: {message} (+{n} more)',
  'teams.err.name': 'Enter a team name.',
  'teams.err.maxChars': '60 characters or fewer.',
  'teams.err.differFromPlayer1': 'Must differ from player 1.',
  'teams.emptyNone': 'No teams on file yet. Add one above, or paste a list below.',
  'teams.emptyGroup':
    'Nothing filed under {age} yet. Pick another group on the left, or add a team here.',
  'teams.col.players': 'Players',
  'teams.col.actions': 'Actions',
  'teams.fixLines': 'Fix these lines',
  'teams.libraryNote':
    'The library lives on the host and survives new tournaments, resets and restarts.',
  'teams.onFileOne': '{count} teams on file in 1 age group.',
  'teams.onFileMany': '{count} teams on file across {groups} age groups.',
  'teams.removeTitle': 'Remove this team?',
  'teams.removeBody':
    '{name} will be taken out of the library. A tournament that already uses it keeps its own copy of the roster.',
  'teams.replaceTitle': 'Replace the whole library?',
  'teams.replaceBody':
    'All {all} teams on file will be removed and replaced by the {parsed} pasted teams. This cannot be undone.',
  'teams.logoLegend': 'Logo',
  'teams.logoAria': 'Team logo',
  'teams.logoDefaultTitle': 'Use the folder default',
  'teams.logoNone': 'none',
  'teams.logoDefault': 'Default',
  'teams.checkDetails': 'Check the team details.',
  'teams.bulkLabel': 'One 2er team per line: team name, club, player 1, player 2, age group',
  'teams.bulkHint':
    'Club, players and age group are optional. Without an age group every line is filed under {age}. A header row is ignored, and a squad called “U13” is still a squad.',
  'teams.bulkReadyOne': '1 team ready',
  'teams.bulkReadyMany': '{n} teams ready',
  'teams.bulkToFix': '{n} to fix',
  'teams.logoGone':
    '{file} is not in the logos folder any more, so it shows as the default. Pick another file.',
  'teams.logoFolderOne': '1 logo in the folder.',
  'teams.logoFolderMany': '{count} logos in the folder.',
  'teams.logoFolderHint':
    'Put a PNG, JPG, WEBP, GIF, AVIF or SVG in {dir} and it appears here.',
  'teams.logoFolderMissing':
    'No logos folder yet. Create {dir} and put a PNG, JPG, WEBP, GIF, AVIF or SVG in it, then refresh this page.',
  'teams.refreshLogos': 'Refresh logos',
  'saved.untitled': 'Untitled setup',
  'saved.bdrPreset': 'BDR Elite preset',
  'saved.worldCup10': '10-team World Cup',
  'saved.groupOne': '{n} group',
  'saved.groupMany': '{n} groups',
  'saved.homeAway': 'home & away',
  'saved.rankingMatches': 'ranking matches',
  'saved.finalRoundRobin': 'final round robin',
  'saved.minRest': '{n} min rest',
  'saved.oneGroup': 'one group',
  'saved.placedByHand': 'draw placed by hand',
  'saved.manualOne': '{n} match written by hand',
  'saved.manualMany': '{n} matches written by hand',
  'saved.randomDraw': 'random draw',
  'saved.seededBronze': 'seeded draw · bronze match',
  'saved.seededDraw': 'seeded draw',
  'saved.unknownDate': 'date unknown',
  'saved.today': 'saved today',
  'saved.yesterday': 'saved yesterday',
  'saved.daysAgo': 'saved {n} days ago',
  'saved.date': 'saved {date}',
  'saved.renamedToast': 'Saved setup renamed to “{name}”.',
  'saved.removedToast': 'Saved setup “{name}” removed.',
  'saved.intro':
    'Loading a setup fills the wizard so you can check it and change anything before a single fixture exists -- nothing is created until you walk through the steps yourself. Saved setups survive new tournaments, resets and restarts.',
  'saved.onlyExample': 'Only the example so far',
  'saved.onlyExampleBefore':
    'Load it to see the software working, then fill in the wizard and use',
  'saved.saveCurrentSetup': 'Save current setup',
  'saved.onlyExampleAfter': 'to keep your own event for next time.',
  'saved.exampleBadge': 'Example',
  'saved.exportHint':
    'Downloads every saved setup as one file. Import it on any other scoreboard to file the same setups there -- the rosters travel inside each setup.',
  'saved.exportAction': 'Export saved setups (.json)',
  'saved.importAction': 'Import saved setups',
  'saved.importHint':
    'Adds the setups from an exported file to this shelf. Nothing on the shelf is replaced, and no tournament or setting is touched.',
  'saved.importFolderAction': 'From data folder',
  'saved.importFolderHint':
    'Every setup on the shelf is also written to the data folder ("setups") as its own file. Copy those files to another scoreboard and press the button there -- no file picker needed.',
  'saved.importFolderDoneOne': 'Imported one saved setup from the data folder.',
  'saved.importFolderDoneMany': 'Imported {n} saved setups from the data folder.',
  'saved.importFolderSkipped': '{n} skipped.',
  'saved.importFolderUnreadable': 'Unreadable files: {n}.',
  'saved.importFolderShelfOnly': 'Everything in the data folder is already on the shelf.',
  'saved.importFolderUnusable': 'No usable setup files in {path} ({n} unreadable).',
  'saved.importFolderEmpty': 'No setup files in the data folder yet -- looked in {path}.',
  'saved.importFolderStale':
    'The server answered without a result. Restart the scoreboard so the app and its server are the same version.',
  'saved.importedToast': 'Saved setups imported.',
  'saved.importInvalid': 'That file is not a saved-setup export.',
  'saved.importConfirmTitle': 'Import saved setups',
  'saved.importConfirmBody':
    'Files {n} saved setups onto the shelf of this scoreboard (it holds at most 64). Setups already on the shelf are kept; identical ones are skipped.',
  'saved.exportOneTitle': 'Save this setup to a file',
  'saved.shipsWithApp': 'ships with the app',
  'saved.changeExampleTitle':
    'Change this example, then save your own copy to the shelf',
  'saved.removeTitle': 'Remove this saved setup?',
  'saved.removeBody':
    '{label} will be taken off the shelf. A tournament already created from it keeps everything it needs -- this only stops you loading the setup again.',
  'saved.fieldOne': '{n} field',
  'saved.fieldMany': '{n} fields',
  'saved.changeTitle': 'Change this setup without creating a tournament',
  'saved.labelPlaceholder': 'City Open 2026',
  'saved.labelHint':
    'The shelf label. Labels are unique, so “City Open” and “City Open 2026” can sit side by side.',
  'saved.labelTooLong': 'Use {n} characters or fewer.',
  'saved.updatesTitle': 'This updates the saved setup “{name}”',
  'saved.updatesBody':
    'The shelf keeps one entry per label. Its name, format, fields, rosters and rules are replaced by whatever the wizard holds now; a tournament already created from it is not touched.',
  'saved.createHintBody':
    'Everything is taken from the wizard as it stands right now: name, format, fields, rosters, draw and rules. Nothing is created -- loading it back still goes through the wizard.',
  'saved.renameHint': 'The event itself stays “{name}”.',
  'tree.fixtures': 'Fixtures',
  'tree.allFixtures': 'All fixtures',
  'tree.finalRound': 'Final round',
  'tree.playoffs': 'Play-offs',
  'tree.placementMatches': 'Placement matches',
  'tree.tableUndecided': 'Table not decided yet',
  'tree.playoffNeeded': 'Play-off needed',
  'tree.unknownName': 'Unknown',
  'tree.stageMetaOne': '1 match · {played} played',
  'tree.stageMetaMany': '{total} matches · {played} played',
  'tree.groupMeta':
    '{teams} teams · {legs} · {cut} · {played} of {total} played',
  'tree.topAdvance': 'top {n} advance',
  'tree.decidesTitle': 'decides the title',
  'tree.doubleRoundRobin': 'double round robin',
  'tree.singleRoundRobin': 'single round robin',
  'results.noneYet': 'No tournament has been played on this host yet.',
  'results.statistics': 'Statistics',
  'results.generated': 'Generated',
  'results.participantStats': 'Participant statistics',
  'results.sortAria': 'Sort statistics',
  'results.sortPlace': 'Sort: place',
  'results.sortWins': 'Sort: wins',
  'results.sortPoints': 'Sort: points scored',
  'results.sortWinRate': 'Sort: win rate',
  'results.sortName': 'Sort: name',
  'results.participant': 'Participant',
  'results.winPct': 'Win %',
  'results.out': 'Out',
  'results.matchHistory': 'Match history ({n})',
  'results.halftimeScore': 'Score at half-time',
  'results.time': 'Time',
  'results.field': 'Field',
  'results.match': 'Match',
  'results.game': 'Game',
  'action.refresh': 'Refresh',
  'bracket.openDisplayTitle': 'Open the scoreboard display',
  'bracket.refreshTitle': 'Ask the host for a fresh snapshot',
  'bracket.onFields': 'on the fields',
  'bracket.matchesPhases': '{n} matches · {m} phases',
  'bracket.cutNote': 'qualification cut: top {n} per group',
  'bracket.finalRoundNote':
    'A team reaches the final round when its group is finished and the cut is clear.',
  'bracket.matchesRounds': '{n} matches in {m} rounds',
  'bracket.seededBracket': 'seeded bracket · seed {n}',
  'bracket.auto': 'auto',
  'bracket.manualBracket': 'manual bracket',
  'bracket.roundNote':
    'Round names update automatically: winners advance the moment a match ends.',
  'bracket.refreshToast': 'Requested a fresh snapshot from the host.',
  'bracket.tenTeamAria': '10-team Radball tournament',
  'bracket.noTree': 'No tree yet. Create a tournament to generate one.',
  'bracket.legendCurrent': 'On the field you have open',
  'bracket.legendThrough': 'Through to the next stage',
  'radball.phasePlacement': 'Placement round',
  'radball.phaseDecision': 'Decision matches',
  'radball.phaseRoundRobin': 'Round robin',
  'radball.phaseKnockout': 'Knockout',
  'radball.kindGroup': 'Group match',
  'radball.kindKnockout': 'Knockout',
  'radball.kindMatch': 'Match',
  'radball.statusPlayoff': 'Playoff',
  'radball.statusDecisionRequired': 'Decision match required',
  'radball.statusLiveTable': 'Live table',
  'radball.noGroups': 'No groups in this competition yet.',
  'radball.topAdvance': 'Top {n} advance',
  'radball.finalTable': 'Final table',
  'radball.statusColumn': 'Status',
  'radball.suddenDeathLabel': 'sudden death',
  'radball.suddenDeath': 'SUDDEN DEATH',
  'radball.goal': 'goal',
  'radball.miss': 'miss',
  'radball.upcomingAttempt': 'Upcoming attempt',
  'radball.shootoutSideAria': '{team}: {hits} of {total} attempts scored',
  'radball.shootoutTallyAria': '{hits} goals from {total} attempts',
  'radball.shootoutOrder':
    '{attempts} attempts per team · alternating · {player} player throws next',
  'radball.firstPlayer': 'first',
  'radball.secondPlayer': 'second',
  'radball.wcNoTeams': 'No teams on {field} yet. Enter them on the Radball teams step.',
  'radball.wcPosition': '{label} position',
  'radball.wcExplainer':
    'Each field is a group, so the split is the roster: a team plays in the group of the field it was registered on. To move a team, edit the rosters on the Radball teams step. A1–A{a} and B1–B{b} are positions, not seeds: A1 is whoever finishes first in Group A, which is what lets the final phase be written as “A1 vs B2” and still be right after a result is corrected.',
  'radball.notRadball': 'The loaded tournament is not a Radball competition.',
  'radball.notRadballBefore':
    'The 2er-Radball mode has its own page. The current tournament uses the generic bracket — open the',
  'radball.notRadballAfter': 'instead.',
  'radball.finalCreated': 'Final round created from the qualified teams.',
  'radball.tieDetected': 'Tournament tie detected — decision match required.',
  'radball.qualificationReady': 'Qualification is ready.',
  'radball.qualificationReadyHint':
    'When every group is finished the top teams carry over automatically — no manual copying.',
  'radball.runQualification': 'Run qualification now',
  'radball.ruleset': 'Ruleset',
  'radball.decisionLabel': 'Decision',
  'radball.matchesCount': 'Matches ({n})',
  'radball.onNow': '{n} on now',
  'radball.firstUnplayed': 'first unplayed is marked',
  'radball.allPlayed': 'all played',
  'radball.callThis': 'CALL THIS',
  'radball10.notTenTeam': 'The loaded tournament is not a 10-team Radball competition.',
  'radball10.stateTitle': 'Tournament state',
  'radball10.rankingIncomplete': 'The final ranking cannot be completed.',
  'radball10.preliminaryComplete': 'Preliminary round complete.',
  'radball10.matchesRatio': '{played}/{total} matches',
  'radball10.generateFinalPhaseQuestion': 'generate the final phase?',
  'radball10.nextToCall': 'Next to call:',
  'radball10.rulesFormatTitle': 'Tournament → Rules / Format',
  'radball10.teamCountCup': '{n}-Team Radball World Cup',
  'radball10.formatValue': '{teams} teams · 2 groups of {size}',
  'roundName.placePair': '{a} / {b} place',
  'roundName.groupRound': '{group} · Round {n}',
  'roundName.quarterfinals': 'Quarterfinals',
  'roundName.grandFinal': 'Grand Final',
  'roundName.grandFinalReset': 'Grand Final Reset',
  'roundName.thirdPlaceMatch': '3rd Place Match',
  'roundName.semifinal1': 'Semifinal 1',
  'roundName.semifinal2': 'Semifinal 2',
  'roundName.losersRound': 'Losers Round {n}',
  'radball10.tbd': 'TBD',
  'radball10.positionsHint':
    'A1–A{n} and B1–B{n} are positions, not seeds. They are re-read from the group tables after every result, so a corrected group fixture moves the final-phase pairings with it.',
  'radball10.preliminaryRound': 'Preliminary round',
  'radball10.fromPositions': 'From the final group positions',
  'radball10.afterGroups': 'After both groups finish',
  'radball10.now': 'Now',
  'radball10.allFixturesPlayed': 'All fixtures played',
  'radball10.nothingReady': 'Nothing ready',
  'radball10.waitingOnResults': '{n} waiting on results',
  'radball10.undecidedMatch': '{noun} of an undecided match',
  'radball10.progressOf': '{played} of {total} played',
  'radball10.progressAll': 'all {total} played',
  'radball10.notDecided': 'Not decided',
  'radball10.playFor': 'Play for {a} / {b}',
  'radball10.qualifiesForFinal': 'Qualifies for the final and the 3rd-place match',
  'radball10.stagePlacement': 'Placement matches',
  'radball10.stageSemifinals': 'Semifinals',
  'radball10.stageThirdPlace': '3rd / 4th place',
  'radball10.stageCompleted': 'Completed',
  'radball10.stagePreliminaryComplete': 'Preliminary round complete',
  'radball10.stageFinalPhaseReady': 'Final phase ready',
  'radball10.stageSetup': 'Setup',
  'radball10.hintSetup':
    'The two groups are being entered. Groups lock once the tournament starts.',
  'radball10.hintGroupPhase':
    'Every group fixture is being played. Field 1 takes Group A, Field 2 takes Group B.',
  'radball10.hintGroupPhaseComplete':
    'Every preliminary fixture is decided and both group rankings are frozen.',
  'radball10.hintFinalPhaseReady':
    'The final phase has been generated. Nothing has started yet — this is the window to reorder the schedule.',
  'radball10.hintPlacement': 'Playing for 5th/6th, 7th/8th and 9th/10th.',
  'radball10.hintSemifinals': 'Semifinal 1 and Semifinal 2 decide the finalists.',
  'radball10.hintThirdPlace': 'The two semifinal losers play for 3rd and 4th.',
  'radball10.hintFinal': 'The Radball Final decides 1st and 2nd.',
  'radball10.hintCompleted': 'Every place from 1 to 10 is assigned.',
  'radball10.docGroups':
    '2 groups × {size} teams. Every team plays every other team in its group once: {perGroup} matches per group, {total} in total.',
  'radball10.docFieldsTwo': '{a} plays on {fieldA}, {b} on {fieldB}.',
  'radball10.docFieldsPinned': 'Each group is pinned to its own field.',
  'radball10.docPlayForPlace': '{pair} → {a} / {b} place',
  'radball10.docToSemifinal': '{pair} → Semifinal',
  'radball10.radballFinal': 'Radball Final',
  'radball10.docTotal': 'Total',
  'radball10.docTotalText':
    '{pre} preliminary + {phase} final-phase = {sum} matches. Every place 1-{places} is decided by a match.',
  'print.summary': '{participants} participants · {matches} matches',
  'print.footer':
    'Scores recorded on {fields} · every change is kept in the local event log ({count} recent entries shown in the app, full history exportable as CSV).',
  'print.runnerUp': 'Runner-up',
  'app.starting': 'Starting…',
  'a11y.mainNav': 'Main',
  'device.tablet': 'Tablet',
  'device.phone': 'Phone',
  'device.windows': 'Windows PC',
  'device.mac': 'Mac',
  'device.linux': 'Linux PC',
  'device.browser': 'Browser',
  'live.lost': 'The connection to the host was lost.',
  'live.shuttingDown': 'Shutting down.',
  'live.notConnected': 'Not connected to the host.',
  'live.timeout': 'The host did not answer in time.',
  'live.networkBack': 'Network is back. Reconnecting to the host.',
  'live.deviceOffline':
    'This device lost the network. Scores are safe on the host.',

  /* --- formats --- */
  'format.single-elimination': 'Single elimination',
  'format.double-elimination': 'Double elimination',
  'format.radball': 'Radball 2er',
  'format.manual-schedule': 'Manual schedule',

  /* --- rounds --- */
  'round.roundOf': 'Round {n}',
  'round.round': 'Round',
  'round.semi': 'Semifinal',
  'round.semiFinal': 'Semifinal',
  'round.final': 'Final',
  'round.thirdPlace': 'Third place',
  'round.groupStage': 'Group stage',
  'round.qualification': 'Qualification',
  'round.placement': 'Placement',
  'round.decision': 'Decision match',

  /* --- results and standings --- */
  'results.title': 'Results',
  'results.standings': 'Standings',
  'results.rank': 'Rank',
  'results.team': 'Team',
  'results.club': 'Club',
  'results.played': 'Played',
  'results.won': 'Won',
  'results.drawn': 'Drawn',
  'results.lost': 'Lost',
  'results.for': 'For',
  'results.against': 'Against',
  'results.diff': 'Diff',
  'results.pts': 'Pts',
  'standings.noGroups':
    '{name} has no groups, so it has no standings. A knockout is ranked by the bracket instead.',
  'results.champion': 'Champion',
  'results.noMatches': 'No matches have been played yet.',
  'results.leader': 'leads the final table',
  'results.advances': 'advances',
  'results.tied': 'Tied',

  /* --- Radball domain --- */
  'radball.shootout': '4-meter shootout',
  'radball.shootoutScore': '4m {a}:{b}',
  'radball.oneWinner': '1 winner',
  'radball.shootoutDecides': 'The 4-meter shootout decides.',
  'radball.drawAllowed': 'A level group fixture stays a legal draw worth a point to each team.',
  'radball.groupA': 'Group A',
  'radball.groupB': 'Group B',
  'radball.ageCategory': 'Age category',
  'radball.reducedTime': 'Reduced time',
  'radball.eliteNoLimit': 'Elite · no age limit',
  'radball.underAge': '{age} · under {years}',
  'radball.perAge': '{age} · 2 × {minutes} minutes',
  'radball.fixturePlayed': 'Played',
  'radball.bdrPreset': 'BDR Elite — Final, 3rd and 5th place',
  'results.filterEmpty': 'No participant matches that filter.',
  'radball.noSideChange': 'no side change',
  'radball10.placesAssigned': ' · all {n} places assigned',
  'radball10.waitingFor': 'waiting: {names}',
  'radball.tieTitle': 'Championship tie',
  'radball.tieQualification': 'Qualification tie',
  'radball.tieManual': 'Arranged by the host',
  'radball.finalPhase': 'Generate final phase',
  'radball.finalPhaseWaiting': 'The final phase opens once every preliminary fixture is decided.',
  'radball.finalOrder': 'Final-phase order',

  /* --- participants --- */
  'participant.name': 'Name',
  'participant.team': 'Team / club',
  'participant.seed': 'Seed',
  'participant.checkedIn': 'Checked in',
  'participant.field': 'Home field',
  'participant.add': 'Add participant',
  'participant.remove': 'Remove participant',
  'participant.imported': 'Imported {n} participants.',

  /* --- team library --- */
  'team.title': 'Team library',
  'team.add': 'Add a squad',
  'team.paste': 'Paste a list',
  'team.name': 'Team name',
  'team.club': 'Club',
  'team.player1': 'Player 1',
  'team.player2': 'Player 2',
  'team.playersHint': 'Optional — the two players can be added later on the Edit form.',
  'team.ageGroup': 'Age group',
  'team.all': 'All teams',
  'team.csvTemplate': 'CSV template',
  'team.imported': 'Added {n} squads.',
  'team.filedUnder': '{name} filed under {age}.',
  'team.saved': '{name} saved.',
  'team.movedTo': '{name} moved to {age}.',
  'team.removed': '{name} removed from the library.',

  /* --- settings --- */
  'settings.title': 'Settings',
  'settings.general': 'General',
  'settings.appearance': 'Appearance',
  'settings.fields': 'Fields',
  'settings.scoring': 'Scoring',
  'settings.security': 'Security',
  'settings.network': 'Network',
  'settings.backup': 'Backup',
  'settings.developer': 'Developer',
  'settings.language': 'Language',
  'settings.languageDeviceOnly': 'this device only',
  'settings.languageFollowHost': "Use the host's language ({host})",
  'settings.theme': 'Colour scheme',
  'settings.themeDark': 'Dark',
  'settings.themeLight': 'Light',
  'settings.primaryColor': 'Brand colour',
  'settings.accentColor': 'Accent colour',
  'settings.logo': 'Tournament logo',
  'settings.sponsorBar': 'Show the sponsor bar on display boards',
  'settings.invert': 'Invert display colours (high contrast)',
  'settings.requirePin': 'Require an operator PIN',
  'settings.pinSet': 'An operator PIN is set.',
  'settings.pinNotSet': 'No operator PIN is set.',
  'settings.pinNew': 'New operator PIN',
  'settings.pinCleared': 'The operator PIN was removed.',
  'settings.rotateAdmin': 'Rotate the host token',
  'settings.rotateField': 'Rotate the {field} token',
  'settings.address': 'Network address',
  'settings.addressHint': 'A PC often has several network cards.',
  'settings.autoBackup': 'Automatic backup',
  'settings.writeBackup': 'Write backup to disk',
  'settings.downloadBackup': 'Download backup file',
  'settings.restore': 'Restore from a backup file',
  'settings.restoreConfirm': 'Replace the running tournament with this backup? A safety copy is written first.',
  'settings.restore_ok': 'The tournament was restored.',
  'settings.restore_failed': 'That file could not be read.',
  'settings.rejected': 'That setting was rejected.',
  'settings.hostOnly': 'Settings are only available to the host interface.',
  'settings.hostOnlyHint':
    'This device is connected as {role}. Open the dashboard on the host PC to change tournament settings.',
  'settings.eventPanel': 'Event',
  'settings.eventNameLabel': 'Tournament / event name on the board',
  'settings.eventNameSaved': 'Event name saved.',
  'settings.eventNameHint': 'Shown on the spectator board and in the browser title.',
  'settings.loadedNameLabel': 'Loaded tournament name',
  'settings.loadedNameHint':
    'Change the loaded tournament with the field below, or create a new one in “New tournament”.',
  'settings.loadedNameNone': 'No tournament is loaded yet.',
  'settings.renameLabel': 'Rename tournament',
  'settings.renamed': 'Tournament renamed.',
  'settings.renameFailed': 'The tournament could not be renamed.',
  'settings.boardPanel': 'Board behaviour',
  'settings.sponsorBarHint': 'Leaves a thin band at the bottom of the spectator display.',
  'settings.invertHint': 'Sets the default for newly opened displays. Any screen can still switch on the spot.',
  'settings.dangerPanel': 'Danger zone',
  'settings.resetLabel': 'Reset the running tournament',
  'settings.resetHint':
    'Clears every score, timer and result. The bracket structure is rebuilt from the participant list.',
  'settings.resetAction': 'Reset tournament',
  'settings.completeLabel': 'Mark the tournament as completed',
  'settings.completeHint': 'Freezes the status for exports and printable reports.',
  'settings.completeAction': 'Mark completed',
  'settings.resetConfirmTitle': 'Reset the tournament?',
  'settings.resetConfirmBody':
    'Every score, timer and result is cleared. A backup of the current state is written first.',
  'settings.typeReset': 'Type RESET to confirm',
  'settings.localNetworkPanel': 'Local network',
  'settings.wlanHint': 'Devices on the WLAN open',
  'settings.noAddress': 'no address detected',
  'settings.networkUnknown': 'unknown',
  'settings.serverPort': 'Server port',
  'settings.mdnsName': 'mDNS name',
  'settings.interfaces': 'Interfaces',
  'settings.preferencesPanel': 'Preferences',
  'settings.portLabel': 'Port',
  'settings.portSaved': 'Port saved. Restart the app to use it.',
  'settings.portHint': 'Changing the port takes effect after the host restarts.',
  'settings.addressSaved': 'Preferred address saved.',
  'settings.networkHint':
    'Windows may prompt once for network access — allow the app on private networks. If a phone cannot connect, check that both devices are on the same Wi-Fi, that client isolation is off, and try another address from the list above.',
  'ph.addressExample': '192.168.178.50 or scoreboard.local',
  'settings.logoTooLarge': 'That image is larger than 300 kB. Use a smaller logo.',
  'settings.logoUnreadable': 'The logo could not be read.',
  'settings.logoUpdated': 'Logo updated.',
  'settings.logoRemoved': 'Logo removed.',
  'settings.themePanel': 'Theme',
  'settings.themeHint':
    'The theme applies to every connected device immediately. The spectator display can also be switched locally from its corner buttons.',
  'settings.coloursPanel': 'Colours',
  'settings.presetBlue': 'Blue / amber',
  'settings.presetRed': 'Red / white',
  'settings.presetGreen': 'Green / lime',
  'settings.presetViolet': 'Violet / cyan',
  'settings.presetMono': 'Mono',
  'settings.logoNone': 'No logo yet. A 260×90 px PNG with transparency works best.',
  'settings.logoUpload': 'Upload logo',
  'settings.logoRemove': 'Remove logo',
  'settings.logoHint':
    'Stored inside the local database and embedded into backups, so a restored tournament keeps its branding. Sponsor name:',
  'settings.clockPanel': 'Clock',
  'settings.durationLabel': 'Default match duration (total, mm:ss or minutes)',
  'settings.durationInvalid': 'Enter a duration like 05:00 or a number of minutes.',
  'settings.durationSaved': 'Match duration saved.',
  'settings.durationHint': 'Applied to new matches. The total is split into two halves with a halftime pause.',
  'settings.breakLabel': 'Break between the halves (mm:ss or minutes)',
  'settings.breakInvalid': 'Enter a length like 02:00 or a number of minutes.',
  'settings.breakSaved': 'Break length saved.',
  'settings.breakHint':
    'The countdown starts when the first half ends and stops at zero. The second half is still started by the host.',
  'settings.directionLabel': 'Default direction',
  'settings.timerModeLabel': 'Timer mode',
  'settings.scoreButtonsPanel': 'Score buttons',
  'settings.incrementsLabel': 'Increments on the operator screen',
  'settings.incrementsInvalid': 'At least one non-zero increment is required.',
  'settings.incrementsSaved': 'Score buttons updated.',
  'settings.incrementsHint':
    'Comma separated. Positive values add points, negative values subtract (e.g. 1,2,3 for fighting games, 1,3 for basketball-style scoring).',
  'settings.winPanel': 'Win condition',
  'settings.winLabel': 'How a match ends',
  'settings.winManual': 'Operator decides',
  'settings.winPoints': 'First to N points',
  'settings.winTimer': 'When the clock runs out',
  'settings.winEither': 'Either one',
  'settings.maxScoreLabel': 'Maximum score (leave empty for none)',
  'settings.maxScoreSaved': 'Maximum score saved.',
  'settings.maxScoreRemoved': 'Maximum score removed.',
  'settings.maxScoreHint':
    'The operator screen warns when a match reaches this score and highlights the leading side.',
  'settings.allowDrawsLabel': 'Allow a drawn match',
  'settings.allowDrawsHint':
    'Off: a level score must be resolved by an explicit winner, so the bracket never stalls.',
  'settings.surfacesPanel': 'Playing surfaces ({n})',
  'settings.removeLast': 'Remove last',
  'settings.addField': 'Add field',
  'settings.fieldAdded': '{name} added.',
  'settings.fieldRemoved': 'Field removed.',
  'settings.fieldNameLabel': 'Field {n} name',
  'settings.fieldRenamed': '{name} renamed.',
  'settings.fieldRunning': 'Currently running a match.',
  'settings.fieldFree': 'Currently free.',
  'settings.fieldOccupiedTitle': 'Clear the field before removing it',
  'settings.removeFieldTitle': 'Remove field {n}',
  'settings.fieldsHint':
    'Names appear on the dashboard, the operator screens, the QR codes and every display. A field with a match on it cannot be removed — clear the field first. Each field owns its operator link and QR code.',
  'settings.automationPanel': 'Automation',
  'settings.autoAssignHint': 'Keeps every field busy without anyone touching the dashboard.',
  'settings.autoLoadHint': 'The phone shows the follow-up match automatically after a result.',
  'settings.rotateFailed': 'The token could not be rotated.',
  'settings.rotateDone': 'New token issued. Print the updated QR codes.',
  'settings.requirePinHint':
    'A second factor on top of the QR token: a phone with the link still needs the PIN before it may score.',
  'settings.pinPlaceholder': '4–8 digits',
  'settings.pinSetAction': 'Set PIN',
  'settings.pinRemoveAction': 'Remove PIN',
  'settings.pinSavedHint': 'Operator PIN saved. Phones must enter it once.',
  'settings.tokensPanel': 'Access tokens',
  'settings.tokensHint':
    'Each control link carries its own token. Rotate one if a tablet is handed over or a printed code goes missing — the old link stops working at once and everybody is resynced. A new tournament renews every field code automatically; field codes are shown only on their own field tab on the dashboard.',
  'settings.forgetDevice': 'Forget this device’s link',
  'settings.newToken': 'New token:',
  'settings.rotateConfirmAction': 'Rotate token',
  'settings.rotateConfirmBody':
    'Every QR code and link that contains the old token stops working immediately. The affected device has to scan the new code.',
  'settings.rotateAdminHint':
    'A remote admin device that signed in with the host link will lose control; the host PC itself keeps working because it is authorised as the local machine.',
  'settings.backupWritten': 'Backup written to {file}',
  'settings.backupFailed': 'The backup could not be written.',
  'settings.backupHint':
    'A backup is a single JSON file holding the tournament, the bracket, every score action and the settings. It restores on any machine running this app, offline.',
  'settings.downloadFailed': 'Download failed.',
  'settings.database': 'Database',
  'settings.location': 'Location',
  'diag.healthy': 'healthy',
  'diag.unreachable': 'not reachable',
  'settings.hostProcess': 'Host process',
  'settings.hostStats': '{mb} MB memory · {cpu}% cpu · {min} min uptime',
  'settings.restoreHint':
    'Restoring replaces the running tournament. A safety backup of the current state is written first, so a mistake is recoverable.',
  'settings.chooseBackup': 'Choose backup file',
  'settings.noFile': 'no file selected',
  'settings.autoBackupLabel': 'Write a backup file automatically',
  'settings.autoBackupHint': 'A rotating set of timestamped files is kept next to the database.',
  'settings.intervalLabel': 'Interval (minutes)',
  'settings.intervalSaved': 'Backup interval saved.',
  'settings.intervalRejected': 'That interval was rejected.',
  'settings.pruneLabel': 'Trim the activity log',
  'settings.pruneHint': 'Keeps the newest entries; the tournament itself is untouched.',
  'settings.pruneAction': 'Trim log',
  'settings.pruned': 'Pruned {n} old log entries.',
  'settings.restoreConfirmTitle': 'Restore this backup?',
  'settings.restoreConfirmAction': 'Restore now',
  'settings.restoreError': 'The file could not be restored.',
  'settings.restoreBody': 'The running tournament is replaced by the contents of the file.',
  'settings.restoreSafety': 'A safety backup of the current state is written before anything changes.',
  'settings.exportPanel': 'Export',
  'settings.exportHint':
    'Exports are generated locally from the current state. Nothing leaves the machine unless you copy the file yourself.',
  'settings.exportFailed': 'Export failed.',
  'settings.offlineCopies': 'Offline copies without the host:',
  'settings.importPanel': 'Import participants',
  'settings.fileTooLarge': 'That file is too large (at most {n} MB).',
  'settings.importLabel': 'Paste or edit “name,team” lines',
  'settings.importMode': 'Import mode',
  'settings.importAppend': 'Add to current list',
  'settings.importReplace': 'Replace the list',
  'settings.loadCsv': 'Load CSV file',
  'settings.noNames': 'No participant names found.',
  'settings.importRefused': 'The import was refused.',
  'settings.importHint':
    'Importing replaces names only — existing scores stay attached to their bracket slots. Import before generating the bracket for the cleanest result.',
  'settings.shortcutsHint':
    'Shortcuts work on the operator screen and never fire while a text field has focus, so entering a name is never interrupted by a stray score.',
  'settings.scSpace': 'Start, pause or resume the match on this screen',
  'settings.scAddFirst': 'Add one point to the first participant',
  'settings.scAddSecond': 'Add one point to the second participant',
  'settings.scUndo': 'Undo the last scoring action',
  'settings.scRedo': 'Redo the last undone action',
  'settings.scEnd': 'End the match (opens the confirmation)',
  'settings.scEscape': 'Close the open dialog',
  'settings.scHelp': 'Show or hide the shortcut list',
  'settings.scZoom': 'Zoom the bracket in and out',
  'settings.scZoomReset': 'Reset the bracket zoom',
  'settings.scZoomWheel': 'Zoom the bracket under the pointer',
  'settings.connectionPanel': 'Connection',
  'settings.reload': 'Reload',
  'settings.roleLabel': 'Role',
  'settings.pendingLabel': 'Pending commands',
  'settings.lastMessageLabel': 'Last message',
  'settings.stateSizeLabel': 'State size on the wire',
  'settings.sequenceLabel': 'Sequence',
  'settings.resyncRequested': 'Resync requested.',
  'settings.forceResync': 'Force resync',
  'settings.dumpState': 'Dump state',
  'settings.hostPanel': 'Host',
  'settings.versionLabel': 'Version',
  'settings.protocolLabel': 'protocol',
  'settings.dbError': 'error',
  'settings.clientsTotal': '{n} total ·',
  'settings.clientsNone': 'none',
  'settings.lastCleanSave': 'Last clean save',
  'settings.yes': 'yes',
  'settings.pending': 'pending',
  'settings.hostStatusHint': 'Host status is available on the host PC.',
  'settings.noLogs': 'No log lines available.',
  'settings.logHint':
    'The ring buffer holds the last 400 lines in memory and never writes stack traces to a browser page.',

  /* --- exports --- */
  'export.results': 'Results (CSV)',
  'export.matches': 'Match history (CSV)',
  'export.participants': 'Participants (CSV)',
  'export.events': 'Event log (CSV)',
  'export.json': 'Tournament (JSON)',
  'export.printResults': 'Printable results',
  'export.printBracket': 'Printable bracket',
  'export.printHistory': 'Printable history',

  /* --- diagnostics --- */
  'diag.websocket': 'WebSocket',
  'diag.database': 'database',
  'diag.clients': 'Connected screens',
  'diag.reconnects': 'Reconnects',
  'diag.logs': 'Host log',
  'diag.driver': 'Driver',
  'diag.lastSave': 'Last save',
  'diag.savedOk': 'All changes saved',
  'diag.savedPending': 'Saving…',
  'diag.savedWaiting': 'Waiting for first save',
  'diag.memory': 'Memory',
  'diag.uptime': 'Uptime',
  'diag.events': 'Events stored',
  'diag.messageCount': 'Messages sent',
  // The statusbar's state group: the sequence number and the age of the state.
  'diag.stateSeq': 'state #{n}',
  'diag.updated': 'updated {x}',

  /* --- dialogs and errors --- */
  'dialog.endMatch': 'End match',
  'dialog.correct': 'Correct score',
  'dialog.override': 'Manual override',
  'dialog.unassign': 'Clear the field',
  'dialog.swap': 'Swap the two fields',
  'dialog.swapHint': 'Exchange the matches of two fields.',
  'dialog.qr': 'Join QR codes',
  'dialog.shortcuts': 'Keyboard shortcuts',
  'dialog.pin': 'Operator PIN',
  'dialog.confirm': 'Are you sure?',
  'dialog.confirmDecision': 'Confirm decision result',
  'dialog.confirmResult': 'Confirm result',
  'dialog.matchLabel': 'Match {n}',
  'dialog.mustProduceWinner': ' · must produce a winner',
  'dialog.shootoutPrompt':
    'Record the attempts below, then confirm the result. A decision match is never finished as a draw.',
  'dialog.level': 'The score is level. Pick the winner the rules give it to — the bracket needs a decision.',
  'dialog.noScoreYet': ' · this match has no score recorded yet',
  'dialog.historyOne': '1 scoring action recorded. You can still undo or reset afterwards from the host dashboard.',
  'dialog.history': '{n} scoring actions recorded. You can still undo or reset afterwards from the host dashboard.',
  'dialog.searchPlaceholder': 'Player or round name',
  'dialog.noCandidates': 'No playable match is waiting. Matches appear here once both participants are known.',
  'dialog.currentlyOn': ' · currently on {field}',
  'dialog.scoreInvalid': 'Both scores must be whole numbers of zero or more.',
  'dialog.reasonLabel': 'Reason (optional)',
  'dialog.reasonPlaceholder': 'Wrong button, protest upheld…',
  'dialog.correctFinished':
    'This match is already finished. Correcting it reopens it and clears the winner, as long as the following round has not started.',
  'dialog.selfMatch': 'A participant cannot play against themselves.',
  'dialog.overrideLine': '{round} · Match {n}. The automatic winner propagation is paused for this match.',
  'qr.open': 'Open {label}',
  'qr.hostOnlyHint': 'Never share this outside the host team',
  'qr.alt': 'QR code for {label}',
  'qr.openOnPhone': 'Open this address on your phone',
  'dialog.unassignBefore': '{match} goes back to the queue as',
  'dialog.unassignAfter': 'No score is lost.',
  'err.generic': 'The host could not complete that action.',
  'err.forbidden': 'Only the host interface can do that.',
  'err.readOnly': 'This is a read-only session. Scan the control QR code to change scores.',
  'err.fieldBusy': 'That field still has a match on it.',
  'err.noTournament': 'No tournament is loaded.',

  /* --- field card on the dashboard --- */
  'fc.controlSince': 'Control link active since {time}',
  'fc.openOperator': 'Open the large-button operator screen for this field',
  'fc.qrCodes': 'QR codes',
  'fc.displayHint': 'Fullscreen board for {field} — scan to open it on a projector or TV.',
  'fc.operatorHint':
    'Scan with the {field} phone to run this field. A new tournament issues a new code and the previous one stops working.',
  'fc.operatorPending': 'The operator QR code for {field} is generated when a tournament is created.',
  'fc.qrAlt': '{title} QR code',
  'fc.copied': 'Copied',
  'fc.copyLink': 'Copy link',
  'fc.nextInQueue': 'Next in the queue:',
  'fc.pickDifferent': 'Pick a different match from the queue',
  'fc.choose': 'Choose…',
  'fc.nothingReady':
    'Nothing of this field is ready. A match that both fields may host, or the next round once it is fed, will appear here.',
  'fc.addPoints': 'Add {n} points to {name}',
  'fc.subtractPoints': 'Subtract {n} points from {name}',
  'fc.finishFromScore': 'Finish and let the bracket pick the winner from the score',
  'fc.endHalfHint':
    'Stops the clock and sends the teams to the break. The match is not over — the second half still follows.',
  'fc.showLog': 'Show scoring log ({n})',
  'fc.hideLog': 'Hide scoring log ({n})',
  'fc.noActions': 'No scoring actions yet.',

  /* --- host dashboard --- */
  'host.loadingState': 'Loading tournament state.',
  'host.waitingConnection': 'Waiting for the connection.',
  'host.tournamentTree': 'Tournament tree',
  'host.fullscreenTree': 'Show this tree full screen',
  'host.qualifyHint': 'Carry the qualified teams into the final round',
  'host.regenerateHint': 'Regenerate the bracket from the current participants',
  'host.operatorAttached': 'Operator link currently attached',
  'host.currentMatch': 'The current match',
  'host.sharedHint':
    'Pairings that mix both fields (or whose players have no home field). Either field may play them.',
  'host.pickTwoFields': 'Pick two different fields.',
  'host.noFinishedMatch': 'No match has finished yet.',
  'host.noEvents': 'Nothing has happened yet.',
  'host.noTournamentBanner':
    'No tournament is loaded. Create one, or start the demo to see the fields, the bracket and the QR join links working immediately.',
  'host.decisionHint': '— play it on any free field, then confirm the result.',
  'host.controlField': 'Control {field}',
  'host.assignMatchTo': 'Assign {match} to {field}',
  'host.controlledBy': 'Controlled by {who}',
  'host.qrHint':
    "Print these and stick them to the table. Spectator codes are read-only; each field's operator code lives on its own field tab and is renewed with every tournament.",
  'host.emptyQueue': 'No match belongs to {field}.',
  'host.rosterlessHint':
    'No player is registered on a field, so each field runs its own section of the draw. {field} has the matches that section feeds.',
  'host.moreInQueue': '+{n} more in this queue.',
  'host.onField': ' · on {field}',
  'host.swapRunningHint':
    'Running matches cannot be swapped — pause or finish them first.',

  /* --- spectator display --- */
  'disp.noMatch': 'no match',
  'disp.noScore': 'no score recorded',
  'disp.waiting': 'Waiting for the next match',
  'disp.allFields': 'All fields',
  'disp.enterFullscreen': 'Enter fullscreen',
  'disp.exitFullscreen': 'Exit fullscreen',
  'disp.exit': 'Exit',

  /* --- the screens a projector can be switched to --- */
  'display.title': 'Display screen',
  'display.short': 'Display',
  'display.messagePlaceholder': 'Message for the screen',
  'display.messageLabel': 'Message shown on the screen',
  'display.setMessage': 'Show message',
  'display.pause': 'Pause',
  'display.spielplan': 'Schedule & results',
  'display.chooseScreen': 'Choose what the screen shows',
  'display.chooseField': 'Choose the field',
  'display.allFields': 'All fields',
  /* The two zones of the console. The host has to be able to tell at a glance
     which of them picks the field and which picks the picture on it. */
  'display.fieldLabel': 'Field',
  'display.screenLabel': 'Screen',
  /* What is on the wall right now, said in words. */
  'display.nowShowing': '{field} now shows',
  'display.allShowing': 'All fields now show',
  'display.mixedShowing': 'The fields show different screens',
  'display.screen.scores': 'Scores',
  'display.screen.pause': 'Pause',
  'display.screen.logo': 'Logo',
  'display.screen.clock': 'Clock',
  'display.screen.standings': 'Standings',
  'display.screen.results': 'Schedule',
  'display.screen.rotation': 'Standings & Schedule',
  'display.clockStyleLabel': 'Clock style',
  'display.clockStyle.classic': 'Hall clock with games',
  'display.clockStyle.digital': 'Digital clock',
  'display.clockStyle.analog': 'Wall clock',

  /* --- field operator screen --- */
  'op.controlledByOther': 'This field is controlled by another device.',
  'op.lockedByOther': 'Another device is controlling this field.',
  'op.noField':
    'This tournament has no playing field {n}. Ask the host for the current field link, or add more fields in Settings → Fields.',
  'op.noMatchAssigned': 'no match assigned',
  'op.lockTitle': '{field} is currently controlled',
  'op.lockHint':
    'Only one device may score a field at a time so two operators cannot fight over the same numbers. Take over only if the other phone has stopped using this screen.',
  'op.takeOver': 'Take over {field}',
  'op.readOnlyTitle': 'Read-only session',
  'op.pinRequired': 'The host requires an operator PIN for this control link.',
  'op.scSpace': 'Space — start / pause / resume / start second half',
  'op.scPoint': '{key} — {name} +1',
  'op.scMisc': 'U — undo · R — redo · E — end match · ? — this list',
  'op.waitingAssignment': 'Waiting for the host to assign a match.',
  'op.nextReadyLabel': 'Next ready:',
  'op.nothingReady': 'Nothing is ready yet — the previous round has to finish first.',
  'op.subtractOne': 'Subtract one point from {name}',
  'op.shortenClock': 'Shorten the half by one minute',
  'op.extendClock': 'Extend the half by one minute',
  'op.editClock': 'Set the time left on the field',
  'op.editClockHint': 'Time left for this half — type 6 for six minutes or 6:30 for six and a half. Enter saves, Escape cancels.',
  'op.startSecondHalf': 'Start second half',
  'op.switchClock': 'Switch between countdown and count-up',
  'op.autoLoadOn': 'Auto-load next match is on — the next match appears here by itself.',
  'op.bracketUpdated': 'The bracket has been updated on every screen.',
  'op.nextAvailable': 'Next available match',
  'op.recentActions': 'Recent scoring actions',
  'op.nothingElseReady': 'Nothing else is ready right now.',
  'op.startNext': 'Start next match',
  'op.unlockTitle': 'Unlock this field',
  'op.unlock': 'Unlock',
  'op.pinHint': 'The PIN is set by the host in Settings → Security.',

  /* --- accessibility --- */
  'a11y.points': '{name}: {points} points',
  'a11y.rank': 'Rank {rank}, {name}{points}, {role} from {group}{note}',
  'a11y.dismiss': 'Dismiss message',
  'a11y.fullscreen': 'Fullscreen',
  'a11y.score': 'Score',
  'a11y.progress': '{done} of {total} {label}',
  'a11y.setupProgress': 'Tournament creation progress',

  /* --- placeholders --- */
  'ph.search': 'Search',

  /* --- score actions, named inside a sentence ("Undo: correct by host") --- */
  'eventAction.score': 'score',
  'eventAction.undo': 'undo',
  'eventAction.redo': 'redo',
  'eventAction.correct': 'correction',
  'eventAction.reset': 'reset',
  'eventAction.auto': 'automatic',

  /*
   * The sentences the *engine* writes -- activity log lines and toasts.
   *
   * They are English-first by construction, so their English lives next to the
   * code that pushes them (`src/shared/eventMessages.ts`, which the server
   * bundle can read and this catalogue cannot) and is spread in here. What this
   * file adds is the German, one line per key below, and the spread is what
   * makes a missing German line a type error rather than a silent fallback.
   */
  ...EVENT_TEXTS,
} as const;

/** Every key the app can ask for. German cannot add one English does not have. */
export type MessageKey = keyof typeof en;

const de: Record<MessageKey, string> = {
  /* --- application shell --- */
  'app.name': 'Turnier-Anzeigetafel',

  /* --- navigation --- */
  'nav.home': 'Start',
  'nav.host': 'Turnierleitung',
  'nav.field': 'Platz-Bedienung',
  'nav.display': 'Anzeige',
  'nav.bracket': 'Turnierbaum',
  'nav.results': 'Ergebnisse',
  'nav.radball': 'Radball',
  'nav.setup': 'Neues Turnier',
  'nav.teams': 'Mannschaften',
  'nav.settings': 'Einstellungen',
  'nav.standings': 'Tabellen',
  'nav.settingsNetwork': 'Einstellungen → Netzwerk',

  /* --- landing page --- */
  'home.demoCreated': 'Demo-Turnier angelegt. Die Matches liegen auf den Plätzen.',
  'home.noAddress': 'Keine lokale Netzwerkadresse erkannt.',
  'home.noAddressHint':
    'Geräte können diesen Host erst über WLAN erreichen, wenn der Rechner mit dem Veranstaltungsnetz verbunden ist. Loopback (dieser PC) funktioniert weiterhin.',
  'home.wlanAvailable': 'Im WLAN erreichbar',
  'home.wlanWaiting': 'Warte auf ein Netzwerk',
  'home.connected': 'Verbunden',
  'home.noNetwork': 'Kein Netzwerk',
  'home.copyAddress': 'Adresse kopieren',
  'home.addressHint':
    'Diese Adresse im Browser eines beliebigen Telefons, Tablets oder Laptops im selben WLAN öffnen. Nichts zu installieren — die Oberfläche kommt direkt von diesem PC. Platznamen, Port und Hostname stehen unter',
  'home.thisDevice': 'Dieses Gerät',
  'home.connection': 'Verbindung',
  'home.onFieldsNow': 'Gerade auf den Plätzen',
  'home.currentTournament': 'Aktuelles Turnier',
  'home.status': 'Status',
  'home.pointsScored': 'Erzielte Punkte',
  'home.queued': 'in der Warteschlange',
  'home.noLiveMatch': 'Zurzeit läuft kein Match auf einem Platz. Zuweisen über die',
  'home.dashboard': 'Turnierleitung',
  'home.startEvent': 'Veranstaltung starten',
  'home.choiceNewText':
    'Veranstaltung benennen, Teilnehmer eintragen oder einfügen, Format wählen und den Turnierbaum erzeugen.',
  'home.openExisting': 'Vorhandenes Turnier öffnen',
  'home.openExistingText':
    'Der Host merkt sich das laufende Turnier. Eine Sicherungsdatei lässt sich unter Einstellungen → Sicherung wiederherstellen.',
  'home.demoText':
    'Acht Mannschaften, ein vollständiger Turnierbaum und zwei laufende Matches — der schnellste Weg, das ganze System zu testen.',
  'home.readOnlyHint':
    'Dieses Gerät ist schreibgeschützt. Zum Steuern des Turniers den Host-QR-Code scannen (oder den Host-Link auf diesem PC öffnen).',
  'home.firewallPanel': 'Firewall & Verbindungsprüfung',
  'home.firewall1':
    'Windows fragt eventuell einmal nach Netzwerkzugriff. {app} in privaten Netzwerken erlauben. Die App ändert die Firewall-Regeln nie von selbst.',
  'home.firewall2':
    'Sicherstellen, dass Telefon und dieser PC im selben WLAN sind und das Netzwerk nicht auf „Gast“ oder isolierten Client-Modus gestellt ist.',
  'home.firewall3':
    'Wenn sich die Adresse nicht öffnet, prüfen, ob das WLAN Gerät-zu-Gerät-Verkehr blockiert, und die anderen Adressen unter',
  'home.firewall4':
    'Alles funktioniert ohne Internet. Wenn der Anbieter ausfällt, läuft das Turnier weiter — nur das lokale WLAN zählt.',
  'home.noJoinLink': 'Warte darauf, dass der Host einen Beitrittslink veröffentlicht.',
  'home.moreScreens': 'Weitere Anzeigen',
  'home.hostOnly': 'Nur Host',
  'home.fieldCodeHint':
    'Der Bediencode jedes Platzes steht im jeweiligen Platz-Reiter der Turnierleitung und wird mit jedem Turnier erneuert.',
  'home.fieldCodeHintGuest': 'Die Turnierleitung nach dem Bedienlink des eigenen Platzes fragen.',
  'home.allAddresses': 'Alle Adressen dieses Hosts',
  'home.lastUpdate': 'Letzte Aktualisierung vom Host {time}',

  /* --- connection --- */
  'conn.connecting': 'Verbinde',
  'conn.live': 'Live',
  'conn.reconnecting': 'Verbindung wird wiederhergestellt',
  'conn.offline': 'Offline',

  /* --- roles --- */
  'role.admin': 'Turnierleitung',
  'role.operator': 'Platz-Bedienung',
  'role.spectator': 'Zuschauer',

  /* --- match lifecycle --- */
  'match.ready': 'Bereit',
  'match.running': 'Läuft',
  'match.paused': 'Pausiert',
  'match.halftime': 'Halbzeit',
  /* Die Pause zwischen den beiden Hälften und ihr Countdown. */
  'break.label': 'Pause',
  'match.finished': 'Beendet',
  'match.cancelled': 'Abgesagt',
  'match.scheduled': 'Eingeplant',
  'match.pending': 'Ausstehend',
  'match.bye': ' spielfrei',
  'match.awaiting': 'Wartet auf Teilnehmer',
  'match.waitingFor': 'Wartet auf {what}',
  'match.waitingWinnerOf': 'den Sieger aus {round} #{n}',
  'match.waitingLoserOf': 'den Verlierer aus {round} #{n}',
  'match.waitingGroupPlace': '{group} auf Platz {ordinal}',
  'match.waitingFeeder': 'ein vorangegangenes Match',
  'match.waitingParticipant': 'einen Teilnehmer',
  'match.joinAnd': ' und ',

  /* --- match actions --- */
  'action.start': 'Start',
  'action.pause': 'Pause',
  'action.resume': 'Weiter',
  'action.finish': 'Match beenden',
  'action.chooseWinnerFinish': 'Sieger wählen & beenden',
  'action.finishFromScore': 'Mit Ergebnis beenden',
  'action.endHalf': '1. Hälfte beenden',
  'action.end': 'Beenden',
  'action.reset': 'Zurücksetzen',
  'action.undo': 'Rückgängig',
  'action.redo': 'Wiederholen',
  'action.correct': 'Ergebnis korrigieren',
  'action.assign': 'Zuweisen',
  'action.unassign': 'Platz freigeben',
  'action.swap': 'Plätze tauschen',
  'action.autoAssign': 'Nächstes automatisch zuweisen',
  'action.override': 'Manuell überschreiben',
  'action.save': 'Speichern',
  'action.cancel': 'Abbrechen',
  'action.close': 'Schließen',
  'action.add': 'Hinzufügen',
  'action.remove': 'Entfernen',
  'action.edit': 'Bearbeiten',
  'action.rename': 'Umbenennen',
  'action.replace': 'Ersetzen',
  'action.continue': 'Weiter',
  'action.back': 'Zurück',
  'action.import': 'Importieren',
  'action.delete': 'Löschen',
  'action.print': 'Drucken',
  'action.apply': 'Übernehmen',
  'action.copy': 'Kopieren',
  'action.copyHint': 'Zum Kopieren klicken',
  'action.hide': 'Ausblenden',
  'action.show': 'Anzeigen',
  'action.selectAll': 'Alle auswählen',
  'action.clear': 'Leeren',

  /* --- scoring --- */
  'score.points': '{n} Punkte',
  'score.winner': 'Sieger',
  'score.loser': 'Verlierer',
  'score.draw': 'Unentschieden',
  'score.recordDraw': 'Unentschieden eintragen',
  'score.side': 'Seite {side}',
  'score.of': '{a} : {b}',
  'score.zero': '0',
  'score.leading': 'Führt',
  'score.endedAsDraw': 'Unentschieden beendet — aus diesem Match ist niemand weitergekommen.',
  'score.eliminated': '{name} ausgeschieden',

  /* --- clock --- */
  'clock.up': 'Hochzählen',
  'clock.down': 'Herunterzählen',

  /* --- fields --- */
  'field.label': 'Feld {n}',
  'field.count': 'Spielflächen',
  'field.name': 'Name des Platzes',
  'field.queue': 'Warteschlange',
  'field.completed': 'Abgeschlossen',
  'field.activity': 'Aktivität',
  'field.free': 'Frei',
  'field.shared': 'Gemeinsam · beide Plätze',
  'field.controlled': '{field} wird gerade von {who} bedient.',
  'field.assignTo': '{field} zuweisen',

  /* --- setup wizard --- */
  'setup.title': 'Neues Turnier',
  'setup.step.name': 'Veranstaltung',
  'setup.step.format': 'Format',
  'setup.step.fields': 'Plätze',
  'setup.step.roster': 'Mannschaften',
  'setup.step.rules': 'Regeln',
  'setup.step.review': 'Übersicht',
  'setup.name': 'Name des Turniers',
  'setup.format': 'Format',
  'setup.doubleElim': 'Doppeltes K.-o.',
  'setup.thirdPlace': 'Spiel um Platz 3',
  'setup.draw': 'Auslosung',
  'setup.drawAuto': 'Automatisch',
  'setup.drawManual': 'Selbst zuweisen',
  'setup.seed': 'Startwert',
  'setup.duration': 'Matchdauer',
  'setup.increments': 'Punkte-Tasten',
  'setup.autoLoadNext': 'Nächstes Match automatisch laden',
  'setup.autoAssignNext': 'Nächstes Match automatisch zuweisen',
  'setup.create': 'Turnierbaum erzeugen & Turnierleitung öffnen',
  'setup.demo': 'Demo',
  'setup.enterName': 'Bitte einen Turniernamen eingeben.',
  'setup.importCsv': 'CSV importieren',
  'setup.load': 'Laden',
  'setup.saved': 'Gespeicherte Vorlagen',
  'setup.savedHint':
    'Gespeicherte Vorlage „{name}“. Jederzeit laden, um diesen Wettbewerb erneut zu veranstalten.',
  'setup.savedUpdated': 'Gespeicherte Vorlage „{name}“ aktualisiert.',
  'setup.savedUpdatedHint':
    'Gespeicherte Vorlage „{name}“ aktualisiert. Jederzeit laden, um diesen Wettbewerb erneut zu veranstalten.',
  'setup.hostOnlyLede': 'Ein Turnier anzulegen ist nur in der Turnierleitung möglich.',
  'setup.backToStart': 'Zurück zum Start',
  'setup.wholeNumber': 'Bitte eine ganze Zahl von 0 bis 240 eingeben.',
  'setup.editSaved': 'Gespeicherte Vorlage bearbeiten',
  'setup.editExample': 'Beispiel-Vorlage bearbeiten',
  'setup.createTitle': 'Turnier anlegen',
  'setup.changingSaved':
    '„{name}“ wird geändert. Es wird nichts angelegt und das laufende Turnier bleibt unberührt, bis gespeichert wird.',
  'setup.changingExample':
    'Die Beispiel-Vorlage „{name}“ wird geändert. Speichern legt die eigene Version in der Ablage ab; das mitgelieferte Beispiel bleibt unverändert.',
  'setup.loadHint':
    'Eine neue Veranstaltung von Grund auf starten oder eine früher gespeicherte öffnen und erneut durchführen.',
  'setup.createHint':
    'Die Veranstaltung ausfüllen und dann anlegen. Vorher speichern, um sie an einem anderen Tag erneut durchzuführen.',
  'setup.createOrLoad': 'Turnier anlegen oder laden',
  'setup.createNew': 'Neu anlegen',
  'setup.loadSaved': 'Gespeicherte laden',
  'setup.draftSaved': 'Entwurf auf diesem Gerät gespeichert · {time}',
  'setup.newSetup': 'Neue Vorlage',
  'setup.discardChanges': 'Änderungen verwerfen',
  'setup.saveToShelf': 'In der Ablage speichern',
  'setup.saveChanges': 'Änderungen speichern',
  'setup.startNew': 'Neu beginnen',
  'setup.clearDraftTitle': 'Diesen Entwurf verwerfen und ein neues Turnier beginnen',
  'setup.saveSetup': 'Vorlage speichern',
  'setup.editingCopy': 'Bearbeitet eine Kopie der Beispiel-Vorlage „{name}“',
  'setup.editingSaved': 'Bearbeitet die gespeicherte Vorlage „{name}“',
  'setup.eventNameLabel': 'Veranstaltungsname',
  'setup.savingAsks':
    'Beim Speichern wird ein Ablagename abgefragt und diese Version als eigene Vorlage abgelegt — das mitgelieferte Beispiel bleibt unberührt.',
  'setup.shelfNameLabel': 'Ablagename',
  'setup.editingChanges': 'Bearbeiten ändert, was ein späteres Laden erzeugt.',
  'setup.backToSaved': 'Zurück zu den gespeicherten Vorlagen',
  'setup.draftRecovered': 'Entwurf wiederhergestellt',
  'setup.draftRecoveredHint': 'Die nicht abgesendete Vorlage wurde von diesem Gerät wiederhergestellt.',
  'setup.discard': 'Verwerfen',
  'setup.stepOf': 'Schritt {n} von 6',
  'ph.cityOpen': 'Stadtpokal 2026',
  'setup.nameHint':
    'Erscheint auf der Anzeigetafel, in den Ergebnissen, im Turnierbaum und auf jedem verbundenen Gerät.',
  'setup.competitionType': 'Wettbewerbsart',
  'setup.formatAria': 'Turnierformat',
  'setup.radballIntro': 'Radball 2er ist ein Rundenturnier',
  'setup.radballIntroBefore':
    'Offizielle 3/1/0-Punkte, Tordifferenz, Entscheidungsspiele und 4-Meter-Verfahren. Für zwei gleich große Gruppen auf zwei Plätzen im Parallelbetrieb die Vorlage',
  'setup.radballIntroAfter':
    'wählen, mit einer Finalphase, die jeden Platz entscheidet — die dokumentierte Form mit zehn Mannschaften sind zwei Gruppen zu fünf, und jede gerade Anzahl ab vier funktioniert genauso. Die Standard-Vorlage erzeugt eine einzelne Gruppe im einfachen Rundenturnier und lässt die Gruppentabelle entscheiden.',
  'setup.worldCup': 'Weltmeisterschaft',
  'setup.thirdPlaceSwitch': 'Spiel um Platz 3 austragen',
  'setup.thirdPlaceHint': 'Die beiden Halbfinalverlierer spielen um Bronze.',
  'setup.doubleElimHint':
    'Jeder Teilnehmer bleibt im Rennen, bis ein Sieger feststeht oder die Verliererrunde beendet ist.',
  'setup.fieldsPanel': 'Spielflächen',
  'setup.fieldCountAria': 'Anzahl der Spielflächen',
  'setup.fieldsHint':
    'Jeder Platz bekommt seine eigene Warteschlange, Platz-Bedienung und seinen QR-Code. Die Namen erscheinen auf der Turnierleitung, den Telefonen und den Anzeigen.',
  'setup.rostersTeams': 'Mannschaften auf {field}',
  'setup.rostersParticipants': 'Teilnehmer auf {field}',
  'setup.startFromSaved': 'Mit gespeicherten Mannschaften beginnen',
  'setup.manageLibrary': 'Bibliothek verwalten',
  'setup.desc.name': 'Die Veranstaltung einmal benennen; jeder verbundene Bildschirm übernimmt den Namen.',
  'setup.desc.format': 'Die Wettbewerbsstruktur festlegen, bevor Mannschaften eingetragen werden.',
  'setup.desc.fields': 'Die Plätze einrichten, die gleichzeitig laufen können.',
  'setup.desc.rosterRadball': 'Ein 2er-Team pro Zeile: Mannschaftsname, Spieler 1, Spieler 2.',
  'setup.desc.roster': 'Ein Teilnehmer pro Zeile. Platz-Reiter erhalten den Heimatblock jeder Liste.',
  'setup.desc.rulesRadball':
    'Mit der sicheren Standard-Vorlage beginnen; offizielle Varianten nur bei Bedarf einblenden.',
  'setup.desc.rules':
    'Festlegen, wie die Vorrunde ausgelost wird und wie das nächste Spiel auf jedes Ergebnis folgt.',
  'setup.desc.rulesSchedule':
    'Die gewünschten Spiele selbst festlegen: für jedes die beiden Mannschaften wählen, die Runde benennen und bei Bedarf einem Platz zuweisen.',
  'setup.desc.match':
    'Wie lange ein Match läuft, wie es gewertet wird und was mit dem nächsten Match passiert, wenn dieses endet.',
  'setup.desc.review': 'Jeden wichtigen Wert prüfen, bevor die Spiele erzeugt werden.',
  'setup.formatRadballName': 'Radball 2er — Rundenturnier',
  'setup.totalDuration': 'Gesamte Matchdauer',
  'setup.durationPresets': 'Voreinstellungen für die Matchdauer',
  'setup.minutesShort': '{n} min',
  'setup.minutesAria': 'Minuten',
  'setup.secondsAria': 'Sekunden',
  'setup.minusMinute': 'Eine Minute weniger',
  'setup.plusMinute': 'Eine Minute mehr',
  'setup.minusFiveSeconds': 'Fünf Sekunden weniger',
  'setup.plusFiveSeconds': 'Fünf Sekunden mehr',
  'setup.durationHint':
    'Jedes neue Match zählt von insgesamt {time} herunter, mit einer Halbzeitpause zwischen den Hälften.',
  'setup.unassignedField': 'Ohne Platz',
  'setup.noField': 'keinem Platz',
  'setup.atLocation': '{field}, Zeile {line}',
  'setup.roster.teamNamed': 'Mannschaft „{name}“',
  'setup.roster.playerNamed': 'Spieler „{name}“',
  'setup.err.duplicateAt': '{what} wird bereits bei {where} verwendet. {rule}',
  'setup.err.teamName': 'Bitte in Spalte 1 einen Mannschaftsnamen eintragen.',
  'setup.err.teamNameLong': 'Der Mannschaftsname darf höchstens 60 Zeichen lang sein.',
  'setup.err.clubLong': 'Der freiwillige Verein darf höchstens 60 Zeichen lang sein.',
  'setup.err.bothPlayers':
    'Bitte beide Spielernamen in den Spalten 2 und 3 eintragen (Mannschaft, Spieler 1, Spieler 2).',
  'setup.err.samePlayer': 'Spieler 1 und Spieler 2 müssen verschiedene Personen sein.',
  'setup.err.playerLong': 'Spielernamen dürfen höchstens 60 Zeichen lang sein.',
  'setup.err.teamUnique': 'Jeder Mannschaftsname darf auf einem Platz nur einmal vorkommen.',
  'setup.err.playerUnique': 'Jeder Spieler darf auf einem Platz nur einmal vorkommen.',
  'setup.err.participantLong': 'Der Teilnehmername ist länger als 60 Zeichen.',
  'setup.err.participantTeamLong': 'Die Mannschaft ist länger als 60 Zeichen.',
  'setup.err.duplicateParticipant': 'Steht schon auf der Liste — zuerst auf {field}, Zeile {line} eingetragen.',
  'setup.err.rosterSummaryOne': '1 Problem in der Liste beheben: {message}',
  'setup.err.rosterSummaryMany': '{count} Probleme in der Liste beheben: {message}',
  'setup.err.rosterBeforeOne': 'Bitte 1 Zeile in der Mannschaftsliste korrigieren. Sie steht unten.',
  'setup.err.rosterBeforeMany':
    'Bitte {count} Zeilen in der Mannschaftsliste korrigieren. Sie stehen unten.',
  'setup.err.placeAll': 'Bitte vor dem Fortfahren alle {count} Teilnehmer platzieren.',
  'setup.err.duration': 'Die Matchdauer muss mindestens 10 Sekunden betragen.',
  'setup.err.needTwoParticipants': 'Bitte mindestens 2 Teilnehmer hinzufügen.',
  'setup.err.seedRange': 'Der Startwert muss eine ganze Zahl von 0 bis 2147483648 sein.',
  'setup.err.nameRequired': 'Bitte einen Turniernamen eingeben.',
  'setup.err.fieldNamesLong': 'Platznamen dürfen höchstens 24 Zeichen lang sein.',
  'setup.err.increments': 'Punkte-Tasten brauchen 1–6 verschiedene ganze Zahlen ungleich null.',
  'setup.err.radballTeams': 'Ein Radball-Wettbewerb braucht mindestens 3 Mannschaften.',
  'setup.err.groupSize': 'Jede Gruppe braucht mindestens 2 Mannschaften. Bitte weniger Gruppen verwenden.',
  'setup.err.bdrFive': 'Die BDR-Elite-Vorlage ist für genau 5 Mannschaften definiert.',
  'setup.err.worldCupFields':
    'Das Weltmeisterschafts-Format braucht zwei Plätze: Gruppe A auf Platz 1, Gruppe B auf Platz 2.',
  'setup.err.minRest': 'Die Mindestruhezeit muss eine ganze Zahl von 0 bis 240 Minuten sein.',
  'setup.err.rankingGroups':
    'Platzierungsspiele brauchen in jeder Gruppe mindestens 4 Mannschaften.',
  'setup.err.wcAdrift':
    '{team} ist auf {where} gemeldet. Das Weltmeisterschafts-Format spielt eine Gruppe pro Platz: Gruppe A übernimmt {a}, Gruppe B {b}.',
  'setup.err.wcUneven':
    '{a} hat {aCount} Mannschaften und {b} hat {bCount}: Für die Endrunde brauchen beide Gruppen die gleiche Anzahl, da jeder Platz durch einen A-Rang gegen den gleichen B-Rang entschieden wird.',
  'setup.err.wcTooSmall':
    'Jede Gruppe braucht mindestens 2 Mannschaften für eine Endrunde; diese Liste ergibt {count} pro Gruppe.',
  'setup.radballLabel.bdrPreset': 'BDR Elite — Finale, Platz 3 und Platz 5',
  'setup.radballLabel.worldCupOk':
    'Weltmeisterschaft — 2 × {size} im Rundenturnier, dann {phase} Spiele der Endrunde ({teams} Mannschaften)',
  'setup.radballLabel.worldCupBad':
    'Weltmeisterschaft — braucht zwei gleich große Gruppen mit mindestens 2; diese Liste hat {first} auf dem einen und {second} auf dem anderen Platz',
  'setup.radballLabel.standard': 'Einfache Gruppentabelle',
  'setup.radballLabel.ranking': '{n} Qualifizierte je Gruppe — Finale, Platz 3, Platz 5 …',
  'setup.radballLabel.roundRobin': '{n} Qualifizierte je Gruppe — Rundenturnier der Endrunde',
  'setup.radballLabel.tableDecides': 'Die Gruppentabelle entscheidet',
  'setup.step.participants': 'Teilnehmer',
  'setup.step.radballTeams': 'Radball-Mannschaften',
  'setup.step.radballRules': 'Radball-Regeln',
  'setup.step.bracket': 'Turnierbaum & Match',
  'setup.step.schedule': 'Spielplan',
  'setup.step.match': 'Match',
  'setup.libraryAddedOne': '1 Mannschaft zu {field} hinzugefügt.',
  'setup.libraryAddedMany': '{count} Mannschaften zu {field} hinzugefügt.',
  'setup.librarySkipped': '{count} waren bereits auf diesem Platz und wurden ausgelassen.',
  'setup.err.noRows': 'In dieser Datei wurden keine Listenzeilen gefunden.',
  'setup.err.nameToContinue': 'Bitte einen Turniernamen eingeben, um fortzufahren.',
  'setup.err.chooseType': 'Bitte eine Wettbewerbsart wählen.',
  'setup.err.nameFields': 'Bitte jedem Platz einen Namen geben.',
  'setup.err.addRadballTeams': 'Bitte mindestens 3 Radball-Mannschaften hinzufügen.',
  'setup.err.rosterToContinueOne': 'Bitte 1 Zeile in der Mannschaftsliste korrigieren. Sie steht unten.',
  'setup.err.rosterToContinueMany':
    'Bitte {count} Zeilen in der Mannschaftsliste korrigieren. Sie stehen unten.',
  'setup.err.create': 'Das Turnier konnte nicht angelegt werden.',
  'setup.err.update': 'Diese Vorlage konnte nicht aktualisiert werden.',
  'setup.err.save': 'Diese Vorlage konnte nicht gespeichert werden.',
  'setup.err.cannotCreate':
    '„{label}“ konnte so nicht angelegt werden. Bitte den markierten Schritt korrigieren.',
  'setup.toastReadyOne': '{name} ist bereit. Die ersten Matches werden auf 1 Platz verteilt.',
  'setup.toastReadyMany':
    '{name} ist bereit. Die ersten Matches werden auf {count} Plätze verteilt.',
  'setup.noLibraryTeams': 'Unter {age} ist noch keine Mannschaft abgelegt.',
  'setup.openLibrary': 'Mannschafts-Bibliothek öffnen',
  'setup.libraryStays': 'um welche hinzuzufügen — sie bleiben zwischen Turnieren auf dem Host.',
  'setup.libraryAgeAria': 'Altersklasse der Bibliothek',
  'setup.libraryAgeTeams': '{age}-Mannschaften',
  'setup.onFieldBadge': 'auf {field}',
  'setup.addTeamsOneAria': '1 Mannschaft zu {field} hinzufügen',
  'setup.addTeamsManyAria': '{count} Mannschaften zu {field} hinzufügen',
  'setup.addToField': 'Zu {field} hinzufügen',
  'setup.fieldRostersAria': 'Listen je Platz',
  'setup.rosterLabelRadball': 'Ein 2er-Team pro Zeile: Mannschaft, Spieler 1, Spieler 2',
  'setup.rosterLabelParticipants': 'Ein Teilnehmer pro Zeile: Name, Mannschaft, optionaler Startwert',
  'setup.rosterExample': 'Spieler Eins,Mannschaft A\nSpieler Zwei,Mannschaft B',
  'setup.wcRosterHint':
    'Weltmeisterschaft: jeder Platz ist eine Gruppe — {a} ist Gruppe A und {b} ist Gruppe B, also auf beide die gleiche Anzahl Mannschaften setzen.',
  'setup.rosterHintRadball':
    'Zuerst den Mannschaftsnamen, dann beide Spielernamen. Eine Zeile ist ein 2er-Team. Namen dürfen auf verschiedenen Plätzen wiederholt werden, aber jeder Platz darf jede Mannschaft und jeden Spieler nur einmal enthalten.',
  'setup.rosterHintParticipants':
    'Eine dritte Spalte mit Zahl setzt den Startwert. Derselbe Teilnehmer darf nicht zweimal vorkommen.',
  'setup.countTeams': '{n} Mannschaften',
  'setup.countParticipants': '{n} Teilnehmer',
  'setup.importedCount': '{n} importiert',
  'setup.onFieldCount': '{n} auf {field}',
  'setup.fixTeamRows': 'Diese Mannschaftszeilen korrigieren',
  'setup.fixRows': 'Diese Zeilen korrigieren',
  'setup.lineIssue': 'Zeile {line}: {message}',
  'setup.moreIssues': '+{n} weitere',
  'setup.homeFieldHint':
    'Heimatplatz-Markierungen bleiben bei jeder Mannschaft. Begegnungen zweier Mannschaften desselben Platzes bevorzugen diesen Platz.',
  'setup.drawHintParticipants':
    'Die manuelle Auslosung kann jede Platz-Liste getrennt platzieren, während der automatische Modus die gesamte Liste ausgleicht.',
  'setup.replaceExample': 'Durch Beispiel ersetzen',
  'setup.radballRulesTitle': 'Radball-Regeln',
  'setup.modeAria': 'Radball-Einrichtungsmodus',
  'setup.modeStandard': 'Standard-Vorlage',
  'setup.modeWorldCup': 'Weltmeisterschaft (2 Gruppen)',
  'setup.modeAdvanced': 'Erweiterte Regeln',
  'setup.ageCategory': 'Altersklasse',
  'setup.ageAria': 'Altersklasse im Radball',
  'setup.ageHint':
    '{desc} · {group} Minuten Gruppenspiele · {decision} Minuten Entscheidungsspiele',
  'setup.reducedTimeLabel': 'Verkürzte Turnierzeit',
  'setup.reducedTimeHint':
    'Jedes Gruppenspiel dauert 2 × 5 Minuten; Entscheidungsspiele dauern 1 × 5 Minuten.',
  'setup.safePreset': 'Sichere Standard-Vorlage',
  'setup.safePresetHint':
    'Eine Gruppe, jede Mannschaft spielt einmal gegen jede andere, keine Endrunde, keine Mindestruhezeit. Diese Vorlage gilt für jede Liste ab 3 Mannschaften.',
  'setup.wcSummary':
    '{teams} Mannschaften · 2 Gruppen mit {size} · Gruppe A auf {a}, Gruppe B auf {b}',
  'setup.wcSummaryNoSize':
    'Weltmeisterschafts-Format · Gruppe A auf {a}, Gruppe B auf {b}',
  'setup.wcExplainer':
    'Zwei gleich große Gruppen, jede ein einfaches Rundenturnier, damit jede Position durch ein Ergebnis entschieden wird. Die Gruppe ist der Platz: {a} ist Gruppe A und {b} ist Gruppe B, die Mannschaften werden also nach der Liste getrennt, auf der sie eingetragen wurden — mehr ist nicht zuzuweisen. Danach folgt die gleiche Endrunde unabhängig von der Größe: gruppenübergreifende Halbfinals aus den ersten zwei jeder Gruppe, das Spiel um Platz 3, das Radball-Finale und ein Platzierungsspiel für jedes weitere Positionspaar — bis hin zu Platz 9/10 im Zehner-Fall. A1–A{n} und B1–B{n} sind die fertigen Positionen, ein korrigiertes Gruppenergebnis verschiebt die Finalpaarungen also mit.',
  'setup.wcNeedsTwo':
    'Das Weltmeisterschafts-Format braucht zwei gleich große Gruppen mit mindestens 2 Mannschaften, eine pro Platz.',
  'setup.minRestLabel': 'Mindestruhezeit pro Mannschaft (Minuten)',
  'setup.minRestHint':
    '0 schaltet sie ab. Die automatische Zuweisung beachtet dieses Fenster; eine manuelle Zuweisung der Turnierleitung kann es überschreiben.',
  'setup.groupsLabel': 'Gruppen',
  'setup.groupsAria': 'Anzahl der Gruppen',
  'setup.doubleLegLabel': 'Doppeltes Rundenturnier',
  'setup.doubleLegHint': 'Jede Paarung einmal in jede Richtung spielen.',
  'setup.afterGroups': 'Nach der Gruppenphase',
  'setup.finalRoundAria': 'Radball-Endrunde',
  'setup.finalNone': 'Die Gruppentabelle entscheidet',
  'setup.finalRoundRobin': 'Rundenturnier der Endrunde',
  'setup.finalRanking': 'Platzierungsspiele',
  'setup.rankingWarn':
    'Platzierungsspiele qualifizieren die besten 4 jeder Gruppe. Jede Gruppe muss mindestens 4 Mannschaften enthalten.',
  'setup.bdrPresetLabel': 'Vorlage BDR Deutsche Meisterschaft 2er-Radball Elite',
  'setup.bdrPresetHint':
    'Genau 5 Mannschaften: ein einfaches Rundenturnier, dann Finale sowie Spiele um Platz 3 und Platz 5.',
  'setup.bdrNeedsFive': 'Die BDR-Elite-Vorlage braucht genau 5 Mannschaften; diese Liste hat {n}.',
  'setup.fewerGroups':
    'Bitte weniger Gruppen verwenden, damit jede Gruppe mindestens 2 Mannschaften hat.',

  'setup.incrementsHint': 'Komma-getrennt, z. B. 1,2,3',
  'setup.incrementsUse': 'Bitte 1–6 verschiedene ganze Zahlen ungleich null verwenden.',
  'setup.autoAssignHint':
    'Wenn ein Ergebnis eintrifft, das nächste mögliche Match auf diesen Platz legen.',
  'setup.autoAssignHintShort': 'Jeden Platz nach einem Ergebnis weiter versorgen.',
  'setup.autoLoadHint': 'Das Bediener-Telefon zeigt das nächste Match automatisch.',
  'setup.autoLoadHintShort': 'Das Bediener-Telefon springt ohne weiteren Tipp weiter.',
  'setup.drawModeAria': 'Modus der Turnierbaum-Auslosung',
  'setup.drawAutomatic': 'Automatische Auslosung',
  'setup.drawManualMode': 'Selbst platzieren',
  'setup.seededLabel': 'Gesetzte Auslosung',
  'setup.seededHint':
    'Ausdrückliche Setzungen sind geschützt; ungesetzte Einträge füllen die restlichen Startplätze.',
  'setup.seedHint':
    'Derselbe Wert erzeugt immer dieselbe Auslosung. Leer lassen für eine neue Zufallsauslosung.',
  'setup.bracketSlots': '{slots} Startplätze im Turnierbaum · {byes} Freilose',
  'setup.homeBlocksHint':
    'Blöcke mit gleichem Heimatplatz bleiben vor dem Setzen zusammen.',
  'setup.drawFilterAria': 'Platz-Filter der manuellen Auslosung',
  'setup.autoFill': '{field} automatisch füllen',
  'setup.shuffleField': 'Platz mischen',
  'setup.clearField': 'Platz leeren',
  'setup.placedCount': '{placed}/{total} platziert',
  'setup.addParticipantsFirst': 'Bitte zuerst im Schritt Mannschaften Teilnehmer eintragen.',
  'setup.openingMatch': 'Eröffnungsspiel {n}',
  'setup.slot': 'Startplatz {n}',
  'setup.bye': '— Freilos —',
  'setup.stillUnplaced': 'Noch nicht platziert: {names}',
  'setup.moreNames': ' (+{n} weitere)',
  'setup.reviewTitle': 'Prüfen & starten',
  'setup.reducedTimeShort': 'verkürzte Zeit',
  'setup.officialDuration': 'offizielle Dauer',
  'setup.roundRobinDouble': 'doppeltes',
  'setup.roundRobinSingle': 'einfaches',
  'setup.roundRobinSuffix': 'Rundenturnier',
  'setup.reviewAfterGroups': 'Nach den Gruppen',
  'setup.reviewMatchTime': 'Spielzeit',
  'setup.matchTimeValue':
    '{group} Minuten in der Gruppe · {decision} Minuten im Entscheidungsspiel',
  'setup.reviewFinalPhase': 'Endrunde',
  'setup.finalPhaseValue':
    '{n} Spiele · Plätze 1–{places}, jeder durch ein Spiel entschieden',
  'setup.groupSplit': 'Gruppenaufteilung',
  'setup.reviewBracket': 'Turnierbaum',
  'setup.bracketValue': '{slots} Startplätze · {byes} Freilose · {mode}',
  'setup.seededShort': 'gesetzte Auslosung',
  'setup.randomShort': 'zufällige Auslosung',
  'setup.placedManually': '{placed}/{total} manuell platziert',

  /* --- der eigene Spielplan --- */
  'setup.scheduleIntro':
    'Keine Auslosung, keine Freilose, keine Runden, die niemand verlangt hat. Für jedes Match die beiden Mannschaften wählen — genau so kommt es auf die Anzeige.',
  'setup.scheduleAdd': 'Match hinzufügen',
  'setup.scheduleShuffle': 'Zufällige Reihenfolge',
  'setup.scheduleShuffleHint':
    'Bringt die Spiele unten in eine zufällige Reihenfolge -- nur wenn du darauf drückst, nie von selbst. Ein Spiel behält seine Runde und seinen Platz.',
  'setup.scheduleRemove': 'Dieses Match entfernen',
  'setup.scheduleEmpty': 'Noch keine Spiele. Oben zwei Mannschaften wählen, um das erste hinzuzufügen.',
  'setup.scheduleMoveUp': 'Früher einordnen',
  'setup.scheduleMoveDown': 'Später einordnen',
  'setup.scheduleRound': 'Runde',
  'setup.scheduleDetails': 'Runde & Platz',
  'setup.scheduleSameTeam': 'Eine Mannschaft kann nicht gegen sich selbst spielen.',
  'setup.matchNumber': 'Spiel {n}',
  'setup.schedulePickTeam': '— Mannschaft wählen —',
  'setup.scheduleRoundPlaceholder': 'Gruppenphase',
  'setup.scheduleUnplayed': 'Noch in keinem Spiel: {names}{more}',
  'setup.scheduleRoundHint':
    'Spiele mit demselben Rundennamen stehen auf der Anzeige beieinander — „Gruppenphase“, „Halbfinale“, „Finale“.',
  'setup.scheduleField': 'Platz',
  'setup.scheduleFieldAny': 'Beliebiger Platz',
  'setup.scheduleRoundFallback': 'Spiel {n}',
  'setup.scheduleReview': 'Spielplan',
  'setup.scheduleReviewValue': '{n} Spiele · {rounds} Runden',
  'setup.scheduleReviewValueOne': '1 Spiel · {rounds} Runden',
  'setup.reviewRounds': 'Runden',
  'setup.scheduleRosterHint':
    'Nur die Mannschaften in den eigenen Spielen spielen. Alle eintragen, dann die gewünschten Paarungen wählen.',
  'setup.err.needOneMatch': 'Der Spielplan ist leer. Das erste Match über „Match hinzufügen“ eintragen.',
  'setup.err.fillBothSides': 'Jedes Match braucht zwei Mannschaften.',
  'setup.err.unknownParticipant': '„{name}“ steht nicht mehr auf der Mannschaftsliste. Beide Mannschaften neu wählen.',
  'setup.err.tooManyMatches': 'Ein eigener Spielplan fasst höchstens {n} Spiele.',
  'dialog.removeMatchBody': '„{round}“ kommt aus dem Spielplan heraus. Ein Ergebnis, falls es eines gibt, geht mit.',
  'dialog.removeMatchHint': 'Die Mannschaften bleiben auf der Liste — nur dieses Spiel verschwindet.',
  'dialog.overrideRunning': 'Dieses Spiel läuft gerade auf einem Platz. Es zurücksetzen, bevor die Mannschaften geändert werden.',
  'host.scheduleAddHint': 'Ein weiteres Spiel in diesen Spielplan schreiben',
  'host.scheduleProgress': '{played} von {total} gespielt',
  'setup.reviewDuration': 'Dauer',
  'setup.perMatch': '{time} pro Match',
  'setup.reviewScoring': 'Wertung',
  'setup.reviewNextMatch': 'Nächstes Match',
  'setup.autoSummary': 'Automatisch zuweisen {assign} · Automatisch laden {load}',
  'setup.on': 'an',
  'setup.off': 'aus',
  'setup.reviewFirstStop': 'Erster Stopp',
  'setup.firstStopValue':
    'Dashboard mit dem ersten möglichen Spiel auf jedem freien Platz',
  'setup.rosterDetails': 'Details der Listen',
  'setup.missingRider': 'Fehlender Fahrer',
  'setup.noTeam': 'Keine Mannschaft',
  'setup.noHomeRoster':
    'Keine Heimatliste — Spiele können diesen Platz trotzdem nutzen.',
  'setup.replaceWarn': 'Ein geladenes Turnier wird ersetzt.',
  'setup.replaceWarnBody':
    '„{name}“, seine Ergebnisse, Zuweisungen und aktuellen Bedien-QR-Links enden. Der nächste Bildschirm fragt ausdrücklich nach.',
  'setup.createDashboard': 'Anlegen & Dashboard öffnen',
  'setup.createBracketDashboard': 'Turnierbaum erzeugen & Dashboard öffnen',
  'setup.createScheduleDashboard': 'Spielplan anlegen & Dashboard öffnen',
  'action.next': 'Weiter',
  'common.yes': 'ja',
  'common.no': 'nein',
  'dialog.replaceTitle': 'Geladenes Turnier ersetzen?',
  'dialog.replaceConfirm': 'Turnier ersetzen',
  'dialog.keepEditing': 'Weiter bearbeiten',
  'dialog.replaceBody':
    '{name} und alle Ergebnisse, Turnierbäume oder Tabellen, Resultate und Platz-Zuweisungen werden von den laufenden Bildschirmen entfernt.',
  'dialog.replaceQr':
    'Jeder Bedien-QR-Link der Plätze wird ersetzt. Bereits geöffnete Bedien-Sitzungen werden geschlossen und müssen sich mit dem neuen Link neu verbinden.',
  'dialog.replaceSame':
    'Dieselbe Veranstaltung startet von vorn: keine Ergebnisse, kein Turnierbaum, keine Platz-Zuweisungen.',
  'dialog.replaceWith': 'Sie wird durch {name} ersetzt, geladen und spielbereit.',
  'teams.err.nameColumn': 'Bitte in Spalte 1 einen Mannschaftsnamen eintragen.',
  'teams.err.nameLong': 'Der Mannschaftsname darf höchstens 60 Zeichen lang sein.',
  'teams.err.clubLong': 'Der freiwillige Verein darf höchstens 60 Zeichen lang sein.',
  'teams.err.differentPlayers':
    'Spieler 1 und Spieler 2 müssen verschiedene Personen sein.',
  'teams.err.playerNamesLong': 'Spielernamen dürfen höchstens 60 Zeichen lang sein.',
  'teams.err.duplicateName':
    '„{name}“ kommt in {count} Zeilen vor. Die Bibliothek hält einen Eintrag pro Mannschaftsname.',
  'teams.lineSummary': 'Zeile {line}: {message}',
  'teams.lineSummaryMore': 'Zeile {line}: {message} (+{n} weitere)',
  'teams.err.name': 'Bitte einen Mannschaftsnamen eingeben.',
  'teams.err.maxChars': 'Höchstens 60 Zeichen.',
  'teams.err.differFromPlayer1': 'Muss sich von Spieler 1 unterscheiden.',
  'teams.emptyNone':
    'Noch keine Mannschaften abgelegt. Oben eine hinzufügen oder unten eine Liste einfügen.',
  'teams.emptyGroup':
    'Unter {age} ist noch nichts abgelegt. Links eine andere Gruppe wählen oder hier eine Mannschaft hinzufügen.',
  'teams.col.players': 'Spieler',
  'teams.col.actions': 'Aktionen',
  'teams.fixLines': 'Diese Zeilen korrigieren',
  'teams.libraryNote':
    'Die Bibliothek liegt auf dem Host und übersteht neue Turniere, Resets und Neustarts.',
  'teams.onFileOne': '{count} Mannschaften in 1 Altersklasse abgelegt.',
  'teams.onFileMany': '{count} Mannschaften in {groups} Altersklassen abgelegt.',
  'teams.removeTitle': 'Diese Mannschaft entfernen?',
  'teams.removeBody':
    '„{name}“ wird aus der Bibliothek entfernt. Ein Turnier, das sie bereits nutzt, behält seine eigene Kopie der Liste.',
  'teams.replaceTitle': 'Die ganze Bibliothek ersetzen?',
  'teams.replaceBody':
    'Alle {all} abgelegten Mannschaften werden entfernt und durch die {parsed} eingefügten Mannschaften ersetzt. Das kann nicht rückgängig gemacht werden.',
  'teams.logoLegend': 'Logo',
  'teams.logoAria': 'Mannschaftslogo',
  'teams.logoDefaultTitle': 'Ordnervorgabe verwenden',
  'teams.logoNone': 'keines',
  'teams.logoDefault': 'Standard',
  'teams.checkDetails': 'Bitte die Mannschaftsdaten prüfen.',
  'teams.bulkLabel':
    'Ein 2er-Team pro Zeile: Mannschaft, Verein, Spieler 1, Spieler 2, Altersklasse',
  'teams.bulkHint':
    'Verein, Spieler und Altersklasse sind freiwillig. Ohne Altersklasse wird jede Zeile unter {age} abgelegt. Eine Kopfzeile wird ignoriert, und eine Mannschaft namens „U13“ bleibt eine Mannschaft.',
  'teams.bulkReadyOne': '1 Mannschaft bereit',
  'teams.bulkReadyMany': '{n} Mannschaften bereit',
  'teams.bulkToFix': '{n} zu korrigieren',
  'teams.logoGone':
    '„{file}“ ist nicht mehr im Logo-Ordner, daher wird die Standardgrafik angezeigt. Bitte eine andere Datei wählen.',
  'teams.logoFolderOne': '1 Logo im Ordner.',
  'teams.logoFolderMany': '{count} Logos im Ordner.',
  'teams.logoFolderHint':
    'Eine Datei im Format PNG, JPG, WEBP, GIF, AVIF oder SVG in {dir} legen, dann erscheint sie hier.',
  'teams.logoFolderMissing':
    'Noch kein Logo-Ordner. {dir} anlegen und eine Datei im Format PNG, JPG, WEBP, GIF, AVIF oder SVG hineinlegen, dann diese Seite neu laden.',
  'teams.refreshLogos': 'Logos aktualisieren',
  'saved.untitled': 'Unbenannte Vorlage',
  'saved.bdrPreset': 'BDR-Elite-Vorlage',
  'saved.worldCup10': 'Weltmeisterschaft mit 10 Mannschaften',
  'saved.groupOne': '{n} Gruppe',
  'saved.groupMany': '{n} Gruppen',
  'saved.homeAway': 'Hin- und Rückspiel',
  'saved.rankingMatches': 'Platzierungsspiele',
  'saved.finalRoundRobin': 'Rundenturnier der Endrunde',
  'saved.minRest': '{n} Min. Ruhezeit',
  'saved.oneGroup': 'eine Gruppe',
  'saved.placedByHand': 'Auslosung von Hand',
  'saved.manualOne': '{n} Spiel selbst geplant',
  'saved.manualMany': '{n} Spiele selbst geplant',
  'saved.randomDraw': 'zufällige Auslosung',
  'saved.seededBronze': 'gesetzte Auslosung · Spiel um Bronze',
  'saved.seededDraw': 'gesetzte Auslosung',
  'saved.unknownDate': 'Datum unbekannt',
  'saved.today': 'heute gespeichert',
  'saved.yesterday': 'gestern gespeichert',
  'saved.daysAgo': 'vor {n} Tagen gespeichert',
  'saved.date': 'gespeichert am {date}',
  'saved.renamedToast': 'Gespeicherte Vorlage in „{name}“ umbenannt.',
  'saved.removedToast': 'Gespeicherte Vorlage „{name}“ entfernt.',
  'saved.intro':
    'Eine geladene Vorlage füllt den Assistenten, sodass alles geprüft und geändert werden kann, bevor ein einziges Spiel existiert -- angelegt wird nichts, bis die Schritte selbst durchlaufen werden. Gespeicherte Vorlagen überstehen neue Turniere, Resets und Neustarts.',
  'saved.onlyExample': 'Bisher nur das Beispiel',
  'saved.onlyExampleBefore':
    'Laden, um die Software in Aktion zu sehen, dann den Assistenten ausfüllen und',
  'saved.saveCurrentSetup': 'Aktuelle Vorlage speichern',
  'saved.onlyExampleAfter':
    'verwenden, um die eigene Veranstaltung für das nächste Mal zu behalten.',
  'saved.exampleBadge': 'Beispiel',
  'saved.exportHint':
    'Lädt alle gespeicherten Vorlagen als eine Datei herunter. Auf einer anderen Anzeigetafel importiert, werden die gleichen Vorlagen dort abgelegt -- die Listen reisen in jeder Vorlage mit.',
  'saved.exportAction': 'Gespeicherte Vorlagen exportieren (.json)',
  'saved.importAction': 'Gespeicherte Vorlagen importieren',
  'saved.importHint':
    'Fügt die Vorlagen aus einer exportierten Datei dieser Ablage hinzu. Ersetzt wird nichts, und Turniere oder Einstellungen bleiben unberührt.',
  'saved.importFolderAction': 'Aus Datenordner',
  'saved.importFolderHint':
    'Jede Vorlage der Ablage wird zusätzlich als eigene Datei im Datenordner („setups“) abgelegt. Diese Dateien auf eine andere Anzeigetafel kopieren und dort den Knopf drücken -- ohne Dateiauswahl.',
  'saved.importFolderDoneOne': 'Eine gespeicherte Vorlage aus dem Datenordner übernommen.',
  'saved.importFolderDoneMany': '{n} gespeicherte Vorlagen aus dem Datenordner übernommen.',
  'saved.importFolderSkipped': '{n} übersprungen.',
  'saved.importFolderUnreadable': 'Unlesbare Dateien: {n}.',
  'saved.importFolderShelfOnly': 'Alles im Datenordner ist bereits in der Ablage.',
  'saved.importFolderUnusable': 'Keine verwendbaren Vorlagen in {path} ({n} unlesbar).',
  'saved.importFolderEmpty': 'Noch keine Vorlagen-Dateien im Datenordner -- gesucht in {path}.',
  'saved.importFolderStale':
    'Der Server hat ohne Ergebnis geantwortet. Die Anzeigetafel neu starten, damit App und Server dieselbe Version haben.',
  'saved.importedToast': 'Gespeicherte Vorlagen importiert.',
  'saved.importInvalid': 'Diese Datei ist kein Export gespeicherter Vorlagen.',
  'saved.importConfirmTitle': 'Gespeicherte Vorlagen importieren',
  'saved.importConfirmBody':
    'Legt {n} gespeicherte Vorlagen auf der Ablage dieser Anzeigetafel ab (sie fasst höchstens 64). Bereits vorhandene Vorlagen bleiben; identische werden übersprungen.',
  'saved.exportOneTitle': 'Diese Vorlage als Datei speichern',
  'saved.shipsWithApp': 'gehört zur App',
  'saved.changeExampleTitle':
    'Dieses Beispiel ändern und dann eine eigene Kopie in der Ablage speichern',
  'saved.removeTitle': 'Diese gespeicherte Vorlage entfernen?',
  'saved.removeBody':
    '„{label}“ wird aus der Ablage entfernt. Ein daraus bereits erstelltes Turnier behält alles, was es braucht -- dies verhindert nur das erneute Laden der Vorlage.',
  'saved.fieldOne': '{n} Platz',
  'saved.fieldMany': '{n} Plätze',
  'saved.changeTitle': 'Diese Vorlage ändern, ohne ein Turnier anzulegen',
  'saved.labelPlaceholder': 'Stadtpokal 2026',
  'saved.labelHint':
    'Der Ablagename. Namen sind eindeutig, „Stadtpokal“ und „Stadtpokal 2026“ können also nebeneinander stehen.',
  'saved.labelTooLong': 'Höchstens {n} Zeichen verwenden.',
  'saved.updatesTitle': 'Dies aktualisiert die gespeicherte Vorlage „{name}“',
  'saved.updatesBody':
    'Die Ablage hält einen Eintrag pro Name. Name, Format, Plätze, Listen und Regeln werden durch das ersetzt, was der Assistent gerade enthält; ein bereits daraus erstelltes Turnier bleibt unberührt.',
  'saved.createHintBody':
    'Alles wird so übernommen, wie der Assistent gerade steht: Name, Format, Plätze, Listen, Auslosung und Regeln. Angelegt wird nichts -- ein späteres Laden läuft weiter über den Assistenten.',
  'saved.renameHint': 'Die Veranstaltung selbst bleibt „{name}“.',
  'tree.fixtures': 'Spiele',
  'tree.allFixtures': 'Alle Spiele',
  'tree.finalRound': 'Endrunde',
  'tree.playoffs': 'Entscheidungsspiele',
  'tree.placementMatches': 'Platzierungsspiele',
  'tree.tableUndecided': 'Tabelle noch nicht entschieden',
  'tree.playoffNeeded': 'Entscheidungsspiel nötig',
  'tree.unknownName': 'Unbekannt',
  'tree.stageMetaOne': '1 Match · {played} gespielt',
  'tree.stageMetaMany': '{total} Matches · {played} gespielt',
  'tree.groupMeta':
    '{teams} Mannschaften · {legs} · {cut} · {played} von {total} gespielt',
  'tree.topAdvance': 'die besten {n} kommen weiter',
  'tree.decidesTitle': 'entscheidet den Titel',
  'tree.doubleRoundRobin': 'doppeltes Rundenturnier',
  'tree.singleRoundRobin': 'einfaches Rundenturnier',
  'results.noneYet': 'Auf diesem Host wurde noch kein Turnier gespielt.',
  'results.statistics': 'Statistik',
  'results.generated': 'Erzeugt',
  'results.participantStats': 'Teilnehmer-Statistik',
  'results.sortAria': 'Statistik sortieren',
  'results.sortPlace': 'Sortierung: Platz',
  'results.sortWins': 'Sortierung: Siege',
  'results.sortPoints': 'Sortierung: erzielte Punkte',
  'results.sortWinRate': 'Sortierung: Siegquote',
  'results.sortName': 'Sortierung: Name',
  'results.participant': 'Teilnehmer',
  'results.winPct': 'Sieg %',
  'results.out': 'Aus',
  'results.matchHistory': 'Matchverlauf ({n})',
  'results.halftimeScore': 'Stand zur Halbzeit',
  'results.time': 'Zeit',
  'results.field': 'Feld',
  'results.match': 'Match',
  'results.game': 'Spiel',
  'action.refresh': 'Aktualisieren',
  'bracket.openDisplayTitle': 'Anzeigetafel öffnen',
  'bracket.refreshTitle': 'Vom Host einen frischen Stand anfordern',
  'bracket.onFields': 'auf den Plätzen',
  'bracket.matchesPhases': '{n} Matches · {m} Phasen',
  'bracket.cutNote': 'Qualifikationsgrenze: die besten {n} je Gruppe',
  'bracket.finalRoundNote':
    'Eine Mannschaft erreicht die Endrunde, wenn ihre Gruppe fertig ist und die Grenze feststeht.',
  'bracket.matchesRounds': '{n} Matches in {m} Runden',
  'bracket.seededBracket': 'gesetzter Turnierbaum · Startwert {n}',
  'bracket.auto': 'automatisch',
  'bracket.manualBracket': 'manueller Turnierbaum',
  'bracket.roundNote':
    'Rundennamen aktualisieren sich automatisch: Sieger rücken in dem Moment weiter, in dem ein Match endet.',
  'bracket.refreshToast': 'Ein frischer Stand wurde vom Host angefordert.',
  'bracket.tenTeamAria': 'Radball-Turnier mit 10 Mannschaften',
  'bracket.noTree': 'Noch kein Turnierbaum. Ein Turnier anlegen, um einen zu erzeugen.',
  'bracket.legendCurrent': 'Gerade auf dem Platz',
  'bracket.legendThrough': 'Weiter in der nächsten Phase',
  'radball.phasePlacement': 'Platzierungsrunde',
  'radball.phaseDecision': 'Entscheidungsspiele',
  'radball.phaseRoundRobin': 'Rundenturnier',
  'radball.phaseKnockout': 'K.-o.-Runde',
  'radball.kindGroup': 'Gruppenspiel',
  'radball.kindKnockout': 'K.-o.-Spiel',
  'radball.kindMatch': 'Match',
  'radball.statusPlayoff': 'Playoff',
  'radball.statusDecisionRequired': 'Entscheidungsspiel nötig',
  'radball.statusLiveTable': 'Live-Tabelle',
  'radball.noGroups': 'Noch keine Gruppen in diesem Wettbewerb.',
  'radball.topAdvance': 'Die besten {n} kommen weiter',
  'radball.finalTable': 'Endtabelle',
  'radball.statusColumn': 'Status',
  'radball.suddenDeathLabel': 'Sudden Death',
  'radball.suddenDeath': 'SUDDEN DEATH',
  'radball.goal': 'Tor',
  'radball.miss': 'Fehlwurf',
  'radball.upcomingAttempt': 'Nächster Versuch',
  'radball.shootoutSideAria': '{team}: {hits} von {total} Versuchen verwertet',
  'radball.shootoutTallyAria': '{hits} Treffer aus {total} Versuchen',
  'radball.shootoutOrder':
    '{attempts} Versuche pro Mannschaft · abwechselnd · als Nächstes wirft {player} Spieler',
  'radball.firstPlayer': 'der erste',
  'radball.secondPlayer': 'der zweite',
  'radball.wcNoTeams':
    'Auf {field} sind noch keine Mannschaften. Sie werden im Schritt Radball-Mannschaften eingetragen.',
  'radball.wcPosition': 'Position {label}',
  'radball.wcExplainer':
    'Jeder Platz ist eine Gruppe, die Aufteilung ist also die Liste: Eine Mannschaft spielt in der Gruppe des Platzes, auf dem sie gemeldet wurde. Um eine Mannschaft zu verschieben, die Listen im Schritt Radball-Mannschaften bearbeiten. A1–A{a} und B1–B{b} sind Positionen, keine Setzungen: A1 ist, wer in Gruppe A Erster wird — deshalb kann die Endrunde als „A1 gegen B2“ geschrieben werden und stimmt auch nach einer Ergebnis-Korrektur noch.',
  'radball.notRadball': 'Das geladene Turnier ist kein Radball-Wettbewerb.',
  'radball.notRadballBefore':
    'Der Modus Radball 2er hat eine eigene Seite. Das aktuelle Turnier nutzt den allgemeinen Turnierbaum — stattdessen den',
  'radball.notRadballAfter': 'öffnen.',
  'radball.finalCreated': 'Endrunde aus den qualifizierten Mannschaften erzeugt.',
  'radball.tieDetected': 'Gleichstand im Turnier erkannt — Entscheidungsspiel nötig.',
  'radball.qualificationReady': 'Die Qualifikation ist bereit.',
  'radball.qualificationReadyHint':
    'Sobald jede Gruppe fertig ist, rücken die besten Mannschaften automatisch weiter — kein manuelles Übertragen.',
  'radball.runQualification': 'Qualifikation jetzt ausführen',
  'radball.ruleset': 'Regelwerk',
  'radball.decisionLabel': 'Entscheidung',
  'radball.matchesCount': 'Spiele ({n})',
  'radball.onNow': '{n} live',
  'radball.firstUnplayed': 'das erste ungespielte ist markiert',
  'radball.allPlayed': 'alle gespielt',
  'radball.callThis': 'AUFRUFEN',
  'radball10.notTenTeam':
    'Das geladene Turnier ist kein Radball-Wettbewerb mit 10 Mannschaften.',
  'radball10.stateTitle': 'Turnierstatus',
  'radball10.rankingIncomplete': 'Die Endplatzierung kann nicht abgeschlossen werden.',
  'radball10.preliminaryComplete': 'Vorrunde abgeschlossen.',
  'radball10.matchesRatio': '{played}/{total} Spiele',
  'radball10.generateFinalPhaseQuestion': 'Endrunde erzeugen?',
  'radball10.nextToCall': 'Als Nächstes aufrufen:',
  'radball10.rulesFormatTitle': 'Turnier → Regeln / Format',
  'radball10.teamCountCup': 'Radball-Weltmeisterschaft mit {n} Mannschaften',
  'radball10.formatValue': '{teams} Mannschaften · 2 Gruppen mit {size}',
  'roundName.placePair': 'Platz {a} / {b}',
  'roundName.groupRound': '{group} · Runde {n}',
  'roundName.quarterfinals': 'Viertelfinale',
  'roundName.grandFinal': 'Großes Finale',
  'roundName.grandFinalReset': 'Wiederholung des Großen Finales',
  'roundName.thirdPlaceMatch': 'Spiel um Platz 3',
  'roundName.semifinal1': 'Halbfinale 1',
  'roundName.semifinal2': 'Halbfinale 2',
  'roundName.losersRound': 'Verlierer-Runde {n}',
  'radball10.tbd': 'Offen',
  'radball10.positionsHint':
    'A1–A{n} und B1–B{n} sind Positionen, keine Setzungen. Sie werden nach jedem Ergebnis neu aus den Gruppentabellen gelesen, ein korrigiertes Gruppenspiel verschiebt die Paarungen der Endrunde also mit.',
  'radball10.preliminaryRound': 'Vorrunde',
  'radball10.fromPositions': 'Aus den Endplatzierungen der Gruppen',
  'radball10.afterGroups': 'Nach dem Ende beider Gruppen',
  'radball10.now': 'Jetzt',
  'radball10.allFixturesPlayed': 'Alle Spiele gespielt',
  'radball10.nothingReady': 'Nichts bereit',
  'radball10.waitingOnResults': '{n} warten auf Ergebnisse',
  'radball10.undecidedMatch': '{noun} aus einem noch offenen Match',
  'radball10.progressOf': '{played} von {total} gespielt',
  'radball10.progressAll': 'alle {total} gespielt',
  'radball10.notDecided': 'Nicht entschieden',
  'radball10.playFor': 'Spiel um {a} / {b}',
  'radball10.qualifiesForFinal': 'Qualifiziert für das Finale und das Spiel um Platz 3',
  'radball10.stagePlacement': 'Platzierungsspiele',
  'radball10.stageSemifinals': 'Halbfinals',
  'radball10.stageThirdPlace': 'Platz 3 / 4',
  'radball10.stageCompleted': 'Abgeschlossen',
  'radball10.stagePreliminaryComplete': 'Vorrunde abgeschlossen',
  'radball10.stageFinalPhaseReady': 'Endrunde bereit',
  'radball10.stageSetup': 'Einrichtung',
  'radball10.hintSetup':
    'Die beiden Gruppen werden eingetragen. Gruppen werden gesperrt, sobald das Turnier startet.',
  'radball10.hintGroupPhase':
    'Jedes Gruppenspiel wird gespielt. Platz 1 übernimmt Gruppe A, Platz 2 Gruppe B.',
  'radball10.hintGroupPhaseComplete':
    'Jedes Spiel der Vorrunde ist entschieden und beide Gruppentabellen sind festgeschrieben.',
  'radball10.hintFinalPhaseReady':
    'Die Endrunde wurde erzeugt. Noch hat nichts begonnen — jetzt lässt sich die Reihenfolge noch ändern.',
  'radball10.hintPlacement': 'Es wird um Platz 5/6, 7/8 und 9/10 gespielt.',
  'radball10.hintSemifinals': 'Halbfinale 1 und Halbfinale 2 machen die Finalisten aus.',
  'radball10.hintThirdPlace': 'Die beiden Halbfinalverlierer spielen um Platz 3 und 4.',
  'radball10.hintFinal': 'Das Radball-Finale entscheidet Platz 1 und 2.',
  'radball10.hintCompleted': 'Jeder Platz von 1 bis 10 ist vergeben.',
  'radball10.docGroups':
    '2 Gruppen × {size} Mannschaften. Jede Mannschaft spielt einmal gegen jede andere ihrer Gruppe: {perGroup} Spiele je Gruppe, {total} insgesamt.',
  'radball10.docFieldsTwo': '{a} spielt auf {fieldA}, {b} auf {fieldB}.',
  'radball10.docFieldsPinned': 'Jede Gruppe ist an ihren eigenen Platz gebunden.',
  'radball10.docPlayForPlace': '{pair} → Platz {a} / {b}',
  'radball10.docToSemifinal': '{pair} → Halbfinale',
  'radball10.radballFinal': 'Radball-Finale',
  'radball10.docTotal': 'Gesamt',
  'radball10.docTotalText':
    '{pre} Vorrunde + {phase} Endrunde = {sum} Spiele. Jeder Platz 1-{places} wird durch ein Spiel entschieden.',
  'print.summary': '{participants} Teilnehmer · {matches} Matches',
  'print.footer':
    'Ergebnisse erfasst auf {fields} · jede Änderung liegt im lokalen Ereignisprotokoll ({count} Einträge in der App sichtbar, der komplette Verlauf als CSV exportierbar).',
  'print.runnerUp': 'Zweiter',
  'app.starting': 'Startet…',
  'a11y.mainNav': 'Hauptnavigation',
  'device.tablet': 'Tablet',
  'device.phone': 'Telefon',
  'device.windows': 'Windows-PC',
  'device.mac': 'Mac',
  'device.linux': 'Linux-PC',
  'device.browser': 'Browser',
  'live.lost': 'Die Verbindung zum Host wurde getrennt.',
  'live.shuttingDown': 'Wird beendet.',
  'live.notConnected': 'Nicht mit dem Host verbunden.',
  'live.timeout': 'Der Host hat nicht rechtzeitig geantwortet.',
  'live.networkBack': 'Netzwerk ist zurück. Verbindung zum Host wird neu aufgebaut.',
  'live.deviceOffline':
    'Dieses Gerät hat das Netzwerk verloren. Die Ergebnisse sind auf dem Host sicher.',

  /* --- formats --- */
  'format.single-elimination': 'K.-o.-System (einfach)',
  'format.double-elimination': 'Doppeltes K.-o.',
  'format.radball': 'Radball 2er',
  'format.manual-schedule': 'Eigener Spielplan',

  /* --- rounds --- */
  'round.roundOf': 'Runde {n}',
  'round.round': 'Runde',
  'round.semi': 'Halbfinale',
  'round.semiFinal': 'Halbfinale',
  'round.final': 'Finale',
  'round.thirdPlace': 'Spiel um Platz 3',
  'round.groupStage': 'Gruppenphase',
  'round.qualification': 'Qualifikation',
  'round.placement': 'Platzierung',
  'round.decision': 'Entscheidungsspiel',

  /* --- results and standings --- */
  'results.title': 'Ergebnisse',
  'results.standings': 'Tabellen',
  'results.rank': 'Platz',
  'results.team': 'Mannschaft',
  'results.club': 'Verein',
  'results.played': 'Spiele',
  'results.won': 'Siege',
  'results.drawn': 'Remis',
  'results.lost': 'Niederlagen',
  'results.for': 'Punkte',
  'results.against': 'Gegner',
  'results.diff': 'Diff',
  'results.pts': 'Pkt.',
  'standings.noGroups':
    '{name} hat keine Gruppen und damit keine Tabelle. Ein K.-o.-Turnier wird über den Turnierbaum gewertet.',
  'results.champion': 'Sieger',
  'results.noMatches': 'Es wurde noch kein Match gespielt.',
  'results.leader': 'führt die Abschlusstabelle an',
  'results.advances': 'qualifiziert sich',
  'results.tied': 'Gleichstand',

  /* --- Radball domain --- */
  'radball.shootout': '4-Meter-Verfahren',
  'radball.shootoutScore': '4m {a}:{b}',
  'radball.oneWinner': '1 Sieger',
  'radball.shootoutDecides': 'Das 4-Meter-Verfahren entscheidet.',
  'radball.drawAllowed': 'Ein gleichauf beendetes Gruppenspiel bleibt ein gültiges Remis mit je einem Punkt.',
  'radball.groupA': 'Gruppe A',
  'radball.groupB': 'Gruppe B',
  'radball.ageCategory': 'Altersklasse',
  'radball.reducedTime': 'Reduzierte Spielzeit',
  'radball.eliteNoLimit': 'Elite · ohne Altersgrenze',
  'radball.underAge': '{age} · unter {years}',
  'radball.perAge': '{age} · 2 × {minutes} Minuten',
  'radball.fixturePlayed': 'Gespielt',
  'radball.bdrPreset': 'BDR Elite — Finale, 3. und 5. Platz',
  'results.filterEmpty': 'Auf diesen Filter passt kein Teilnehmer.',
  'radball.noSideChange': 'kein Seitenwechsel',
  'radball10.placesAssigned': ' · alle {n} Plätze vergeben',
  'radball10.waitingFor': 'wartet auf: {names}',
  'radball.tieTitle': 'Entscheidung um Platz 1',
  'radball.tieQualification': 'Entscheidung um die Qualifikation',
  'radball.tieManual': 'Von der Turnierleitung festgelegt',
  'radball.finalPhase': 'Finalphase erzeugen',
  'radball.finalPhaseWaiting': 'Die Finalphase wird freigeschaltet, sobald alle Vorrundenspiele entschieden sind.',
  'radball.finalOrder': 'Reihenfolge der Finalphase',

  /* --- participants --- */
  'participant.name': 'Name',
  'participant.team': 'Mannschaft / Verein',
  'participant.seed': 'Setzliste',
  'participant.checkedIn': 'Angemeldet',
  'participant.field': 'Heimatplatz',
  'participant.add': 'Teilnehmer hinzufügen',
  'participant.remove': 'Teilnehmer entfernen',
  'participant.imported': '{n} Teilnehmer importiert.',

  /* --- team library --- */
  'team.title': 'Mannschaftsbibliothek',
  'team.add': 'Mannschaft anlegen',
  'team.paste': 'Liste einfügen',
  'team.name': 'Mannschaftsname',
  'team.club': 'Verein',
  'team.player1': 'Spieler 1',
  'team.player2': 'Spieler 2',
  'team.playersHint': 'Optional – die beiden Spieler lassen sich später über Bearbeiten ergänzen.',
  'team.ageGroup': 'Altersklasse',
  'team.all': 'Alle Mannschaften',
  'team.csvTemplate': 'CSV-Vorlage',
  'team.imported': '{n} Mannschaften hinzugefügt.',
  'team.filedUnder': '{name} wurde unter {age} eingeordnet.',
  'team.saved': '{name} gespeichert.',
  'team.movedTo': '{name} wurde in {age} eingeordnet.',
  'team.removed': '{name} wurde aus der Bibliothek entfernt.',

  /* --- settings --- */
  'settings.title': 'Einstellungen',
  'settings.general': 'Allgemein',
  'settings.appearance': 'Darstellung',
  'settings.fields': 'Plätze',
  'settings.scoring': 'Punktevergabe',
  'settings.security': 'Sicherheit',
  'settings.network': 'Netzwerk',
  'settings.backup': 'Sicherung',
  'settings.developer': 'Entwickler',
  'settings.language': 'Sprache',
  'settings.languageDeviceOnly': 'nur dieses Gerät',
  'settings.languageFollowHost': 'Sprache des Hosts verwenden ({host})',
  'settings.theme': 'Farbschema',
  'settings.themeDark': 'Dunkel',
  'settings.themeLight': 'Hell',
  'settings.primaryColor': 'Markenfarbe',
  'settings.accentColor': 'Akzentfarbe',
  'settings.logo': 'Turnierlogo',
  'settings.sponsorBar': 'Sponsorenleiste auf den Anzeigetafeln zeigen',
  'settings.invert': 'Anzeigefarben umkehren (hoher Kontrast)',
  'settings.requirePin': 'Operator-PIN verlangen',
  'settings.pinSet': 'Eine Operator-PIN ist gesetzt.',
  'settings.pinNotSet': 'Es ist keine Operator-PIN gesetzt.',
  'settings.pinNew': 'Neue Operator-PIN',
  'settings.pinCleared': 'Die Operator-PIN wurde entfernt.',
  'settings.rotateAdmin': 'Host-Token erneuern',
  'settings.rotateField': '{field}-Token erneuern',
  'settings.address': 'Netzwerkadresse',
  'settings.addressHint': 'Ein PC hat oft mehrere Netzwerkkarten.',
  'settings.autoBackup': 'Automatische Sicherung',
  'settings.writeBackup': 'Sicherung auf die Festplatte schreiben',
  'settings.downloadBackup': 'Sicherungsdatei herunterladen',
  'settings.restore': 'Aus einer Sicherung wiederherstellen',
  'settings.restoreConfirm':
    'Das laufende Turnier durch diese Sicherung ersetzen? Es wird zuerst eine Sicherheitskopie geschrieben.',
  'settings.restore_ok': 'Das Turnier wurde wiederhergestellt.',
  'settings.restore_failed': 'Diese Datei konnte nicht gelesen werden.',
  'settings.rejected': 'Diese Einstellung wurde abgelehnt.',
  'settings.hostOnly': 'Die Einstellungen sind nur in der Turnierleitung verfügbar.',
  'settings.hostOnlyHint':
    'Dieses Gerät ist als {role} verbunden. Zum Ändern der Turniereinstellungen die Turnierleitung auf dem Host-PC öffnen.',
  'settings.eventPanel': 'Veranstaltung',
  'settings.eventNameLabel': 'Turniername auf der Anzeigetafel',
  'settings.eventNameSaved': 'Turniername gespeichert.',
  'settings.eventNameHint': 'Erscheint auf der Zuschaueranzeige und im Browsertitel.',
  'settings.loadedNameLabel': 'Name des geladenen Turniers',
  'settings.loadedNameHint': 'Das geladene Turnier wird unten gewechselt; ein neues entsteht über „Neues Turnier“.',
  'settings.loadedNameNone': 'Es ist noch kein Turnier geladen.',
  'settings.renameLabel': 'Turnier umbenennen',
  'settings.renamed': 'Turnier umbenannt.',
  'settings.renameFailed': 'Das Turnier konnte nicht umbenannt werden.',
  'settings.boardPanel': 'Verhalten der Anzeige',
  'settings.sponsorBarHint': 'Lässt unten auf der Zuschaueranzeige einen schmalen Streifen frei.',
  'settings.invertHint': 'Gilt als Vorgabe für neu geöffnete Anzeigen. Jeder Bildschirm kann weiterhin direkt umschalten.',
  'settings.dangerPanel': 'Gefahrenbereich',
  'settings.resetLabel': 'Laufendes Turnier zurücksetzen',
  'settings.resetHint': 'Löscht alle Punkte, Uhren und Ergebnisse. Der Turnierbaum wird aus der Teilnehmerliste neu aufgebaut.',
  'settings.resetAction': 'Turnier zurücksetzen',
  'settings.completeLabel': 'Turnier als abgeschlossen markieren',
  'settings.completeHint': 'Friert den Status für Exporte und druckbare Berichte ein.',
  'settings.completeAction': 'Als abgeschlossen markieren',
  'settings.resetConfirmTitle': 'Turnier zurücksetzen?',
  'settings.resetConfirmBody': 'Alle Punkte, Uhren und Ergebnisse werden gelöscht. Vorher wird eine Sicherung des aktuellen Stands geschrieben.',
  'settings.typeReset': 'Zur Bestätigung RESET eingeben',
  'settings.localNetworkPanel': 'Lokales Netzwerk',
  'settings.wlanHint': 'Geräte im WLAN öffnen',
  'settings.noAddress': 'keine Adresse erkannt',
  'settings.networkUnknown': 'unbekannt',
  'settings.serverPort': 'Server-Port',
  'settings.mdnsName': 'mDNS-Name',
  'settings.interfaces': 'Schnittstellen',
  'settings.preferencesPanel': 'Vorgaben',
  'settings.portLabel': 'Port',
  'settings.portSaved': 'Port gespeichert. Zum Übernehmen die App neu starten.',
  'settings.portHint': 'Die Änderung greift nach einem Neustart des Hosts.',
  'settings.addressSaved': 'Bevorzugte Adresse gespeichert.',
  'settings.networkHint':
    'Windows fragt eventuell einmal nach Netzwerkzugriff — die App in privaten Netzwerken erlauben. Wenn sich ein Telefon nicht verbinden kann, prüfen, ob beide Geräte im selben WLAN sind, ob die Client-Isolierung aus ist, und eine andere Adresse aus der Liste oben versuchen.',
  'ph.addressExample': '192.168.178.50 oder scoreboard.local',
  'settings.logoTooLarge': 'Das Bild ist größer als 300 kB. Bitte ein kleineres Logo verwenden.',
  'settings.logoUnreadable': 'Das Logo konnte nicht gelesen werden.',
  'settings.logoUpdated': 'Logo aktualisiert.',
  'settings.logoRemoved': 'Logo entfernt.',
  'settings.themePanel': 'Farbschema',
  'settings.themeHint':
    'Das Farbschema gilt sofort für alle verbundenen Geräte. Die Zuschaueranzeige lässt sich zusätzlich direkt über die Ecken umschalten.',
  'settings.coloursPanel': 'Farben',
  'settings.presetBlue': 'Blau / Bernstein',
  'settings.presetRed': 'Rot / Weiß',
  'settings.presetGreen': 'Grün / Limette',
  'settings.presetViolet': 'Violett / Cyan',
  'settings.presetMono': 'Mono',
  'settings.logoNone': 'Noch kein Logo. Ein PNG mit Transparenz, 260×90 px, eignet sich am besten.',
  'settings.logoUpload': 'Logo hochladen',
  'settings.logoRemove': 'Logo entfernen',
  'settings.logoHint':
    'Wird in der lokalen Datenbank gespeichert und in Sicherungen eingebettet, damit ein wiederhergestelltes Turnier sein Erscheinungsbild behält. Sponsorname:',
  'settings.clockPanel': 'Uhr',
  'settings.durationLabel': 'Vorgabe für die Matchdauer (gesamt, mm:ss oder Minuten)',
  'settings.durationInvalid': 'Bitte eine Dauer wie 05:00 oder eine Anzahl Minuten eingeben.',
  'settings.durationSaved': 'Matchdauer gespeichert.',
  'settings.durationHint': 'Gilt für neue Matches. Die Gesamtzeit wird mit einer Halbzeitpause in zwei Hälften geteilt.',
  'settings.breakLabel': 'Pause zwischen den Hälften (mm:ss oder Minuten)',
  'settings.breakInvalid': 'Bitte eine Länge wie 02:00 oder eine Anzahl Minuten eingeben.',
  'settings.breakSaved': 'Pausenlänge gespeichert.',
  'settings.breakHint':
    'Der Countdown startet, wenn die erste Hälfte vorbei ist, und stoppt bei null. Die zweite Hälfte startet weiterhin die Turnierleitung.',
  'settings.directionLabel': 'Vorgabe für die Richtung',
  'settings.timerModeLabel': 'Uhr-Modus',
  'settings.scoreButtonsPanel': 'Punkte-Tasten',
  'settings.incrementsLabel': 'Schritte auf der Platz-Bedienung',
  'settings.incrementsInvalid': 'Mindestens ein Schritt ungleich null ist erforderlich.',
  'settings.incrementsSaved': 'Punkte-Tasten aktualisiert.',
  'settings.incrementsHint':
    'Komma-getrennt. Positive Werte addieren Punkte, negative ziehen sie ab (z. B. 1,2,3 für Kampfsport, 1,3 für Basketball-Wertung).',
  'settings.winPanel': 'Siegbedingung',
  'settings.winLabel': 'Wie ein Match endet',
  'settings.winManual': 'Die Bedienung entscheidet',
  'settings.winPoints': 'Erster mit N Punkten',
  'settings.winTimer': 'Wenn die Zeit abläuft',
  'settings.winEither': 'Beides möglich',
  'settings.maxScoreLabel': 'Höchstpunktzahl (leer lassen für keine)',
  'settings.maxScoreSaved': 'Höchstpunktzahl gespeichert.',
  'settings.maxScoreRemoved': 'Höchstpunktzahl entfernt.',
  'settings.maxScoreHint':
    'Die Platz-Bedienung warnt, wenn ein Match diese Punktzahl erreicht, und hebt die führende Seite hervor.',
  'settings.allowDrawsLabel': 'Unentschieden zulassen',
  'settings.allowDrawsHint':
    'Aus: Ein Gleichstand muss durch einen Sieger aufgelöst werden, damit der Turnierbaum nie stockt.',
  'settings.surfacesPanel': 'Spielflächen ({n})',
  'settings.removeLast': 'Letzten entfernen',
  'settings.addField': 'Platz hinzufügen',
  'settings.fieldAdded': '{name} hinzugefügt.',
  'settings.fieldRemoved': 'Platz entfernt.',
  'settings.fieldNameLabel': 'Name von Platz {n}',
  'settings.fieldRenamed': '{name} umbenannt.',
  'settings.fieldRunning': 'Zurzeit läuft dort ein Match.',
  'settings.fieldFree': 'Zurzeit frei.',
  'settings.fieldOccupiedTitle': 'Erst den Platz freigeben, dann entfernen',
  'settings.removeFieldTitle': 'Platz {n} entfernen',
  'settings.fieldsHint':
    'Die Namen erscheinen auf der Turnierleitung, den Platz-Bedienungen, den QR-Codes und allen Anzeigen. Ein Platz mit einem laufenden Match kann nicht entfernt werden — erst den Platz freigeben. Jeder Platz hat seinen eigenen Bedienlink und QR-Code.',
  'settings.automationPanel': 'Automatik',
  'settings.autoAssignHint': 'Hält alle Plätze beschäftigt, ohne dass jemand die Turnierleitung bedienen muss.',
  'settings.autoLoadHint': 'Das Gerät zeigt nach einem Ergebnis automatisch das nächste Match.',
  'settings.rotateFailed': 'Das Token konnte nicht erneuert werden.',
  'settings.rotateDone': 'Neues Token ausgegeben. Bitte die aktualisierten QR-Codes drucken.',
  'settings.requirePinHint':
    'Ein zweiter Faktor zusätzlich zum QR-Token: Ein Gerät mit dem Link braucht die PIN, bevor es punkten darf.',
  'settings.pinPlaceholder': '4–8 Ziffern',
  'settings.pinSetAction': 'PIN setzen',
  'settings.pinRemoveAction': 'PIN entfernen',
  'settings.pinSavedHint': 'Operator-PIN gespeichert. Die Geräte müssen sie einmal eingeben.',
  'settings.tokensPanel': 'Zugangs-Token',
  'settings.tokensHint':
    'Jeder Bedienlink trägt sein eigenes Token. Erneuern, wenn ein Tablet weitergegeben wird oder ein gedruckter Code abhandenkommt — der alte Link funktioniert sofort nicht mehr und alle werden neu abgeglichen. Ein neues Turnier erneuert jeden Platz-Code automatisch; Platz-Codes erscheinen nur im jeweiligen Platz-Reiter der Turnierleitung.',
  'settings.forgetDevice': 'Link dieses Geräts vergessen',
  'settings.newToken': 'Neues Token:',
  'settings.rotateConfirmAction': 'Token erneuern',
  'settings.rotateConfirmBody':
    'Jeder QR-Code und jeder Link mit dem alten Token funktioniert sofort nicht mehr. Das betroffene Gerät muss den neuen Code scannen.',
  'settings.rotateAdminHint':
    'Ein entferntes Gerät der Turnierleitung, das sich mit dem Host-Link angemeldet hat, verliert die Kontrolle; der Host-PC selbst arbeitet weiter, weil er als lokaler Rechner berechtigt ist.',
  'settings.backupWritten': 'Sicherung geschrieben nach {file}',
  'settings.backupFailed': 'Die Sicherung konnte nicht geschrieben werden.',
  'settings.backupHint':
    'Eine Sicherung ist eine einzelne JSON-Datei mit Turnier, Turnierbaum, allen Punkteingaben und den Einstellungen. Sie lässt sich offline auf jedem Rechner mit dieser App wiederherstellen.',
  'settings.downloadFailed': 'Download fehlgeschlagen.',
  'settings.database': 'Datenbank',
  'settings.location': 'Speicherort',
  'diag.healthy': 'in Ordnung',
  'diag.unreachable': 'nicht erreichbar',
  'settings.hostProcess': 'Host-Prozess',
  'settings.hostStats': '{mb} MB Speicher · {cpu}% CPU · {min} min Laufzeit',
  'settings.restoreHint':
    'Wiederherstellen ersetzt das laufende Turnier. Vorher wird eine Sicherung des aktuellen Stands geschrieben, damit ein Fehler rückgängig zu machen ist.',
  'settings.chooseBackup': 'Sicherungsdatei wählen',
  'settings.noFile': 'keine Datei gewählt',
  'settings.autoBackupLabel': 'Automatisch eine Sicherungsdatei schreiben',
  'settings.autoBackupHint': 'Neben der Datenbank bleibt ein rotierender Satz zeitgestempelter Dateien erhalten.',
  'settings.intervalLabel': 'Intervall (Minuten)',
  'settings.intervalSaved': 'Sicherungsintervall gespeichert.',
  'settings.intervalRejected': 'Dieses Intervall wurde abgelehnt.',
  'settings.pruneLabel': 'Aktivitätsprotokoll kürzen',
  'settings.pruneHint': 'Behält die neuesten Einträge; das Turnier selbst bleibt unberührt.',
  'settings.pruneAction': 'Protokoll kürzen',
  'settings.pruned': '{n} alte Protokolleinträge entfernt.',
  'settings.restoreConfirmTitle': 'Diese Sicherung wiederherstellen?',
  'settings.restoreConfirmAction': 'Jetzt wiederherstellen',
  'settings.restoreError': 'Die Datei konnte nicht wiederhergestellt werden.',
  'settings.restoreBody': 'Das laufende Turnier wird durch den Inhalt der Datei ersetzt.',
  'settings.restoreSafety': 'Bevor sich etwas ändert, wird eine Sicherung des aktuellen Stands geschrieben.',
  'settings.exportPanel': 'Export',
  'settings.exportHint':
    'Exporte entstehen lokal aus dem aktuellen Stand. Nichts verlässt den Rechner, solange die Datei nicht selbst weitergegeben wird.',
  'settings.exportFailed': 'Export fehlgeschlagen.',
  'settings.offlineCopies': 'Offline-Kopien ohne den Host:',
  'settings.importPanel': 'Teilnehmer importieren',
  'settings.fileTooLarge': 'Diese Datei ist zu groß (höchstens {n} MB).',
  'settings.importLabel': 'Zeilen im Format „Name,Mannschaft“ einfügen oder bearbeiten',
  'settings.importMode': 'Importmodus',
  'settings.importAppend': 'Zur aktuellen Liste hinzufügen',
  'settings.importReplace': 'Die Liste ersetzen',
  'settings.loadCsv': 'CSV-Datei laden',
  'settings.noNames': 'Keine Teilnehmernamen gefunden.',
  'settings.importRefused': 'Der Import wurde abgelehnt.',
  'settings.importHint':
    'Der Import ersetzt nur Namen — bestehende Ergebnisse bleiben an ihren Turnierbaum-Plätzen. Am saubersten ist der Import vor dem Erzeugen des Turnierbaums.',
  'settings.shortcutsHint':
    'Die Tastenkürzel gelten auf der Platz-Bedienung und lösen nie aus, während ein Textfeld den Fokus hat; eine Namenseingabe wird also nicht von einer verirrten Punkteingabe unterbrochen.',
  'settings.scSpace': 'Match auf diesem Bildschirm starten, pausieren oder fortsetzen',
  'settings.scAddFirst': 'Einen Punkt für den ersten Teilnehmer',
  'settings.scAddSecond': 'Einen Punkt für den zweiten Teilnehmer',
  'settings.scUndo': 'Letzte Punkteingabe rückgängig machen',
  'settings.scRedo': 'Die letzte rückgängig gemachte Aktion wiederholen',
  'settings.scEnd': 'Match beenden (öffnet die Bestätigung)',
  'settings.scEscape': 'Geöffneten Dialog schließen',
  'settings.scHelp': 'Tastenkürzel-Liste ein- oder ausblenden',
  'settings.scZoom': 'Turnierbaum vergrößern und verkleinern',
  'settings.scZoomReset': 'Zoom des Turnierbaums zurücksetzen',
  'settings.scZoomWheel': 'Turnierbaum unter dem Zeiger zoomen',
  'settings.connectionPanel': 'Verbindung',
  'settings.reload': 'Neu laden',
  'settings.roleLabel': 'Rolle',
  'settings.pendingLabel': 'Offene Befehle',
  'settings.lastMessageLabel': 'Letzte Nachricht',
  'settings.stateSizeLabel': 'Größe des Zustands',
  'settings.sequenceLabel': 'Sequenz',
  'settings.resyncRequested': 'Neuabgleich angefordert.',
  'settings.forceResync': 'Neuabgleich erzwingen',
  'settings.dumpState': 'Zustand ausgeben',
  'settings.hostPanel': 'Host',
  'settings.versionLabel': 'Version',
  'settings.protocolLabel': 'Protokoll',
  'settings.dbError': 'Fehler',
  'settings.clientsTotal': '{n} insgesamt ·',
  'settings.clientsNone': 'keine',
  'settings.lastCleanSave': 'Letzte saubere Speicherung',
  'settings.yes': 'ja',
  'settings.pending': 'ausstehend',
  'settings.hostStatusHint': 'Der Host-Status ist auf dem Host-PC verfügbar.',
  'settings.noLogs': 'Keine Protokollzeilen verfügbar.',
  'settings.logHint':
    'Der Ringspeicher hält die letzten 400 Zeilen im Arbeitsspeicher und schreibt nie Stack-Traces in eine Browserseite.',

  /* --- exports --- */
  'export.results': 'Ergebnisse (CSV)',
  'export.matches': 'Matchhistorie (CSV)',
  'export.participants': 'Teilnehmer (CSV)',
  'export.events': 'Ereignisprotokoll (CSV)',
  'export.json': 'Turnier (JSON)',
  'export.printResults': 'Druckbare Ergebnisse',
  'export.printBracket': 'Druckbarer Turnierbaum',
  'export.printHistory': 'Druckbare Historie',

  /* --- diagnostics --- */
  'diag.websocket': 'WebSocket',
  'diag.database': 'Datenbank',
  'diag.clients': 'Verbundene Anzeigen',
  'diag.reconnects': 'Neuverbindungen',
  'diag.logs': 'Host-Protokoll',
  'diag.driver': 'Treiber',
  'diag.lastSave': 'Letzte Speicherung',
  'diag.savedOk': 'Gespeichert',
  'diag.savedPending': 'Wird gespeichert …',
  'diag.savedWaiting': 'Warte auf die erste Speicherung',
  'diag.memory': 'Speicherbedarf',
  'diag.uptime': 'Laufzeit',
  'diag.events': 'Gespeicherte Ereignisse',
  'diag.messageCount': 'Gesendete Nachrichten',
  // Kept short so the host statusbar stays on one line: relativeTime already
  // reads "vor 2 Minuten" here, so the template carries it alone.
  'diag.stateSeq': 'Stand #{n}',
  'diag.updated': '{x}',

  /* --- dialogs and errors --- */
  'dialog.endMatch': 'Match beenden',
  'dialog.correct': 'Ergebnis korrigieren',
  'dialog.override': 'Manuell überschreiben',
  'dialog.unassign': 'Platz freigeben',
  'dialog.swap': 'Die beiden Plätze tauschen',
  'dialog.swapHint': 'Die Matches der beiden Plätze austauschen.',
  'dialog.qr': 'Beitritts-QR-Codes',
  'dialog.shortcuts': 'Tastenkürzel',
  'dialog.pin': 'Operator-PIN',
  'dialog.confirm': 'Sind Sie sicher?',
  'dialog.confirmDecision': 'Entscheidung bestätigen',
  'dialog.confirmResult': 'Ergebnis bestätigen',
  'dialog.matchLabel': 'Match {n}',
  'dialog.mustProduceWinner': ' · muss einen Sieger ergeben',
  'dialog.shootoutPrompt':
    'Die Versuche unten eintragen und das Ergebnis dann bestätigen. Ein Entscheidungsspiel wird nie unentschieden beendet.',
  'dialog.level':
    'Gleichstand. Bitte den Sieger wählen, den die Regeln vorsehen — der Turnierbaum braucht eine Entscheidung.',
  'dialog.noScoreYet': ' · für dieses Match ist noch kein Ergebnis erfasst',
  'dialog.historyOne':
    '1 Punkteingabe erfasst. Danach lässt sich über die Turnierleitung weiterhin rückgängig machen oder zurücksetzen.',
  'dialog.history':
    '{n} Punkteingaben erfasst. Danach lässt sich über die Turnierleitung weiterhin rückgängig machen oder zurücksetzen.',
  'dialog.searchPlaceholder': 'Name des Spielers oder der Runde',
  'dialog.noCandidates': 'Es wartet kein spielbares Match. Matches erscheinen hier, sobald beide Teilnehmer feststehen.',
  'dialog.currentlyOn': ' · zurzeit auf {field}',
  'dialog.scoreInvalid': 'Beide Ergebnisse müssen ganze Zahlen ab null sein.',
  'dialog.reasonLabel': 'Grund (optional)',
  'dialog.reasonPlaceholder': 'Falsche Taste, Einspruch stattgegeben …',
  'dialog.correctFinished':
    'Dieses Match ist bereits beendet. Eine Korrektur öffnet es erneut und löscht den Sieger, solange die folgende Runde noch nicht begonnen hat.',
  'dialog.selfMatch': 'Ein Teilnehmer kann nicht gegen sich selbst spielen.',
  'dialog.overrideLine':
    '{round} · Match {n}. Die automatische Weiterleitung des Siegers ist für dieses Match angehalten.',
  'qr.open': '{label} öffnen',
  'qr.hostOnlyHint': 'Niemals außerhalb des Host-Teams weitergeben',
  'qr.alt': 'QR-Code für {label}',
  'qr.openOnPhone': 'Diese Adresse auf dem Telefon öffnen',
  'dialog.unassignBefore': '{match} kehrt in die Warteschlange zurück als',
  'dialog.unassignAfter': 'Kein Ergebnis geht verloren.',
  'err.generic': 'Der Host konnte diese Aktion nicht ausführen.',
  'err.forbidden': 'Das kann nur die Turnierleitung.',
  'err.readOnly': 'Diese Sitzung ist schreibgeschützt. Für Punkte bitte den QR-Code scannen.',
  'err.fieldBusy': 'Auf diesem Platz läuft noch ein Match.',
  'err.noTournament': 'Es ist kein Turnier geladen.',

  /* --- field card on the dashboard --- */
  'fc.controlSince': 'Bedienlink aktiv seit {time}',
  'fc.openOperator': 'Die Platz-Bedienung mit großen Tasten für diesen Platz öffnen',
  'fc.qrCodes': 'QR-Codes',
  'fc.displayHint': 'Vollbild-Anzeige für {field} — scannen, um sie auf einem Projektor oder TV zu öffnen.',
  'fc.operatorHint':
    'Mit dem {field}-Telefon scannen, um diesen Platz zu bedienen. Ein neues Turnier erzeugt einen neuen Code; der vorige funktioniert dann nicht mehr.',
  'fc.operatorPending': 'Der Bedien-QR-Code für {field} entsteht beim Anlegen eines Turniers.',
  'fc.qrAlt': 'QR-Code für {title}',
  'fc.copied': 'Kopiert',
  'fc.copyLink': 'Link kopieren',
  'fc.nextInQueue': 'Als Nächstes in der Warteschlange:',
  'fc.pickDifferent': 'Ein anderes Match aus der Warteschlange wählen',
  'fc.choose': 'Auswählen…',
  'fc.nothingReady':
    'Von diesem Platz ist nichts bereit. Ein Match, das beide Plätze spielen dürfen, oder die nächste Runde erscheint hier, sobald sie besetzt ist.',
  'fc.addPoints': '{n} Punkte zu {name} addieren',
  'fc.subtractPoints': '{n} Punkte von {name} abziehen',
  'fc.finishFromScore': 'Beenden und den Sieger aus dem Ergebnis bestimmen lassen',
  'fc.endHalfHint':
    'Stoppt die Uhr und schickt die Teams in die Pause. Das Match ist nicht vorbei — die zweite Hälfte folgt noch.',
  'fc.showLog': 'Punkteprotokoll ({n}) anzeigen',
  'fc.hideLog': 'Punkteprotokoll ({n}) ausblenden',
  'fc.noActions': 'Noch keine Punkteingaben.',

  /* --- host dashboard --- */
  'host.loadingState': 'Turnierstand wird geladen.',
  'host.waitingConnection': 'Warte auf die Verbindung.',
  'host.tournamentTree': 'Turnierbaum',
  'host.fullscreenTree': 'Diesen Baum im Vollbild zeigen',
  'host.qualifyHint': 'Die qualifizierten Mannschaften in die Finalrunde übernehmen',
  'host.regenerateHint': 'Den Turnierbaum aus den aktuellen Teilnehmern neu erzeugen',
  'host.operatorAttached': 'Aktuell verbundener Bedienlink',
  'host.currentMatch': 'Das aktuelle Match',
  'host.sharedHint':
    'Paarungen, die beide Plätze betreffen (oder deren Spieler keinen Heimatplatz haben). Beide Plätze dürfen sie spielen.',
  'host.pickTwoFields': 'Bitte zwei verschiedene Plätze wählen.',
  'host.noFinishedMatch': 'Noch kein Match beendet.',
  'host.noEvents': 'Bisher ist nichts passiert.',
  'host.noTournamentBanner':
    'Kein Turnier geladen. Lege eines an oder starte das Demo, um Felder, Turnierbaum und QR-Zugänge sofort in Aktion zu sehen.',
  'host.decisionHint': '— auf einem freien Feld spielen und das Ergebnis bestätigen.',
  'host.controlField': '{field} steuern',
  'host.assignMatchTo': '{match} auf {field} setzen',
  'host.controlledBy': 'Belegt von {who}',
  'host.qrHint':
    'Zum Ausdrucken und an den Tisch kleben. Zuschauer-Codes sind rein lesend; der Operator-Code eines Felds liegt auf dessen Reiter und wird mit jedem Turnier neu erzeugt.',
  'host.emptyQueue': 'Auf {field} entfällt kein Spiel.',
  'host.rosterlessHint':
    'Kein Spieler ist auf einem Feld gemeldet, damit läuft jedes Feld nur über einen eigenen Abschnitt des Spielplans. Auf {field} stehen die Spiele, die dieser Abschnitt speist.',
  'host.moreInQueue': '+{n} weitere in dieser Queue.',
  'host.onField': ' · auf {field}',
  'host.swapRunningHint':
    'Laufende Matches lassen sich nicht tauschen — zuerst pausieren oder beenden.',

  /* --- spectator display --- */
  'disp.noMatch': 'kein Match',
  'disp.noScore': 'kein Ergebnis erfasst',
  'disp.waiting': 'Warte auf das nächste Match',
  'disp.allFields': 'Alle Plätze',
  'disp.enterFullscreen': 'Vollbild starten',
  'disp.exitFullscreen': 'Vollbild beenden',
  'disp.exit': 'Beenden',

  /* --- die Bildschirme, auf die ein Projektor umgeschaltet werden kann --- */
  'display.title': 'Anzeige-Bildschirm',
  'display.short': 'Anzeige',
  'display.messagePlaceholder': 'Text für den Bildschirm',
  'display.messageLabel': 'Text auf dem Bildschirm',
  'display.setMessage': 'Text anzeigen',
  'display.pause': 'Pause',
  'display.spielplan': 'Spielplan & Ergebnisse',
  'display.chooseScreen': 'Wählen, was der Bildschirm zeigt',
  'display.chooseField': 'Feld wählen',
  'display.allFields': 'Alle Felder',
  /* Die beiden Bereiche der Konsole: das Feld und das Bild darauf. */
  'display.fieldLabel': 'Feld',
  'display.screenLabel': 'Bildschirm',
  /* Was gerade auf der Leinwand steht, in Worten. */
  'display.nowShowing': '{field} zeigt jetzt',
  'display.allShowing': 'Alle Felder zeigen jetzt',
  'display.mixedShowing': 'Die Felder zeigen unterschiedliche Bilder',
  'display.screen.scores': 'Spielstand',
  'display.screen.pause': 'Pause',
  'display.screen.logo': 'Logo',
  'display.screen.clock': 'Uhr',
  'display.screen.standings': 'Tabellen',
  'display.screen.results': 'Spielplan',
  'display.screen.rotation': 'Tabellen & Spielplan',
  'display.clockStyleLabel': 'Uhrenstil',
  'display.clockStyle.classic': 'Hallenuhr mit Spielen',
  'display.clockStyle.digital': 'Digitaluhr',
  'display.clockStyle.analog': 'Wanduhr',

  /* --- field operator screen --- */
  'op.controlledByOther': 'Dieser Platz wird von einem anderen Gerät bedient.',
  'op.lockedByOther': 'Ein anderes Gerät bedient diesen Platz.',
  'op.noField':
    'Dieses Turnier hat keinen Platz {n}. Die Turnierleitung nach dem aktuellen Platz-Link fragen oder unter Einstellungen → Plätze weitere Plätze anlegen.',
  'op.noMatchAssigned': 'kein Match zugewiesen',
  'op.lockTitle': '{field} wird gerade bedient',
  'op.lockHint':
    'Pro Platz darf nur ein Gerät punkten, damit sich zwei Bedienungen nicht um dieselben Zahlen streiten. Nur übernehmen, wenn das andere Gerät diesen Bildschirm nicht mehr benutzt.',
  'op.takeOver': '{field} übernehmen',
  'op.readOnlyTitle': 'Schreibgeschützte Sitzung',
  'op.pinRequired': 'Der Host verlangt für diesen Bedienlink eine Operator-PIN.',
  'op.scSpace': 'Leertaste — starten / pausieren / fortsetzen / zweite Hälfte starten',
  'op.scPoint': '{key} — {name} +1',
  'op.scMisc': 'U — rückgängig · R — wiederholen · E — Match beenden · ? — diese Liste',
  'op.waitingAssignment': 'Warte darauf, dass die Turnierleitung ein Match zuweist.',
  'op.nextReadyLabel': 'Als Nächstes bereit:',
  'op.nothingReady': 'Es ist noch nichts bereit — die vorige Runde muss erst fertig sein.',
  'op.subtractOne': 'Einen Punkt von {name} abziehen',
  'op.shortenClock': 'Hälfte um eine Minute verkürzen',
  'op.extendClock': 'Hälfte um eine Minute verlängern',
  'op.editClock': 'Restzeit auf dem Platz setzen',
  'op.editClockHint': 'Restzeit dieser Hälfte — 6 für sechs Minuten oder 6:30 für sechs einhalb. Enter speichert, Escape bricht ab.',
  'op.startSecondHalf': 'Zweite Hälfte starten',
  'op.switchClock': 'Zwischen Herunter- und Hochzählen wechseln',
  'op.autoLoadOn': 'Automatisches Laden ist an — das nächste Match erscheint hier von selbst.',
  'op.bracketUpdated': 'Der Turnierbaum wurde auf allen Anzeigen aktualisiert.',
  'op.nextAvailable': 'Nächstes verfügbares Match',
  'op.recentActions': 'Letzte Punkteingaben',
  'op.nothingElseReady': 'Sonst ist gerade nichts bereit.',
  'op.startNext': 'Nächstes Match starten',
  'op.unlockTitle': 'Diesen Platz freischalten',
  'op.unlock': 'Freischalten',
  'op.pinHint': 'Die PIN wird von der Turnierleitung unter Einstellungen → Sicherheit gesetzt.',

  /* --- accessibility --- */
  'a11y.points': '{name}: {points} Punkte',
  'a11y.rank': 'Platz {rank}, {name}{points}, {role} aus {group}{note}',
  'a11y.dismiss': 'Meldung ausblenden',
  'a11y.fullscreen': 'Vollbild',
  'a11y.score': 'Ergebnis',
  'a11y.progress': '{done} von {total} {label}',
  'a11y.setupProgress': 'Fortschritt beim Anlegen des Turniers',

  /* --- placeholders --- */
  'ph.search': 'Suchen',

  /* --- score actions, named inside a sentence ("Rückgängig: Punkt …") --- */
  'eventAction.score': 'Punkt',
  'eventAction.undo': 'Rückgängig',
  'eventAction.redo': 'Wiederholen',
  'eventAction.correct': 'Korrektur',
  'eventAction.reset': 'Zurücksetzen',
  'eventAction.auto': 'automatisch',

  /*
   * The engine's own sentences: activity log lines and toasts.
   *
   * Their English lives in `src/shared/eventMessages.ts` (the server writes them
   * and cannot read this file), so the placeholders here must match that table
   * name for name -- `tests/i18n.test.ts` checks exactly that, because a
   * mismatched name prints a literal `{round}` into the audit log.
   *
   * Round names, group names and decision reasons arrive inside the values
   * rather than in the templates, and `lib/eventText.ts` translates those before
   * substituting them: "Runde 3", "Gruppe A". Field names are the organiser's
   * own words and stay exactly as typed.
   */
  'event.participantAdded': 'Teilnehmer ergänzt: {name}',
  'event.participantUpdated': 'Teilnehmer geändert: {name}',
  'event.participantRemoved': 'Teilnehmer entfernt: {name}',
  'event.participantOrder': 'Reihenfolge der Teilnehmer aktualisiert.',
  'event.tournamentCreated': 'Turnier angelegt: {name} ({n} Teilnehmer)',
  'event.tournamentDetails': 'Turnierdaten aktualisiert.',
  'event.bracketGenerated': 'Turnierbaum erstellt: {slots} Plätze, {rounds} Runden, {matches} Spiele.',
  'event.resultsReset': 'Alle Ergebnisse und Punkte wurden zurückgesetzt.',
  'event.resultsResetFinalPhase':
    'Ergebnisse zurückgesetzt. Die Finalrunde muss neu erstellt werden, sobald beide Gruppen vollständig sind.',
  'event.bracketOverride': 'Manueller Eingriff in {round}.',
  'event.bracketSlotEdited': 'Platz {slot} in {round} bearbeitet.',
  'event.scheduleCreated': 'Eigener Spielplan erstellt: {n} Spiele.',
  'event.matchAdded': 'Spiel hinzugefügt: {a} gegen {b} ({round}).',
  'event.matchRemoved': 'Spiel entfernt: {a} gegen {b} ({round}).',
  'event.matchRoundRenamed': '{round} umbenannt in {name}.',

  'event.matchAssigned': '{round} auf {field} gelegt.',
  'event.matchUnassigned': '{round} von {field} entfernt.',
  'event.fieldsSwapped': '{one} und {two} haben die Spiele getauscht.',
  'event.fieldClaimed': '{field} wird jetzt von {claim} bedient.',
  'event.fieldReleased': 'Bedienung von {field} freigegeben.',

  'event.matchStarted': '{round} auf {field} gestartet.',
  'event.matchPaused': '{round} pausiert.',
  'event.matchResumed': '{round} fortgesetzt.',
  'event.matchSecondHalf': 'Zweite Halbzeit in {round} läuft.',
  'event.matchCancelled': '{round} abgesagt.',
  'event.matchReactivated': '{round} wieder aktiviert.',
  'event.matchReady': '{round} als bereit markiert.',
  'event.matchNotReady': '{round} als nicht bereit markiert.',
  'event.matchHalftime': '{round}: Halbzeit.',
  'event.matchTimeUp': '{round}: Zeit abgelaufen.',
  'event.matchFinished': '{round} beendet - {winner} gewinnt {a}:{b}.',
  'event.matchDecided': '{round} entschieden - {winner} gewinnt {a}:{b}.',
  'event.matchDecidedShootout': '{round} nach 4-Meter-Schießen entschieden - {winner} gewinnt {a}:{b}.',
  'event.matchDraw': '{round} endete unentschieden - niemand kommt weiter.',
  'event.timerUpdated': 'Uhr in {round} aktualisiert.',
  'event.queueReordered': 'Spielreihenfolge geändert.',

  'event.scoreUndone': 'Rückgängig: {action} durch {actor} (zurück auf {a}:{b})',
  'event.scoreRedone': 'Wiederholen: {action} (weiter auf {a}:{b})',
  'event.scoreCorrected': 'Ergebnis korrigiert auf {a}:{b}.',
  'event.scoreCorrectedNote': 'Ergebnis korrigiert auf {a}:{b} ({note}).',
  'event.matchResetToZero': '{round} auf 0:0 zurückgesetzt.',

  'event.restoredFromDisk': 'Turnier von der Festplatte wiederhergestellt (gespeichert {time}).',
  'event.restoredFromBackup': 'Turnier aus einer Sicherungsdatei wiederhergestellt.',
  'event.stateCleared': 'Daten gelöscht.',

  'event.worldCupCreated': 'Radball-Weltcup angelegt: 2 Gruppen zu {size}, {n} Vorrundenspiele ({ruleset}, {age}).',
  'event.radballCreated': 'Radball-Wettbewerb angelegt: {groups} Gruppe(n), {fixtures} Spiele ({ruleset}, {age}).',
  'event.decisionMatchCreated': 'Entscheidungsspiel: {a} gegen {b} ({reason}).',
  'event.decisionMatchSuperseded': 'Ersetztes Entscheidungsspiel abgesagt ({round}).',
  'event.shootoutStarted': '4-Meter-Schießen begonnen ({round}).',
  'event.shootoutDecided': 'Schießen entschieden: {winner} gewinnt das Entscheidungsspiel.',
  'event.shootoutCleared': 'Schießen verworfen ({round}).',
  'event.qualifiedForFinal': 'Für die Finalrunde qualifiziert: {teams}.',
  'event.finalRoundCreated': 'Finalrunde angelegt.',
  'event.groupStandingsRecalculated': 'Gruppentabelle aus den letzten Ergebnissen neu berechnet.',
  'event.standingsRecalculated': 'Tabelle aus den letzten Ergebnissen neu berechnet.',
  'event.qualified': 'Qualifiziert: {teams}.',
  'event.eliminated': 'Ausgeschieden: {teams}.',
  'event.tieDetected': 'Teams liegen gleichauf, wo es zählt. Entscheidungsspiele werden angesetzt.',
  'event.champion': 'Turniersieger: {name}.',
  'event.tournamentComplete': 'Turnier beendet. Turniersieger: {name}.',

  'event.finalPhaseGenerated': 'Finalrunde erstellt: {n} Spiele aus den Endplatzierungen der Gruppen.',
  'event.finalPhaseOrder': 'Reihenfolge der Finalrunde geändert: {rounds}.',
  'event.groupComplete': '{group} abgeschlossen: {ranking}.',
  'event.finalRankingAssigned': 'Endplatzierung 1-10 vergeben.',
  'event.finalRankingUpdated': 'Endplatzierung aktualisiert.',
  'event.finalPhaseReady':
    'Vorrunde abgeschlossen. Beide Gruppentabellen sind eingefroren — die Finalrunde kann erstellt werden.',

  'event.grandFinalReset': 'Das große Finale muss wiederholt werden -- beide Finalisten haben jetzt eine Niederlage.',
  'event.advancesNoOpponent': '{team} kommt kampflos weiter in {round}.',

  'event.setupSaved': 'Vorlage gespeichert: {name}',
  'event.setupUpdated': 'Vorlage aktualisiert: {name}',
  'event.setupRenamed': 'Vorlage umbenannt: {name}',
  'event.setupRemoved': 'Vorlage entfernt: {name}',
  'event.setupsImportedOne': '1 gespeicherte Vorlage aus einer Datei importiert.',
  'event.setupsImported': '{n} gespeicherte Vorlagen aus einer Datei importiert.',
  'event.setupsImportedOneSkipped':
    '1 gespeicherte Vorlage aus einer Datei importiert, {skipped} übersprungen.',
  'event.setupsImportedSkipped':
    '{n} gespeicherte Vorlagen aus einer Datei importiert, {skipped} übersprungen.',

  'event.teamAdded': 'Mannschaft in die Bibliothek aufgenommen: {name}',
  'event.teamUpdated': 'Mannschaft in der Bibliothek geändert: {name}',
  'event.teamRemoved': 'Mannschaft aus der Bibliothek entfernt: {name}',
  'event.teamOrder': 'Reihenfolge der Bibliothek aktualisiert.',
  'event.teamsImportedOne': '1 Mannschaft in die Bibliothek importiert.',
  'event.teamsImported': '{n} Mannschaften in die Bibliothek importiert.',
  'event.teamsImportedOneSkipped': '1 Mannschaft in die Bibliothek importiert, {skipped} übersprungen.',
  'event.teamsImportedSkipped': '{n} Mannschaften in die Bibliothek importiert, {skipped} übersprungen.',

  'notify.matchWon': '{winner} gewinnt {round} ({a}:{b}).',
  'notify.matchDecided': '{winner} gewinnt {label} ({a}:{b}).',
  'notify.matchDecidedShootout': '{winner} gewinnt {label} im Schießen ({a}:{b}).',
  'notify.matchDraw': '{round} endete unentschieden. Aus diesem Match kommt niemand weiter.',
  'notify.shootoutWon': '{winner} gewinnt das Schießen. Bitte das Entscheidungsergebnis bestätigen.',
  'notify.targetReached':
    'Zielpunktzahl {max} erreicht in {round}. Bitte den Sieger an der Platz-Bedienung bestätigen.',
  'notify.champion': '{name} gewinnt das Turnier!',
  'notify.tournamentComplete': 'Turnier beendet -- {name} gewinnt!',
};

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = { en, de };

/* ------------------------------------------------------------------ */
/* Runtime                                                             */
/* ------------------------------------------------------------------ */

/** Values substituted into a `{placeholder}`. */
export type MessageParams = Record<string, string | number>;

/** Coerce anything the app might hold (a settings field, a stored override) into a supported locale. */
export function normaliseLocale(value: JsonValue | undefined): Locale {
  return value === 'de' ? 'de' : DEFAULT_LOCALE;
}

/**
 * Look up `key` in `locale`, substituting any `{placeholder}` values.
 *
 * Two deliberate fallbacks, both aimed at a hall rather than at a test:
 *
 *  - A key missing from German falls back to the English string rather than
 *    rendering the raw key. A half-translated screen is understandable; a wall
 *    of `settings.backupHint` is not.
 *  - A placeholder the caller forgot to pass is left in place, so the missing
 *    value is visible in the string itself instead of silently vanishing.
 */
export function translate(
  locale: Locale,
  key: MessageKey,
  params?: MessageParams,
): string {
  const template = MESSAGES[locale][key] ?? en[key];

  if (!params) return template;

  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];

    return value === undefined || value === null ? match : String(value);
  });
}

/**
 * The locale in use outside a React render.
 *
 * `useI18n` writes it whenever the active language changes. Module-level code
 * has no hook to read: `live`'s toast text, and the round titles and standings
 * headings the bracket builders *generate* rather than render. Threading a
 * locale through every builder would put a display concern in the middle of the
 * bracket maths, and the builders are also called from `src/shared` and the
 * server-side engine where a locale does not exist at all.
 *
 * Defaults to English, which is what a test run and a plain Node import see, so
 * pure functions keep returning the strings their tests assert.
 */
let active: Locale = DEFAULT_LOCALE;

export function setActiveLocale(locale: Locale): void {
  active = normaliseLocale(locale);
}

export function activeLocale(): Locale {
  return active;
}

/**
 * `translate` against the active locale, for code that cannot call a hook.
 *
 * Keys, not sentences: a `tr('round.final')` in a builder is still one grep away
 * from its German, exactly like a `t()` in a component.
 */
export function tr(key: MessageKey, params?: MessageParams): string {
  return translate(active, key, params);
}

/**
 * Is `key` in the catalogue?
 *
 * For callers holding a key from *outside* the app -- a stored activity line,
 * a notice from the server -- where the type system cannot promise anything.
 * `translate` would return `undefined` for an unknown key, so the caller needs
 * to ask first and fall back to the wording the server sent with it.
 */
export function hasMessage(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}

/**
 * The first available `Intl` tag for a locale.
 *
 * Prefers the exact tag (`de-DE`) and falls back to the base language (`de`), so
 * a runtime without full ICU data still formats dates and numbers correctly
 * instead of throwing. A venue laptop with a trimmed Node build is exactly the
 * case that matters here.
 */
export function intlTag(locale: Locale, kind: 'date' | 'time' | 'number'): string {
  const exact = INTL_TAG[locale];
  const base = locale;

  for (const tag of [exact, base]) {
    try {
      if (kind === 'date') new Intl.DateTimeFormat(tag).format(new Date(0));
      else if (kind === 'time') new Intl.DateTimeFormat(tag, { timeStyle: 'short' }).format(new Date(0));
      else new Intl.NumberFormat(tag).format(1);

      return tag;
    } catch {
      /* try the next tag */
    }
  }

  return locale;
}

/** A short date and time, in the venue's own format. */
export function formatDateTime(locale: Locale, timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(intlTag(locale, 'date'), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString();
  }
}

/** A time of day, in the venue's own format. */
export function formatTime(locale: Locale, timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(intlTag(locale, 'time'), { timeStyle: 'short' }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString();
  }
}

/**
 * Every key present in English but missing from German.
 *
 * Exported so a test can assert the catalogue stays complete: a language that
 * quietly falls back is a language nobody notices is unfinished.
 */
export function missingKeys(locale: Locale): MessageKey[] {
  const target = MESSAGES[locale];

  // SAFETY: `en` is declared `Record<MessageKey, string>`, so its own keys are
  // exactly the catalogue's MessageKeys by construction.
  return (Object.keys(en) as MessageKey[]).filter((key) => !target[key]);
}

/** Keys whose two languages differ, for review tooling and tests. */
export function translatedKeyCount(locale: Locale): number {
  // SAFETY: `en` is declared `Record<MessageKey, string>`, so its own keys are
  // exactly the catalogue's MessageKeys by construction.
  return (Object.keys(en) as MessageKey[]).filter((key) => MESSAGES[locale][key] !== en[key]).length;
}
