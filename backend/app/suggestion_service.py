from difflib import SequenceMatcher

from .database import db, utc_now
from .schemas import Suggestion


DICTIONARY = [
    "HELLO",
    "HELP",
    "HELMET",
    "HELLENIC",
    "GOOD",
    "GOOD MORNING",
    "THANK YOU",
    "HOW ARE YOU",
    "I NEED HELP",
    "WHERE IS THE BATHROOM",
    "I DON'T UNDERSTAND",
    "PLEASE",
    "YES",
    "NO",
    "BYE",
    "PROJECT",
    "PARDON",
    "WHATS UP",
    "LITTLE BIT",
]


def suggest(text: str, limit: int = 5) -> list[Suggestion]:
    prefix = text.strip().upper()
    if not prefix:
        return []

    candidates: dict[str, float] = {}
    with db() as conn:
        rows = conn.execute("SELECT phrase, frequency FROM base_phrases").fetchall()
        personal = conn.execute("SELECT phrase, usage_count FROM phrase_history").fetchall()

    for word in DICTIONARY:
        candidates[word] = max(candidates.get(word, 0), score_phrase(prefix, word, 1))

    for row in rows:
        candidates[row["phrase"]] = max(candidates.get(row["phrase"], 0), score_phrase(prefix, row["phrase"], row["frequency"]))

    for row in personal:
        candidates[row["phrase"]] = max(candidates.get(row["phrase"], 0), score_phrase(prefix, row["phrase"], row["usage_count"] * 15))

    ranked = sorted(candidates.items(), key=lambda item: item[1], reverse=True)
    return [Suggestion(value=value, score=round(score, 1)) for value, score in ranked[:limit] if score > 0]


def score_phrase(prefix: str, phrase: str, frequency: int) -> float:
    phrase = phrase.upper()
    if phrase.startswith(prefix):
        base = 75
    elif any(part.startswith(prefix) for part in phrase.split()):
        base = 45
    else:
        base = SequenceMatcher(None, prefix, phrase).ratio() * 40
    return min(99.0, base + min(frequency, 100) * 0.2)


def remember_phrase(phrase: str) -> None:
    normalized = phrase.strip().upper()
    if not normalized:
        return
    now = utc_now()
    with db() as conn:
        conn.execute(
            """
            INSERT INTO phrase_history (phrase, usage_count, last_used)
            VALUES (?, 1, ?)
            ON CONFLICT(phrase) DO UPDATE SET
                usage_count = usage_count + 1,
                last_used = excluded.last_used
            """,
            (normalized, now),
        )
