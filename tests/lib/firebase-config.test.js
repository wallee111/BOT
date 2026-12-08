import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readFirebaseConfig } from '../../src/lib/firebase-config.js';

const full = {
  VITE_FIREBASE_API_KEY: 'key',
  VITE_FIREBASE_AUTH_DOMAIN: 'p.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'p',
  VITE_FIREBASE_STORAGE_BUCKET: 'p.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
};

describe('readFirebaseConfig', () => {
  it('maps the six VITE_FIREBASE_* values to the Firebase config', () => {
    expect(readFirebaseConfig(full)).toEqual({
      apiKey: 'key',
      authDomain: 'p.firebaseapp.com',
      projectId: 'p',
      storageBucket: 'p.firebasestorage.app',
      messagingSenderId: '123',
      appId: '1:123:web:abc',
    });
  });

  it('throws for the first empty value', () => {
    expect(() => readFirebaseConfig({ ...full, VITE_FIREBASE_APP_ID: '' })).toThrow('Missing Firebase config: VITE_FIREBASE_APP_ID');
    expect(() => readFirebaseConfig({ ...full, VITE_FIREBASE_API_KEY: undefined })).toThrow('Missing Firebase config: VITE_FIREBASE_API_KEY');
  });
});

describe('environment files', () => {
  const root = resolve(__dirname, '../..');
  const parse = (file) => Object.fromEntries(
    readFileSync(resolve(root, file), 'utf8').split('\n')
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => line.split(/=(.*)/s).slice(0, 2)),
  );

  it('points production builds at prod and development at BOT-Dev', () => {
    expect(readFirebaseConfig(parse('.env.production')).projectId).toBe('bucket0f-thoughts');
    expect(readFirebaseConfig(parse('.env.development')).projectId).toBe('device-dev-1-c0700');
  });

  it('has no development alias that points at prod', () => {
    const rc = JSON.parse(readFileSync(resolve(root, '.firebaserc'), 'utf8'));
    expect(rc.projects.development).toBeUndefined();
    expect(rc.projects.prod).toBe('bucket0f-thoughts');
    expect(rc.projects['BOT-Dev']).toBe('device-dev-1-c0700');
  });
});

describe('vite build', () => {
  it('stops a build whose mode has no Firebase config', async () => {
    const { default: config } = await import('../../vite.config.js');
    // loadEnv also reads process.env, where Vitest put the BOT-Dev values.
    const saved = { ...process.env };
    for (const key of Object.keys(process.env)) if (key.startsWith('VITE_FIREBASE_')) delete process.env[key];
    try {
      expect(() => config({ command: 'build', mode: 'no-such-mode' })).toThrow('Missing Firebase config: VITE_FIREBASE_API_KEY');
    } finally {
      Object.assign(process.env, saved);
    }
  });

  it('builds in production mode and serves dev without a check', async () => {
    const { default: config } = await import('../../vite.config.js');
    expect(config({ command: 'build', mode: 'production' }).build.outDir).toBe('dist');
    expect(() => config({ command: 'serve', mode: 'no-such-mode' })).not.toThrow();
  });
});
