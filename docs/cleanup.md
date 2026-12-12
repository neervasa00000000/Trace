# Repository cleanup

The initial import keeps the desktop app, tests, build tools, canonical icons and maintained documentation.

Removed from the working tree before publication:

- Research CSV input datasets and historical work logs.
- The old standalone records-viewer experiment and its build script.
- The empty browser-extension folder.
- An obsolete root executable and duplicate icon-source files.
- Generated native binaries; these are rebuilt from Swift/C source.

The removed material and the previous source tree were preserved in an ignored local `.local-backups/cleanup-<timestamp>/` folder. Its manifest records checksums. The backup is not part of GitHub or the app package. No records in Application Support were deleted.

Source comments that only repeated the code or narrated earlier changes were removed. Required TypeScript reference directives are retained. Tests verify the cleaned code before packaging.
