import os
from pathlib import Path

from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env", override=False)


def _normalize_db_url(url: str) -> str:
    """Force the psycopg (v3) driver for Postgres URLs.

    Managed providers (Render, Heroku, etc.) hand out ``postgres://`` or
    ``postgresql://`` URLs, which SQLAlchemy maps to the psycopg2 driver by
    default. Only psycopg v3 is installed, so we pin the driver explicitly.
    """
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-session-secret")
    JWT_SECRET = os.getenv("JWT_SECRET", "dev-jwt-secret")
    JWT_ALGORITHMS = tuple(filter(None, os.getenv("JWT_ALGORITHMS", "HS256").split(",")))
    JWT_ISSUER = os.getenv("JWT_ISSUER", "docmind-frontend")
    JWT_AUDIENCE = os.getenv("JWT_AUDIENCE", "docmind-backend")
    AUTH_DISABLED = os.getenv("AUTH_DISABLED", "false").lower() == "true"

    SQLALCHEMY_DATABASE_URI = _normalize_db_url(
        os.getenv("DATABASE_URL", f"sqlite:///{(BASE_DIR / 'docmind.db').as_posix()}")
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    # Render / managed Postgres require TLS. Skip for local SQLite / plain Postgres.
    _db_uri = SQLALCHEMY_DATABASE_URI
    _needs_ssl = (
        "postgresql" in _db_uri
        and "sslmode=" not in _db_uri
        and (
            os.getenv("PGSSL", "").lower() in {"1", "true", "yes", "on"}
            or "render.com" in _db_uri
            or os.getenv("RENDER", "")
        )
    )
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        **({"connect_args": {"sslmode": "require"}} if _needs_ssl else {}),
    }

    UPLOAD_ROOT = Path(os.getenv("UPLOAD_ROOT", BASE_DIR / "data" / "objects"))
    MAX_CONTENT_LENGTH = int(os.getenv("MAX_UPLOAD_BYTES", 50 * 1024 * 1024))
    USER_STORAGE_QUOTA_BYTES = int(os.getenv("USER_STORAGE_QUOTA_BYTES", 1024**3))
    MAX_FILES_PER_UPLOAD = int(os.getenv("MAX_FILES_PER_UPLOAD", 20))
    MAX_DOCUMENT_PAGES = int(os.getenv("MAX_DOCUMENT_PAGES", 2000))
    CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", 1000))
    CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", 150))
    MAX_CONTEXT_CHUNKS = int(os.getenv("MAX_CONTEXT_CHUNKS", 12))
    CHAT_MEMORY_MESSAGES = int(os.getenv("CHAT_MEMORY_MESSAGES", 12))
    RETRIEVAL_THRESHOLD = float(os.getenv("RETRIEVAL_THRESHOLD", "0.12"))

    CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", "redis://localhost:6379/0")
    CELERY_RESULT_BACKEND = os.getenv("CELERY_RESULT_BACKEND", CELERY_BROKER_URL)
    CELERY_TASK_ALWAYS_EAGER = os.getenv("CELERY_TASK_ALWAYS_EAGER", "true").lower() == "true"

    MINIO_ENDPOINT = os.getenv("MINIO_ENDPOINT")
    MINIO_ACCESS_KEY = os.getenv("MINIO_ACCESS_KEY")
    MINIO_SECRET_KEY = os.getenv("MINIO_SECRET_KEY")
    MINIO_BUCKET = os.getenv("MINIO_BUCKET", "docmind")
    MINIO_SECURE = os.getenv("MINIO_SECURE", "false").lower() == "true"

    EMBEDDINGS_BACKEND = os.getenv("EMBEDDINGS_BACKEND", "hash")
    EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
    RERANKER_MODEL = os.getenv("RERANKER_MODEL", "")
    GROQ_API_KEY = os.getenv("GROQ_API_KEY")
    GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    XAI_API_KEY = os.getenv("XAI_API_KEY")
    XAI_BASE_URL = os.getenv("XAI_BASE_URL", "https://api.x.ai/v1")
    XAI_MODEL = os.getenv("XAI_MODEL", "grok-4.5")
    LLM_PROVIDER = os.getenv(
        "LLM_PROVIDER", "xai" if XAI_API_KEY else "groq"
    ).lower()
    CORS_ORIGINS = [
        (
            o if o.startswith(("http://", "https://")) else f"https://{o}"
        )
        for o in (
            part.strip()
            for part in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
        )
        if o.strip()
    ] or ["http://localhost:3000"]


class TestConfig(Config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    AUTH_DISABLED = True
    CELERY_TASK_ALWAYS_EAGER = True
    UPLOAD_ROOT = BASE_DIR / "data" / "test-objects"
