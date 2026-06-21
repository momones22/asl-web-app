from typing import Literal

from pydantic import BaseModel, Field


class LandmarkPredictionRequest(BaseModel):
    landmarks: list[float] = Field(..., min_length=63, max_length=63)
    mode: Literal["alphabet", "numbers", "words"] = "alphabet"


class PredictionResponse(BaseModel):
    prediction: str
    normalized_output: str
    confidence: float
    mode: str


class SuggestWordRequest(BaseModel):
    text: str = Field("", max_length=1000)
    current_word: str = Field("", max_length=100)
    sentence: str = Field("", max_length=1000)
    limit: int = Field(8, ge=1, le=10)


class Suggestion(BaseModel):
    value: str
    score: float


class SuggestionResponse(BaseModel):
    suggestions: list[Suggestion]


class HistoryCreate(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)


class HistoryItem(BaseModel):
    id: int
    text: str
    created_at: str


class PhraseItem(BaseModel):
    id: int
    phrase: str
    usage_count: int
    last_used: str


class LearnAslItem(BaseModel):
    id: int
    category: str
    label: str
    meaning: str
    description: str
    image_path: str | None = None
