# Privacy and storage

Trace records only while recording is enabled. Pausing stops native capture and app monitoring. New sessions start with text capture off; an active session can restore its saved capture preferences when reopened.

Keystrokes, copied text, detected paste destinations, field revisions and accessible app text can contain personal information. Use Trace only on your own work or with the informed agreement of the people being recorded.

Trace does not send captured text to a server. There is no account, extension, cloud upload or background analytics service. Research CSV export runs only when requested.

## Saved data

On macOS, records are in:

```text
~/Library/Application Support/Trace/
  session-store.json
  daily-logs/
  research/
  capture-health.json
```

The folder name may appear as `trace` on an older installation. `capture-health.json` contains capture status and counters rather than recorded text.

Deleting `Trace.app` does not erase this folder. To remove all records, quit Trace, open the user-data folder in Finder and move it to Trash. Keep any exports you want before removing it. CSV exports are separate files in the folder you selected.

## Limits

Known password fields, macOS Secure Input, authentication contexts, password managers and WhatsApp are excluded. An app that does not expose a focused control cannot be captured. In other unsupported editors, Trace can retain a key transcript without claiming to reconstruct the document.

Copy/paste detection is strongest with keyboard shortcuts. Paste edits are associated only when the pasted range can be matched in accessible field text. If that association is lost, Trace shows that further edits could not be matched.
