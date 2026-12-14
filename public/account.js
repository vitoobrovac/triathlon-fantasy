import { authMessage, connectFirebase, registerProfile, verificationSettings } from './firebase.js';

const byId = id => document.getElementById(id);
const form = byId('email-form');
const status = byId('account-status');
let register = true;
let signingUp = false;
const nameInput = form.elements.namedItem('name');
const query = new URLSearchParams(location.search);
const managing = query.has('settings') || query.has('delete') || location.hash === '#support';
const savingPicks = query.has('play');
const verificationLink = () => verificationSettings(savingPicks);
byId('account-title').textContent = managing ? 'Account settings' : savingPicks ? 'Sign in to save your picks' : 'Sign in';
if (savingPicks) byId('support').hidden = true;

function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle('portal-error', error);
}

function selectMode(value) {
  register = value;
  byId('name-row').hidden = !value;
  nameInput.required = value;
  nameInput.setCustomValidity('');
  byId('reset-password').hidden = value;
  byId('email-submit').textContent = value ? 'Create account' : 'Log in';
  form.elements.password.autocomplete = value ? 'new-password' : 'current-password';
  form.elements.password.minLength = value ? 6 : 1;
  for (const [id, active] of [['mode-register', value], ['mode-login', !value]]) {
    byId(id).classList.toggle('selected', active);
    byId(id).setAttribute('aria-pressed', active);
  }
}

async function initialize() {
  const firebase = await connectFirebase();
  if (!firebase) {
    message('Sign-in is unavailable until a Firebase project is configured.');
    return;
  }
  const { auth, authApi, db, dbApi } = firebase;
  const deleteForm = byId('delete-request');
  const deleteStatus = byId('delete-request-status');

  function showUser(user) {
    byId('signed-out').hidden = Boolean(user);
    byId('signed-in').hidden = !user;
    byId('pending').hidden = !user || user.emailVerified;
    byId('open-game').hidden = !user?.emailVerified;
    byId('account-email').textContent = user?.email ?? '';
    byId('account-uid').textContent = user?.uid ?? '';
    byId('account-actions').hidden = !managing && Boolean(user?.emailVerified);
    byId('account-uid-row').hidden = !managing;
    byId('owner-password').hidden = !query.has('settings') || !user?.emailVerified || !user.email ||
      user.providerData.some(provider => provider.providerId === 'password');
    byId('delete-account').hidden = !query.has('delete');
    byId('support-form').hidden = !user?.emailVerified;
    if (!user?.emailVerified) byId('support-status').textContent = '';
    deleteForm.hidden = true;
    deleteStatus.textContent = '';
    if (query.has('delete') && user?.email) {
      void dbApi.getDoc(dbApi.doc(db, 'accountDeletionRequests', user.uid)).then(snapshot => {
        if (auth.currentUser?.uid !== user.uid) return;
        deleteForm.hidden = snapshot.exists();
        if (snapshot.exists()) deleteStatus.textContent = 'Your deletion request is pending.';
      }).catch(() => { deleteStatus.textContent = 'Deletion requests are temporarily unavailable. Try again after refreshing.'; });
    }
  }

  async function verified(user) {
    showUser(user);
    message('You’re signed in with a confirmed email.');
    try {
      await registerProfile(firebase, user);
    } catch (error) {
      if (auth.currentUser?.uid === user.uid) {
        message('Signed in, but your Firestore profile could not be saved. Check the project’s Firestore rules.', true);
      }
    }
    if (!managing && auth.currentUser?.uid === user.uid) {
      location.replace(savingPicks ? '/?resume=1#play' : '/#play');
    }
  }

  authApi.onAuthStateChanged(auth, user => {
    showUser(user);
    if (signingUp) return;
    if (user?.emailVerified) void verified(user);
    else if (user) message('Confirm the link in your inbox, then return here.');
    else message(new URLSearchParams(location.search).has('delete') ? 'Sign in to the account you want to delete.' : 'Create an account or log in.');
  });

  async function run(control, action) {
    control.disabled = true;
    try {
      await action();
    } catch (error) {
      message(authMessage(error), true);
    } finally {
      control.disabled = false;
    }
  }

  byId('mode-register').onclick = () => selectMode(true);
  byId('mode-login').onclick = () => selectMode(false);
  selectMode(query.has('signup'));
  byId('email-options').open = query.has('signup') || query.has('settings') || query.has('delete');

  form.addEventListener('submit', event => {
    event.preventDefault();
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    const displayName = nameInput.value.trim();
    const create = register;
    if (create && !displayName) {
      nameInput.setCustomValidity('Enter the name to show on the leaderboard.');
      nameInput.reportValidity();
      return;
    }
    void run(byId('email-submit'), async () => {
      if (!create) {
        await authApi.signInWithEmailAndPassword(auth, email, password);
        form.reset();
        return;
      }
      signingUp = true;
      try {
        const { user } = await authApi.createUserWithEmailAndPassword(auth, email, password);
        showUser(user);
        try {
          await authApi.updateProfile(user, { displayName });
        } finally {
          form.reset();
          await authApi.sendEmailVerification(user, verificationLink());
        }
        message('Confirmation email sent. Open the link, then return here.');
      } finally {
        signingUp = false;
      }
    });
  });
  nameInput.addEventListener('input', () => nameInput.setCustomValidity(''));

  byId('link-password').onsubmit = event => {
    event.preventDefault();
    const passwordForm = event.currentTarget;
    void run(event.submitter ?? passwordForm.querySelector('button'), async () => {
      const user = auth.currentUser;
      if (!user?.emailVerified || !user.email) return;
      try {
        const credential = authApi.EmailAuthProvider.credential(user.email, passwordForm.elements.password.value);
        const linked = await authApi.linkWithCredential(user, credential);
        showUser(linked.user);
        message('Password sign-in added to your existing account. You can now use that password on the owner console.');
      } finally {
        passwordForm.reset();
      }
    });
  };

  byId('google').onclick = event => {
    void run(event.currentTarget, () => authApi.signInWithPopup(auth, new authApi.GoogleAuthProvider()));
  };
  byId('resend-verification').onclick = event => {
    void run(event.currentTarget, async () => {
      await authApi.sendEmailVerification(auth.currentUser, verificationLink());
      message('Confirmation email sent.');
    });
  };
  byId('check-verification').onclick = event => {
    void run(event.currentTarget, async () => {
      const user = auth.currentUser;
      await authApi.reload(user);
      if (!user.emailVerified) {
        message('The email is still unconfirmed. Open the link from Firebase and try again.');
        return;
      }
      await user.getIdToken(true);
      await verified(user);
    });
  };
  byId('reset-password').onclick = event => {
    const email = form.elements.email;
    if (!email.reportValidity()) return;
    void run(event.currentTarget, async () => {
      try {
        await authApi.sendPasswordResetEmail(auth, email.value.trim());
      } catch (error) {
        if (error.code !== 'auth/user-not-found') throw error;
      }
      message('If an account exists for that email, a reset link is on its way.');
    });
  };
  byId('sign-out').onclick = event => { void run(event.currentTarget, () => authApi.signOut(auth)); };
  byId('support-form').onsubmit = event => {
    event.preventDefault();
    const supportForm = event.currentTarget;
    const body = supportForm.elements.body.value.trim();
    if (!body) return;
    void run(event.submitter, async () => {
      const user = auth.currentUser;
      await dbApi.addDoc(dbApi.collection(db, 'supportRequests'), { uid: user.uid, email: user.email, body, createdAt: dbApi.serverTimestamp() });
      supportForm.reset();
      byId('support-status').textContent = 'Support request saved. Replies go to your account email.';
    });
  };
  deleteForm.onsubmit = event => {
    event.preventDefault();
    void run(event.submitter, async () => {
      const user = auth.currentUser;
      const ref = dbApi.doc(db, 'accountDeletionRequests', user.uid);
      await dbApi.runTransaction(db, async tx => {
        if (!(await tx.get(ref)).exists()) tx.set(ref, { email: user.email, createdAt: dbApi.serverTimestamp() });
      });
      deleteForm.reset();
      deleteForm.hidden = true;
      deleteStatus.textContent = 'Your deletion request is pending.';
    });
  };

  if (new URLSearchParams(location.search).has('verified')) {
    await auth.authStateReady();
    if (auth.currentUser && !auth.currentUser.emailVerified) byId('check-verification').click();
  }
}

initialize().catch(() => message('Could not connect to Firebase. Check the configuration file and try again.', true));
