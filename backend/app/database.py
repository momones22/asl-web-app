import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone

from .config import DB_PATH


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 10000")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with db() as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS generated_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                text TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS phrase_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                phrase TEXT NOT NULL UNIQUE,
                usage_count INTEGER NOT NULL DEFAULT 1,
                last_used TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS base_phrases (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                phrase TEXT NOT NULL UNIQUE,
                frequency INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS learn_asl_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL,
                label TEXT NOT NULL,
                meaning TEXT NOT NULL,
                description TEXT NOT NULL,
                image_path TEXT
            );
            """
        )

        phrases = [
            ("HELLO", 100),
            ("HELP", 90),
            ("HELMET", 25),
            ("GOOD MORNING", 95),
            ("THANK YOU", 95),
            ("HOW ARE YOU", 85),
            ("I NEED HELP", 80),
            ("WHERE IS THE BATHROOM", 70),
            ("I DON'T UNDERSTAND", 75),
            ("HELLO HOW ARE YOU", 90),
            ("HELLO THERE", 65),
            ("HELLO EVERYONE", 55),
            ("YES", 80),
            ("NO", 80),
            ("PLEASE", 75),
            ("PARDON", 65),
        ]
        conn.executemany(
            "INSERT OR IGNORE INTO base_phrases (phrase, frequency) VALUES (?, ?)",
            phrases,
        )

        # Clear existing learn ASL items to remove duplicates or legacy entries
        conn.execute("DELETE FROM learn_asl_items")
        
        learn_items = []
        # 1. Alphabet: A-Z (assets are repository-local dataset samples)
        for letter in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
            learn_items.append(
                (
                    "Alphabet",
                    letter,
                    f"Alphabet Character {letter}",
                    f"Hand gesture for the ASL letter {letter}.",
                    f"/learn-asl/{letter}_test.jpg",
                )
            )
        # 2. Numbers: 0-9
        number_asset = {"0": "O", "1": "X", "2": "V", "4": "B", "6": "W"}
        for number in range(10):
            learn_items.append(
                (
                    "Numbers",
                    str(number),
                    f"Number {number}",
                    f"Hand gesture for the ASL number {number}.",
                    f"/learn-asl/{number_asset[str(number)]}_test.jpg" if str(number) in number_asset else None,
                )
            )

        # 3. Phrases / Words supported by the trained model
        for word in ["HELLO", "GOOD", "GOOD MORNING", "PLEASE", "YES", "NO", "BYE", "PROJECT", "PARDON", "WHATS UP", "LITTLE BIT"]:
            learn_items.append(
                (
                    "Phrases" if " " in word else "Words",
                    word,
                    word.title(),
                    f"Trained ASL word or phrase: {word.title()}.",
                    None,
                )
            )

        conn.executemany(
            """
            INSERT INTO learn_asl_items
            (category, label, meaning, description, image_path)
            VALUES (?, ?, ?, ?, ?)
            """,
            learn_items,
        )
