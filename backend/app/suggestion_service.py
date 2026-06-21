from difflib import SequenceMatcher

from .database import db, utc_now
from .schemas import Suggestion


DICTIONARY = [
    "HELLO",
    "HELP",
    "HELMET",
    "HELPFUL",
    "HELD",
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


def suggest(text: str = "", limit: int = 8, current_word: str = "", sentence: str = "") -> list[Suggestion]:
    context = sentence.strip().upper()
    prefix = current_word.strip().upper() or text.strip().upper().split(" ")[-1]
    if not prefix:
        return []

    candidates: dict[str, float] = {}
    with db() as conn:
        rows = conn.execute("SELECT phrase, frequency FROM base_phrases").fetchall()
        personal = conn.execute("SELECT phrase, usage_count FROM phrase_history").fetchall()

    for word in DICTIONARY:
        candidates[word] = max(candidates.get(word, 0), score_phrase(prefix, word, 1, context))

    for row in rows:
        candidates[row["phrase"]] = max(candidates.get(row["phrase"], 0), score_phrase(prefix, row["phrase"], row["frequency"], context))

    for row in personal:
        candidates[row["phrase"]] = max(candidates.get(row["phrase"], 0), score_phrase(prefix, row["phrase"], row["usage_count"] * 15, context))

    ranked = sorted(candidates.items(), key=lambda item: (-item[1], len(item[0]), item[0]))
    return [Suggestion(value=value, score=round(score, 1)) for value, score in ranked[:limit] if score > 0]


def score_phrase(prefix: str, phrase: str, frequency: int, context: str = "") -> float:
    phrase = phrase.upper()
    if phrase.startswith(prefix):
        base = 82 - min(max(len(phrase) - len(prefix), 0), 20) * 0.35
    elif any(part.startswith(prefix) for part in phrase.split()):
        base = 45
    else:
        base = SequenceMatcher(None, prefix, phrase).ratio() * 40
    context_bonus = 0.0
    if context:
        previous = context.split()[-1]
        if phrase.startswith(f"{previous} ") or f" {previous} " in f" {phrase} ":
            context_bonus = 8.0
    return min(99.0, base + min(frequency, 100) * 0.12 + context_bonus)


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
