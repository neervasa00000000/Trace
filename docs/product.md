# Trace — Activity Recording Specification

## Purpose and platform

Trace is a local macOS desktop app for reviewing work sessions and writing
provenance. Electron hosts the React interface; macOS Accessibility and the native
capture adapter supply available activity and text. The browser preview cannot
record activity across other apps.

Researchers and participants use the same interface. Overview, Content, Activity,
and Settings describe the recorded day without inventing missing measurements or
claiming that observed text was written by the user.

## Tracking lifecycle

- Show one persistent **Record typing / Pause recording** control. Starting it
  enables typing and background text capture; do not require a second typing switch.
- Record new activity only while tracking is on. Tracking off stops helpers,
  native capture, and polling; delayed callbacks must not add records.
- App activity and clipboard capture operate while tracking is on. Typing and
  app-text capture require their separate opt-in switches or **Start text capture**.
- Turning tracking off clears both text-capture switches. Starting a new session
  leaves text capture off until enabled. Reopening a previously active session
  restores its saved capture choices.
- Stopping tracking preserves previously saved records for review.
- Show permission, unavailable, unsupported, private, and waiting states. A ready
  monitor does not establish that a complete document was captured.

## Functional requirements

| ID | Feature | Required behavior |
| --- | --- | --- |
| ACT-1 | App activity | Record the active app/browser, available window/page title and URL, timestamp, and measured dwell time. |
| ACT-2 | Changes | Retain app, window, and page changes. Count actual changes of app separately from changes within the same app. Normalize unread-badge noise. |
| CLIP-1 | Copy | Save copied text, available source app/title/URL, and a stable event ID. |
| CLIP-2 | Paste | When detected, save the destination app/title/URL and link to the matching copy. Keep unknown sources explicitly unknown. |
| TEXT-1 | Typing | With typing capture enabled, journal actual key events in supported fields. Keep committed text and edits under TYPED across pauses and navigation. Preserve a draft when a send gesture clears its field, and start the next message separately. Return inserting a paragraph and ordinary deletion continue the existing draft. |
| TEXT-2 | Paste edits | Associate edits with a pasted range only when that range can be tracked reliably. Preserve its original text; mark lost tracking as unavailable. |
| TEXT-3 | Observed text | With app-text capture enabled, sample accessible active-window text every three seconds. Retain unknown-authorship snapshots as observed background records, hidden from Content and its filters. |
| REV-1 | Versions | Preserve the first recorded baseline and latest text for comparable records; journal available intermediate revisions in research records. |
| REV-2 | Comparison | Provide Changes, First recorded text, and Latest text views. Show additions in green using semantic insertions and deletions with strikethrough using semantic deletions. |
| AI-1 | Conversations | In supported chats, attempt to separate user messages and AI replies using recognizable speaker labels. Display them as **TYPED** and **AI REPLY**. Suppress an exact prompt duplicate when its typing record exists at the same app/location. Keep message order and update identifiable streaming replies in place. |
| DAY-1 | Daily records | Open Today separately from saved dates. Retain and reopen older Activity, Content, and Clipboard records. |
| OVER-1 | Overview | Show recorded time, app switches, unique apps, browser events, per-app time, and the app/window change log for the selected day. |
| KEY-1 | Typing review | Default My typing to actual keyboard sessions. Never include scraped conversation prompts in this filter. Keep TYPED as the activity label. |
| KEY-2 | Search and separation | Filter by app/date and search the complete key transcript. Retain unsent drafts and shortcut-only sessions. Hide observed text. |
| KEY-3 | Individual keys | Expand each session to review timed key events, filter individual keys, and page through them. Reconcile counts from the journal, including historical records. |
| KEY-4 | Field context | Show the key transcript first. Place accessible field text and revision comparisons in an optional disclosure so existing/pasted text is not presented as newly typed content. |

## Record contents

Use stable IDs and local timestamps. Activity records carry app identity, kind,
title, available URL, dwell time, and active state. Clipboard records carry text,
source, detected destination, copy linkage, counts, and paste-edit status. Text
records carry text, capture method, provenance label, available source context,
and any baseline needed for comparison.

Missing values remain unavailable. An app name alone does not prove AI authorship;
an initial field snapshot is not evidence of newly typed text. Changes inferred
between snapshots are not measured keystrokes or caret movements. Actual native
keydown records use a separate version and store measured key metadata.

## Capture support and known limitations

- Accessibility permission is required for supported field/window capture.
  Browser metadata can additionally depend on macOS Automation permission and
  the browser exposing its active tab. Permission failures must be visible.
- Support is capability-based: apps must expose a recognized field or accessible
  window tree. Cursor may require Editor Accessibility Support. There is no
  guarantee of complete capture for any arbitrary app/version.
- A focused, non-secure control without document-text support uses keyboard-only
  capture. Browser address/search fields are supported. Missing focused controls,
  secure fields, Secure Input and excluded contexts still stop capture.
- Pages can expose formatting controls instead of document text. Retain such
  observations in background storage and exclude them from the visible Content log.
- App-text sampling is bounded by traversal time, node count, and a 24,000-character
  snapshot limit. Virtualized/offscreen messages, image text, scanned PDFs, and
  inaccessible canvas editors may be absent.
- Paste detection and edit association are best effort. Copying text does not
  establish that a paste happened or identify a destination.
- AI role attribution requires recognizable author labels. Unmarked text remains
  observed; visible chat history can be included in the first snapshot.

## Storage, retention, and privacy

- Store records locally in Electron's Trace user-data directory. Do not upload
  captured content automatically.
- Keep the live day in `session-store.json`, older days in `daily-logs/`, and
  research journals and metadata separately in `research/`.
- Retain saved records until explicitly removed. There is no automatic expiry.
  Existing internal clear-current-session/clipboard actions do not delete the
  research journal or saved days and must not be represented as a global delete.
  A unified deletion UI is a future feature.
- Skip secure/password fields, Secure Input, excluded apps, and recognized
  authentication contexts. WhatsApp is excluded by the current capture policy.
- Keep Trace's own snapshot display out of app-text sampling to prevent feedback.
- Use the Mac's local calendar for day boundaries. At rollover, archive the previous
  day, finalize its active stay, and start a fresh day while retaining capture choices.
- Capture health diagnostics contain status and counters rather than captured text.
- Export research CSVs only through an explicit user action. Preserve existing
  local research records and provenance when changing capture or display behavior.

## Acceptance criteria

1. Tracking off rejects new and delayed captures while existing logs remain readable.
2. Supported app switches create activity records and update per-app recorded time.
3. Two windows in one app appear in the change log without adding an app switch.
4. Zero-duration stays do not invent time; paused wall-clock time does not inflate
   Overview's recorded time. Distinct stays at one location retain their time.
5. Copy/paste records preserve source/destination context when available and do not
   attribute unknown clipboard content to an unrelated earlier copy.
6. Supported paste edits preserve the paste baseline through replacement, deletion,
   and undo, or report lost range tracking.
7. Changed typing, observed-text, and conversation records can show their saved
   before/after versions. AI roles and available page URLs survive persistence.
8. A streaming AI reply updates its existing row without duplicating its message.
9. Today and archived dates show their respective saved records. Midnight rollover
   retains the previous day and prevents delayed renderer saves from overwriting it.
10. Permission and unsupported-field states are visible. Observed snapshots,
    including Pages formatting controls, stay out of Content while remaining saved.
11. Keystrokes are recorded only while typing capture and tracking are on in a
    supported, non-private field. Raw key events stay separate from inferred edits.
12. Pauses and editing/navigation keys do not split a typing draft. Paragraph
    Return does not finalize it; clearing after a send gesture preserves its last
    text. Completed drafts and distinct native draft IDs are never merged.
13. Journal-derived session counts match actual key records. Delayed initial loads
    and live events cannot count the same key twice. Key-history loading and save
    failures must be visible and retryable.
14. Keyboard-only capture does not claim to reconstruct selections or document
    edits. Raw key timestamps, codes, modifiers and repeats remain inspectable.

## Validation boundary

Automated tests cover capture lifecycle, persistence, daily rollover, copy/paste
linkage, text diffs, conversation attribution, and summary calculations. The web
build checks renderer types and packaging inputs; the native build checks Swift/C
compilation. Real capture support and macOS permission prompts still require a
manual check in each target app on the installed Trace build.
