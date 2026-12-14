import { authMessage, checkOwner, collectRaceLineups, connectFirebase, publishCatalog, readCatalog } from './firebase.js';
import { validateCatalog } from './catalog.js';
import { mergeBundledPto, mergePtoRankings } from './pto-data.js';
import { ptoTierKeys } from './race-tiers.js';
import { withoutDemo } from './clean-catalog.js';
import { singaporeFinishers, singaporeReplay, singaporeReplayId, singaporeResultsUrl } from './singapore-replay.js';
import { createGame } from './game.js';
import { raceIsListed } from './quick-play.js';

const byId = id => document.getElementById(id);
const login = byId('owner-login');
const editor = byId('owner-editor');
const draft = byId('catalog-json');
const raceSelect = byId('race-select');
const showArchived = byId('show-archived-races');
const raceForm = byId('race-form');
const rulesForm = byId('rules-form');
const raceFields = ['name', 'location', 'country', 'dateLabel', 'start', 'series', 'tier', 'officialStartListUrl'];
const ruleFields = ['startingCarbs', 'rosterPerDivision', 'lineupPerDivision', 'raceWindowDays', 'topPrice', 'minimumPrice'];
let published;
let revision;

function message(text, error = false, inRaceForm = false) {
  for (const id of inRaceForm ? ['owner-status', 'race-status'] : ['owner-status']) {
    const status = byId(id);
    status.textContent = text;
    status.classList.toggle('portal-error', error);
  }
}

function parseDraft() {
  try { return JSON.parse(draft.value); }
  catch { throw Error('The draft contains invalid JSON. Correct it before continuing.'); }
}

const normalizeAthlete = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

function readAthletes(value, athletes, division) {
  const allowed = athletes.filter(athlete => athlete.division === division);
  const used = new Set();
  return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const key = normalizeAthlete(line);
    const exact = allowed.find(athlete => athlete.id.toLowerCase() === line.toLowerCase());
    const matches = allowed.filter(athlete => normalizeAthlete(athlete.name) === key);
    const athlete = exact ?? (matches.length === 1 ? matches[0] : null);
    if (!athlete) throw Error(matches.length > 1 ? 'Use the athlete ID to disambiguate ' + line + '.' :
      'No ' + (division === 'm' ? 'men’s' : 'women’s') + ' catalog athlete matches "' + line + '".');
    if (used.has(athlete.id)) throw Error('Remove the duplicate entry for ' + athlete.name + '.');
    used.add(athlete.id);
    return athlete.id;
  });
}

function fillRace(data) {
  const race = data.races.find(item => item.id === raceSelect.value);
  raceForm.reset();
  byId('race-status').textContent = '';
  byId('copy-race').hidden = !race;
  byId('archive-race').hidden = !race || Boolean(race.archived);
  byId('restore-race').hidden = !race?.archived;
  raceForm.elements.raceId.value = race?.id ?? '';
  raceForm.elements.raceId.readOnly = Boolean(race);
  const tierChoices = [...ptoTierKeys];
  if (race?.tier && !ptoTierKeys.includes(race.tier)) tierChoices.push(race.tier);
  raceForm.elements.tier.replaceChildren(new Option('Tier not confirmed', ''), ...tierChoices.map(key => new Option(data.rules.raceTiers[key].name, key)));
  for (const key of raceFields) raceForm.elements[key].value = race?.[key] ?? '';
  raceForm.elements.startConfirmed.checked = Boolean(race?.startConfirmed);
  raceForm.elements.ptoConfirmed.checked = race?.ptoStatus === 'confirmed';
  raceForm.elements.ptoConfirmed.disabled = race?.calendarSource === 'practice';
  raceForm.elements.resultsConfirmed.checked = Boolean(race?.resultsConfirmed);
  raceForm.elements.resultsConfirmed.disabled = race?.calendarSource === 'practice';
  raceForm.elements.visibleOnCalendar.checked = race ? raceIsListed({ ...race, archived: false }) : true;
  raceForm.elements.visibleOnCalendar.disabled = race?.calendarSource === 'practice';
  raceForm.elements.men.checked = race?.divisions.includes('m') ?? true;
  raceForm.elements.women.checked = race?.divisions.includes('w') ?? true;
  const athletes = new Map(data.athletes.map(athlete => [athlete.id, athlete]));
  const names = ids => ids.map(id => {
    const athlete = athletes.get(id);
    if (!athlete) return id;
    const key = normalizeAthlete(athlete.name);
    const matches = data.athletes.filter(candidate => candidate.division === athlete.division &&
      normalizeAthlete(candidate.name) === key);
    return matches.length === 1 ? athlete.name : id;
  }).join('\n');
  for (const [prefix, division] of [['men', 'm'], ['women', 'w']]) {
    raceForm.elements[prefix + 'Starters'].value = names((race?.entrants ?? []).filter(id => athletes.get(id)?.division === division));
    raceForm.elements[prefix + 'Finishers'].value = names(race?.results?.[division] ?? []);
  }
  byId('singapore-results').hidden = race?.id !== singaporeReplayId;
  byId('singapore-results-source').hidden = race?.id !== singaporeReplayId;
  byId('singapore-results-source').href = singaporeResultsUrl;
  byId('replay-recovery').hidden = race?.id !== singaporeReplayId || !race.resultsConfirmed;
}

function fillRaceOptions(data, selected) {
  const races = data.races.filter(race => showArchived.checked || !race.archived);
  raceSelect.replaceChildren(...races.map(race => new Option(race.name + (race.archived ? ' (archived)' : ''), race.id)), new Option('＋ New race', ''));
  raceSelect.value = selected === '' || races.some(race => race.id === selected) ? selected : races[0]?.id ?? '';
  fillRace(data);
}

function writeDraft(data, selected) {
  draft.value = JSON.stringify(data, null, 2);
  fillRaceOptions(data, selected);
  for (const key of ruleFields) rulesForm.elements[key].value = data.rules[key];
  byId('pto-snapshot').textContent = data.ptoSync ? data.ptoSync.ranked.toLocaleString() + ' ranked athletes · ' + data.rankingDate : 'No live PTO snapshot imported yet.';
  byId('pto-source-links').replaceChildren(...[
    ['Men’s rankings', data.sources.men], ['Women’s rankings', data.sources.women],
    ['Pro race calendar', data.sources.races], ['World Tour events', data.sources.tour],
    ['PTO scoring', data.sources.positionScoring], ['PTO results archive', data.sources.results]
  ].filter(([, url]) => url).map(([label, url]) => {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.href = url;
    link.textContent = label + ' · ' + url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    row.append(link);
    return row;
  }));
}

function fillProAthletes(data) {
  const options = data.athletes.filter(athlete => athlete.ptoId).map(athlete =>
    new Option(athlete.name + ' · ' + athlete.country + ' · PTO #' + athlete.ptoId, athlete.id));
  byId('pro-athlete-options').replaceChildren(...options);
}

async function initialize() {
  const firebase = await connectFirebase('owner-console');
  if (!firebase) {
    message('Configure Firebase and assign the owner UID before using this console.');
    return;
  }
  const { auth, authApi, db, dbApi } = firebase;
  let generation = 0;
  let authorizedUid;

  async function loadPublished() {
    const [saved, response] = await Promise.all([readCatalog(firebase, true), fetch('/data/game.json')]);
    if (!response.ok) throw Error('The starter catalog could not be loaded.');
    const bundled = await response.json();
    return saved ? { data: withoutDemo(mergeBundledPto(saved.data, bundled)), revision: saved.revision } : { data: bundled, revision: 0 };
  }

  async function renderSession(user) {
    const request = ++generation;
    authorizedUid = undefined;
    editor.hidden = true;
    draft.value = '';
    byId('owner-profiles').replaceChildren();
    byId('owner-sign-out').hidden = !user;
    byId('owner-uid').hidden = true;
    byId('owner-uid-value').textContent = '';
    login.hidden = Boolean(user);
    if (!user) {
      message('Use your verified owner email and password. This sign-in is separate from the game.');
      return;
    }
    message('Checking administrator access…');
    try {
      await authApi.reload(user);
      if (user.emailVerified) await user.getIdToken(true);
      const owner = await checkOwner(firebase, user);
      if (request !== generation) return;
      if (!owner) {
        if (user.emailVerified) {
          byId('owner-uid-value').textContent = user.uid;
          byId('owner-uid').hidden = false;
        }
        message(user.emailVerified ? 'This account has no owner access. In Firestore → Data, set the string field uid on the private/owner document to your Firebase UID, then reload.' :
          'Confirm the account email before using the owner console.', true);
        return;
      }
      const saved = await loadPublished();
      if (request !== generation) return;
      published = validateCatalog(saved.data);
      fillProAthletes(published);
      revision = saved.revision;
      writeDraft(published);
      authorizedUid = user.uid;
      editor.hidden = false;
      message(revision ? 'Editing published revision ' + revision + '.' : 'Editing the starter catalog. Publish to apply changes.');
    } catch (error) {
      if (request === generation) message(error.code ? authMessage(error) : error.message, true);
    }
  }

  function run(action, inRaceForm = false) {
    return async event => {
      event.preventDefault();
      const button = event.submitter ?? event.currentTarget;
      if (button instanceof HTMLButtonElement) button.disabled = true;
      try { await action(event); }
      catch (error) { message(error.code ? authMessage(error) : error.message, true, inRaceForm); }
      finally { if (button instanceof HTMLButtonElement) button.disabled = false; }
    };
  }

  function assertSession() {
    if (!authorizedUid || auth.currentUser?.uid !== authorizedUid) throw Error('Sign in as the owner first.');
  }

  for (const control of editor.querySelectorAll('[data-owner-panel]')) {
    control.onclick = () => {
      for (const tab of editor.querySelectorAll('[data-owner-panel]')) {
        tab.setAttribute('aria-pressed', String(tab === control));
      }
      for (const panel of editor.querySelectorAll('[data-owner-view]')) {
        panel.hidden = panel.dataset.ownerView !== control.dataset.ownerPanel;
      }
    };
  }

  authApi.onAuthStateChanged(auth, user => { void renderSession(user); });
  byId('pro-link-form').onsubmit = run(async event => {
    assertSession();
    const form = event.currentTarget;
    const value = form.elements.athleteId.value.trim();
    const matches = published.athletes.filter(athlete => athlete.ptoId &&
      (athlete.id === value.toLowerCase() || String(athlete.ptoId) === value || normalizeAthlete(athlete.name) === normalizeAthlete(value)));
    if (matches.length !== 1) throw Error(matches.length ? 'More than one athlete matches. Select the catalog ID shown in the suggestions.' :
      'No PTO athlete matches. Try their full name or choose their catalog ID from the suggestions.');
    const lookup = await dbApi.getDoc(dbApi.doc(db, 'playerCodes', form.elements.code.value.trim()));
    if (!lookup.exists()) throw Error('No registered player has that ID.');
    await dbApi.setDoc(dbApi.doc(db, 'proLinks', lookup.data().uid), { athleteId: matches[0].id });
    form.reset();
    message('Verified pro linked to ' + matches[0].name + '.');
  });
  login.onsubmit = run(async () => {
    try {
      await authApi.signInWithEmailAndPassword(auth, login.elements.email.value.trim(), login.elements.password.value);
    } finally { login.elements.password.value = ''; }
  });
  byId('owner-sign-out').onclick = run(() => authApi.signOut(auth));

  raceSelect.onchange = run(() => fillRace(parseDraft()));
  showArchived.onchange = run(() => fillRaceOptions(parseDraft(), raceSelect.value));
  function setRaceArchived(archived) {
    assertSession();
    const data = parseDraft();
    const race = data.races.find(item => item.id === raceSelect.value);
    if (!race) return;
    if (archived) race.archived = true;
    else delete race.archived;
    validateCatalog(data, published);
    writeDraft(data, race.id);
    message(race.name + (archived ? ' archived in the draft.' : ' restored in the draft.') +
      ' Click Publish catalog to apply this change.', false, true);
  }
  byId('archive-race').onclick = run(() => setRaceArchived(true), true);
  byId('restore-race').onclick = run(() => setRaceArchived(false), true);
  byId('singapore-replay-form').onsubmit = run(event => {
    assertSession();
    const data = parseDraft();
    if (data.races.some(race => race.id === singaporeReplayId)) {
      if (data.races.find(race => race.id === singaporeReplayId).archived) showArchived.checked = true;
      fillRaceOptions(data, singaporeReplayId);
      message('The Singapore replay already exists. Its current settings are shown below.');
      return;
    }
    const start = event.currentTarget.elements.start.value.trim();
    if (!Number.isFinite(Date.parse(start)) || Date.parse(start) <= Date.now()) {
      throw Error('Enter a future lock time with its UTC offset.');
    }
    data.races.push(singaporeReplay(start));
    validateCatalog(data, published);
    writeDraft(data, singaporeReplayId);
    message('Singapore replay added to the draft. Click Publish catalog to open it for players.');
  });
  byId('singapore-results').onclick = run(() => {
    assertSession();
    const data = parseDraft();
    const race = data.races.find(item => item.id === singaporeReplayId);
    if (!race || raceSelect.value !== singaporeReplayId || Date.now() < Date.parse(race.start)) {
      throw Error('Load the finish order after the replay locks.');
    }
    raceForm.elements.menFinishers.value = singaporeFinishers.join('\n');
    raceForm.elements.resultsConfirmed.checked = true;
    message('Finish order filled in. Add the race changes to the draft, then publish the catalog.');
  });
  byId('replay-recovery').onsubmit = run(async event => {
    assertSession();
    const form = event.currentTarget;
    const race = published.races.find(item => item.id === singaporeReplayId);
    if (!race?.resultsConfirmed || raceSelect.value !== race.id) throw Error('Publish the Singapore replay results first.');
    let entry;
    try { entry = JSON.parse(form.elements.entry.value); }
    catch { throw Error('Paste the text from Copy replay picks on the player’s race page.'); }
    if (typeof entry?.uid !== 'string' || !/^[\w-]{1,128}$/.test(entry.uid) ||
      !Array.isArray(entry.picks) || !entry.picks.length || entry.picks.length > published.rules.lineupPerDivision ||
      new Set(entry.picks).size !== entry.picks.length || !entry.picks.every(id => race.entrants.includes(id))) {
      throw Error('Check that the copied lineup belongs to the Singapore replay.');
    }
    await dbApi.setDoc(dbApi.doc(db, 'raceWindows', race.id, 'entries', entry.uid), { picks: entry.picks });
    form.reset();
    message('Replay lineup imported. Click Publish catalog to recalculate Top 3 picks.');
  });
  byId('copy-race').onclick = run(() => {
    assertSession();
    const data = parseDraft();
    const source = data.races.find(race => race.id === raceSelect.value);
    if (!source) return;
    const baseId = source.id.replace(/^replay-/, '').slice(0, 60).replace(/-+$/, '');
    const ids = new Set(data.races.map(race => race.id));
    let id = baseId + '-test';
    for (let suffix = 2; ids.has(id); suffix++) id = baseId + '-test-' + suffix;
    raceSelect.value = '';
    raceForm.elements.raceId.value = id;
    raceForm.elements.raceId.readOnly = false;
    raceForm.elements.visibleOnCalendar.disabled = false;
    raceForm.elements.visibleOnCalendar.checked = true;
    raceForm.elements.resultsConfirmed.disabled = false;
    raceForm.elements.resultsConfirmed.checked = false;
    raceForm.elements.ptoConfirmed.disabled = false;
    raceForm.elements.menFinishers.value = '';
    raceForm.elements.womenFinishers.value = '';
    byId('copy-race').hidden = true;
    byId('archive-race').hidden = true;
    byId('restore-race').hidden = true;
    byId('singapore-results').hidden = true;
    byId('singapore-results-source').hidden = true;
    byId('replay-recovery').hidden = true;
    message('Copied the race into a new form with its own ID. Set its start time before publishing.', false, true);
  }, true);
  raceForm.onsubmit = run(async event => {
    assertSession();
    const data = parseDraft();
    const id = raceForm.elements.raceId.value.trim();
    const divisions = ['m', 'w'].filter((_, index) => raceForm.elements[index ? 'women' : 'men'].checked);
    const fields = Object.fromEntries(raceFields.map(key => [key, raceForm.elements[key].value.trim()]));
    fields.country = fields.country.toUpperCase();
    const existing = data.races.find(race => race.id === raceSelect.value);
    fields.start ||= null;
    if (fields.start && fields.start !== existing?.start) fields.eventDate = fields.start.slice(0, 10);
    fields.tier ||= null;
    fields.startConfirmed = Boolean(fields.start && raceForm.elements.startConfirmed.checked);
    fields.divisionsConfirmed = true;
    fields.resultsConfirmed = raceForm.elements.resultsConfirmed.checked;
    fields.visibleOnCalendar = raceForm.elements.visibleOnCalendar.checked;
    if (fields.resultsConfirmed && (!fields.start || Date.now() < Date.parse(fields.start))) {
      throw Error('Confirm results after lineups have locked.');
    }
    fields.entrants = ['m', 'w'].flatMap(division => readAthletes(
      raceForm.elements[division === 'm' ? 'menStarters' : 'womenStarters'].value, data.athletes, division));
    fields.results = {
      m: readAthletes(raceForm.elements.menFinishers.value, data.athletes, 'm'),
      w: readAthletes(raceForm.elements.womenFinishers.value, data.athletes, 'w')
    };
    if (!existing || (existing.calendarSource && existing.calendarSource !== 'practice')) {
      fields.ptoStatus = raceForm.elements.ptoConfirmed.checked ? 'confirmed' : 'unconfirmed';
      fields.lineupSource = fields.ptoStatus === 'confirmed' && fields.tier && fields.startConfirmed &&
        fields.officialStartListUrl && fields.entrants.length ? 'official' : 'pending';
    }
    if (existing) {
      if (!fields.resultsConfirmed) delete existing.topPicks;
      Object.assign(existing, fields, { divisions });
    }
    else data.races.push({ ...fields, id, divisions, calendarSource: 'organizer' });
    validateCatalog(data, published);
    writeDraft(data, id);
    if (event.submitter?.id === 'save-publish-race') await publishDraft(data, id, true);
    else message('Race saved to the draft. Click Save and publish race when ready.', false, true);
  }, true);

  rulesForm.onsubmit = run(() => {
    assertSession();
    const data = parseDraft();
    for (const key of ruleFields) data.rules[key] = Number(rulesForm.elements[key].value);
    validateCatalog(data, published);
    writeDraft(data, raceSelect.value);
    message('Rule changes added to the draft.');
  });

  byId('validate-catalog').onclick = run(() => {
    assertSession();
    const data = validateCatalog(parseDraft(), published);
    writeDraft(data, raceSelect.value);
    message('Draft is valid.');
  });
  byId('reload-pto').onclick = run(async () => {
    assertSession();
    const data = parseDraft();
    message('Reading both official PTO ranking pages…');
    const response = await fetch('/api/pto-rankings', { cache: 'no-store' });
    if (response.status === 404) throw Error('Open the owner console through the Node server to reload PTO.');
    const feed = await response.json();
    if (!response.ok) throw Error(feed.error || 'PTO could not be refreshed.');
    assertSession();
    const updated = validateCatalog(mergePtoRankings(data, feed), published);
    writeDraft(updated, raceSelect.value);
    message('Loaded ' + feed.athletes.length.toLocaleString() + ' official rankings dated ' + feed.rankingDate + '. Publish the catalog to apply them.');
  });
  byId('reload-catalog').onclick = run(async () => {
    assertSession();
    if (draft.value !== JSON.stringify(published, null, 2) && !window.confirm('Discard unpublished edits and reload?')) return;
    const saved = await loadPublished();
    assertSession();
    published = validateCatalog(saved.data);
    fillProAthletes(published);
    revision = saved.revision;
    writeDraft(published, raceSelect.value);
    message(revision ? 'Reloaded revision ' + revision + '.' : 'Reloaded the starter catalog.');
  });
  async function publishDraft(data, selected, inRaceForm = false) {
    assertSession();
    const previousRaces = new Map(published.races.map(race => [race.id, race]));
    const toScore = data.races.filter(race => !race.archived && race.resultsConfirmed &&
      (race.id === selected || JSON.stringify(race) !== JSON.stringify(previousRaces.get(race.id))));
    if (toScore.length) {
      message('Calculating shared race standings…', false, inRaceForm);
      const game = createGame(data);
      for (const race of toScore) {
        if (previousRaces.get(race.id)?.lineupSource !== 'official') {
          race.topPicks = [];
          continue;
        }
        const lineups = await collectRaceLineups(firebase, race.id);
        race.topPicks = game.topLineups(race, lineups);
      }
      assertSession();
      validateCatalog(data, published);
    }
    revision = await publishCatalog(firebase, data, revision);
    assertSession();
    published = data;
    fillProAthletes(published);
    writeDraft(data, selected);
    const race = data.races.find(item => item.id === selected);
    const confirmation = !inRaceForm || !race ? 'Published revision ' + revision + '. The game reads it on its next load.' :
      'Published ' + race.name + '. ' + (!raceIsListed(race) ? 'It is hidden from the calendar.' :
        race.lineupSource === 'official' ? 'Refresh the game to see it in the calendar.' :
        'It is listed in the calendar. Picks open after the start details and start list are confirmed.');
    message(confirmation, false, inRaceForm);
  }
  byId('publish').onclick = run(async () => {
    await publishDraft(validateCatalog(parseDraft(), published), raceSelect.value);
  });
  byId('load-profiles').onclick = run(async () => {
    assertSession();
    const query = dbApi.query(dbApi.collection(db, 'profiles'), dbApi.orderBy('createdAt', 'desc'), dbApi.limit(100));
    const result = await dbApi.getDocsFromServer(query);
    assertSession();
    const rows = result.docs.map(record => {
      const player = record.data();
      const row = document.createElement('li');
      row.textContent = [player.displayName, player.email, player.provider, record.id].filter(Boolean).join(' · ');
      return row;
    });
    byId('owner-profiles').replaceChildren(...rows);
    message(rows.length ? 'Showing ' + rows.length + ' newest profiles.' : 'No confirmed player profiles yet.');
  });
  async function loadQueue(collection) {
    assertSession();
    const query = dbApi.query(dbApi.collection(db, collection), dbApi.orderBy('createdAt', 'asc'), dbApi.limit(100));
    const snapshot = await dbApi.getDocsFromServer(query);
    return snapshot.docs;
  }
  function queueButton(label, action) {
    const button = document.createElement('button');
    button.textContent = label;
    button.type = 'button';
    button.onclick = run(action);
    return button;
  }
  byId('load-reports').onclick = run(async () => {
    const records = await loadQueue('chatReports');
    const rows = records.map(record => {
      const { groupId, messageId, reason, detail, sender, excerpt } = record.data();
      const ref = dbApi.doc(db, 'chatGroups', groupId, 'messages', messageId);
      const row = document.createElement('li');
      row.textContent = [reason, detail, excerpt].filter(Boolean).join(' · ');
      row.append(queueButton('Dismiss report', async () => {
        await dbApi.deleteDoc(record.ref);
        row.remove();
      }));
      if (sender) {
        row.append(queueButton('Remove message', async () => {
          if (!window.confirm('Remove this reported message?')) return;
          const batch = dbApi.writeBatch(db);
          batch.delete(ref);
          batch.delete(record.ref);
          await batch.commit();
          row.remove();
        }));
        row.append(queueButton('Suspend sender from posting', async () => {
          if (!window.confirm('Suspend this sender from community posting?')) return;
          await dbApi.setDoc(dbApi.doc(db, 'chatSuspensions', sender), { createdAt: dbApi.serverTimestamp() });
          message('The sender can no longer post in chat.');
        }));
      }
      return row;
    });
    byId('owner-reports').replaceChildren(...rows);
    message(rows.length ? rows.length + ' open reports.' : 'No open reports.');
  });
  byId('load-support').onclick = run(async () => {
    const records = await loadQueue('supportRequests');
    byId('owner-support').replaceChildren(...records.map(record => {
      const row = document.createElement('li');
      const { email, body } = record.data();
      row.textContent = email + ' · ' + body;
      row.append(queueButton('Close after replying', async () => { await dbApi.deleteDoc(record.ref); row.remove(); }));
      return row;
    }));
    message(records.length ? records.length + ' open support requests.' : 'No open support requests.');
  });
  byId('load-deletions').onclick = run(async () => {
    const records = await loadQueue('accountDeletionRequests');
    byId('owner-deletions').replaceChildren(...records.map(record => {
      const row = document.createElement('li');
      row.textContent = record.data().email + ' · ' + record.id;
      return row;
    }));
    message(records.length ? 'Review these requests using the account deletion runbook.' : 'No pending account deletions.');
  });
}

initialize().catch(() => message('Could not connect to Firebase. Check the configuration file and try again.', true));
