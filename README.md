# Bucket of Thoughts (BOT)

An offline-first app to capture ideas, write rich notes, and arrange both on an infinite canvas. It runs on the web and on iOS.

**Live app:** https://bucket0f-thoughts.web.app. Choose "Try Demo" on the sign-in page to use it without an account.

## Features

- **Capture:** save an idea fast, with categories, `#hashtags`, a priority, and pins.
- **Review:** search, filter and sort all ideas.
- **Notes:** a rich-text editor with folders. Promote an idea to a note.
- **Canvas:** an infinite board of category cards, notes and headers, with full keyboard control.
- **Command palette:** press `Cmd/Ctrl+K` to search everything.
- **Offline:** all pages work without a connection and sync later.

## Start

You need npm and Node.js 20.19 or later (22.12 or later for version 22). The Cloud Functions run on Node.js 24.

```bash
npm install
```

```bash
npm run dev
```

The app opens on http://localhost:5173 and uses the development Firebase project.

## Built with

Vanilla JavaScript, Vite, Tailwind CSS with Material Design 3 tokens, Firebase (Firestore, Auth, Hosting, Cloud Functions), and Capacitor for iOS.

## Documentation

| Document | Use it to… |
| :--- | :--- |
| [AGENTS.md](./AGENTS.md) | Find the file to change, and read the project rules |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Learn how the parts connect |
| [docs/guides/deployment.md](./docs/guides/deployment.md) | Deploy the web app or release on iOS |
| [docs/CHANGELOG.md](./docs/CHANGELOG.md) | See what changed |
| [docs/README.md](./docs/README.md) | Find all other documents |
