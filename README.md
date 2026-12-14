# Triathlon Fantasy

Build a triathlon roster, rent athletes for race day, and climb the leaderboard. The app uses PTO rankings for the athlete market and published pro results for race scoring.

## Run locally

Start the Node server from the project folder.

```powershell
node server.mjs
```

Open [Triathlon Fantasy](http://localhost:4173/). To enable sign-in, shared results, chats, and the owner console, follow the [Firebase setup guide](FIREBASE_SETUP.md) and create your local `public/firebase-config.json`.

## Images and race data

- [public/carb-gel.png](public/carb-gel.png) is the local logo, app icon, and carb currency icon.
- [public/data/game.json](public/data/game.json) contains the bundled catalog. Its `photo` and `photoSource` fields reference race organizer websites. The app loads those photos from the organizer hosts.
- [public/data/pto-history.json](public/data/pto-history.json) contains historical ranking snapshots. Firestore stores the shared catalog and can supply updated race details and photo URLs.

Pushing the repository to GitHub shares the source code. Deploy the site separately to make the app playable online.
