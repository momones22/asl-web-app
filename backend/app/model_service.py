import math
import pickle
import hashlib

import numpy as np

from .config import LABEL_ENCODER_PATH, LABEL_ENCODER_SHA256, MODEL_PATH, MODEL_SHA256


# Single source of truth for labels whose hand shape has a numeric meaning.
# O/X/V/U/B/W mirror Version 2/RealTime.ipynb; S is retained as a required
# compatibility overlap for the deployed classifier.
AMBIGUOUS_GESTURES = {
    "o": "0",
    "x": "1",
    "v": "2",
    "u": "2",
    "s": "2",
    "b": "4",
    "w": "6",
}

WORD_LABELS = {
    "hello",
    "good",
    "good morning",
    "bye",
    "yes",
    "no",
    "please",
    "project",
    "whats up",
    "little bit",
    "pardon",
}


class ModelService:
    def __init__(self) -> None:
        self._validate_file(MODEL_PATH, MODEL_SHA256)
        self._validate_file(LABEL_ENCODER_PATH, LABEL_ENCODER_SHA256)
        with MODEL_PATH.open("rb") as f:
            self.model = pickle.load(f)
        with LABEL_ENCODER_PATH.open("rb") as f:
            self.label_encoder = pickle.load(f)

        if not hasattr(self.model, "predict"):
            raise RuntimeError("The configured model does not expose predict().")
        if not hasattr(self.label_encoder, "inverse_transform"):
            raise RuntimeError("The configured label encoder is invalid.")

    @staticmethod
    def _validate_file(path, expected_sha256: str | None) -> None:
        if not path.is_file():
            raise RuntimeError(f"Required model artifact is missing: {path}")
        if not expected_sha256:
            return
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest.lower() != expected_sha256.lower():
            raise RuntimeError(f"Checksum validation failed for {path.name}.")

    @property
    def labels(self) -> list[str]:
        return [str(label) for label in self.label_encoder.classes_]

    def predict(self, landmarks: list[float], mode: str) -> tuple[str, str, float]:
        features = np.array(landmarks, dtype=np.float64).reshape(1, -1)
        encoded = self.model.predict(features)[0]
        label = str(self.label_encoder.inverse_transform([encoded])[0])
        confidence = self._confidence(features)
        normalized = self.normalize_label(label, mode)
        return label, normalized, confidence

    def normalize_label(self, label: str, mode: str) -> str:
        lab = str(label).strip()
        low = lab.lower()

        if mode == "numbers":
            if low.isdigit() and len(low) == 1:
                return low
            return AMBIGUOUS_GESTURES.get(low, "")

        if mode == "words":
            return lab.upper() if low in WORD_LABELS else ""

        if low == "space":
            return " "
        if low == "0":
            return "O"
        if len(low) == 1 and low.isalpha():
            return low.upper()
        return ""

    def _confidence(self, features: np.ndarray) -> float:
        if hasattr(self.model, "predict_proba"):
            probabilities = self.model.predict_proba(features)[0]
            return round(float(np.max(probabilities) * 100), 1)

        if hasattr(self.model, "decision_function"):
            margins = np.array(self.model.decision_function(features)).reshape(-1)
            if margins.size == 0:
                return 0.0
            margins = margins - np.max(margins)
            exps = np.exp(margins)
            confidence = float(np.max(exps / np.sum(exps))) * 100
            if math.isnan(confidence):
                return 0.0
            return round(confidence, 1)

        return 100.0


model_service = ModelService()
