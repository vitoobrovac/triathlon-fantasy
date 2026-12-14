# Mobile release checklist

## In the web preview

- [x] Privacy and community rules pages linked from the app.
- [x] Chat terms agreement before creating groups or posting.
- [x] Message reporting, sender blocking, initial message screening, and an owner moderation queue.
- [x] In-app deletion request and a direct web entry at `/account.html?delete=1#delete-account`.
- [x] Private group unread indicators with read progress saved to the Firebase account.
- [x] Add the public support and privacy contact at triathlonfantasy@gmail.com.
- [ ] Activate and test Gmail forwarding using the Firebase setup guide.
- [ ] Add the legal operator name and confirm the production privacy disclosures, retention periods, and response deadlines.
- [ ] Staff the moderation and deletion queues. Test reports, suspensions, and complete an account deletion rehearsal using a disposable account. Follow the runbook below.
- [ ] Confirm permission to distribute the race photos, logos, and ranking content in a public mobile app. Replace assets where rights are uncertain.
- [ ] Host the privacy policy and account deletion form on a stable public HTTPS domain. Use the same production Firebase project for the mobile builds and verification links.
- [ ] Give reviewers a way to exercise the core race flow, including a real event with a confirmed start list or a dedicated review environment. Test on a small Android screen and an iPhone before submission.

The app loads Firebase Authentication and Firestore, uses web storage for requested sign-in and game state, and loads fonts and race photos from external hosts. It does not initialize analytics or ads. Review the final website, native SDKs, and target countries before adding optional tracking. Essential storage and a privacy disclosure serve the current preview. [European Commission guidance](https://commission.europa.eu/document/download/45acedd8-9d80-4d0b-89b3-4ac6ce5425de_en?filename=Annex+I+-+best+practice+principles.pdf)

## Android first

1. Choose a stable package ID. Set up Android Studio and an emulator or Android phone. Use Capacitor to package the existing web UI. Keep the owner console outside the player build. [Capacitor Android](https://capacitorjs.com/docs/android)
2. Set up native Google sign-in with the Android package and signing fingerprints. Test email verification, password reset and app links with the production domain. Google blocks OAuth inside embedded webviews. [Google sign-in guidance](https://developers.google.com/identity/siwg/best-practices)
3. Build a signed Android App Bundle targeting Android 16 (API 36) or later under the current Play requirements. Configure Play App Signing and guard the upload key. [Target API](https://support.google.com/googleplay/android-developer/answer/11926878)
4. Open and verify the Play Console account. Complete the listing, screenshots, support contact, privacy and deletion URLs, Data safety, app access, ads, target audience and content rating. Give reviewers a working account or access instructions. [Play review preparation](https://support.google.com/googleplay/android-developer/answer/9859455) · [Deletion policy](https://support.google.com/googleplay/android-developer/answer/13327111)
5. Test signup, trades, groups, reports, blocking, and deletion on a physical phone. New personal accounts generally require real-device verification and a closed test with at least 12 opted-in testers for 14 continuous days. [Device verification](https://support.google.com/googleplay/android-developer/answer/14316361) · [Closed test](https://support.google.com/googleplay/android-developer/answer/14151465)

## iOS later

1. Use a Mac with Xcode 26 or later and the iOS 26 SDK or later under current submission requirements. Set up an Apple Developer membership, bundle ID and signing. Test with TestFlight. [Apple SDK requirements](https://developer.apple.com/support/upcoming-requirements/)
2. Include Sign in with Apple or another login option that satisfies guideline 4.8 if Google sign-in remains. Handle Apple token revocation during account deletion if you add Sign in with Apple. [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) · [Account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/)
3. Supply the privacy policy, public support contact, age rating, screenshots, app privacy answers, applicable privacy manifests, and review access. Demonstrate a complete, usable app on an iPhone. [Privacy details](https://developer.apple.com/app-store/app-privacy-details/) · [Privacy manifests](https://developer.apple.com/documentation/bundleresources/adding-a-privacy-manifest-to-your-app-or-third-party-sdk)

## Account deletion runbook

1. In the owner console, open **Community and account requests → Load pending account deletions**. Confirm that the account and project are correct. Email the requester with the expected completion date.
2. Install the Firebase Admin SDK with `npm install --no-save firebase-admin`. Configure Application Default Credentials for an operator allowed to manage Firestore and Firebase Authentication in the intended project. Keep credentials outside the web root and repository. [Firebase Admin setup](https://firebase.google.com/docs/admin/setup/)
3. Run `node admin/delete-account.mjs YOUR_PROJECT_ID FIREBASE_UID` to validate the request. Repeat with `--apply` to perform the deletion. The job transfers group ownership when a member remains and removes the account’s messages, profile, settings, memberships, player ID, and sign-in.
4. Send confirmation to the requester and remove the completed request document at `accountDeletionRequests/FIREBASE_UID`. Ask the requester to clear local game data from other browsers they used. Test this process before offering it in a store build.
