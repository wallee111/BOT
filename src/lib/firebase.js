import { initializeApp } from 'firebase/app';
import { readFirebaseConfig } from './firebase-config.js';

// The config comes from .env.production or .env.development (see firebase-config.js).
export const app = initializeApp(readFirebaseConfig(import.meta.env));
