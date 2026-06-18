import os
from pathlib import Path


APP_DIR = Path(__file__).resolve().parent
BACKEND_DIR = APP_DIR.parent
ENVIRONMENT = os.getenv("ENVIRONMENT", "development").lower()

MODELS_DIR = Path(os.getenv("MODEL_DIR", BACKEND_DIR / "models")).resolve()
MODEL_PATH = MODELS_DIR / "model.pickle"
LABEL_ENCODER_PATH = MODELS_DIR / "label_encoder.pickle"
MODEL_SHA256 = os.getenv("MODEL_SHA256")
LABEL_ENCODER_SHA256 = os.getenv("LABEL_ENCODER_SHA256")

if os.getenv("DATABASE_PATH"):
    DB_PATH = Path(os.environ["DATABASE_PATH"]).resolve()
elif os.getenv("RAILWAY_VOLUME_MOUNT_PATH"):
    DB_PATH = Path(os.environ["RAILWAY_VOLUME_MOUNT_PATH"]).resolve() / "asl_assistant.sqlite3"
else:
    DB_PATH = BACKEND_DIR / "data" / "asl_assistant.sqlite3"

DEFAULT_CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"
CORS_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS).split(",")
    if origin.strip()
]
CORS_ORIGIN_REGEX = os.getenv("CORS_ORIGIN_REGEX")
CORS_CONFIGURED = bool(os.getenv("CORS_ORIGINS") or CORS_ORIGIN_REGEX)
IS_RAILWAY = bool(os.getenv("RAILWAY_ENVIRONMENT_ID") or os.getenv("RAILWAY_PROJECT_ID"))
HAS_PERSISTENT_DATABASE = bool(os.getenv("DATABASE_PATH") or os.getenv("RAILWAY_VOLUME_MOUNT_PATH"))
LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").upper()
