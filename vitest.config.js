import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    exclude: ['tests/rules/**', 'node_modules/**', 'dist/**', '.claude/**'],
    // Tests run in "test" mode, which loads no .env file. Give modules that
    // import firebase.js the BOT-Dev config, never prod.
    env: loadEnv('development', process.cwd(), 'VITE_'),
  },
});
