# Deployment

**Warning:** `prod` is the live app with real data. Get Will's OK before each `prod` deploy. Always name the project.

## Before you deploy

1. Make sure that you are on an up-to-date `main`. A deploy from an old branch removes newer fixes from the live site.
2. Run the tests:

```bash
npm test
```

3. If you changed `firestore.rules`, also run the rules tests:

```bash
npm run test:rules
```

4. If you changed `functions/`, also run the API tests:

```bash
(cd functions && npm test)
```

## Web app

This command builds the app first, always with the `prod` config. Do not use it for BOT-Dev.

```bash
firebase deploy --only hosting --project prod
```

After the deploy, open https://bucket0f-thoughts.web.app and check that Capture shows ideas. If you still see the old version, reload the page.

## Firestore rules and indexes

Deploy to BOT-Dev and test there first. The script asks you to confirm.

```bash
./deploy-backend.sh BOT-Dev
```

```bash
./deploy-backend.sh prod
```

If a web change needs a new rule, deploy the rule before the web app.

## Cloud Functions

```bash
firebase deploy --only functions --project prod
```

## iOS

The iPhone app has its own copy of the web files. **A web deploy does not update it.** After each web change:

1. Build the web app and copy it into the Xcode project:

```bash
npm run cap:sync
```

2. Open Xcode:

```bash
npm run cap:open
```

3. Select your iPhone and press Run.

| Build | Entitlements file | Sign in with Apple |
| :--- | :--- | :--- |
| Debug | `App.Debug.entitlements` (empty) | No. A free Apple team cannot sign it. |
| Release | `App.entitlements` | Yes. It needs a paid Apple Developer account. |

### Before an App Store release

- [ ] Join the paid Apple Developer Program, and select that team in Xcode.
- [ ] Turn on Sign in with Apple for `com.bot.bucketofthoughts` in the Apple Developer Portal.
- [ ] Turn on the Apple provider in Firebase Console → Authentication.
- [ ] Test Google sign-in, Apple sign-in, and account deletion on a real iPhone, with a test account.
- [ ] Increase the build number in Xcode, then archive.
