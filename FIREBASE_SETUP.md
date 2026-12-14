# Connect Triathlon Fantasy to Firebase

Triathlon Fantasy uses Firebase Authentication for Google and email/password accounts. Cloud Firestore stores the shared game catalog, player IDs, leaderboard summaries, and chat. Rosters and wallet progress are stored in the browser for each account.

## Set up the project

1. In the [Firebase Console](https://console.firebase.google.com/), create a development project. Under **Project settings → General → Your apps**, register a **Web** app.
2. Copy [public/firebase-config.example.json](public/firebase-config.example.json) to `public/firebase-config.json`, then replace the example values with the generated web app configuration. Use double quotes for keys and values. Git ignores the project-specific file. Keep service-account keys and passwords out of it. [Web setup](https://firebase.google.com/docs/web/setup)
3. Go to **Authentication → Sign-in method**. Enable **Email/Password** and **Google**. When enabling Google, choose a project support email. The app sends the verification email using Firebase’s **Email address verification** template under **Authentication → Templates**. The account screen can resend it and check confirmation. [Email/password setup](https://firebase.google.com/docs/auth/web/password-auth) · [Google setup](https://firebase.google.com/docs/auth/web/google-signin)
4. For the development project, add `localhost` under **Authentication → Settings → Authorized domains**. Open the account flow at `http://localhost:4173` so the Google popup and verification return URL use that domain. Add the deployed application’s domain when hosting the app. [Authorized domains](https://firebase.google.com/docs/auth/faq-and-troubleshooting)
5. Create **Cloud Firestore** with the default database in production mode. From this workspace, log in with the Firebase CLI and deploy the checked-in rules and indexes. For an existing shared project, merge these rules and indexes with its current configuration before deploying.

   ```powershell
   firebase login
   firebase deploy --only firestore:rules,firestore:indexes --project YOUR_PROJECT_ID
   node server.mjs
   ```

## Grant your owner account access

1. Open `http://localhost:4173/account.html?settings=1` and create your owner account using **email and password**. Follow the confirmation email, then click **I’ve confirmed my email**. If your verified account already uses Google, open **Owner console password → Add password sign-in** in account settings to keep the same UID. [Firebase account linking](https://firebase.google.com/docs/auth/web/account-linking)
2. In **Firebase Console → Authentication → Users**, copy that account’s **UID**.
3. In **Firestore Database → Data**, create collection `private`, document ID `owner`, and a single **string** field named `uid` containing the copied UID. Create this document from the project console.
4. Open `http://localhost:4173/owner-console` and sign in with that verified email and password. The owner console has a separate session from player sign-in.
5. Edit races or game rules, add the changes to the draft, then click **Publish catalog**. The **Full catalog** editor also covers athletes, ranking history, race entrants and results, payout tiers, and missions. Existing IDs stay stable so saved browser data still loads.

Firestore checks the UID, verified-email claim, and password sign-in provider on catalog writes and owner-only profile reads. The public catalog contains the shared game configuration. Player profile records are readable by their owner and the configured administrator. [Firestore rule conditions](https://firebase.google.com/docs/firestore/security/rules-conditions) · [Firebase token fields](https://firebase.google.com/docs/reference/rules/rules.firestore.Request)

To publish the web app with Firebase Hosting after local testing, run `firebase deploy --only hosting --project YOUR_PROJECT_ID`.

## Refresh the PTO rankings

Run the app with `npm start`, sign in to the owner console, and click **Reload PTO**. The console displays the official source URLs and stages the rankings so you can review the new snapshot date and athlete count. Click **Publish catalog** to save the shared data in Firestore at `site/catalog`.

The refresh uses `/api/pto-rankings` on the Node server. A static Firebase Hosting deployment needs a backend for that route. You can also refresh and publish from the local owner console to update the same Firestore catalog. The upstream URLs are set in [pto-sources.json](pto-sources.json).

Athlete graphs combine the dated PTO archive in `public/data/pto-history.json` with snapshots saved by **Reload PTO** and **Publish catalog**. Run `node import-pto-history.mjs` to refresh the bundled archive from PTO’s historical ranking selector. The stored archive samples the last available snapshot of each month in the catalog’s current ranking year and the latest snapshot of each prior year.

## Send support alerts to Gmail

The public support, privacy, and community rules pages link to `triathlonfantasy@gmail.com`. Firestore keeps submissions in the owner console. The optional Firebase mail functions send new support requests, message reports, blocks, and deletion alerts to the same inbox. Private report details remain in the moderation queue.

1. In the support Google account, turn on **2-Step Verification** and create a Gmail app password for Firebase. [Google App Passwords](https://support.google.com/mail/answer/185833)
2. With the Firebase CLI signed in and the project on the Blaze plan, store the app password in Secret Manager. Paste it only when prompted. [Firebase secrets](https://firebase.google.com/docs/functions/config-env)

   ```powershell
   firebase functions:secrets:set SUPPORT_GMAIL_APP_PASSWORD --project triathlon-fantasy
   ```

3. Install and deploy the functions, then submit a new test support request and check the Gmail inbox and Firebase function logs. [Firebase Functions setup](https://firebase.google.com/docs/functions/get-started)

   ```powershell
   npm --prefix functions install
   firebase deploy --only functions --project triathlon-fantasy
   ```

4. In **Firebase Console → Project settings → General → Public settings**, select the new **Support email** if it is available for your project. Under **Authentication → Templates**, review the reply-to address for verification and password reset emails. Firebase still sends those messages to the player’s address.

## Confirm a race and publish results

In the owner console, choose the race’s PTO tier and pro divisions, and check **PTO eligibility confirmed** once the tier is verified. Enter the official start time with its UTC offset and the published start-list URL. Under **Start list**, paste one pro athlete name or catalog ID per line for each competing division. Check **Official start time confirmed** and **Show in Race Calendar and This Week**, then click **Save and publish race**. The game opens picks within the configured race window and accepts starters only from the listed divisions.

To run a fresh test with an existing field, select that race and click **Copy as new race**. The copy gets a new ID and starts with an empty finish order. Set the test start time before publishing.

To remove a race from the active list, select it and click **Archive race**, then **Publish catalog**. An archived race disappears from the calendar and stops accepting picks. To bring it back, check **Show archived races**, select it, click **Restore race**, and publish again.

After the lock, paste the official finishers in order in the race form. Include every ranked finisher, starting with the winner. Mark **Official results confirmed**, add the changes to the draft, and publish. Players see the results and receive their payouts after reloading the app in the browser profile where they saved their picks.

For a rehearsal, **Prepare Singapore T100 replay** stages a separate copy of the 2026 men’s field. Publish it before the chosen lock time. After the lock, select the replay and use **Load Singapore finish order** to fill the official results before saving and publishing again.

Publishing results calculates the shared **Top 3 picks** from the race’s saved entries. For the Singapore replay, an older lineup saved only in a player’s browser can be recovered from **Your picks → Copy replay picks**. Keep the player on the same browser profile that saved the lineup. With the Singapore replay selected in the owner console, paste the copied text into **Recover a Singapore replay lineup**, click **Import replay lineup**, then **Publish catalog**.

## Test shared groups

Sign in with two verified accounts in separate browser profiles. Open **Chats** in both. Create a private group on the first account, then use **Group info → Manage group** to invite the second account by the six-digit player ID shown in **Profile** or **Chats**. The second account can find the group by name and accept its invitation, or request to join and wait for owner approval.

**Pro Briefing** is always pinned. To request verification, an athlete opens **Profile → Settings → I am pro** and emails their six-digit player ID, full athlete name, and public PTO profile link to `triathlonfantasy@gmail.com`.

After you confirm their identity, open **Verified pros** in the owner console. Enter the six-digit player ID, type the athlete’s name, and select the catalog match. You can also enter the catalog’s athlete ID, for example `hayden-wilde`, or the numeric PTO ID shown in the suggestions. Click **Link verified athlete**. [Example PTO athlete profile](https://stats.protriathletes.org/athlete/hayden-wilde)
