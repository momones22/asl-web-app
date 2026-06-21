# Changelog

## Unreleased

### Fixed

- Restored notebook-compatible Number Mode interpretation for O/0, X/1, V/U/2, B/4, and W/6, plus the required S/2 classifier overlap.
- Kept Letter Mode output and model confidence unchanged.
- Normalized MediaPipe's CommonJS/default export shape so Hands initializes reliably in the Next.js browser bundle.
- Suppressed the expected `AbortError` when navigation interrupts an in-flight camera `video.play()` request.

### Improved

- Reworked the translator into a responsive three-column laptop workspace with camera, gesture status, current word, sentence, suggestions, quick phrases, and controls visible in a denser hierarchy.
- Increased live suggestions from 4 to 8 and added current-word, sentence-context, local-frequency, deduplication, deterministic ranking, and stale-response protection.
- Populated Learn ASL dynamically with A-Z repository assets, shared representative assets for known number overlaps, separate Phrases and Words sections, category badges, and graceful missing-image states.
- Replaced low-resolution/missing Learn ASL media with 47 high-resolution local assets generated from openly licensed online glyphs, with explicit fingerspelling labeling and attribution.

### Documentation and tests

- Added prediction analysis, resolver/ranking tests, and this changelog.
