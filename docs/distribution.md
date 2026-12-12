# Mac distribution

## Preview package

```sh
npm ci
npm run package:mac -- preview
node scripts/verify-package.mjs release/mac-universal/Trace.app
```

Outputs are in `release/`:

- `Trace-<version>-universal.dmg`: drag-to-Applications installer
- `Trace-<version>-universal.zip`: alternative app archive
- `SHA256SUMS`: checksums for both downloads

The app, focus helper, Node-API bridge and Swift library all contain Intel and Apple Silicon slices. The minimum supported system is macOS 13. The package allowlist excludes tests, research data, source snapshots, credentials and generated development folders.

Preview builds use ad-hoc signing. They are not Apple-notarized and may be blocked on first launch. Label them as prereleases. Do not advertise them as Apple-verified or tell users to disable Gatekeeper.

## Apple-verified release

A Developer ID Application certificate from the Apple Developer Program is required. Configure these GitHub Actions secrets:

| Secret                        | Value                                                      |
| ----------------------------- | ---------------------------------------------------------- |
| `MAC_CERTIFICATE`             | Base64-encoded Developer ID Application `.p12` certificate |
| `MAC_CERTIFICATE_PASSWORD`    | Certificate password                                       |
| `APPLE_ID`                    | Apple Developer account email                              |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific notarization password                         |
| `APPLE_TEAM_ID`               | Apple Developer team ID                                    |

Never commit certificate files or credentials. The workflow maps the certificate secrets to electron-builder's `CSC_LINK` and `CSC_KEY_PASSWORD`. For a local signed build, set those environment variables and the Apple notarization variables, then run:

```sh
npm run package:mac -- release
```

Release mode requires signing and notarization credentials and fails if they are missing. It does not silently fall back to an unsigned app. Use the same Developer ID for future updates to keep app identity consistent.

Packaging verifies the completed app automatically. Release mode additionally requires a Developer ID Application signature, a valid stapled notarization ticket and a successful Gatekeeper assessment. An ad-hoc signed preview cannot pass that release check.

After packaging, validate the signature and notarization ticket with `codesign --verify --deep --strict` and `xcrun stapler validate` on the app. Test a downloaded, quarantined installer on a separate Mac before calling the release production-ready.

Apple documents the requirements in [Notarizing macOS software](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

## GitHub

The **Mac download** Actions workflow builds packages and saves them as workflow artifacts. It does not publish a release automatically. After reviewing the artifacts, create a GitHub Release pointing to the tested commit and attach the DMG, ZIP and `SHA256SUMS`. Mark unsigned builds as prereleases. Keep the README download link aligned with the published tag.
