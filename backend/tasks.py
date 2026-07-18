from flask import current_app

from extensions import db
from loaders import chunk_sections, load_document
from models import Chunk, Document, IngestionJob
from retrieval import embed
from storage import storage

try:
    from celery import Celery, Task
except ImportError:
    Celery = Task = None


celery_app = Celery("docmind") if Celery else None


def init_celery(app):
    if celery_app is None:
        return None

    class FlaskTask(Task):
        def __call__(self, *args, **kwargs):
            with app.app_context():
                return self.run(*args, **kwargs)

    celery_app.Task = FlaskTask
    celery_app.conf.update(
        broker_url=app.config["CELERY_BROKER_URL"],
        result_backend=app.config["CELERY_RESULT_BACKEND"],
        task_always_eager=app.config["CELERY_TASK_ALWAYS_EAGER"],
        task_eager_propagates=True,
        imports=("tasks",),
    )
    app.extensions["celery"] = celery_app
    return celery_app



def ingest_document(job_id):
    job = db.session.get(IngestionJob, job_id)
    if not job or job.cancel_requested:
        return {"status": "cancelled"}
    document = db.session.get(Document, job.document_id)
    job.status, job.progress, job.attempts = "running", 5, job.attempts + 1
    document.status = "processing"
    db.session.commit()
    try:
        path = storage().local_path(document.object_key)
        sections = load_document(path, document.extension)
        if len(sections) > current_app.config["MAX_DOCUMENT_PAGES"]:
            raise ValueError("Document exceeds configured page/section limit")
        pieces = chunk_sections(
            sections,
            current_app.config["CHUNK_SIZE"],
            current_app.config["CHUNK_OVERLAP"],
        )
        if job.cancel_requested:
            raise InterruptedError("Ingestion cancelled")
        vectors = embed([text for text, _ in pieces])
        Chunk.query.filter_by(document_id=document.id).delete()
        for ordinal, ((text, metadata), vector) in enumerate(zip(pieces, vectors)):
            db.session.add(Chunk(
                document_id=document.id,
                owner_id=document.owner_id,
                ordinal=ordinal,
                text=text,
                token_count=len(text.split()),
                embedding=vector,
                metadata_json=metadata,
            ))
        document.page_count = len(sections)
        document.status = "ready"
        document.error = None
        job.status, job.progress, job.error = "completed", 100, None
        db.session.commit()
        return {"status": "completed", "chunks": len(pieces)}
    except InterruptedError as exc:
        document.status, job.status, job.error = "cancelled", "cancelled", str(exc)
        db.session.commit()
        return {"status": "cancelled"}
    except Exception as exc:
        db.session.rollback()
        job = db.session.get(IngestionJob, job_id)
        document = db.session.get(Document, job.document_id)
        job.status, job.error = "failed", str(exc)
        document.status, document.error = "failed", str(exc)
        db.session.commit()
        current_app.logger.exception("Document ingestion failed")
        return {"status": "failed", "error": str(exc)}


if celery_app:
    celery_task = celery_app.task(name="docmind.ingest_document")(ingest_document)
else:
    celery_task = None


def enqueue_ingestion(job):
    if celery_task and not current_app.config["CELERY_TASK_ALWAYS_EAGER"]:
        result = celery_task.delay(job.id)
        job.task_id = result.id
        db.session.commit()
    else:
        ingest_document(job.id)

