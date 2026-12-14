import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { decodeCatalog, encodeCatalog } from '../public/catalog-storage.js';

const [projectId, uid, apply] = process.argv.slice(2);
if (!projectId || !uid || uid.includes('/') || (apply && apply !== '--apply')) {
  throw Error('Usage: node admin/delete-account.mjs PROJECT_ID FIREBASE_UID [--apply]');
}

const app = initializeApp({ projectId, credential: applicationDefault() });
const db = getFirestore(app);
const auth = getAuth(app);
const ticketRef = db.doc('accountDeletionRequests/' + uid);
const [ticket, owner] = await Promise.all([ticketRef.get(), db.doc('private/owner').get()]);
if (!ticket.exists) throw Error('There is no deletion request for this account.');
if (owner.data()?.uid === uid) throw Error('Transfer ownership before deleting the owner account.');
const email = ticket.data().email;
const user = await auth.getUser(uid).catch(error => {
  if (error.code !== 'auth/user-not-found') throw error;
});
if (user && user.email !== email) throw Error('The requested email no longer matches the account. Verify the request before continuing.');
if (!apply) {
  console.log('Verified queued deletion for ' + uid + '. Add --apply after reviewing the request.');
  process.exit(0);
}
if (user) {
  await auth.updateUser(uid, { disabled: true });
  await auth.revokeRefreshTokens(uid);
}

async function eraseMatching(collection, field, value) {
  while (true) {
    const records = (await collection.where(field, '==', value).limit(200).get()).docs;
    if (!records.length) return;
    const batch = db.batch();
    for (const record of records) batch.delete(record.ref);
    await batch.commit();
  }
}

const memberships = db.collection('chatMemberships');
const groups = db.collection('chatGroups');
for (const group of (await groups.get()).docs) {
  if (group.data().owner === uid) {
    const remaining = (await memberships.where('groupId', '==', group.id).where('status', '==', 'member').get())
      .docs.find(record => record.data().uid !== uid);
    if (remaining) await group.ref.update({ owner: remaining.data().uid });
    else {
      await eraseMatching(memberships, 'groupId', group.id);
      await db.recursiveDelete(group.ref);
      continue;
    }
  }
  await eraseMatching(group.ref.collection('messages'), 'senderId', uid);
  await eraseMatching(group.ref.collection('lineups'), 'uid', uid);
  const players = await memberships.where('groupId', '==', group.id).where('uid', '==', uid).get();
  for (const member of players.docs) await member.ref.delete();
}
await eraseMatching(groups.doc('pro-briefing').collection('messages'), 'senderId', uid);
await eraseMatching(db.collection('chatReports'), 'reporter', uid);
await eraseMatching(db.collection('chatReports'), 'sender', uid);
await eraseMatching(db.collection('supportRequests'), 'uid', uid);
await eraseMatching(db.collection('playerCodes'), 'uid', uid);
await eraseMatching(memberships, 'uid', uid);
const catalogRef = db.doc('site/catalog');
const raceIds = await db.runTransaction(async transaction => {
  const record = (await transaction.get(catalogRef)).data();
  if (!record) return [];
  const catalog = decodeCatalog(record.json);
  const affected = catalog.races.filter(race => race.topPicks?.some(entry => entry.id === uid));
  if (affected.length) {
    for (const race of affected) race.topPicks = race.topPicks.filter(entry => entry.id !== uid);
    transaction.update(catalogRef, { json: encodeCatalog(catalog), revision: record.revision + 1 });
  }
  return catalog.races.map(race => race.id);
});
for (let offset = 0; offset < raceIds.length; offset += 200) {
  const refs = raceIds.slice(offset, offset + 200).map(id => db.doc('raceWindows/' + id + '/entries/' + uid));
  const raceEntries = (await db.getAll(...refs)).filter(record => record.exists);
  if (!raceEntries.length) continue;
  const batch = db.batch();
  for (const record of raceEntries) batch.delete(record.ref);
  await batch.commit();
}
await Promise.all([
  db.recursiveDelete(db.doc('players/' + uid)),
  db.doc('profiles/' + uid).delete(),
  db.doc('communityPolicies/' + uid).delete(),
  db.doc('chatSuspensions/' + uid).delete(),
  db.doc('proLinks/' + uid).delete()
]);
if (user) await auth.deleteUser(uid);
console.log('Account data deleted. Send a completion confirmation to ' + email + '.');
console.log('Keep the request until the confirmation is sent, then remove it from Firestore.');
