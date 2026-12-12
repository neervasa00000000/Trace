# Development

Use macOS 13 or later, Node.js 22 and Xcode Command Line Tools (`xcode-select --install`).

```sh
git clone https://github.com/neervasa00000000/Trace.git
cd Trace
npm ci
npm run app
```

`npm run app` builds the native capture adapter and starts the desktop app. Grant Accessibility access to the development app only if you want to test real recording. The browser-only `npm run dev` preview cannot capture other apps.

## Checks

```sh
npm run check:repo
npm test
npm run test:native
npm run helper:build
npm run test:bridge
npm run test:ui
```

The native tests use synthetic fields without starting global monitors. The UI test uses isolated temporary storage and synthetic records. It does not read your saved sessions.

## Layout

| Folder | Purpose |
| --- | --- |
| `src/` | React interface and shared display models |
| `electron/` | Desktop process, local storage, native Swift/C capture |
| `assets/` | App icons |
| `scripts/` | Build, package and validation tools |
| `tests/` | Capture, storage, native and UI tests |
| `docs/` | Product, development, privacy and distribution notes |
| `.github/workflows/` | Automated checks and package builds |

`node_modules/`, `dist/`, `release/` and native binaries are generated and ignored. Personal CSVs, journals, app data and local cleanup backups must never be committed.

## Local installation

```sh
npm run app:install
```

This updates `/Applications/Trace.app` after validating the candidate. A failed installation restores the previous app. Saved records are not removed. An identical signed build is left unchanged.
