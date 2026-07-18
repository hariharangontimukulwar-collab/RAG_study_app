# DocMind RAG Study Assistant

An advanced, Dockerized study assistant with secure authentication and multi-format Retrieval-Augmented Generation (RAG). Upload large PDFs, Word docs, PowerPoint decks, Excel workbooks, and more; chat with cited answers, generate exams/flashcards, and export study artifacts.

---

## Features

### Authentication & security
- Express session cookies (`httpOnly`) plus short-lived JWT for the Flask API
- PostgreSQL-backed users (with development memory fallback)
- Env-driven SMTP password reset with expiry + attempt limits
- Helmet, rate limiting, and same-origin `/rag-api` proxy (no browser-trusted email identity)

### Multi-format ingestion
- Priority formats: **PDF, DOCX, PPTX, XLSX**
- Also: TXT, Markdown, HTML, CSV, images, EPUB
- Streamed SHA-256 hashing, MIME/signature validation, quotas
- Async Celery/Redis jobs with progress, cancel, and retry
- Local OCR fallback (Tesseract / pdf2image / PyMuPDF) for scanned pages

### Document library & retrieval
- Persistent documents and collections
- pgvector-compatible chunk storage (JSON cosine fallback on SQLite)
- Hybrid semantic + keyword retrieval with RRF, thresholding, optional CrossEncoder rerank
- Structured citations (document + page/slide/sheet + quote)

### Chat & study tools
- Persistent chat sessions and bounded memory
- Streaming responses with stop control
- Summaries, MCQs, notes, exam prep, exam papers, flashcards, document comparison
- Export chat/messages to PDF, DOCX, Markdown, JSON

---

## Architecture

```mermaid
flowchart LR
  Browser[Browser] --> Frontend[ExpressFrontend]
  Frontend --> Backend[FlaskAPI]
  Backend --> Postgres[PostgresAndPgvector]
  Backend --> Redis[RedisQueue]
  Backend --> MinIO[DocumentStorage]
  Redis --> Worker[IngestionWorker]
  Worker --> MinIO
  Worker --> Postgres
  Backend --> Groq[GroqLLM]
```

---

## Quick start (Docker, recommended)

Prerequisites: Docker Desktop, and a Groq API key for generation.

```bash
cp .env.example .env
# edit .env and set GROQ_API_KEY, SESSION_SECRET, JWT_SECRET

docker compose up --build
```

Open:
- Frontend: http://localhost:3000
- Backend health: http://localhost:5000/health
- MinIO console: http://localhost:9001

Default local credentials for MinIO are in `.env.example`.

---

## Local development (without full Docker)

### Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# CELERY_TASK_ALWAYS_EAGER=true uses in-process jobs; leave MinIO unset for local disk storage
python app.py
```

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
# JWT_SECRET must match backend
npm start
```

Frontend proxies authenticated RAG calls through `/rag-api/*` → Flask `/api/*`.

---

## Configuration highlights

| Variable | Purpose |
|----------|---------|
| `JWT_SECRET` / `JWT_ISSUER` / `JWT_AUDIENCE` | Shared auth between Express and Flask |
| `DATABASE_URL` | Postgres (Docker) or SQLite fallback for backend |
| `CELERY_TASK_ALWAYS_EAGER` | `true` for sync local ingest; `false` with Redis workers |
| `MAX_UPLOAD_BYTES` | Per-file size limit (default 50MB) |
| `USER_STORAGE_QUOTA_BYTES` | Per-user storage quota (default 1GB) |
| `OCR_LANGS` | Tesseract language packs (default `eng`) |
| `EMBEDDINGS_BACKEND` | `hash` (fast/default) or `sentence-transformers` |
| `GROQ_API_KEY` | Required for LLM generation |

---

## Supported formats & limits

- **Primary:** PDF, DOCX, PPTX, XLSX
- **Also:** TXT, MD, HTML, CSV, PNG/JPG/WEBP/TIFF/BMP, EPUB
- Configurable max upload size, files per batch, pages/sections, and storage quota
- Large files are accepted asynchronously; they are not unlimited

---

## Migration notes

### Users (`users.json` → Postgres)
Frontend migrates `frontend/users.json` on startup when Postgres is available. You can also run:

```bash
python scripts/migrate_users_json.py --database-url postgresql://docmind:docmind@localhost:5432/docmind
```

### Legacy FAISS indexes
Old `backend/vector_store/` FAISS folders are not binary-compatible with the new chunk schema. Re-upload originals, then remove the old folders:

```bash
python scripts/migrate_faiss_to_pgvector.py
```

---

## Tests

```bash
cd backend
python -m pytest -q
```

```bash
cd frontend
npm run check
```

---

## Project structure

```
RAG_study_app/
  docker-compose.yml
  .env.example
  infra/postgres/init.sql
  scripts/
  backend/
    app.py              # Flask factory
    api.py              # REST + SSE routes
    auth.py / models.py / tasks.py / loaders.py / retrieval.py / prompts.py
    Dockerfile
    tests/
  frontend/
    server.js           # Secure Express entrypoint
    src/                # auth, db, session, proxy
    public/js/chatbot/  # modular UI
    Dockerfile
```

---

## API overview (Flask `/api`)

Authenticated with `Authorization: Bearer <JWT>` (issued by frontend proxy).

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Health |
| GET | `/api/models` | Model availability |
| POST | `/api/documents` / `/api/upload` | Async multi-file upload |
| GET/PATCH/DELETE | `/api/documents/<id>` | Library management |
| POST | `/api/documents/<id>/reindex` | Rebuild chunks |
| GET/POST | `/api/collections` | Collections |
| GET/POST | `/api/jobs/<id>` (+ cancel/retry) | Ingestion jobs |
| GET/POST | `/api/chat/sessions` | Chat history |
| POST | `/api/chat` | Non-stream chat |
| POST | `/api/chat/stream` | SSE streaming chat |
| POST | `/api/export` | Export content/session |
| POST | `/api/tools/flashcards` | Flashcards |
| POST | `/api/tools/compare` | Document comparison |

---

## Troubleshooting

- **401 from `/rag-api`:** ensure frontend + backend share the same `JWT_SECRET`, issuer, and audience.
- **Upload stuck queued:** start the `worker` service and verify Redis is healthy (`CELERY_TASK_ALWAYS_EAGER=false` in Docker).
- **Scanned PDF has no text:** install/enable Tesseract language packs (`OCR_LANGS`) in the backend image.
- **No LLM answers:** set `GROQ_API_KEY`; retrieval still works and returns context excerpts without it.
- **Port conflicts:** change `FRONTEND_PORT` / `BACKEND_PORT` in `.env`.

---

## Security notes

- Do not commit `.env` files or SMTP credentials.
- Change all default secrets before any shared/networked deployment.
- The project is designed for local/self-hosted Docker use; add HTTPS and hardened secrets for production exposure.

---

## License

ISC / project-local use as provided by the repository owner.
