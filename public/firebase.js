import { decodeCatalog, encodeCatalog } from './catalog-storage.js';
import { singaporeReplayId } from './singapore-replay.js';

const sdkRoot = 'https://www.gstatic.com/firebasejs/13.4.0/';
const connections = new Map();

export function connectFirebase(name = '[DEFAULT]') {
  if (!connections.has(name)) connections.set(name, openConnection(name));
  return connections.get(name);
}

async function openConnection(name) {
  const response = await fetch('/firebase-config.json', { cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw Error('Firebase configuration could not be loaded.');
  const config = await response.json();
  if (Object.keys(config).length === 0) return null;
  for (const key of ['apiKey', 'authDomain', 'projectId', 'appId']) {
    if (typeof config[key] !== 'string' || !config[key].trim()) {
      throw Error('Firebase configuration is missing ' + key + '.');
    }
  }
  const [core, authApi, dbApi] = await Promise.all(['app', 'auth', 'firestore'].map(
    name => import(sdkRoot + 'firebase-' + name + '.js')
  ));
  const app = core.initializeApp(config, name);
  const auth = name === '[DEFAULT]' ? authApi.getAuth(app) : authApi.initializeAuth(app, {
    persistence: [authApi.browserSessionPersistence, authApi.inMemoryPersistence]
  });
  return { authApi, dbApi, auth, db: dbApi.getFirestore(app) };
}

export async function registerProfile(firebase, user) {
  const { dbApi, db } = firebase;
  const token = await user.getIdTokenResult();
  if (token.claims.email_verified !== true || !user.email) return;
  const profile = dbApi.doc(db, 'profiles', user.uid);
  await dbApi.runTransaction(db, async transaction => {
    if ((await transaction.get(profile)).exists()) return;
    transaction.set(profile, {
      displayName: (user.displayName || '').slice(0, 80),
      email: user.email,
      provider: token.signInProvider,
      createdAt: dbApi.serverTimestamp()
    });
  });
}

export async function readCatalog(firebase, requireServer = false) {
  const { dbApi, db } = firebase;
  const ref = dbApi.doc(db, 'site', 'catalog');
  const snapshot = await (requireServer ? dbApi.getDocFromServer(ref) : dbApi.getDoc(ref));
  if (!snapshot.exists()) return null;
  const catalog = snapshot.data();
  return { data: decodeCatalog(catalog.json), revision: catalog.revision };
}

export async function checkOwner(firebase, user) {
  if (!user?.emailVerified) return false;
  const token = await user.getIdTokenResult();
  if (token.signInProvider !== 'password' || token.claims.email_verified !== true) return false;
  const { dbApi, db } = firebase;
  try {
    const snapshot = await dbApi.getDocFromServer(dbApi.doc(db, 'private', 'owner'));
    return snapshot.exists() && snapshot.data().uid === user.uid;
  } catch (error) {
    if (error.code === 'permission-denied') return false;
    throw error;
  }
}

export async function collectRaceLineups(firebase, raceId) {
  const { dbApi: api, db } = firebase;
  const submitted = await api.getDocsFromServer(api.collection(db, 'raceWindows', raceId, 'entries'));
  const lineups = new Map(submitted.docs.map(record => [record.id, record.data().picks]));
  if (raceId !== singaporeReplayId) return lineups;
  const groups = await api.getDocsFromServer(api.collection(db, 'chatGroups'));
  const legacy = await Promise.all(groups.docs.map(group => api.getDocsFromServer(api.query(
    api.collection(group.ref, 'lineups'), api.where('raceId', '==', raceId)))));
  const recovered = new Map();
  for (const snapshot of legacy) {
    for (const entry of snapshot.docs) {
      const { uid, picks } = entry.data();
      if (lineups.has(uid)) continue;
      const key = Array.isArray(picks) ? [...picks].sort().join('/') : '';
      const previous = recovered.get(uid);
      if (!previous) recovered.set(uid, { key, picks });
      else if (previous.key !== key) previous.conflict = true;
    }
  }
  for (const [uid, entry] of recovered) if (!entry.conflict) lineups.set(uid, entry.picks);
  return lineups;
}

export async function publishCatalog(firebase, data, revision) {
  const { auth, db, dbApi } = firebase;
  const ref = dbApi.doc(db, 'site', 'catalog');
  const uid = auth.currentUser.uid;
  const json = encodeCatalog(data);
  if (new TextEncoder().encode(json).length > 300000) throw Error('The catalog exceeds 300 KB.');
  return dbApi.runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    const currentRevision = snapshot.exists() ? snapshot.data().revision : 0;
    if (currentRevision !== revision) throw Error('Another session published changes. Reload the catalog before publishing.');
    const next = revision + 1;
    transaction.set(ref, { json, revision: next, updatedBy: uid, updatedAt: dbApi.serverTimestamp() });
    const previousRaces = snapshot.exists() ? decodeCatalog(snapshot.data().json).races : [];
    const official = data.races.filter(race => race.lineupSource === 'official' && race.startConfirmed &&
      race.ptoStatus === 'confirmed' && (!race.archived || race.resultsConfirmed));
    const nextIds = new Set(official.map(race => race.id));
    for (const race of previousRaces) {
      if (race.lineupSource === 'official' && !nextIds.has(race.id)) transaction.delete(dbApi.doc(db, 'raceWindows', race.id));
    }
    for (const race of official) {
      transaction.set(dbApi.doc(db, 'raceWindows', race.id), { start: dbApi.Timestamp.fromMillis(Date.parse(race.start)) });
    }
    return next;
  });
}

export const verificationSettings = (savingPicks = false) => ({
  url: new URL('/account.html?verified=1' + (savingPicks ? '&play=1' : ''), location.origin).href
});

export function authMessage(error) {
  const messages = {
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/invalid-credential': 'That email and password combination could not be signed in.',
    'auth/wrong-password': 'That email and password combination could not be signed in.',
    'auth/user-not-found': 'That email and password combination could not be signed in.',
    'auth/email-already-in-use': 'This email is already registered. Sign in or reset your password.',
    'auth/weak-password': 'Choose a password that meets the project’s password policy.',
    'auth/operation-not-allowed': 'This sign-in method is disabled in Firebase Authentication.',
    'auth/unauthorized-domain': 'Add this site’s domain in Firebase Authentication → Settings → Authorized domains.',
    'auth/invalid-continue-uri': 'The verification link’s return URL is invalid.',
    'auth/unauthorized-continue-uri': 'Add this site’s domain to Firebase Authorized domains before sending verification.',
    'auth/popup-blocked': 'Allow popups for Triathlon Fantasy and try Google sign-in again.',
    'auth/popup-closed-by-user': 'Google sign-in was closed.',
    'auth/cancelled-popup-request': 'The previous Google sign-in window was replaced.',
    'auth/account-exists-with-different-credential': 'Sign in using the method already linked to this email.',
    'auth/credential-already-in-use': 'This sign-in method is already linked to another account.',
    'auth/provider-already-linked': 'Password sign-in is already available on this account.',
    'auth/requires-recent-login': 'Sign in again before changing your sign-in methods.',
    'auth/network-request-failed': 'Could not reach Firebase. Check your connection and try again.',
    'auth/too-many-requests': 'Too many attempts. Try again later.'
  };
  return messages[error.code] ?? 'Firebase could not complete this action. Check the connection and project settings.';
}

