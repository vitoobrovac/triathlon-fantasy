export const proRoom = { id: 'pro-briefing', name: 'Pro Briefing', symbol: '🎙️', access: 'pros', messages: [] };

export async function registerPlayer(firebase, uid, name, value, icon) {
  const { dbApi: api, db } = firebase;
  const player = api.doc(db, 'players', uid);
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
    const result = await api.runTransaction(db, async tx => {
      const current = await tx.get(player);
      if (current.exists()) return current.data().code;
      const claim = api.doc(db, 'playerCodes', code);
      if ((await tx.get(claim)).exists()) return null;
      tx.set(claim, { uid });
      tx.set(player, { name, code, value, icon });
      return code;
    });
    if (result) return result;
  }
  throw Error('Could not reserve a player ID. Refresh to try again.');
}

export function connectCommunity(firebase, account, update, report) {
  const { dbApi: api, db } = firebase;
  const uid = account?.uid;
  const groups = new Map(), players = new Map(), pros = new Map();
  const inbox = new Map(), privateListeners = new Map(), readThrough = new Map();
  const blocked = new Set();
  let termsAccepted = false;
  let mine = [];
  let roster = [];
  let messages = [];
  let roomId = proRoom.id;
  let stopRoom = () => {};
  const rows = snapshot => snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  const membership = (groupId, person) => api.doc(db, 'chatMemberships', groupId + '_' + person);
  const messageQuery = id => api.query(api.collection(db, 'chatGroups', id, 'messages'), api.orderBy('createdAt', 'desc'), api.limit(100));
  const reads = uid ? api.collection(db, 'players', uid, 'chatReads') : null;
  const listen = (source, next) => api.onSnapshot(source, next, report);
  const membershipQuery = (...filters) => api.query(api.collection(db, 'chatMemberships'), ...filters);
  const status = (groupId, person) => ({ groupId, uid: person });
  const messageRows = snapshot => rows(snapshot).reverse().map(message => ({
    ...message, createdAt: message.createdAt?.toMillis(), readTime: message.createdAt ?
      message.createdAt.seconds * 1000000 + Math.floor(message.createdAt.nanoseconds / 1000) : 0,
    name: players.get(message.senderId)?.name ?? 'Player'
  }));
  function watchInbox() {
    const joined = new Set(mine.filter(item => item.status === 'member').map(item => item.groupId));
    for (const [id, stop] of privateListeners) {
      if (!joined.has(id)) {
        stop();
        privateListeners.delete(id);
        inbox.delete(id);
        readThrough.delete(id);
      }
    }
    for (const id of joined) {
      if (!privateListeners.has(id)) privateListeners.set(id, listen(messageQuery(id), snapshot => {
        inbox.set(id, messageRows(snapshot));
        emit();
      }));
    }
  }
  const emit = () => {
    const rooms = [...groups.values()].map(group => {
      const people = group.id === roomId ? roster : mine.filter(item => item.groupId === group.id);
      return { ...group, symbol: '💬', access: 'private', memberIds: people.filter(p => p.status === 'member').map(p => p.uid),
        invites: people.filter(p => p.status === 'invited').map(p => p.uid), requests: people.filter(p => p.status === 'requested').map(p => p.uid),
        messages: (inbox.get(group.id) ?? []).filter(message => !blocked.has(message.senderId)),
        unread: (inbox.get(group.id) ?? []).filter(message => message.senderId !== uid && !blocked.has(message.senderId) &&
          message.readTime > (readThrough.get(group.id) ?? 0)).length };
    });
    update({ groups: [{ ...proRoom, messages: roomId === proRoom.id ? messages.filter(message => !blocked.has(message.senderId)) : [] },
      ...rooms], players: [...players.values()], pros, termsAccepted, blocked: [...blocked] });
  };
  function watchRoom(id) {
    stopRoom();
    roomId = id;
    messages = [];
    roster = mine.filter(item => item.groupId === id);
    const stops = [];
    const roomOwner = groups.get(id)?.owner === uid && Boolean(uid);
    if (id === proRoom.id) {
      stops.push(listen(messageQuery(id), snapshot => {
        messages = messageRows(snapshot);
        emit();
      }));
    } else if (roster.some(item => item.status === 'member')) {
      const filters = [api.where('groupId', '==', id)];
      if (!roomOwner) filters.push(api.where('status', '==', 'member'));
      stops.push(listen(membershipQuery(...filters), snapshot => { roster = rows(snapshot); emit(); }));
    }
    stopRoom = () => stops.forEach(stop => stop());
    emit();
  }
  if (uid) {
    listen(api.doc(db, 'communityPolicies', uid), snapshot => {
      termsAccepted = snapshot.data()?.version === 1;
      emit();
    });
    listen(api.collection(db, 'players', uid, 'blocked'), snapshot => {
      blocked.clear();
      for (const record of rows(snapshot)) blocked.add(record.id);
      emit();
    });
    listen(reads, snapshot => {
      for (const read of rows(snapshot)) readThrough.set(read.id, Math.max(read.through, readThrough.get(read.id) ?? 0));
      emit();
    });
    listen(api.collection(db, 'players'), snapshot => {
      players.clear();
      for (const player of rows(snapshot)) players.set(player.id, player);
      emit();
    });
    listen(api.collection(db, 'proLinks'), snapshot => {
      pros.clear();
      for (const link of rows(snapshot)) pros.set(link.id, link.athleteId);
      emit();
    });
    listen(api.collection(db, 'chatGroups'), snapshot => {
      const previousOwner = groups.get(roomId)?.owner;
      groups.clear();
      for (const group of rows(snapshot)) groups.set(group.id, group);
      if (previousOwner !== groups.get(roomId)?.owner) watchRoom(roomId);
      else emit();
    });
    listen(membershipQuery(api.where('uid', '==', uid)), snapshot => {
      const previous = mine.find(item => item.groupId === roomId)?.status;
      mine = rows(snapshot);
      watchInbox();
      if (previous !== mine.find(item => item.groupId === roomId)?.status) watchRoom(roomId);
      else emit();
    });
  }
  return {
    watchRoom,
    acceptTerms() {
      return api.setDoc(api.doc(db, 'communityPolicies', uid), { version: 1, acceptedAt: api.serverTimestamp() });
    },
    setBlocked(target, value) {
      const ref = api.doc(db, 'players', uid, 'blocked', target);
      return value ? api.setDoc(ref, { createdAt: api.serverTimestamp() }) : api.deleteDoc(ref);
    },
    reportMessage(groupId, messageId, reason, detail) {
      const source = groupId === proRoom.id ? messages : inbox.get(groupId);
      const post = source?.find(message => message.id === messageId);
      if (!post) throw Error('This message is no longer available.');
      return api.addDoc(api.collection(db, 'chatReports'), { groupId, messageId, reason, detail,
        sender: post.senderId, excerpt: post.body ?? 'Shared lineup', reporter: uid, createdAt: api.serverTimestamp() });
    },
    async markRead(id) {
      if (!reads || id === proRoom.id) return;
      const through = inbox.get(id)?.filter(message => message.readTime).at(-1)?.readTime ?? 0;
      const previous = readThrough.get(id) ?? 0;
      if (through <= previous) return;
      readThrough.set(id, through);
      emit();
      try {
        const ref = api.doc(reads, id);
        await api.runTransaction(db, async tx => {
          const current = await tx.get(ref);
          if (through > (current.data()?.through ?? 0)) tx.set(ref, { through });
        });
      } catch (error) {
        if (readThrough.get(id) === through) readThrough.set(id, previous);
        throw error;
      }
    },
    async create(name) {
      name = name.trim();
      if (name.length < 3 || name.length > 35) throw Error('Use a group name between 3 and 35 characters.');
      const group = api.doc(api.collection(db, 'chatGroups'));
      const batch = api.writeBatch(db);
      batch.set(group, { name, owner: uid });
      batch.set(membership(group.id, uid), { ...status(group.id, uid), status: 'member' });
      await batch.commit();
      return group.id;
    },
    async join(groupId, action, target = uid) {
      const ref = membership(groupId, target);
      if (action === 'request') await api.setDoc(ref, { ...status(groupId, uid), status: 'requested' });
      if (action === 'accept' || action === 'approve') await api.updateDoc(ref, { status: 'member' });
    },
    async invite(groupId, code) {
      const claim = await api.getDoc(api.doc(db, 'playerCodes', code));
      if (!claim.exists()) throw Error('No player has that ID.');
      const target = claim.data().uid;
      await api.setDoc(membership(groupId, target), { ...status(groupId, target), status: 'invited' });
    },
    async post(groupId, content) {
      await api.addDoc(api.collection(db, 'chatGroups', groupId, 'messages'), {
        ...content, senderId: uid, createdAt: api.serverTimestamp(),
        ...(groupId === proRoom.id && pros.has(uid) ? { athleteId: pros.get(uid) } : {})
      });
    },
    async saveLineup(groupIds, raceId, picks) {
      const batch = api.writeBatch(db);
      batch.set(api.doc(db, 'raceWindows', raceId, 'entries', uid), { picks });
      for (const groupId of groupIds) batch.set(api.doc(db, 'chatGroups', groupId, 'lineups', raceId + '_' + uid), { uid, raceId, picks });
      await batch.commit();
    },
    async loadLineups(groupId, raceId) {
      const query = api.query(api.collection(db, 'chatGroups', groupId, 'lineups'), api.where('raceId', '==', raceId));
      return Object.fromEntries(rows(await api.getDocs(query)).map(item => [item.uid, item.picks]));
    },
    summary(name, value, icon) {
      return api.updateDoc(api.doc(db, 'players', uid), { name, value, icon });
    }
  };
}
