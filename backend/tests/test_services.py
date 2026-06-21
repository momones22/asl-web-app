import unittest

from app.database import init_db
from app.model_service import model_service
from app.suggestion_service import suggest


class AmbiguityResolverTests(unittest.TestCase):
    def test_number_mode_resolves_required_overlaps(self):
        expected = {"O": "0", "V": "2", "S": "2", "X": "1", "U": "2", "B": "4", "W": "6"}
        for label, number in expected.items():
            with self.subTest(label=label):
                self.assertEqual(model_service.normalize_label(label, "numbers"), number)

    def test_alphabet_mode_preserves_letters(self):
        for label in ("O", "V", "S"):
            self.assertEqual(model_service.normalize_label(label, "alphabet"), label)


class SuggestionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        init_db()

    def test_prefix_results_are_ranked_and_unique(self):
        results = suggest(current_word="hel", sentence="I", limit=8)
        values = [item.value for item in results]
        self.assertGreaterEqual(len(values), 5)
        self.assertEqual(len(values), len(set(values)))
        self.assertEqual(values[0], "HELLO")
        self.assertIn("HELP", values)
        self.assertIn("HELPFUL", values)


if __name__ == "__main__":
    unittest.main()
