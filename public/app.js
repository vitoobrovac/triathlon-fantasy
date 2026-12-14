import { createGame, placePayout, tradeFee } from './game.js';
import { icon } from './icons.js';
import { createCommunity, createMissions } from './community.js';
import { athleteHistory } from './athlete-history.js';
import { connectFirebase, readCatalog } from './firebase.js';
import { validateCatalog } from './catalog.js';
import { mergeBundledPto } from './pto-data.js';
import { withoutDemo } from './clean-catalog.js';
import { connectCommunity, proRoom, registerPlayer } from './cloud-community.js';
import { fantasyRaceScoring, ptoTierKeys } from './race-tiers.js';
import { singaporeReplayId } from './singapore-replay.js';
import { quickDraftKey, raceIsListed, thisWeekRaces } from './quick-play.js';

const shell = document.querySelector('#shell');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const playerStorageKey = 'triathlon-fantasy-player-v1';
const number = new Intl.NumberFormat('en-US');
const n = value => number.format(value);
const grams = value => n(value) + ' g';
const gel = '<img class="gel-icon" src="/carb-gel.png" alt="">';
const currency = value => '<span class="currency" aria-label="' + grams(value) + '">' + n(value) + gel + '</span>';
const logo = '<img class="app-logo" src="/carb-gel.png" alt="">';
const profileIcons = [
  ['⚡', 'Lightning'], ['🔥', 'Flame'], ['🌊', 'Wave'], ['🏔️', 'Mountain'], ['🌈', 'Rainbow'], ['🦆', 'Duck'],
  ['🐢', 'Turtle'], ['🦈', 'Shark'], ['🦊', 'Fox'], ['🐝', 'Bee'], ['🏊', 'Swimmer'], ['🚴', 'Cyclist'],
  ['🏃', 'Runner'], ['🏁', 'Finish flag'], ['🥇', 'Gold medal'], ['🏆', 'Trophy'], ['🎯', 'Target'], ['🚀', 'Rocket'],
  ['🌙', 'Moon'], ['☀️', 'Sun'], ['🍌', 'Banana'], ['🍉', 'Watermelon'], ['🥨', 'Pretzel'], ['🍕', 'Pizza'],
  ['🥤', 'Drink'], ['🦄', 'Unicorn'], ['👻', 'Ghost'], ['🤖', 'Robot'], ['💎', 'Gem'], ['🌵', 'Cactus']
];
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const divisionName = { m: 'Men', w: 'Women' };
const flagEmoji = code => code ? [...code].map(char => String.fromCodePoint(char.charCodeAt(0) + 127397)).join('') : '🏁';
const flag = code => code ? '<span class="country" title="' + code + '"><span aria-hidden="true">' + flagEmoji(code) + '</span><small>' + code + '</small></span>' : '🏁';
const athleteName = athlete => '<span class="athlete-name"><span class="flag-inline" title="' + athlete.country +
  '" role="img" aria-label="' + athlete.country + '">' + flagEmoji(athlete.country) + '</span> ' + escape(athlete.name) + '</span>';
const athleteLabel = athlete => flagEmoji(athlete.country) + ' ' + athlete.name;
const button = (label, action, style = '', value = '', extra = '') => '<button class="button ' + style + '" data-action="' + action + '" data-value="' + value + '" ' + extra + '>' + label + '</button>';
const info = (topic, label) => button('i', 'info', 'info-button', topic, 'aria-label="' + escape(label) + '" title="' + escape(label) + '"');
const PAGE_SIZE = 100;
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const marketSorts = { rank: 'PTO rank', 'price-low': 'Price, low to high', 'price-high': 'Price, high to low' };
const raceSorts = { date: 'Date, earliest first', 'date-late': 'Date, latest first',
  'tier-high': 'PTO tier, highest first', 'tier-low': 'PTO tier, lowest first' };
const raceTypes = { ironman: 'IRONMAN', 'ironman-70.3': 'IRONMAN 70.3', t100: 'T100', t50: 'T50',
  challenge: 'Challenge Family', other: 'Other' };
const emptyMarketFilters = { country: '', min: '', max: '', sort: 'rank' };
const emptyRaceFilters = { tier: '', country: '', type: '', sort: 'date' };
const raceDate = race => race.eventDate || race.start?.slice(0, 10) || '';
const raceTier = race => ptoTierKeys.includes(race.tier) ? race.tier : 'unconfirmed';
function raceType(race) {
  if (/^T100\b/i.test(race.series)) return 't100';
  if (/^T50\b/i.test(race.series)) return 't50';
  if (/^IRONMAN/i.test(race.series)) return /70\.3/.test(race.name + ' ' + race.distance) ? 'ironman-70.3' : 'ironman';
  return /challenge/i.test(race.series) ? 'challenge' : 'other';
}
function selectField(name, label, options, selected) {
  return '<label>' + label + '<select name="' + name + '">' + Object.entries(options).map(([value, title]) =>
    '<option value="' + escape(value) + '"' + (value === selected ? ' selected' : '') + '>' + escape(title) + '</option>').join('') + '</select></label>';
}
function countryOptions(entries) {
  const countries = [...new Set(entries.map(entry => entry.country).filter(Boolean))]
    .map(code => [code, countryNames.of(code) + ' (' + code + ')']).sort((a, b) => a[1].localeCompare(b[1]));
  return { '': 'All countries', ...Object.fromEntries(countries) };
}
const snapshotLabel = date => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date));
const nav = [
  ['play', 'flag', 'This Week'], ['team', 'users', 'My Team'], ['market', 'chart', 'Athlete Market'],
  ['races', 'flag', 'Races'], ['leaderboard', 'cup', 'Leaderboard'], ['chat', 'chat', 'Group Chat']
];

try {
  const historyRequest = fetch('/data/pto-history.json', { signal: AbortSignal.timeout(3000) })
    .then(response => response.ok ? response.json() : {}).catch(() => ({}));
  const response = await fetch('/data/game.json');
  if (!response.ok) throw Error('Could not load the game catalog.');
  const bundled = await response.json();
  const [cloud, ptoHistory] = await Promise.all([sessionAndCatalog(bundled), historyRequest]);
  start(cloud.data, cloud.user, cloud.firebase, ptoHistory);
} catch (error) {
  console.error(error);
  shell.innerHTML = '<main class="load-error"><h1>Triathlon Fantasy</h1><p>The game data could not be loaded. Refresh to try again.</p></main>';
}

async function sessionAndCatalog(bundled) {
  const fallback = { data: bundled, user: null };
  const timeout = new URLSearchParams(location.search).has('resume') ? 10000 : 2500;
  const withDeadline = (request, initial) => new Promise(resolve => {
    const timer = setTimeout(() => resolve(initial), timeout);
    request.then(value => resolve(value), () => resolve(initial)).finally(() => clearTimeout(timer));
  });
  const firebase = await withDeadline(connectFirebase(), null);
  if (!firebase) return fallback;
  const [catalog, user] = await Promise.all([
    withDeadline(readCatalog(firebase).then(saved => saved ? validateCatalog(withoutDemo(mergeBundledPto(saved.data, bundled)), bundled) : bundled), bundled),
    withDeadline(firebase.auth.authStateReady().then(() => firebase.auth.currentUser), null)
  ]);
  return { data: catalog, user: user?.emailVerified ? user : null, firebase };
}

function start(data, account, firebase, ptoHistory) {
  const game = createGame(data);
  const community = createCommunity(data, game);
  const missions = createMissions(data, game, community);
  const raceById = Object.assign(Object.create(null), Object.fromEntries(data.races.map(race => [race.id, race])));
  const firstRace = data.races[0];
  const calendarRaces = data.races.filter(raceIsListed);
  const weeklyRaces = () => thisWeekRaces(calendarRaces);
  const quickDrafts = new Map();
  let quickRace;
  let quickDivision;
  let quickLimit = 8;
  let quickMessage = '';
  let quickResultsCheck = 0;
  let checkingQuickResults = false;
  let pendingQuick;
  try { pendingQuick = JSON.parse(localStorage.getItem(quickDraftKey)); } catch {}
  const placeDrop = Math.round((1 - fantasyRaceScoring.retention) * 100);
  const listedAthletes = data.athletes.filter(athlete => !data.ptoSync || athlete.ptoActive);
  const athleteCountries = countryOptions(listedAthletes);
  const raceCountries = countryOptions(calendarRaces);
  const availableRaceTypes = new Set(calendarRaces.map(raceType));
  const storageKey = playerStorageKey + ':' + account?.uid;
  const accountName = account ? (account.displayName?.trim() || 'Player').slice(0, 80) : 'Guest';
  let state = { id: account?.uid ?? 'guest', name: accountName, carbs: account ? data.rules.startingCarbs : 0,
    owned: [], lineups: {}, settlements: {}, posts: [], pendingRaceSync: [] };
  try {
    const saved = account ? JSON.parse(localStorage.getItem(storageKey)) : null;
    if (saved?.id === state.id && Array.isArray(saved.owned)) state = { ...state, ...saved, name: accountName };
  } catch (error) {
    console.warn('Player storage unavailable', error);
  }
  let page = 'play';
  let filter = 'all';
  let query = '';
  let visibleAthletes = PAGE_SIZE;
  let marketFilters = { ...emptyMarketFilters };
  let raceFilters = { ...emptyRaceFilters };
  let chatId = proRoom.id;
  let chatQuery = '';
  let online;
  let proLinks = new Map();
  let blockedUsers = [];
  let communityAccepted = false;
  let playerCode;
  let cloudError = '';
  let watchedRoom;
  let chatThread = false;
  const groupRaces = data.races.filter(race => !race.archived);
  let groupRaceId = groupRaces[0]?.id ?? firstRace.id;
  let activeRace = firstRace;
  let draft = [];
  let toastTimer;
  let modalReturnFocus;
  let raceStatuses = '';
  const savingLineups = new Set();

  function notify(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 3500);
  }
  function commit(change) {
    if (!account) throw Error('Sign in with a confirmed account to play.');
    const next = structuredClone(state);
    missions.remember(next);
    const result = change(next);
    missions.remember(next);
    try {
      const { players, groups, revealedLineups, proAthleteId, ...saved } = next;
      localStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {
      throw Error('Browser storage is unavailable. Your changes could not be saved.');
    }
    state = next;
    if (playerCode) void online.summary(accountName, game.totalValue(state), state.profileIcon ?? 0).catch(reportCloudError);
    return result;
  }
  function creditOfficialResults() {
    if (!account) return;
    const finished = data.races.filter(race => game.lineup(state, race).athleteIds.length && game.canSettleOfficial(state, race));
    if (!finished.length) return;
    try {
      commit(next => finished.forEach(race => game.settle(next, race)));
    } catch (error) {
      notify(error.message);
    }
  }
  async function checkQuickResults() {
    if (!firebase || page !== 'play' || !quickRace || document.hidden ||
      checkingQuickResults || Date.now() < quickResultsCheck || game.raceState(state, quickRace) !== 'Locked') return;
    const race = quickRace;
    quickResultsCheck = Date.now() + 30000;
    checkingQuickResults = true;
    try {
      const published = await readCatalog(firebase, true);
      const result = published?.data.races.find(item => item.id === race.id && item.start === race.start &&
        item.resultsConfirmed && item.lineupSource === 'official');
      if (!result || result.divisions.join() !== race.divisions.join() ||
        !result.divisions.every(division => result.results[division]?.length &&
          result.results[division].every(id => race.entrants.includes(id) && game.athletes[id]?.division === division))) return;
      Object.assign(race, { results: result.results, resultsConfirmed: true, topPicks: result.topPicks });
      creditOfficialResults();
      if (page === 'play' && quickRace === race) render();
    } catch (error) {
      console.warn('Race results could not be refreshed.', error);
    } finally {
      checkingQuickResults = false;
    }
  }
  function navigate(next, id = '') {
    const hash = '#' + next + (id ? '/' + id : '');
    if (location.hash === hash) openPage();
    else location.hash = hash;
  }
  function openPage() {
    const [next, id] = location.hash.slice(1).split('/');
    if (next === 'dashboard') history.replaceState(null, '', '#play');
    page = next === 'profile' || nav.some(([key]) => key === next) ? next : 'play';
    if (page === 'play') {
      const week = weeklyRaces();
      quickRace = raceById[id] ?? raceById[pendingQuick?.raceId] ?? (week.length === 1 ? week[0] : null);
      quickDivision = quickRace?.divisions[0];
      quickLimit = 8;
      quickResultsCheck = 0;
      if (quickRace && !quickDrafts.has(quickRace.id)) {
        const saved = game.lineup(state, quickRace);
        const pending = pendingQuick?.raceId === quickRace.id && Array.isArray(pendingQuick.picks) ? pendingQuick.picks : null;
        quickDrafts.set(quickRace.id, (pending ?? saved.athleteIds).filter(id => quickRace.entrants.includes(id)));
      }
    }
    chatThread = page === 'chat' && Boolean(id);
    if (page === 'chat') {
      chatId = id || proRoom.id;
      if (online && watchedRoom !== chatId) {
        watchedRoom = chatId;
        online.watchRoom(chatId);
      }
    }
    activeRace = raceById[id] ?? firstRace;
    draft = [...game.lineup(state, activeRace).athleteIds];
    render();
    markOpenChatRead();
    window.scrollTo(0, 0);
  }
  function privateUnread() {
    return community.groups(state).reduce((total, room) => total + (room.access === 'private' ? room.unread ?? 0 : 0), 0);
  }
  function unreadLabel(count) {
    return count + ' unread private ' + (count === 1 ? 'message' : 'messages');
  }
  function badge(count, label, style) {
    return count ? '<span class="' + style + '" title="' + escape(label) + '" aria-label="' + escape(label) + '">' +
      (count > 99 ? '99+' : count) + '</span>' : '';
  }
  function updateNotificationBadges() {
    const unread = privateUnread();
    const claimable = missions.progress(state).filter(mission => mission.stars > mission.claimed).length;
    for (const element of document.querySelectorAll('[data-notification]')) {
      element.innerHTML = element.dataset.notification === 'profile' ?
        badge(claimable + unread, [claimable ? claimable + ' missions with rewards' : '', unread ? unreadLabel(unread) : ''].filter(Boolean).join(' · '), 'profile-badge') :
        badge(unread, unreadLabel(unread), 'chat-badge');
    }
  }
  function markOpenChatRead() {
    if (page === 'chat' && chatThread && document.visibilityState === 'visible' && community.group(state, chatId)?.unread) {
      void online?.markRead(chatId).catch(reportCloudError);
    }
  }
  function navLink([key, glyph, label], compact = false) {
    const mobileLabel = { play: 'This Week', team: 'Team', market: 'Market', races: 'Races', leaderboard: 'Ranks', chat: 'Chat' };
    return '<a href="#' + key + '" class="nav-link ' + (key === 'play' ? 'nav-play ' : '') + (key === page ? 'current' : '') + '" ' +
      (key === page ? 'aria-current="page" ' : '') + 'aria-label="' + label + '">' +
      icon(glyph, 18) + '<span>' + (compact ? mobileLabel[key] : label) + '</span>' +
      (key === 'chat' ? '<span class="notification-slot" data-notification="chat"></span>' : '') + '</a>';
  }
  function board() {
    const athlete = game.athletes[state.proAthleteId];
    const rivals = (state.players ?? []).filter(player => player.id !== state.id).map(player => {
      const pro = game.athletes[proLinks.get(player.id)];
      return { name: pro?.name ?? player.name, athlete: pro, icon: profileIcons[player.icon]?.[0] ?? '⚡',
        pro: Boolean(pro), tone: 'blue', value: player.value };
    });
    if (!account) return rivals.sort((a, b) => b.value - a.value);
    return [...rivals, {
      name: athlete?.name ?? accountName, athlete, tone: 'you', icon: profileIcon()[0],
      value: game.totalValue(state), you: true, pro: Boolean(athlete)
    }]
      .sort((a, b) => b.value - a.value);
  }
  function profileIcon() {
    return profileIcons[state.profileIcon] ?? profileIcons[0];
  }
  function profileAvatar() {
    const [symbol, label] = profileIcon();
    return '<span class="initial profile-avatar" role="img" aria-label="' + label + '">' + symbol + '</span>';
  }
  function myRank() {
    return board().findIndex(entry => entry.you) + 1;
  }
  function render() {
    const pages = { play: quickPlay, team, market, races, leaderboard, chat, profile };
    const pageTitle = page === 'profile' ? 'Profile' : nav.find(([key]) => key === page)[2];
    const profileBadge = '<span class="notification-slot" data-notification="profile"></span>';
    const pro = game.athletes[state.proAthleteId];
    const profileName = pro ? athleteName(pro) : escape(state.name);
    shell.innerHTML = '<aside class="sidebar"><a class="brand" href="#play"><span class="brand-mark">' + logo +
      '</span><span>Triathlon<br>Fantasy</span></a>' +
      '<nav class="side-nav" aria-label="Main navigation"><p>PLAY</p>' + nav.slice(0, 5).map(item => navLink(item)).join('') +
      '<p>COMMUNITY</p>' + nav.slice(5).map(item => navLink(item)).join('') + '</nav>' +
      '<div class="sidebar-bottom"><button class="rules-link" data-action="rules">' + icon('help', 18) + 'How to play</button>' +
      '<a class="profile" href="#profile">' + profileAvatar() + '<span><strong>' + profileName +
      '</strong><small>' + (state.proAthleteId ? 'Verified pro' : 'Profile & missions') + '</small></span>' + profileBadge + '</a></div></aside>' +
      '<div class="workspace"><header class="topbar"><a class="mobile-brand" href="#play" aria-label="Triathlon Fantasy home"><span class="brand-mark">' + logo + '</span><span>Triathlon<br>Fantasy</span></a>' +
      '<span class="breadcrumb">Fantasy <span>/</span> <strong>' + pageTitle + '</strong></span>' +
      '<div class="header-actions">' +
      '<span class="wallet-pill" aria-label="Available carbs">' + currency(state.carbs) + '</span>' +
      button(icon('help', 17), 'rules', 'outline mobile-help', '', 'aria-label="How to play"') +
      '<a href="' + (account ? '#profile' : '/account.html?signup=1') + '" class="button outline signup-button">' + (account ? 'Account' : 'Sign up') + '</a>' +
      '<a href="#profile" aria-label="Profile and missions" class="header-profile">' + profileAvatar() + profileBadge + '</a></div></header>' +
      '<main id="main-content" class="content page-' + page + '">' + pages[page]() + '</main></div>' +
      '<nav class="mobile-nav" aria-label="Mobile navigation">' + nav.map(item => navLink(item, true)).join('') + '</nav>';
    document.title = pageTitle + ' · Triathlon Fantasy';
    updateNotificationBadges();
    raceStatuses = data.races.map(race => game.raceState(state, race)).join('/');
    if (page === 'chat') scrollChat();
  }
  function heading(kicker, title, description, action = '', help = '') {
    return '<div class="page-heading"><div><div class="eyebrow">' + kicker + '</div><div class="inline-heading"><h1>' + title + '</h1>' + help +
      '</div><p>' + description + '</p></div>' + action + '</div>';
  }
  function sectionHead(title, description = '', action = '', help = '') {
    return '<div class="section-head"><div><div class="inline-heading"><h2>' + title + '</h2>' + help +
      '</div>' + (description ? '<p>' + description + '</p>' : '') + '</div>' + action + '</div>';
  }
  function link(label, target) {
    return '<a class="text-link" href="#' + target + '">' + label + icon('arrow', 15) + '</a>';
  }
  function quickPlay() {
    const race = quickRace;
    const status = race ? game.raceState(state, race) : null;
    const picks = race ? quickDrafts.get(race.id) ?? [] : [];
    const saved = race ? game.lineup(state, race) : null;
    const settlement = race ? state.settlements[race.id] : null;
    const week = weeklyRaces();
    const nextDivision = race?.divisions.find(division => division !== quickDivision);
    const selection = division => picks.filter(id => game.athletes[id].division === division).length;
    const cap = data.rules.lineupPerDivision;
    const savedCurrent = saved?.athleteIds.length && saved.athleteIds.length === picks.length &&
      picks.every(id => saved.athleteIds.includes(id)) && !state.pendingRaceSync.includes(race.id);
    const lockLabel = race?.start ? new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(race.start)) : '';
    const choose = week.map(item => '<a class="quick-race-choice" href="#play/' + item.id + '"><strong>' + escape(item.name) +
      '</strong><span>' + escape(item.dateLabel) + ' ' + icon('arrow', 15) + '</span></a>').join('');
    let body;
    if (!race) {
      if (week.length) {
        body = '<h1>This week’s races</h1><p>Choose a race to pick your team.</p><div class="quick-race-list">' + choose + '</div>';
      } else {
        const today = new Date().toLocaleDateString('sv-SE');
        const nextRace = calendarRaces.filter(item => raceDate(item) >= today)
          .sort((a, b) => raceDate(a).localeCompare(raceDate(b)))[0];
        body = '<h1>No races this week</h1>' + (nextRace ? '<p>Next up is <strong>' + escape(nextRace.name) + '</strong> on ' +
          escape(nextRace.dateLabel) + '.</p><div class="quick-next"><a class="button primary" href="#races/' + nextRace.id +
          '">See next race</a><a class="text-link" href="#races">All races</a></div>' :
          '<p>See what’s coming up in the race calendar.</p><a class="button primary" href="#races">View race calendar</a>');
      }
    } else {
      const raceTitle = '<p class="quick-race-name">' + escape(race.name) + '</p>';
      if (status === 'Open') {
        const starters = race.entrants.map(id => game.athletes[id]).filter(athlete => athlete.division === quickDivision)
          .sort((a, b) => a.rank - b.rank);
        const shown = starters.filter((athlete, index) => index < quickLimit || picks.includes(athlete.id));
        const quote = game.quote(state, race, picks);
        body = raceTitle + '<h1>Pick your team</h1><p>Choose up to ' + cap + ' ' +
          (race.divisions.length > 1 ? 'men and ' + cap + ' women' : divisionName[quickDivision].toLowerCase()) +
          ' you think will finish high. Rent them for this race.</p>' +
          (savedCurrent ? '<p class="quick-confirmed">✓ Picks saved. Now we wait for the race to start.</p>' : '') +
          (race.divisions.length > 1 ? '<div class="quick-tabs" aria-label="Race divisions">' + race.divisions.map(division =>
            button(divisionName[division] + ' <span>' + selection(division) + '/' + cap + '</span>', 'quick-division', '', division,
              'aria-pressed="' + (quickDivision === division) + '"')).join('') + '</div>' : '') +
          '<div class="quick-list" aria-label="' + divisionName[quickDivision] + ' starters">' + shown.map(athlete => {
            const picked = picks.includes(athlete.id);
            return button('<span class="quick-athlete">' + athleteName(athlete) + '</span><span class="quick-fee">' +
              (game.owned(state, athlete.id) ? 'Owned · free' : grams(saved.fees[athlete.id] ?? game.rental(state, race, athlete))) +
              '</span><span aria-hidden="true" class="quick-check">' + (picked ? '✓' : '+') + '</span>', 'quick-pick', 'quick-pick', athlete.id,
              'aria-pressed="' + picked + '" aria-label="' + (picked ? 'Remove ' : 'Pick ') + escape(athleteLabel(athlete)) + '"');
          }).join('') + '</div>' +
          (shown.length < starters.length ? button('Show more athletes', 'quick-more', 'outline quick-more') : '') +
          (nextDivision && quickDivision === race.divisions[0] ? button('Pick ' + divisionName[nextDivision].toLowerCase() + ' next', 'quick-division',
            'outline quick-more', nextDivision) : '') +
          '<div class="quick-save"><div><strong>' + picks.length + ' of ' + cap * race.divisions.length + ' picked</strong><small>' +
          grams(quote.rentalCost) + ' in rentals</small></div>' +
          button(savingLineups.has(race.id) ? 'Saving…' : savedCurrent ? 'Picks saved' : account ? 'Save my picks' : 'Sign in to save', 'quick-save', 'primary', '',
            !picks.length || savedCurrent || savingLineups.has(race.id) ? 'disabled' : '') + '</div>' +
          '<small class="quick-deadline">Picks lock ' + escape(lockLabel) + '.</small>';
      } else {
        const titles = { Locked: 'Race is underway', Final: 'Results are in', Archived: 'Race archived', Upcoming: 'Picks open soon', 'Awaiting start list': 'Picks open soon' };
        const context = { Locked: 'Picks are locked. We’re waiting for the race results.', Final: settlement ?
          'Your team scored ' + grams(settlement.total) + '.' : 'See how the race finished.',
          Upcoming: 'Come back when the picking window opens.',
          'Awaiting start list': 'Come back when the official start list is published.', Archived: 'Picks are closed for this race.' };
        body = raceTitle + '<h1>' + titles[status] + '</h1><p>' + context[status] + '</p>' +
          (status === 'Locked' ? '<div class="quick-motion">' + raceMotion() + '</div>' : '') +
          (saved?.athleteIds.length ? '<ul class="quick-receipt">' + saved.athleteIds.map(id => '<li>' + athleteName(game.athletes[id]) +
            (settlement ? '<strong>' + grams(settlement.scores.find(score => score.id === id)?.carbs ?? 0) + '</strong>' : '') + '</li>').join('') + '</ul>' : '') +
          (status === 'Final' ? '<a class="button primary" href="#races/' + race.id + '">See race results</a>' : '');
      }
    }
    return '<section class="quick-card">' + (race && week.length > 1 ? button('‹ This week’s races', 'quick-week', 'settings-pro-link') : '') +
      body + (quickMessage ? '<p class="quick-message" role="status">' + escape(quickMessage) + '</p>' : '') + '</section>';
  }
  function raceMotion() {
    const people = ['🏊', '🚴', '🏃'];
    return '<span class="race-orbit" aria-hidden="true">' +
      people.map((symbol, index) => '<span class="orbit-person orbit-' + index + '"><span>' + symbol + '</span></span>').join('') + '</span>';
  }
  function stats() {
    const gain = state.owned.reduce((sum, item) => sum + game.price(state, game.athletes[item.athleteId]) - item.paid, 0);
    const total = game.roster(state).length;
    const item = (label, value, note, topic) => '<article class="panel stat"><div class="stat-top"><span>' + label +
      '</span>' + info(topic, 'About ' + label.toLowerCase()) + '</div><strong>' + value + '</strong><small>' + note + '</small></article>';
    return '<div class="stats">' + item('Account value', currency(game.totalValue(state)),
      '<span class="' + (gain < 0 ? 'negative' : 'positive') + '">' + (gain >= 0 ? '+' : '−') + grams(Math.abs(gain)) + '</span> on owned athletes', 'leaderboard') +
      item('Available carbs', currency(state.carbs), 'Ready to spend', 'wallet') +
      item('Squad size', total + ' <em>/ ' + (data.rules.rosterPerDivision * 2 + Number(Boolean(state.proAthleteId))) + '</em>',
        state.proAthleteId ? 'Includes your locked pro spot' : 'Up to ' + data.rules.rosterPerDivision + ' per division', 'team') + '</div>';
  }
  function standingRow(entry, index) {
    return '<div class="standing-row ' + (entry.you ? 'standing-you' : '') + '"><span class="position ' + (index < 3 ? 'top-rank' : '') + '">' +
      String(index + 1).padStart(2, '0') + '</span><span class="title-icon ' + entry.tone + '">' + escape(entry.icon) + '</span>' +
      '<span class="standing-name"><span class="standing-identity"><strong>' + (entry.athlete ? athleteName(entry.athlete) : escape(entry.name)) + '</strong>' +
      (entry.pro ? '<span class="standing-pro" role="img" aria-label="Pro player" title="Pro player">★</span>' : '') +
      '</span>' +
      '</span><strong class="standing-value">' + currency(entry.value) + '</strong></div>';
  }
  function team() {
    const roster = state.owned.map(item => game.athletes[item.athleteId]).sort((a, b) => game.price(state, b) - game.price(state, a));
    const limit = data.rules.rosterPerDivision;
    const pro = game.athletes[state.proAthleteId];
    return heading('YOUR ROSTER', 'My Team<span class="pink">.</span>', 'Athletes you own race rent-free. Sell them for more if their market value rises.',
      button(icon('plus', 16) + ' Find athletes', 'shop-slot', 'primary', 'all'), info('team', 'How the roster works')) +
      stats() + '<div class="roster-grid">' + Object.entries(divisionName).map(([id, label]) => {
        const athletes = roster.filter(athlete => athlete.division === id);
        const empty = Array.from({ length: Math.max(0, limit - athletes.length) }, (_, index) =>
          '<li class="roster-slot roster-empty">' + button(icon('plus', 14) + '<span>Empty slot</span>', 'shop-slot', '', id,
            'aria-label="Find athletes for ' + label + ' slot ' + (athletes.length + index + 1) + ' of ' + limit + '"') + '</li>').join('');
        return '<section class="panel roster-division">' + sectionHead(label, '', '<span class="pill blue">' + athletes.length + '/' + limit +
          '</span>', info('returns', 'How athlete profit and loss works')) + '<ul class="roster-slots">' + athletes.map(rosterSlot).join('') + empty + '</ul></section>';
      }).join('') + '</div>' + (pro ? '<section class="panel pro-roster">' + sectionHead('Extra pro spot', 'Locked pro athlete') +
        '<ul class="roster-slots">' + rosterSlot(pro) + '</ul></section>' : '');
  }
  function rosterSlot(athlete) {
    const locked = game.owned(state, athlete.id).locked;
    const stats = game.athleteStats(state, athlete.id);
    return '<li class="roster-slot">' + initials(athlete) + '<div class="slot-identity"><button class="athlete-link" data-action="athlete" data-value="' +
      athlete.id + '" title="' + escape(athleteLabel(athlete)) + '">' + athleteName(athlete) + '</button><small>#' +
      game.rank(state, athlete) + ' · ' + currency(game.price(state, athlete)) + '</small><small class="roster-return">Net ' +
      movement(stats.net) + '</small></div>' +
      (locked ? '<span aria-label="Locked pro spot">🔒</span>' : button('Sell', 'trade', 'mini outline', athlete.id,
        'aria-label="Sell ' + escape(athleteLabel(athlete)) + '"')) + '</li>';
  }
  function tabs(value) {
    const options = { all: 'All', ...divisionName };
    return '<div class="tabs" aria-label="Filter athletes">' + Object.entries(options).map(([id, label]) =>
      button(label, 'filter', id === value ? 'selected' : '', id, 'aria-pressed="' + (value === id) + '"')).join('') + '</div>';
  }
  function market() {
    return heading('TRADE ATHLETES', 'Athlete Market<span class="pink">.</span>', 'Prices use 95% PTO rank and 5% PTO performance points.',
      '', info('market', 'How athlete prices and movement work')) +
      '<section class="panel full-panel"><div class="market-tools"><div>' + tabs(filter) + '</div><label class="search">' +
      icon('search', 18) + '<input id="athlete-search" type="search" placeholder="Search athletes" aria-label="Search athletes" value="' +
      escape(query) + '"></label>' + filterButton('market', [marketFilters.country, marketFilters.min, marketFilters.max]) +
      '</div><div id="market-table">' + marketRows() +
      '</div><div class="panel-footer source-links">Official PTO snapshot · ' + snapshotLabel(data.rankingDate) + ' <a href="' + data.sources.men +
      '" target="_blank" rel="noopener noreferrer">Men</a><a href="' + data.sources.women +
      '" target="_blank" rel="noopener noreferrer">Women</a></div></section>';
  }
  function marketAthletes() {
    const term = query.toLowerCase().trim().normalize('NFD').replace(/\p{M}/gu, '');
    const { country, min, max, sort } = marketFilters;
    const rankOrder = (a, b) => game.rank(state, a) - game.rank(state, b) || (b.points ?? 0) - (a.points ?? 0);
    const price = athlete => game.price(state, athlete);
    const ordering = { rank: rankOrder, 'price-low': (a, b) => price(a) - price(b) || rankOrder(a, b),
      'price-high': (a, b) => price(b) - price(a) || rankOrder(a, b) };
    return listedAthletes.filter(athlete => (filter === 'all' || athlete.division === filter) &&
      (!country || athlete.country === country) && (!min || price(athlete) >= Number(min)) && (!max || price(athlete) <= Number(max)) &&
      athlete.name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').includes(term)).sort(ordering[sort]);
  }
  function marketRows() {
    const athletes = marketAthletes();
    const visible = athletes.slice(0, visibleAthletes);
    return athleteTable(visible) + '<div class="market-pagination"><span aria-live="polite">Showing ' + n(visible.length) + ' of ' + n(athletes.length) +
      '</span>' + (athletes.length > visible.length ? button('Load more', 'market-more', 'outline') : '') + '</div>';
  }
  function initials(athlete) {
    return '<span class="initial athlete-avatar av-' + (athlete.rank + (athlete.division === 'w' ? 1 : 0)) % 5 + '">' +
      escape(athlete.name.split(' ').filter(Boolean).map(part => part[0]).filter((_, index, array) => !index || index === array.length - 1).join('')) + '</span>';
  }
  function athleteIdentity(athlete) {
    return '<div class="athlete">' + initials(athlete) + '<span><button class="athlete-link" data-action="athlete" data-value="' + athlete.id + '">' +
      athleteName(athlete) + '</button><small>' + divisionName[athlete.division] + '</small></span></div>';
  }
  function movement(delta) {
    if (delta === null) return '<span class="muted" title="No previous price snapshot">—</span>';
    return delta === 0 ? '<span class="muted">0 g</span>' : '<span class="' + (delta > 0 ? 'positive' : 'negative') + '">' +
      (delta > 0 ? '+' : '−') + n(Math.abs(delta)) + ' g</span>';
  }
  function rankMovement(places) {
    if (places === null) return '<span class="muted">—</span>';
    if (!places) return '<span class="muted">No move</span>';
    const direction = places > 0 ? 'Up' : 'Down';
    return '<span class="' + (places > 0 ? 'positive' : 'negative') + '">' + direction + ' ' + n(Math.abs(places)) + '</span>';
  }
  function athleteTable(athletes) {
    if (!athletes.length) return '<div class="empty">No athletes match your search and filters.</div>';
    return '<div class="market-grid-head" aria-hidden="true"><span>Athlete</span><span>PTO rank</span><span>Market value</span><span>Trade</span></div><ul class="market-list">' +
      athletes.map(athlete => {
        const owned = game.owned(state, athlete.id);
        const change = game.marketChange(state, athlete);
        const action = owned?.locked ? '<span class="pill blue">Pro spot 🔒</span>' :
          owned ? '<span class="pill green">' + icon('check', 12) + ' Owned</span>' : button('Buy', 'trade', 'mini soft', athlete.id);
        return '<li class="market-row">' + athleteIdentity(athlete) + '<div class="market-rank"><span class="rank-pill" aria-label="PTO rank ' +
          game.rank(state, athlete) + '">#' + game.rank(state, athlete) + '</span><small>' + rankMovement(change.places) +
          '</small></div><div class="market-price"><strong>' + currency(game.price(state, athlete)) + '</strong><small>' + movement(change.carbs) +
          '</small></div><div class="market-trade">' + action + '</div></li>';
      }).join('') + '</ul>';
  }
  function leaderboard() {
    return heading('GLOBAL STANDINGS', 'Leaderboard<span class="pink">.</span>', 'Ranked by available carbs plus the current market value of owned athletes.', '', info('leaderboard', 'How leaderboard ranks work')) +
      '<div class="summary-banner"><span class="title-icon gold">' + icon('cup', 23) + '</span><div><small>YOUR POSITION</small><strong>#' + myRank() +
      '</strong></div><div><small>ACCOUNT VALUE</small><strong>' + grams(game.totalValue(state)) +
      '</strong></div></div><section class="panel full-panel standings-full">' +
      sectionHead('Season standings') + (board().map(standingRow).join('') || '<p class="empty">No players to show. Sign in to join the standings.</p>') + '</section>';
  }
  function races() {
    if (location.hash.startsWith('#races/')) return raceDetail(activeRace);
    const entries = filteredRaces();
    return heading('2027 SEASON', 'Race Calendar<span class="pink">.</span>',
      'PTO-ranked races and announced pro events. Unverified PTO details are marked Not confirmed.', '', info('tiers', 'How race tiers work')) +
      '<div class="race-tools">' + filterButton('race', [raceFilters.tier, raceFilters.country, raceFilters.type]) +
      '<span>' + raceSorts[raceFilters.sort] + '</span></div>' +
      (entries.length ? '<div class="race-grid">' + entries.map(raceCard).join('') + '</div>' : '') +
      (entries.length ? '' : '<div class="panel empty">No races match these filters.</div>') +
      raceArchive() + '<p class="source-links"><a href="' + escape(data.sources.races) + '" target="_blank" rel="noopener noreferrer">PTO race calendar</a>' +
      '<a href="' + escape(data.sources.championship) + '" target="_blank" rel="noopener noreferrer">World Tour announcement</a></p>';
  }
  function filteredRaces() {
    const { tier, country, type, sort } = raceFilters;
    const dateOrder = (a, b) => Number(!raceDate(a)) - Number(!raceDate(b)) ||
      (sort === 'date-late' ? raceDate(b).localeCompare(raceDate(a)) : raceDate(a).localeCompare(raceDate(b))) || a.name.localeCompare(b.name);
    const tierOrder = race => {
      const index = ptoTierKeys.indexOf(race.tier);
      return index < 0 ? ptoTierKeys.length : sort === 'tier-low' ? ptoTierKeys.length - index - 1 : index;
    };
    return calendarRaces.filter(race => (!tier || raceTier(race) === tier) &&
      (!country || race.country === country) && (!type || raceType(race) === type))
      .sort((a, b) => (sort.startsWith('tier-') ? tierOrder(a) - tierOrder(b) : 0) || dateOrder(a, b));
  }
  function raceDivision(race) {
    if (!race.divisionsConfirmed) return '';
    return race.divisions.length === 1 ? divisionName[race.divisions[0]] + '’s pro field only' : 'Men + women pro fields';
  }
  function raceCard(race) {
    const status = game.raceState(state, race);
    const image = race.photo || race.image;
    const unconfirmed = race.ptoStatus === 'unconfirmed' || !race.eventDate && race.calendarSource === 'tour';
    const field = raceDivision(race);
    const tier = raceTier(race);
    const tierName = data.rules.raceTiers[tier]?.name ?? 'Tier not confirmed';
    return '<article class="panel race-card tier-' + tier + '" data-tier="' + tier + '" data-date="' + escape(raceDate(race)) + '"><div class="race-card-art">' +
      (image ? '<img loading="lazy" decoding="async" src="' + escape(image) + '" alt="">' : '') +
      '<span class="title-icon">' + (race.country ? flag(race.country) : '🏁') + '</span><span class="pill ' + (unconfirmed ? 'unconfirmed' : status.toLowerCase()) +
      '">' + (unconfirmed ? 'Not confirmed' : status === 'Locked' ? 'In progress' : status) + '</span></div><div class="race-card-body">' +
      '<div class="race-card-meta"><span class="race-tier-badge">' + escape(tierName) + '</span><small>' +
      escape(race.dateLabel) + '</small></div><h3>' + escape(race.name) + '</h3><p>' +
      (race.location === race.dateLabel ? '' : escape(race.location)) +
      (field ? '<span class="race-pro-field">' + field + '</span>' : '') + '</p>' +
      link(status === 'Open' ? 'Set lineup' : 'View race', 'races/' + race.id) + '</div></article>';
  }
  function raceArchive() {
    if (!data.raceArchive?.length) return '';
    const archiveDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return '<details class="panel race-archive"><summary><strong>2026 PTO race results</strong> <span>' + data.raceArchive.length + ' races</span></summary>' +
      ptoTierKeys.map(tier => {
        const entries = data.raceArchive.filter(race => race.tier === tier);
        if (!entries.length) return '';
        return '<section class="tier-' + tier + '"><h3>' + data.rules.raceTiers[tier].name + '</h3><ul>' + entries.map(race =>
          '<li><a href="' + escape(race.source) + '" target="_blank" rel="noopener noreferrer">' + escape(race.name) + '</a><small>' +
          archiveDate.format(new Date(race.date)) + ' · ' + raceDivision({ ...race, divisionsConfirmed: true }) + '</small></li>').join('') + '</ul></section>';
      }).join('') + '</details>';
  }
  function raceDetail(race) {
    const status = game.raceState(state, race);
    if (status === 'Archived') {
      return heading('ARCHIVED RACE', escape(race.name), 'Picks are closed for this race.', link('Race calendar', 'races'));
    }
    if (status === 'Awaiting start list') return pendingRace(race);
    const current = game.lineup(state, race);
    const quote = status === 'Open' ? game.quote(state, race, draft) : current;
    const delta = quote.rentalCost - current.rentalCost;
    const changed = current.athleteIds.length !== draft.length || current.athleteIds.some(id => !draft.includes(id));
    const settled = state.settlements[race.id];
    const tier = data.rules.raceTiers[race.tier] ?? { name: 'Race' };
    const scoring = game.raceScoring(state, race);
    const list = race.divisions.map(division => {
      const count = draft.filter(id => game.athletes[id].division === division).length;
      const entrants = race.entrants.map(id => game.athletes[id]).filter(a => a.division === division).sort((a, b) => game.rank(state, a) - game.rank(state, b));
      return '<section class="panel lineup-group start-list">' + sectionHead(divisionName[division], 'Official start list', '<span class="pill blue">' + count +
        ' / ' + data.rules.lineupPerDivision + ' picked</span>') + entrants.map(athlete => {
        const selected = draft.includes(athlete.id);
        const fee = current.fees?.[athlete.id] ?? game.rental(state, race, athlete);
        return '<div class="lineup-row">' + athleteIdentity(athlete) + '<span class="lineup-fee">' +
          (game.owned(state, athlete.id) ? '<span class="positive">Owned · Free</span>' : currency(fee) + ' rent') + '</span>' +
          (status === 'Open' ? button(icon(selected ? 'check' : 'plus', 17), 'pick', 'pick ' + (selected ? 'picked' : 'outline'), athlete.id,
            'aria-pressed="' + selected + '" aria-label="' + (selected ? 'Remove ' : 'Pick ') + escape(athleteLabel(athlete)) + '"') : '') + '</div>';
      }).join('') + '</section>';
    }).join('');
    return '<div class="back-link">' + link('Race calendar', 'races') + '</div>' +
      heading(tier.name + ' &nbsp;·&nbsp; ' + race.dateLabel, race.name + '<span class="pink">.</span>', race.location +
        ' · ' + (race.divisions.length === 1 ? divisionName[race.divisions[0]] + ' only' : 'Men + Women') + (race.start ? ' · Locks at ' + race.start.slice(11, 16) + ' local time' : ''),
        status === 'Locked' ? '' : '<span class="pill ' + status.toLowerCase() + '">' + status + '</span>', info('tiers', 'How race tiers work')) +
      (status === 'Locked' ? '<div class="race-live">' + raceMotion() + '<div><strong>Race in progress</strong><small>Lineups are locked until results.</small></div></div>' : '') +
      '<div class="race-scoring tier-' + raceTier(race) + '"><strong>' + (scoring.payouts ? 'Previous race scoring' : tier.name + ' scoring') +
      '</strong><span>' + payoutSummary(scoring) + '</span>' + info('scoring', 'View this race’s payouts') + '</div>' +
      '<section class="panel lineup-summary">' +
      sectionHead(status === 'Final' ? 'Race payout' : 'Your lineup', status === 'Open' ? 'Save your picks before the start. The three highest-scoring distinct lineups appear in the results.' :
        status === 'Upcoming' ? 'Picks open ' + data.rules.raceWindowDays + ' days before the race.' :
        status === 'Final' ? (settled?.scores.length ? 'Official results have been credited to your wallet.' : 'You had no picks in this race.') :
          'Saved lineups are locked. Group members can view picks in chat.', '', info('lineup', 'How to pick and rent athletes')) +
      '<div class="lineup-controls"><div><strong>' + (status === 'Final' ? '+' + currency(settled?.total ?? 0) : draft.length + ' / ' + race.divisions.length * data.rules.lineupPerDivision) +
      '</strong><small>' + (status === 'Final' ? 'Race rewards' : 'Athletes selected') + '</small></div><div><strong>' +
      currency(settled ? settled.rentalCost : quote.rentalCost) + '</strong><small>Rental fees</small></div><div class="lineup-buttons">' +
      (status === 'Open' ? button('Save lineup' + (delta > 0 ? ' · ' + grams(delta) : ''), 'save-lineup', 'primary', '',
        !savingLineups.has(race.id) && (changed || state.pendingRaceSync.includes(race.id)) ? '' : 'disabled') : '') +
      '</div></div></section>' + (status === 'Final' ? results(race, settled) : raceColumns(race, list));
  }
  function payoutSummary(scoring) {
    return '1st ' + currency(placePayout(scoring, 1)) + (scoring.payouts ? ' · Top ' + scoring.payouts.length + ' per division score' :
      ' · All finishers score · ' + grams(scoring.lineupCap) + ' lineup cap');
  }
  function pendingRace(race) {
    const unconfirmed = race.ptoStatus === 'unconfirmed';
    const tier = data.rules.raceTiers[race.tier];
    const scoring = game.raceScoring(state, race);
    return '<div class="back-link">' + link('Race calendar', 'races') + '</div>' +
      heading(escape(race.series) + ' · ' + escape(race.dateLabel), escape(race.name), escape(race.location), '', info('tiers', 'How race tiers work')) +
      '<section class="panel race-facts tier-' + (ptoTierKeys.includes(race.tier) ? race.tier : 'unconfirmed') + '">' +
      (race.photo ? '<img class="race-detail-photo" decoding="async" src="' + escape(race.photo) + '" alt="">' : '') +
      '<div class="race-facts-body"><span class="pill ' + (unconfirmed ? 'unconfirmed">Not confirmed' : 'rose">Awaiting official start list') + '</span><h2>Picking is not open yet</h2>' +
      '<p>Picks open within ' + data.rules.raceWindowDays + ' days of the race, once PTO eligibility, the official pro start list and the start time are confirmed.</p>' +
      '<dl><div><dt>Distance</dt><dd>' + escape(race.distance || 'To be announced') + '</dd></div><div><dt>Pro divisions</dt><dd>' +
      (raceDivision(race) || 'To be announced') + '</dd></div><div><dt>PTO tier</dt><dd>' +
      (tier ? escape(tier.name) + (unconfirmed ? ' (provisional)' : '') : 'Not confirmed') + '</dd></div>' +
      (!unconfirmed && scoring.winner ? '<div><dt>Fantasy payout</dt><dd>' + payoutSummary(scoring) + ' ' +
        info('scoring', 'View this race’s payouts') + '</dd></div>' : '') +
      (race.prize ? '<div><dt>Prize purse</dt><dd>' + escape(race.prize) + '</dd></div>' : '') + '</dl><div class="source-links">' +
      (race.source ? '<a href="' + escape(race.source) + '" target="_blank" rel="noopener noreferrer">Official race information</a>' : '') +
      (race.photoSource ? '<a href="' + escape(race.photoSource) + '" target="_blank" rel="noopener noreferrer">Photo source</a>' : '') +
      '</div></div></section>';
  }
  function raceColumns(race, panels) {
    return '<div class="lineup-grid ' + (race.divisions.length > 1 ? 'split-divisions' : 'single-division') + '">' + panels + '</div>';
  }
  function results(race, settled) {
    const scoring = game.raceScoring(state, race);
    return (settled?.scores.length ? '<section class="panel results-panel">' + sectionHead('Your picks', 'Net after rentals: ' + (settled.total >= settled.rentalCost ? '+' : '−') +
      grams(Math.abs(settled.total - settled.rentalCost)), race.id === singaporeReplayId ?
        button('Copy replay picks', 'copy-replay-picks', 'mini outline') : '') + settled.scores.map(score =>
      '<div class="lineup-row">' + athleteIdentity(game.athletes[score.id]) + '<span>' + (score.place ? '#' + score.place : 'No finish') +
      '</span><strong class="positive">+' + grams(score.carbs) + '</strong></div>').join('') +
      '</section>' : '') + raceColumns(race, race.divisions.map(division => '<section class="panel lineup-group result-division">' + sectionHead(divisionName[division] + ' results') +
      race.results[division].map((id, index) => '<div class="lineup-row"><span class="rank-pill">#' + (index + 1) + '</span>' +
      athleteIdentity(game.athletes[id]) + '<strong>' + grams(placePayout(scoring, index + 1)) + '</strong></div>').join('') + '</section>').join('')) +
      topPicks(race);
  }
  function topPicks(race) {
    const leaders = race.topPicks ?? [];
    return '<section class="panel top-picks">' + sectionHead('Top 3 picks', 'Highest-scoring distinct lineups before rental fees') +
      (leaders.length ? leaders.map((entry, index) => '<div class="top-pick-row"><span class="rank-pill">#' + (index + 1) + '</span><strong>' +
        escape(community.manager(state, entry.id)) + '</strong><strong>' + currency(entry.score) +
        '</strong>' + pickChips(entry.picks)
        + '</div>').join('') : '<div class="empty">No shared lineups are available.</div>') + '</section>';
  }
  function chat() {
    const channel = community.group(state, chatId) ?? community.group(state, proRoom.id);
    const messages = community.messages(state, channel);
    return '<section class="panel chat-panel ' + (chatThread ? 'chat-thread' : '') + '"><div class="channel-list">' +
      '<div class="inbox-title"><div class="inline-heading"><h1>Chats</h1>' + info('groups', 'How groups and private picks work') +
      '</div>' + (account ? button(icon('plus', 16) + ' New group', 'new-group', 'mini primary') : '<a href="/account.html" class="button mini outline">Sign in</a>') +
      '</div><label class="search chat-search">' + icon('search', 16) + '<input id="chat-search" type="search" aria-label="Search groups" placeholder="Search groups" value="' +
      escape(chatQuery) + '"></label>' + (playerCode ? '<small class="chat-player-id">Your player ID <strong>' + playerCode + '</strong></small>' : '') +
      (cloudError ? '<p class="chat-readonly" role="status">' + escape(cloudError) + '</p>' : '') +
      '<div id="chat-groups">' + chatGroups() + '</div></div><div class="chat-room">' +
      '<header class="thread-header"><a class="chat-back" href="#chat" aria-label="Back to chats">' + icon('arrow', 19) + '</a>' +
      '<span class="title-icon blue" aria-hidden="true">' + channel.symbol + '</span><div class="thread-title"><h2>' + escape(channel.name) +
      '</h2><small>' + escape(chatSummary(channel)) + '</small></div>' +
      (community.member(state, channel) ? button('Group info', 'group-info', 'mini outline') : '') +
      info(channel.access === 'pros' ? 'pros' : 'groups', channel.access === 'pros' ? 'How Pro Briefing works' : 'How group picks work') + '</header>' +
      (community.readable(state, channel) ? '<div class="messages" role="log" aria-label="Messages">' + (messages.length ? messages.map(messageCard).join('') :
        '<p class="empty-thread">Start the conversation.</p>') + '</div>' : joinPanel(channel)) +
      (community.writable(state, channel) ? (communityAccepted ? '<form id="chat-form" class="chat-form"><input name="message" aria-label="Message" required maxlength="400" placeholder="Message">' +
        '<button class="button primary" aria-label="Send message" type="submit">' + icon('send', 18) + '</button></form>' :
        '<div class="chat-readonly">' + button('Review community rules to post', 'community-rules', 'mini outline') + '</div>') :
        channel.access === 'pros' ? '<p class="chat-readonly">Only verified pros can post.</p>' : '') + '</div></section>';
  }
  function chatGroups() {
    const term = chatQuery.trim().toLowerCase();
    const rooms = community.groups(state).filter(room => room.access !== 'pros' && room.name.toLowerCase().includes(term));
    return chatListRow(community.group(state, proRoom.id)) + (rooms.length ? rooms.map(chatListRow).join('') :
      (term ? '<p class="chat-readonly">No matching groups.</p>' : account ? '<p class="chat-readonly">No groups yet.</p>' : ''));
  }
  function chatSummary(channel) {
    if (channel.access === 'pros') return 'Pinned · Pro posts only';
    if (community.member(state, channel)) return channel.memberIds.length + ' members';
    if (channel.invites?.includes(state.id)) return 'Invitation pending';
    if (channel.requests?.includes(state.id)) return 'Join request sent';
    return 'Private group';
  }
  function chatListRow(channel) {
    const last = community.messages(state, channel).at(-1);
    const summary = last ? (last.picks ? 'Shared race picks' : last.body) : chatSummary(channel);
    return '<a class="channel-row ' + (chatId === channel.id ? 'selected' : '') + '" href="#chat/' + channel.id +
      '" ' + (chatId === channel.id ? 'aria-current="true"' : '') + '><span class="title-icon blue" aria-hidden="true">' +
      channel.symbol + '</span><span class="channel-summary"><strong>' + escape(channel.name) + '</strong><small>' +
      escape(summary) + '</small></span>' + (channel.unread ? badge(channel.unread, unreadLabel(channel.unread), 'chat-badge') :
        last ? '<time>' + escape(messageTime(last)) + '</time>' : icon('chevron', 15)) + '</a>';
  }
  function messageTime(message) {
    return message.createdAt ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(message.createdAt) :
      (message.preview ? '' : message.time ?? '');
  }
  function messageCard(message) {
    const athlete = game.athletes[message.athleteId];
    const race = raceById[message.raceId];
    const name = athlete ? '<button class="athlete-link" data-action="athlete" data-value="' + athlete.id + '">' + athleteName(athlete) + '</button>' :
      escape(state.players?.find(player => player.id === message.senderId)?.name ?? message.name);
    const own = message.senderId === state.id || (!message.senderId && message.name === state.name && message.initials === state.initials);
    const time = messageTime(message);
    return '<article class="message ' + (own ? 'outgoing' : 'incoming') + '"><div class="chat-bubble">' +
      (own && !athlete ? '<span class="sr-only">You</span>' : '<strong class="message-author">' + name + '</strong>') +
      (message.preview ? '<p class="note-race">' + escape(race?.name ?? 'Race') + ' · Race preview</p>' : '') +
      (message.picks ? '<p class="note-race">' + escape(race?.name ?? 'Race') + ' · Shared lineup</p>' + pickChips(message.picks) :
        '<p>' + escape(message.body) + '</p>') + (time ? '<time>' + escape(time) + '</time>' : '') +
      (!own && account && message.id && message.senderId ? button('⋯', 'message-options', 'message-options', escape(message.id),
        'aria-label="Report message or block sender"') : '') + '</div></article>';
  }
  function joinPanel(channel) {
    const invited = channel.invites?.includes(state.id);
    const requested = channel.requests?.includes(state.id);
    return '<div class="private-gate"><span class="title-icon blue">🔒</span><h2>Members only</h2><p>' +
      (invited ? 'You’ve been invited to join this group.' : requested ? 'Your request is waiting for the group owner.' :
        'Request to join to view the members, chat, and race picks.') + '</p>' +
      (invited ? button('Accept invitation', 'membership', 'primary', 'accept') : requested ? '' :
        button('Request to join', 'membership', 'primary', 'request')) + '</div>';
  }
  function memberPanel(channel) {
    if (!community.member(state, channel)) return '';
    const race = raceById[groupRaceId];
    const canShare = game.raceState(state, race) === 'Open' && game.lineup(state, race).athleteIds.length > 0;
    return '<div class="group-info"><div class="group-members"><strong>Members · ' + channel.memberIds.length + '</strong>' +
      channel.memberIds.map(id => '<span class="pill blue">' + escape(community.manager(state, id)) +
        (id === channel.owner ? ' · Owner' : '') + '</span>').join('') + '</div>' +
      '<div class="group-race-tools"><label>Race picks <select id="group-race" aria-label="Race picks">' +
      groupRaces.map(item => '<option value="' + item.id + '"' + (race.id === item.id ? ' selected' : '') + '>' + escape(item.name) + '</option>').join('') +
      '</select></label>' + (canShare ? button('Share my saved picks', 'share-picks', 'mini outline') : '') + '</div>' +
      (game.revealed(state, race) ? revealPanel(race, channel.memberIds) :
        '<p class="muted">' + (race.start ? 'Final picks unlock at ' + race.start.slice(11, 16) + ' local time. Members can share saved picks early.' :
          'Picks are waiting for an official start list.') + '</p>') + '</div>';
  }
  function groupInfo() {
    const channel = community.group(state, chatId);
    if (!community.member(state, channel)) return;
    showModal(escape(channel.name), '<div id="member-info">' + memberPanel(channel) + '</div>',
      (community.owner(state, channel) ? button('Manage group', 'manage-group', 'outline') : '') + button('Done', 'close', 'primary'));
    void loadGroupLineups(channel);
  }
  async function loadGroupLineups(channel) {
    const race = raceById[groupRaceId];
    if (!online || !game.revealed(state, race)) return;
    try {
      state.revealedLineups = { ...state.revealedLineups, [race.id]: await online.loadLineups(channel.id, race.id) };
      const panel = document.querySelector('#member-info');
      if (panel && chatId === channel.id && groupRaceId === race.id) panel.innerHTML = memberPanel(channel);
    } catch (error) { notify(cloudMessage(error)); }
  }
  function pickChips(ids) {
    if (!ids.length) return '<span class="muted">No saved picks</span>';
    return '<div class="pick-chips">' + ids.filter(id => game.athletes[id]).map(id => {
      const athlete = game.athletes[id];
      return button(athleteName(athlete), 'athlete', 'mini soft', athlete.id);
    }).join('') + '</div>';
  }
  function revealPanel(race, managerIds) {
    const entries = game.revealedPicks(state, race, managerIds);
    if (!entries.length) return '';
    return '<section class="group-picks">' +
      sectionHead('Group lineups', 'Saved lineups at race start') +
      entries.map(({ id, picks }) => '<div class="reveal-row"><strong>' + escape(community.manager(state, id)) +
        (id === state.id ? ' (you)' : '') + '</strong>' + pickChips(picks) + '</div>').join('') + '</section>';
  }
  function profile() {
    const pro = game.athletes[state.proAthleteId];
    const progress = missions.progress(state);
    const claimable = progress.filter(mission => mission.stars > mission.claimed).length;
    return heading('MANAGER HQ', 'Your Profile<span class="pink">.</span>', 'Manage your account and collect rewards for reaching milestones.',
      button('⚙ Settings', 'settings', 'outline'), info('profile', 'About profile and pro settings')) +
      '<section class="panel account-panel">' + profileAvatar() + '<div><h2>' +
      escape(state.name) + '</h2><p>' + (pro ? 'Verified pro · ' + athleteName(pro) :
        account ? 'Confirmed account' : '<a href="/account.html">Sign in to play</a>') +
      (playerCode ? ' · Player ID <strong>' + playerCode + '</strong>' : '') +
      '</p></div><div class="account-wallet"><small>AVAILABLE CARBS</small><strong>' + currency(state.carbs) + '</strong></div></section>' +
      '<section class="panel missions-panel">' + sectionHead('Missions', 'Earn up to three stars per mission. Claim each tier once.',
        claimable ? '<span class="pill rose">' + claimable + ' to claim</span>' : '', info('missions', 'How mission rewards work')) +
      progress.map(missionCard).join('') + '</section>';
  }
  function missionCard(mission) {
    const earn = mission.rewards.slice(mission.claimed, mission.stars).reduce((sum, reward) => sum + reward, 0);
    const stars = Array.from({ length: 3 }, (_, i) => '<span class="' + (i < mission.stars ? 'earned' : '') + '">★</span>').join('');
    return '<article class="mission"><span class="title-icon blue">' + mission.symbol + '</span><div class="mission-name"><div class="mission-title"><h3>' +
      mission.name + '</h3><span class="mission-stars" aria-label="' + mission.stars + ' of 3 stars">' + stars + '</span></div><p>' + mission.description +
      '</p></div><div class="mission-progress"><label for="mission-' + mission.id + '">' +
      n(Math.min(mission.value, mission.target)) + ' / ' + n(mission.target) + '</label><progress id="mission-' + mission.id + '" value="' +
      Math.min(mission.value, mission.target) + '" max="' + mission.target + '" aria-label="' + mission.name + ' progress"></progress></div><div class="mission-reward">' +
      (earn ? button('Claim ' + currency(earn), 'claim', 'mini primary', mission.id) : mission.claimed === 3 ? '<span class="pill green">✓ Complete</span>' :
        '<span class="muted">Next reward ' + currency(mission.rewards[mission.stars]) + '</span>') + '</div></article>';
  }
  function scrollChat() {
    const messages = document.querySelector('.messages');
    if (messages) messages.scrollTop = messages.scrollHeight;
  }
  function showModal(title, body, controls = '') {
    modalReturnFocus = document.activeElement;
    dialog.innerHTML = '<div class="dialog-head"><h2 id="dialog-title">' + title + '</h2>' +
      button(icon('close'), 'close', 'icon-button', '', 'aria-label="Close dialog"') + '</div>' + body + '<div class="dialog-controls">' + controls + '</div>';
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  function filterButton(kind, values) {
    const count = values.filter(Boolean).length;
    return button(icon('filter', 16) + ' Filter &amp; sort' + (count ? ' <span class="filter-count">' + count + '</span>' : ''),
      kind + '-filters', 'outline filter-button', '', 'aria-haspopup="dialog"');
  }
  function filterDialog(kind) {
    const isMarket = kind === 'market';
    const choices = isMarket ? marketFilters : raceFilters;
    const tiers = { '': 'All tiers', ...Object.fromEntries(ptoTierKeys.map(tier => [tier, data.rules.raceTiers[tier].name])),
      unconfirmed: 'Tier not confirmed' };
    const types = { '': 'All types', ...Object.fromEntries(Object.entries(raceTypes).filter(([type]) => availableRaceTypes.has(type))) };
    const priceFields = '<div class="price-range">' + [['min', 'Minimum price (g)'], ['max', 'Maximum price (g)']].map(([key, label]) =>
      '<label>' + label + '<input type="number" min="0" step="1" inputmode="numeric" name="' + key + '" value="' +
      escape(choices[key] ?? '') + '" placeholder="Any"></label>').join('') + '</div>';
    showModal(isMarket ? 'Filter & sort athletes' : 'Filter & sort races',
      '<form class="list-filters" id="' + kind + '-filters-form">' +
      selectField('country', 'Country', isMarket ? athleteCountries : raceCountries, choices.country) +
      (isMarket ? priceFields : selectField('tier', 'PTO tier', tiers, choices.tier) + selectField('type', 'Race type', types, choices.type)) +
      selectField('sort', 'Sort by', isMarket ? marketSorts : raceSorts, choices.sort) +
      '<p class="form-error" role="alert"></p><div class="list-filter-actions">' + button('Clear all', 'reset-filters', 'outline', kind, 'type="button"') +
      '<button class="button primary" type="submit">Apply</button></div></form>');
  }
  function applyFilters(kind, choices) {
    if (kind === 'market') {
      if (choices.min && choices.max && Number(choices.min) > Number(choices.max)) {
        throw Error('Minimum price must be at or below maximum price.');
      }
      marketFilters = choices;
      visibleAthletes = PAGE_SIZE;
    } else {
      raceFilters = choices;
    }
    dialog.close();
    render();
    document.querySelector('[data-action="' + kind + '-filters"]')?.focus({ preventScroll: true });
  }
  function renderRules() {
    showModal('How to play', '<div class="rules"><p><strong>⚡ Build your squad.</strong> A new team starts with ' +
      grams(data.rules.startingCarbs) + '. Buy a few athletes and rent other starters while you build. Own up to ' + data.rules.rosterPerDivision + ' in each division.</p>' +
      '<p><strong>📈 Grow your account.</strong> Everyone uses the same rank-based pricing curve. Wallet plus roster value determines your leaderboard position.</p>' +
      '<p><strong>🏁 Pick your starters.</strong> Lineups open ' + data.rules.raceWindowDays + ' days before race day. Pick up to ' +
      data.rules.lineupPerDivision + ' in each competing division. Owned starters are free. Rental prices depend on PTO rank and the field. Removing a rental before lock releases the fee.</p>' +
      '<p><strong>🏆 Score in carbs.</strong> Every finisher earns at least ' + grams(fantasyRaceScoring.finishMinimum) + '. A lineup can earn up to ' +
      grams(fantasyRaceScoring.lineupCap) + ' before rental costs. Athletes without a finish earn zero.</p>' +
      '<p><strong>Trade fees.</strong> Buying or selling an athlete costs ' + grams(tradeFee) + ' per transaction.</p>' +
      '<p><a class="text-link" href="/privacy.html">Privacy</a> · <a class="text-link" href="/terms.html">Community rules</a> · ' +
      '<a class="text-link" href="/account.html#support">Support</a></p></div>',
      button('Got it', 'close', 'primary'));
  }
  function featureHelp(topic) {
    const activeAthlete = dialog.open ? dialog.querySelector('.athlete-modal-info')?.dataset.athleteId : '';
    const help = {
      market: ['Athlete prices & movement', 'Rank #1 costs ' + grams(data.rules.topPrice) + '. Other prices use 95% PTO rank and 5% PTO performance points, with a floor of ' + grams(data.rules.minimumPrice) + '. Up and Down are the change posted by PTO. The price change appears after two snapshots have been imported.'],
      history: ['Reading athlete history', 'Rank #1 is best and appears at the top. Each point comes from a dated PTO ranking. The value chart estimates each point using today’s market formula. Open the ranking records to see the figures.'],
      team: ['Building your roster', 'There are ' + data.rules.rosterPerDivision + ' slots per division. Tap an empty slot to browse that division. Selling returns today’s market price. A verified pro’s extra slot is permanent.'],
      returns: ['Athlete profit & loss', 'Net combines the current market gain or loss since purchase, all your recorded race rewards for this athlete, and their locked rental costs. Tapping the athlete shows each number separately. The permanent pro slot has race returns only.'],
      leaderboard: ['Leaderboard ranking', 'Account value is your available carbs plus the current market value of your roster, including a verified pro spot. Buying or selling exchanges the same value between your wallet and roster.'],
      wallet: ['Available carbs', 'Spend your wallet on purchases and race rentals. Race points and claimed missions credit it. Saved rentals use available carbs right away, and removing them before the lock refunds the fee.'],
      lineup: ['Picking a race lineup', 'Pick up to ' + data.rules.lineupPerDivision + ' starters per competing division and save. Owned starters are free. Rental prices depend on the tier, PTO rank and strength relative to the field. Favorites cost more, and the rental fee still applies if they don’t finish. Saved lineups lock at the listed local start time.'],
      groups: ['Private groups & picks', 'Join by invitation or owner approval. Members can share saved picks early. At the race start, Group info shows the locked picks for every member.'],
      pros: ['Pro Briefing', 'Everyone can read. Only verified pros can write. Pre-race comments from top-100 starters also appear here.'],
      profile: ['Profile & pro settings', 'Your profile shows your player ID, wallet, linked athlete if verified, and claimable missions. Share your player ID with a group owner to receive an invitation.'],
      missions: ['Mission rewards', 'Each mission has three thresholds and each tier pays once. Earned tiers stay unlocked, and the badge counts missions with rewards ready to claim.']
    };
    let title;
    let body;
    if (topic === 'tiers') {
      title = 'Race scoring tiers';
      body = '<p>Each place starts ' + placeDrop + '% below the previous place’s unrounded payout. Rewards round up to whole carbs, with a ' +
        grams(fantasyRaceScoring.finishMinimum) + ' minimum for every finisher and a ' + grams(fantasyRaceScoring.lineupCap) +
        ' cap per lineup before rental fees.</p><div class="scoring-guide">' +
        ptoTierKeys.map(key => data.rules.raceTiers[key]).map(tier => '<div><strong>' + tier.name + '</strong><span>1st ' + currency(tier.winner) +
          ' per division</span></div>').join('') + '</div>';
    } else if (topic === 'scoring') {
      title = 'Payouts per division';
      const scoring = game.raceScoring(state, activeRace);
      body = (scoring.payouts ? '<p>These are the payouts that applied when this race was scored.</p>' :
        '<p>Base rewards drop ' + Math.round((1 - scoring.retention) * 100) + '% per place before rounding up. All finishers earn at least ' +
        grams(scoring.finishMinimum) + ' and athletes who DNF earn zero.</p>') + '<ol class="payout-list">' +
        Array.from({ length: scoring.payouts?.length ?? 12 }, (_, i) =>
          '<li><span>#' + (i + 1) + '</span>' + currency(placePayout(scoring, i + 1)) + '</li>').join('') + '</ol>' +
        (scoring.lineupCap ? '<p>Later finishers still score. If your lineup exceeds ' + grams(scoring.lineupCap) +
          ', rewards are scaled to the cap, with winner payouts and each finisher’s minimum protected when possible. Rental fees still apply.</p>' : '');
    } else {
      [title, body] = help[topic];
      body = '<p>' + body + '</p>';
    }
    replaceModal(() => showModal(title, body, activeAthlete ? button('Back to athlete', 'athlete', 'primary', activeAthlete) : button('Got it', 'close', 'primary')));
  }
  function tradeDialog(id) {
    if (!account) throw Error('Sign in with a confirmed account to trade.');
    const athlete = game.athletes[id];
    const selling = Boolean(game.owned(state, id));
    const price = game.price(state, athlete);
    const total = selling ? price - tradeFee : price + tradeFee;
    showModal((selling ? 'Sell ' : 'Buy ') + athleteName(athlete) + '?',
      '<p>Market value ' + grams(price) + ' · Trade fee ' + grams(tradeFee) + '</p><p><strong>' +
      (selling ? 'You receive ' : 'You pay ') + grams(total) + '</strong></p>',
      button('Cancel', 'close', 'outline') + button(selling ? 'Confirm sale' : 'Confirm purchase', selling ? 'sell' : 'buy', 'primary', id));
  }
  function settings() {
    const athlete = game.athletes[state.proAthleteId];
    showModal('Account settings', (athlete ? '<p class="settings-copy">Linked to <strong>' + athleteName(athlete) +
      '</strong>. Your pro spot is locked and counts toward team value.</p>' : '') +
      '<div class="settings-avatar">' + profileAvatar() + button('Change profile icon', 'profile-icons', 'outline') + '</div>' +
      (account ? '<p>' + (playerCode ? 'Player ID <strong>' + playerCode + '</strong> · ' : '') +
        '<a class="text-link" href="/account.html?settings=1">Manage sign-in or sign out</a></p><p><a class="text-link" href="/account.html?delete=1#delete-account">Delete account</a> · ' +
        '<a class="text-link" href="/privacy.html">Privacy</a> · <a class="text-link" href="/account.html#support">Support</a></p>' +
        (blockedUsers.length ? button('Blocked players', 'blocked-players', 'outline') : '') +
        (!athlete ? '<p>' + button('I am pro', 'pro-settings', 'settings-pro-link') + '</p>' : '') : ''),
      button('Done', 'close', 'primary'));
  }
  function chooseProfileIcon() {
    replaceModal(() => showModal('Profile icon', '<p>Choose the icon shown on your profile and leaderboard row.</p>' +
      '<div class="avatar-options">' + profileIcons.map(([symbol, label], index) =>
        button(symbol, 'save-profile-icon', 'outline', String(index), 'aria-label="' + label +
          '" aria-pressed="' + (profileIcon() === profileIcons[index]) + '" title="' + label + '"')).join('') + '</div>',
      button('Back to settings', 'settings', 'outline')));
  }
  function replaceModal(show) {
    if (dialog.open) dialog.close();
    show();
  }
  function proSettings() {
    const inbox = 'triathlonfantasy@gmail.com';
    const email = 'mailto:' + inbox + '?subject=' + encodeURIComponent('Pro verification request') + '&body=' +
      encodeURIComponent('Triathlon Fantasy player ID: ' + (playerCode ?? '') + '\nFull athlete name: \nPublic PTO profile link: ');
    replaceModal(() => showModal('Verify as a pro', '<ol><li>Find your public athlete profile in the <a class="text-link" href="https://stats.protriathletes.org/" target="_blank" rel="noopener">PTO rankings</a>.</li>' +
      '<li>Email your full athlete name, PTO profile link, and six-digit player ID to <strong>' + inbox + '</strong>.</li>' +
      '<li>Once the owner verifies your identity, your profile will show your linked athlete automatically.</li></ol>' +
      (playerCode ? '<p>Your player ID <strong>' + playerCode + '</strong></p>' :
        '<p>Wait for your player ID to appear in Settings before sending the request.</p>') +
      '<p><a class="text-link" href="' + escape(email) + '">Open verification email</a></p>', button('Back to settings', 'settings', 'outline')));
  }
  function athleteDialog(id) {
    const athlete = game.athletes[id];
    if (!athlete) return;
    const notes = [...community.notes(state)].filter(note => note.athleteId === id && raceById[note.raceId]);
    const upcoming = data.races.filter(race => race.entrants.includes(id) && !game.revealed(state, race));
    const previewForm = state.proAthleteId === id && upcoming.length ? '<form id="race-preview-form" class="modal-form vertical"><label>Race<select name="race">' +
      upcoming.map(race => '<option value="' + race.id + '">' + race.name + '</option>').join('') +
      '</select></label><label>How are you feeling before race day?<textarea name="body" maxlength="400" required></textarea></label>' +
      '<button class="button primary">Post race preview</button></form><p class="form-error" role="alert"></p>' : '';
    const metrics = game.athleteStats(state, id);
    const change = game.marketChange(state, athlete);
    const archive = ptoHistory?.athletes?.[athlete.ptoId]?.map(([dateIndex, rank, points]) =>
      ({ date: ptoHistory.dates[dateIndex], rank, points }));
    const personal = game.owned(state, id) || metrics.raceEarned || metrics.rentalSpent ?
      '<section class="athlete-returns"><div class="inline-heading"><h3>Your returns</h3>' + info('returns', 'How athlete returns are calculated') +
      '</div><dl><div><dt>Since buy</dt><dd>' + (metrics.tradeChange === null ? '—' : movement(metrics.tradeChange)) +
      '</dd></div><div><dt>Race rewards</dt><dd>' + currency(metrics.raceEarned) + '</dd></div><div><dt>Rental costs</dt><dd>' +
      currency(metrics.rentalSpent) + '</dd></div><div><dt>Net</dt><dd>' + movement(metrics.net) + '</dd></div></dl></section>' : '';
    showModal(athleteName(athlete), '<div class="athlete-modal-info" data-athlete-id="' + id + '">' +
      '<span>PTO rank #' + game.rank(state, athlete) + ' · ' +
      rankMovement(change.places) + '</span><strong>' + currency(game.price(state, athlete)) + '</strong></div>' +
      athleteHistory(game.history(state, athlete, archive), info('history', 'How to read the athlete charts')) + personal +
      '<div class="inline-heading"><h3>Race previews</h3>' + info('pros', 'About athlete race previews') + '</div>' + (notes.length ? notes.map(note =>
        '<article class="athlete-note"><strong>' + escape(raceById[note.raceId].name) + '</strong><p>' + escape(note.body) +
        '</p></article>').join('') : '<p class="muted">No race previews yet.</p>') + previewForm,
      button('Close', 'close', 'outline'));
  }
  function newGroup() {
    signedInCommunity();
    if (!communityAccepted) return communityRules();
    showModal('Create a private group', '<p>Invite managers or approve their join requests. Group members can chat and share lineups.</p>' +
      '<form id="new-group-form" class="modal-form"><label>Group name<input name="name" required minlength="3" maxlength="35" placeholder="Sunday Long Run"></label>' +
      '<button class="button primary">Create group</button></form><p class="form-error" role="alert"></p>');
  }
  function communityRules() {
    showModal('Community rules', '<p>Treat other players with respect. Abuse, threats, spam and sharing private information without permission are prohibited.</p>' +
      '<p><a class="text-link" href="/terms.html" target="_blank" rel="noopener">Read the full community rules</a></p>' +
      '<form id="community-terms" class="modal-form vertical"><label><input type="checkbox" required> I agree to the community rules</label>' +
      '<button class="button primary" type="submit">Agree and continue</button></form><p class="form-error" role="alert"></p>');
  }
  function messageOptions(id) {
    const channel = community.group(state, chatId);
    const message = channel?.messages.find(item => item.id === id);
    if (!message || message.senderId === state.id) return;
    showModal('Message options', '<form id="report-message" class="modal-form vertical">' +
      '<input type="hidden" name="groupId" value="' + escape(channel.id) + '"><input type="hidden" name="messageId" value="' + escape(id) + '">' +
      '<label>Reason<select name="reason"><option value="abuse">Harassment or abuse</option><option value="spam">Spam or scam</option>' +
      '<option value="privacy">Private information</option><option value="other">Other</option></select></label>' +
      '<label>Details (optional)<textarea name="detail" maxlength="400"></textarea></label><button class="button primary" type="submit">Report message</button>' +
      '</form><p class="form-error" role="alert"></p>', button('Block sender', 'block-player', 'outline', escape(message.senderId)));
  }
  function manageGroup() {
    const channel = community.group(state, chatId);
    if (!community.owner(state, channel)) return;
    const requests = channel.requests ?? [];
    const invites = channel.invites ?? [];
    replaceModal(() => showModal('Manage ' + escape(channel.name), '<h3>Join requests</h3>' +
      (requests.length ? requests.map(id => '<div class="membership-row">' + escape(community.manager(state, id)) +
        button('Approve', 'membership', 'mini primary', 'approve/' + escape(id)) + '</div>').join('') : '<p class="muted">No pending requests.</p>') +
      '<h3>Invitations</h3>' + invites.map(id => '<div class="membership-row">' + escape(community.manager(state, id)) + '</div>').join('') +
      '<form id="invite-form" class="modal-form"><label>Player ID<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required placeholder="6-digit player ID"></label>' +
      '<button class="button primary">Send invite</button></form><p class="form-error" role="alert"></p>', button('Done', 'close', 'outline')));
  }
  const actions = {
    'quick-division': division => {
      if (!quickRace?.divisions.includes(division)) return;
      quickDivision = division;
      quickLimit = 8;
      render();
      document.querySelector('.quick-tabs [aria-pressed="true"]')?.focus();
    },
    'quick-week': () => {
      history.replaceState(null, '', '#play');
      quickRace = null;
      quickMessage = '';
      render();
    },
    'quick-more': () => {
      quickLimit += 8;
      render();
    },
    'quick-pick': id => {
      if (game.raceState(state, quickRace) !== 'Open') throw Error('This race has started.');
      const picks = quickDrafts.get(quickRace.id);
      if (picks.includes(id)) quickDrafts.set(quickRace.id, picks.filter(item => item !== id));
      else {
        const division = game.athletes[id].division;
        if (picks.filter(item => game.athletes[item].division === division).length >= data.rules.lineupPerDivision) {
          throw Error('You can pick up to ' + data.rules.lineupPerDivision + ' per division. Remove a pick to add someone else.');
        }
        quickDrafts.set(quickRace.id, [...picks, id]);
      }
      quickMessage = '';
      render();
      document.querySelector('[data-action="quick-pick"][data-value="' + id + '"]')?.focus({ preventScroll: true });
    },
    'quick-save': async () => {
      const race = quickRace;
      const picks = quickDrafts.get(race.id);
      if (!account) {
        requestSignInForPicks(race, picks);
        return;
      }
      if (location.hash !== '#play/' + race.id) history.replaceState(null, '', '#play/' + race.id);
      await saveQuickLineup(race, picks);
    },
    rules: renderRules,
    info: featureHelp,
    settings: () => replaceModal(settings),
    'profile-icons': chooseProfileIcon,
    'save-profile-icon': value => {
      const index = Number(value);
      if (!Number.isInteger(index) || !profileIcons[index]) return;
      commit(next => { next.profileIcon = index; });
      render();
      replaceModal(settings);
    },
    'pro-settings': proSettings,
    'copy-replay-picks': async () => {
      const race = activeRace;
      if (race.id !== singaporeReplayId || !account) return;
      const picks = game.lineup(state, race).athleteIds;
      if (!picks.length) return;
      await navigator.clipboard.writeText(JSON.stringify({ uid: account.uid, picks }));
      notify('Replay picks copied for the owner console.');
    },
    athlete: id => replaceModal(() => athleteDialog(id)),
    'market-filters': () => filterDialog('market'),
    'race-filters': () => filterDialog('race'),
    'reset-filters': kind => applyFilters(kind, { ...(kind === 'market' ? emptyMarketFilters : emptyRaceFilters) }),
    'new-group': newGroup,
    'community-rules': communityRules,
    'message-options': messageOptions,
    'block-player': async target => {
      await signedInCommunity().setBlocked(target, true);
      dialog.close();
      notify('Sender blocked. Their messages are hidden.');
    },
    'blocked-players': () => replaceModal(() => showModal('Blocked players', blockedUsers.map(target =>
      '<div class="membership-row">' + escape(community.manager(state, target)) +
      button('Unblock', 'unblock-player', 'mini outline', escape(target)) + '</div>').join(''), button('Done', 'close', 'primary'))),
    'unblock-player': async target => {
      await signedInCommunity().setBlocked(target, false);
      dialog.close();
      notify('Player unblocked.');
    },
    'group-info': groupInfo,
    'manage-group': manageGroup,
    membership: async value => {
      const [action, target] = value.split('/');
      await signedInCommunity().join(chatId, action, target);
      if (dialog.open) dialog.close();
      notify(action === 'request' ? 'Join request sent.' : action === 'approve' ? 'Join request approved.' : 'You joined the group.');
    },
    'share-picks': async () => {
      if (!communityAccepted) return replaceModal(communityRules);
      const race = raceById[groupRaceId];
      const picks = game.lineup(state, race).athleteIds;
      if (!picks.length || game.raceState(state, race) !== 'Open') throw Error('Save a lineup during race week first.');
      const posts = community.messages(state, community.group(state, chatId));
      if (posts.some(post => post.senderId === state.id && post.raceId === race.id &&
        post.picks?.length === picks.length && post.picks.every(id => picks.includes(id)))) throw Error('You already shared these picks in this group.');
      await signedInCommunity().post(chatId, { raceId: race.id, picks });
      commit(next => { next.posts.push({ raceId: race.id, picks }); });
      dialog.close();
      notify('Saved lineup shared in this group.');
    },
    claim: id => {
      const reward = commit(next => missions.claim(next, id));
      render();
      notify('Mission reward claimed · +' + grams(reward));
    },
    close: () => dialog.close(),
    filter: value => {
      filter = value;
      visibleAthletes = PAGE_SIZE;
      render();
      document.querySelector('[data-action="filter"][aria-pressed="true"]')?.focus();
    },
    'shop-slot': value => {
      filter = value;
      query = '';
      marketFilters = { ...emptyMarketFilters };
      visibleAthletes = PAGE_SIZE;
      navigate('market');
    },
    'market-more': () => {
      const previous = visibleAthletes;
      visibleAthletes += PAGE_SIZE;
      const table = document.querySelector('#market-table');
      table.innerHTML = marketRows();
      table.querySelectorAll('.market-row .athlete-link')[previous]?.focus({ preventScroll: true });
    },
    trade: tradeDialog,
    buy: id => executeTrade(id, 'buy'),
    sell: id => executeTrade(id, 'sell'),
    pick: id => {
      if (game.raceState(state, activeRace) !== 'Open') throw Error('This lineup is locked.');
      if (draft.includes(id)) draft = draft.filter(item => item !== id);
      else {
        if (draft.filter(item => game.athletes[item].division === game.athletes[id].division).length >= data.rules.lineupPerDivision) {
          throw Error('Choose up to ' + data.rules.lineupPerDivision + ' athletes per division.');
        }
        draft.push(id);
      }
      render();
      document.querySelector('[data-action="pick"][data-value="' + id + '"]')?.focus({ preventScroll: true });
    },
    'save-lineup': async () => {
      const race = activeRace;
      const picks = [...draft];
      if (!account) {
        requestSignInForPicks(race, picks);
        return;
      }
      await saveRaceLineup(race, picks);
      quickDrafts.set(race.id, picks);
    },
  };
  function requestSignInForPicks(race, picks) {
    if (game.raceState(state, race) !== 'Open') throw Error('This race has already locked.');
    if (!picks.length) throw Error('Choose at least one athlete before saving.');
    localStorage.setItem(quickDraftKey, JSON.stringify({ raceId: race.id, picks }));
    location.href = '/account.html?play=1';
  }
  async function saveQuickLineup(race, picks) {
    quickMessage = '';
    try {
      await saveRaceLineup(race, picks);
      if (pendingQuick?.raceId === race.id) {
        localStorage.removeItem(quickDraftKey);
        pendingQuick = null;
      }
    } catch (error) {
      quickMessage = error.message;
      render();
    }
  }
  async function saveRaceLineup(race, picks) {
    if (savingLineups.has(race.id)) return;
    const delta = commit(next => {
      const cost = game.saveLineup(next, race, picks);
      next.pendingRaceSync = [...new Set([...next.pendingRaceSync, race.id])];
      return cost;
    });
    savingLineups.add(race.id);
    render();
    const groups = community.groups(state).filter(room => community.member(state, room)).map(room => room.id);
    try {
      await online.saveLineup(groups, race.id, game.lineup(state, race).athleteIds);
      commit(next => { next.pendingRaceSync = next.pendingRaceSync.filter(id => id !== race.id); });
    } catch {
      throw Error('Your picks are saved on this browser. Save again before the lock to submit them for Top 3 picks.');
    } finally {
      savingLineups.delete(race.id);
      render();
    }
    notify(delta > 0 ? 'Lineup saved · ' + grams(delta) + ' spent on rentals' : delta < 0 ? 'Lineup saved · ' + grams(-delta) + ' released' : 'Lineup saved.');
  }
  function executeTrade(id, type) {
    const amount = commit(next => game.trade(next, id, type));
    dialog.close();
    render();
    notify(athleteLabel(game.athletes[id]) + (type === 'buy' ? ' joined for ' : ' sold for ') + grams(amount) + '.');
  }
  function cloudMessage(error) {
    return error.code === 'permission-denied' ? 'Firestore denied this action. Check the published rules or your group permissions.' :
      error.message || 'Could not reach the shared game.';
  }
  function reportCloudError(error) {
    cloudError = cloudMessage(error);
    if (page === 'chat') notify(cloudError);
  }
  function signedInCommunity() {
    if (!account) throw Error('Sign in with a confirmed account to join groups.');
    if (!online || !playerCode) throw Error(cloudError || 'Your player ID is still loading.');
    return online;
  }
  function displayActionError(error) {
    const formError = dialog.open && dialog.querySelector('.form-error');
    if (formError) formError.textContent = cloudMessage(error);
    else notify(cloudMessage(error));
  }
  dialog.addEventListener('close', () => modalReturnFocus?.focus());
  document.addEventListener('click', async event => {
    const control = event.target.closest('[data-action]');
    if (!control || control.disabled) return;
    try {
      await actions[control.dataset.action]?.(control.dataset.value);
    } catch (error) {
      if (dialog.open) dialog.close();
      notify(cloudMessage(error));
    }
  });
  document.addEventListener('input', event => {
    if (event.target.id === 'chat-search') {
      chatQuery = event.target.value;
      document.querySelector('#chat-groups').innerHTML = chatGroups();
      return;
    }
    if (event.target.id !== 'athlete-search') return;
    query = event.target.value;
    visibleAthletes = PAGE_SIZE;
    document.querySelector('#market-table').innerHTML = marketRows();
  });
  document.addEventListener('change', event => {
    if (event.target.id !== 'group-race') return;
    groupRaceId = event.target.value;
    const details = document.querySelector('#member-info');
    details.innerHTML = memberPanel(community.group(state, chatId));
    details.querySelector('#group-race').focus();
    void loadGroupLineups(community.group(state, chatId));
  });
  const formActions = {
    'community-terms': async () => {
      await signedInCommunity().acceptTerms();
      dialog.close();
      notify('Community rules accepted.');
    },
    'report-message': async fields => {
      await signedInCommunity().reportMessage(fields.get('groupId'), fields.get('messageId'), fields.get('reason'), fields.get('detail').trim());
      dialog.close();
      notify('Report sent to moderation.');
    },
    'market-filters-form': fields => applyFilters('market', Object.fromEntries(fields)),
    'race-filters-form': fields => applyFilters('race', Object.fromEntries(fields)),
    'chat-form': async fields => {
      const body = fields.get('message').trim();
      if (!body) return;
      await signedInCommunity().post(chatId, { body });
      const input = document.querySelector('#chat-form input');
      if (input?.value.trim() === body) input.value = '';
      input?.focus({ preventScroll: true });
    },
    'new-group-form': async fields => {
      const id = await signedInCommunity().create(fields.get('name'));
      dialog.close();
      navigate('chat', id);
      notify('Private group created.');
    },
    'invite-form': async fields => {
      await signedInCommunity().invite(chatId, fields.get('code').trim());
      dialog.close();
      notify('Invitation sent.');
    },
    'race-preview-form': fields => {
      const race = raceById[fields.get('race')];
      commit(next => community.preview(next, race, fields.get('body')));
      replaceModal(() => athleteDialog(state.proAthleteId));
    }
  };
  document.addEventListener('submit', async event => {
    const handle = formActions[event.target.id];
    if (!handle) return;
    event.preventDefault();
    const inputs = new FormData(event.target);
    if (event.submitter) event.submitter.disabled = true;
    try { await handle(inputs); }
    catch (error) { displayActionError(error); }
    finally { if (event.submitter) event.submitter.disabled = false; }
  });
  window.addEventListener('hashchange', openPage);
  document.addEventListener('visibilitychange', markOpenChatRead);
  setInterval(() => {
    creditOfficialResults();
    void checkQuickResults();
    if (data.races.map(race => game.raceState(state, race)).join('/') === raceStatuses) return;
    if (game.revealed(state, activeRace)) draft = [...game.lineup(state, activeRace).athleteIds];
    const message = document.querySelector('#chat-form input')?.value;
    render();
    const input = document.querySelector('#chat-form input');
    if (input && message) input.value = message;
  }, 1000);
  creditOfficialResults();
  if (firebase) {
    online = connectCommunity(firebase, account, ({ groups, players, pros, termsAccepted, blocked }) => {
      const previousPro = state.proAthleteId;
      state.groups = groups;
      state.players = players;
      proLinks = pros;
      communityAccepted = termsAccepted;
      blockedUsers = blocked;
      const athleteId = pros.get(state.id);
      state.proAthleteId = game.athletes[athleteId] ? athleteId : undefined;
      if (state.proAthleteId && state.owned.some(item => item.athleteId === state.proAthleteId)) {
        state.owned = state.owned.filter(item => item.athleteId !== state.proAthleteId);
      }
      if (playerCode && previousPro !== state.proAthleteId) {
        void online.summary(accountName, game.totalValue(state), state.profileIcon ?? 0).catch(reportCloudError);
      }
      if (page === 'chat') {
        const composer = document.querySelector('#chat-form input');
        const message = composer?.value;
        const focusId = document.activeElement?.id;
        const keepTyping = composer && composer === document.activeElement;
        render();
        const nextComposer = document.querySelector('#chat-form input');
        if (nextComposer && message) nextComposer.value = message;
        if (keepTyping) nextComposer?.focus({ preventScroll: true });
        if (focusId === 'chat-search') document.querySelector('#chat-search')?.focus({ preventScroll: true });
      } else if (['leaderboard', 'profile'].includes(page) || previousPro !== state.proAthleteId) render();
      else updateNotificationBadges();
      markOpenChatRead();
    }, reportCloudError);
    if (account) {
      void registerPlayer(firebase, account.uid, accountName, game.totalValue(state), state.profileIcon ?? 0).then(code => {
        playerCode = code;
        if (page === 'profile' || page === 'chat') render();
        return online.summary(accountName, game.totalValue(state), state.profileIcon ?? 0);
      }).catch(reportCloudError);
    }
  }
  openPage();
  if (page === 'play' && pendingQuick && new URLSearchParams(location.search).has('resume')) {
    const race = raceById[pendingQuick.raceId];
    if (!account || !race) {
      quickMessage = 'Your picks are still in this browser. Sign in again or refresh to finish saving them.';
      render();
    } else {
      history.replaceState(null, '', '/#play/' + race.id);
      if (game.raceState(state, race) === 'Open' && quickDrafts.get(race.id)?.length) {
        void saveQuickLineup(race, quickDrafts.get(race.id));
      } else {
        quickMessage = 'This race has already locked or your picks are no longer available.';
        localStorage.removeItem(quickDraftKey);
        pendingQuick = null;
        render();
      }
    }
  }
}
