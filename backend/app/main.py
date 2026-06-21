import json
import logging
import sys
import time
from typing import Annotated
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import (
    CORS_CONFIGURED,
    CORS_ORIGIN_REGEX,
    CORS_ORIGINS,
    DB_PATH,
    ENVIRONMENT,
    HAS_PERSISTENT_DATABASE,
    IS_RAILWAY,
    LOG_LEVEL,
)
from .database import db, init_db, utc_now
from .model_service import model_service
from .schemas import (
    HistoryCreate,
    HistoryItem,
    LandmarkPredictionRequest,
    LearnAslItem,
    PhraseItem,
    PredictionResponse,
    SuggestWordRequest,
    SuggestionResponse,
)
from .suggestion_service import remember_phrase, suggest


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload)


handler = logging.StreamHandler(sys.stdout)
handler.setFormatter(JsonFormatter())
logging.basicConfig(level=LOG_LEVEL, handlers=[handler], force=True)
logger = logging.getLogger("asl_api")


def verify_database() -> None:
    with db() as conn:
        conn.execute("SELECT 1").fetchone()


@asynccontextmanager
async def lifespan(_: FastAPI):
    logger.info("Starting ASL API in %s mode", ENVIRONMENT)
    if ENVIRONMENT == "production" and not CORS_CONFIGURED:
        raise RuntimeError("CORS_ORIGINS or CORS_ORIGIN_REGEX is required in production.")
    if IS_RAILWAY and not HAS_PERSISTENT_DATABASE:
        raise RuntimeError("Railway deployment requires a persistent volume or DATABASE_PATH.")
    init_db()
    verify_database()
    logger.info("Startup validation complete; labels=%s database=%s", len(model_service.labels), DB_PATH)
    yield
    logger.info("ASL API shutdown complete")


app = FastAPI(
    title="ASL Communication Assistant API",
    version="1.0.0",
    docs_url="/docs" if ENVIRONMENT != "production" else None,
    redoc_url=None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.middleware("http")
async def request_logging(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - started) * 1000, 1)
    logger.info(
        "request method=%s path=%s status=%s duration_ms=%s",
        request.method,
        request.url.path,
        response.status_code,
        duration_ms,
    )
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled request error path=%s", request.url.path, exc_info=exc)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


@app.get("/")
def root() -> dict[str, str]:
    return {"service": "ASL Communication Assistant API", "status": "ok"}


@app.get("/health")
def health() -> dict[str, object]:
    verify_database()
    return {
        "status": "ok",
        "model_loaded": True,
        "labels": len(model_service.labels),
        "database": "sqlite",
    }


@app.get("/health/ready")
def readiness() -> dict[str, str]:
    verify_database()
    return {"status": "ready"}


@app.post("/predict", response_model=PredictionResponse)
def predict(payload: LandmarkPredictionRequest) -> PredictionResponse:
    label, normalized, confidence = model_service.predict(payload.landmarks, payload.mode)
    return PredictionResponse(
        prediction=label,
        normalized_output=normalized,
        confidence=confidence,
        mode=payload.mode,
    )


@app.post("/suggest-word", response_model=SuggestionResponse)
def suggest_word(payload: SuggestWordRequest) -> SuggestionResponse:
    return SuggestionResponse(
        suggestions=suggest(payload.text, payload.limit, payload.current_word, payload.sentence)
    )


@app.get("/suggest-sentence", response_model=SuggestionResponse)
def suggest_sentence(
    text: Annotated[str, Query(min_length=1, max_length=1000)],
    limit: Annotated[int, Query(ge=1, le=10)] = 5,
) -> SuggestionResponse:
    return SuggestionResponse(suggestions=suggest(text, limit))


@app.get("/history", response_model=list[HistoryItem])
def get_history() -> list[HistoryItem]:
    with db() as conn:
        rows = conn.execute("SELECT id, text, created_at FROM generated_history ORDER BY id DESC").fetchall()
    return [HistoryItem(**dict(row)) for row in rows]


@app.post("/history", response_model=HistoryItem)
def create_history(payload: HistoryCreate) -> HistoryItem:
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="History text is required")
    now = utc_now()
    remember_phrase(text)
    with db() as conn:
        cursor = conn.execute("INSERT INTO generated_history (text, created_at) VALUES (?, ?)", (text, now))
        item_id = cursor.lastrowid
    return HistoryItem(id=item_id, text=text, created_at=now)


@app.delete("/history/{item_id}")
def delete_history(item_id: int) -> dict[str, bool]:
    with db() as conn:
        conn.execute("DELETE FROM generated_history WHERE id = ?", (item_id,))
    return {"ok": True}


@app.delete("/history")
def clear_history() -> dict[str, bool]:
    with db() as conn:
        conn.execute("DELETE FROM generated_history")
    return {"ok": True}


@app.get("/learned-phrases", response_model=list[PhraseItem])
def learned_phrases() -> list[PhraseItem]:
    with db() as conn:
        rows = conn.execute(
            "SELECT id, phrase, usage_count, last_used FROM phrase_history ORDER BY usage_count DESC, last_used DESC LIMIT 30"
        ).fetchall()
    return [PhraseItem(**dict(row)) for row in rows]


@app.get("/learn-asl", response_model=list[LearnAslItem])
def learn_asl() -> list[LearnAslItem]:
    with db() as conn:
        rows = conn.execute(
            "SELECT id, category, label, meaning, description, image_path FROM learn_asl_items ORDER BY category, label"
        ).fetchall()
    return [LearnAslItem(**dict(row)) for row in rows]
