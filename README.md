# Trace

Trace records your typing, clipboard activity and app usage locally on your Mac. You can review unsent drafts, see where copied text was pasted, and compare supported edits after a paste.

## Download for Mac

**[Download Trace](https://github.com/neervasa00000000/Trace/releases/tag/v0.3.0-beta.1)**

Choose the `.dmg` file. One universal download supports Apple Silicon and Intel Macs running **macOS 13 Ventura or later**. You do not need Node.js, a terminal or the source code to use it.

This is a **preview**, signed locally but **not notarized by Apple**. macOS may block the first launch. An Apple-verified release is not available yet.

## Install and record

1. Open the downloaded `.dmg` and drag **Trace** into **Applications**.
2. Open **Trace** from Applications.
3. If macOS blocks this preview, open **System Settings → Privacy & Security**, find the blocked Trace launch and choose **Open Anyway**, then confirm. Do not disable Gatekeeper.
4. Enable **Trace** in **System Settings → Privacy & Security → Accessibility**.
5. Click **Record typing**. If a browser requests Automation access, allow it to record available page titles and URLs.

Click **Pause recording** to stop.

New installations start paused. Updating an existing copy? Quit Trace before replacing it; saved records stay on your Mac.

## Find your records

- **My typing** shows real key events, including drafts you have not sent. Filter by app, date or text. Expand **Keystrokes** to inspect individual keys.
- **Copies & pastes** shows copied text, its available source, the detected paste destination and supported edits. Use **⌘C** and **⌘V** for the most reliable detection.
- **Activity** shows apps, windows, available URLs and recorded time.
- **Settings** contains advanced capture options and CSV export.

Observed background text stays hidden from the typing log. Opening a document can record its app and window title; it does not guarantee that every page or the entire file can be read. Paste-edit tracking requires the app to expose its text field. Secure fields, protected input and excluded private contexts are skipped.

## Your data

Recording is local. Trace does not upload your text, clipboard or research records. Export happens only when you choose it. Uninstalling the app does not erase saved records. Read [Privacy and storage](docs/privacy.md) for locations and removal instructions.

## Build or contribute

App users should download the `.dmg`, not GitHub's **Source code** ZIP.

For development, see [Development](docs/development.md). For signing, notarization and publishing, see [Distribution](docs/distribution.md).
