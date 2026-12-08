// Builds the Firebase web config from Vite env values.
// .env.production (prod, bucket0f-thoughts) is used by `npm run build`, and
// so by Hosting and iOS. .env.development (BOT-Dev, device-dev-1-c0700) is
// used by `npm run dev`. A missing value stops the app at start, with the
// name of the value, instead of failing later at the first Firebase call.

const FIELDS = [
  ['apiKey', 'VITE_FIREBASE_API_KEY'],
  ['authDomain', 'VITE_FIREBASE_AUTH_DOMAIN'],
  ['projectId', 'VITE_FIREBASE_PROJECT_ID'],
  ['storageBucket', 'VITE_FIREBASE_STORAGE_BUCKET'],
  ['messagingSenderId', 'VITE_FIREBASE_MESSAGING_SENDER_ID'],
  ['appId', 'VITE_FIREBASE_APP_ID'],
];

export function readFirebaseConfig(env) {
  const config = {};
  for (const [field, name] of FIELDS) {
    const value = env?.[name];
    if (!value) throw new Error(`Missing Firebase config: ${name}`);
    config[field] = value;
  }
  return config;
}
