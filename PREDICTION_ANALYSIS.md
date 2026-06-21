# Prediction implementation analysis

## Before modification

- Source: `backend/app/suggestion_service.py`, combining a small in-code dictionary, seeded `base_phrases`, and locally learned `phrase_history` rows.
- Algorithm: case-insensitive prefix/word-prefix matching with a `SequenceMatcher` fallback and a frequency bonus.
- Frontend behavior: one combined text value was requested after a 200 ms debounce and only four suggestions were rendered.
- Limitations: current word and sentence context were not distinguished, ranking did not use previous words, the dictionary omitted common `hel` completions, and stale requests could replace newer results.

## Implemented approach

- The request now carries `current_word` and `sentence` separately while retaining the legacy `text` field.
- Prefix closeness, local frequency, prior-word context, deterministic tie-breaking, and case-normalized deduplication rank up to 8 local suggestions.
- The frontend uses a shorter debounce and ignores stale responses, preventing old results from flickering over newer input.
- No external or paid API was introduced.
