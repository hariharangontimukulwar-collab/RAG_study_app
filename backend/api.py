import hashlib
import io
import json
import re
import tempfile
import time
from pathlib import Path

from flask import Blueprint, Response, current_app, g, jsonify, request, send_file, stream_with_context
from sqlalchemy import func
from werkzeug.utils import secure_filename

from auth import auth_required
from extensions import db
from loaders import validate_signature, validate_type
from models import (
    ChatMessage, ChatSession, Chunk, Citation, Collection, CollectionMembership,
    Document, IngestionJob,
)
from prompts import build_prompt
from retrieval import hybrid_search, serialize_citation
from storage import storage
from tasks import enqueue_ingestion


api = Blueprint("api", __name__, url_prefix="/api")


def _document_json(document):
    return {
        "id": document.id,
        "filename": document.filename,
        "mime_type": document.mime_type,
        "extension": document.extension,
        "size_bytes": document.size_bytes,
        "sha256": document.sha256,
        "status": document.status,
        "error": document.error,
        "collection_id": document.collection_id,
        "page_count": document.page_count,
        "metadata": document.metadata_json,
        "created_at": document.created_at.isoformat(),
    }


def _owned_document(document_id):
    return Document.query.filter_by(id=document_id, owner_id=g.user.id).first()


def _owned_collection(collection_id):
    return Collection.query.filter_by(id=collection_id, owner_id=g.user.id).first()


def _stream_hash(file_storage):
    digest, size = hashlib.sha256(), 0
    temporary = tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024)
    while True:
        block = file_storage.stream.read(1024 * 1024)
        if not block:
            break
        size += len(block)
        if size > current_app.config["MAX_CONTENT_LENGTH"]:
            temporary.close()
            raise ValueError("File exceeds maximum upload size")
        digest.update(block)
        temporary.write(block)
    temporary.seek(0)
    return digest.hexdigest(), size, temporary


@api.get("/models")
def models():
    provider = current_app.config["LLM_PROVIDER"]
    if provider == "xai":
        model = current_app.config["XAI_MODEL"]
        authenticated = bool(current_app.config.get("XAI_API_KEY"))
    else:
        model = current_app.config["GROQ_MODEL"]
        authenticated = bool(current_app.config.get("GROQ_API_KEY"))
    return jsonify({
        "models": [model],
        "embedding_available": True,
        "llm_auth": authenticated,
        "provider": provider,
    })


@api.post("/documents")
@api.post("/documents/upload")
@api.post("/upload")
@auth_required
def upload_documents():
    files = request.files.getlist("files") or request.files.getlist("file")
    if not files:
        return jsonify({"error": "No files provided"}), 400
    if len(files) > current_app.config["MAX_FILES_PER_UPLOAD"]:
        return jsonify({"error": "Too many files"}), 413
    collection_id = request.form.get("collection_id") or None
    if collection_id in ("", "null", "undefined"):
        collection_id = None
    if collection_id and not _owned_collection(collection_id):
        return jsonify({"error": "Collection not found"}), 404
    documents, jobs, failures = [], [], []
    for upload in files:
        temporary = None
        try:
            filename = secure_filename(upload.filename or "")
            if not filename:
                raise ValueError("Invalid filename")
            extension, mime = validate_type(filename, upload.mimetype)
            sha256, size, temporary = _stream_hash(upload)
            validate_signature(temporary, extension)
            if g.user.storage_bytes + size > current_app.config["USER_STORAGE_QUOTA_BYTES"]:
                raise ValueError("Storage quota exceeded")
            existing = Document.query.filter_by(owner_id=g.user.id, sha256=sha256).first()
            if existing:
                documents.append(_document_json(existing))
                continue
            object_key = f"{g.user.id}/{sha256}/{filename}"
            storage().put(object_key, temporary, size, mime)
            document = Document(
                owner_id=g.user.id, collection_id=collection_id, filename=filename,
                object_key=object_key, mime_type=mime, extension=extension,
                sha256=sha256, size_bytes=size,
            )
            db.session.add(document)
            db.session.flush()
            job = IngestionJob(owner_id=g.user.id, document_id=document.id)
            db.session.add(job)
            g.user.storage_bytes += size
            db.session.commit()
            documents.append(_document_json(document))
            jobs.append({
                "id": job.id,
                "job_id": job.id,
                "document_id": document.id,
                "filename": document.filename,
                "status": job.status,
                "progress": job.progress,
            })
            enqueue_ingestion(job)
        except Exception as exc:
            db.session.rollback()
            failures.append({"filename": upload.filename, "error": str(exc)})
        finally:
            if temporary:
                temporary.close()
    status = 202 if documents else 400
    return jsonify({
        "message": f"Accepted {len(documents)} document(s)",
        "documents": documents,
        "files": [item["filename"] for item in documents],
        "jobs": jobs,
        "job_ids": [item["id"] for item in jobs],
        "failures": failures,
    }), status


@api.get("/documents")
@auth_required
def list_documents():
    query = Document.query.filter_by(owner_id=g.user.id)
    if request.args.get("collection_id"):
        query = query.filter_by(collection_id=request.args["collection_id"])
    return jsonify({"documents": [_document_json(item) for item in query.order_by(Document.created_at.desc()).all()]})


@api.get("/documents/<document_id>")
@auth_required
def get_document(document_id):
    document = _owned_document(document_id)
    return (jsonify(_document_json(document)), 200) if document else (jsonify({"error": "Document not found"}), 404)


@api.patch("/documents/<document_id>")
@auth_required
def update_document(document_id):
    document = _owned_document(document_id)
    if not document:
        return jsonify({"error": "Document not found"}), 404
    data = request.get_json(silent=True) or {}
    if "filename" in data:
        document.filename = secure_filename(data["filename"]) or document.filename
    if "collection_id" in data:
        if data["collection_id"] and not _owned_collection(data["collection_id"]):
            return jsonify({"error": "Collection not found"}), 404
        document.collection_id = data["collection_id"]
    db.session.commit()
    return jsonify(_document_json(document))


@api.delete("/documents/<document_id>")
@auth_required
def delete_document(document_id):
    document = _owned_document(document_id)
    if not document:
        return jsonify({"error": "Document not found"}), 404
    storage().delete(document.object_key)
    g.user.storage_bytes = max(0, g.user.storage_bytes - document.size_bytes)
    db.session.delete(document)
    db.session.commit()
    return "", 204


@api.post("/documents/<document_id>/reindex")
@auth_required
def reindex_document(document_id):
    document = _owned_document(document_id)
    if not document:
        return jsonify({"error": "Document not found"}), 404
    job = IngestionJob(owner_id=g.user.id, document_id=document.id)
    document.status = "queued"
    db.session.add(job)
    db.session.commit()
    enqueue_ingestion(job)
    return jsonify({"job_id": job.id, "status": job.status}), 202


@api.route("/collections", methods=["GET", "POST"])
@auth_required
def collections():
    if request.method == "GET":
        items = Collection.query.filter_by(owner_id=g.user.id).order_by(Collection.created_at.desc()).all()
        return jsonify({"collections": [{
            "id": item.id, "name": item.name, "description": item.description,
            "created_at": item.created_at.isoformat(),
        } for item in items]})
    data = request.get_json(silent=True) or {}
    if not str(data.get("name", "")).strip():
        return jsonify({"error": "Name is required"}), 400
    item = Collection(owner_id=g.user.id, name=data["name"].strip(), description=data.get("description"))
    db.session.add(item)
    db.session.flush()
    db.session.add(CollectionMembership(collection_id=item.id, user_id=g.user.id, role="owner"))
    db.session.commit()
    return jsonify({"id": item.id, "name": item.name, "description": item.description}), 201


@api.route("/collections/<collection_id>", methods=["GET", "PATCH", "DELETE"])
@auth_required
def collection_detail(collection_id):
    item = _owned_collection(collection_id)
    if not item:
        return jsonify({"error": "Collection not found"}), 404
    if request.method == "GET":
        return jsonify({
            "id": item.id, "name": item.name, "description": item.description,
            "documents": [_document_json(doc) for doc in Document.query.filter_by(collection_id=item.id).all()],
        })
    if request.method == "DELETE":
        Document.query.filter_by(collection_id=item.id).update({"collection_id": None})
        db.session.delete(item)
        db.session.commit()
        return "", 204
    data = request.get_json(silent=True) or {}
    item.name = data.get("name", item.name)
    item.description = data.get("description", item.description)
    db.session.commit()
    return jsonify({"id": item.id, "name": item.name, "description": item.description})


@api.post("/collections/<collection_id>/documents")
@auth_required
def assign_collection_documents(collection_id):
    item = _owned_collection(collection_id)
    if not item:
        return jsonify({"error": "Collection not found"}), 404
    data = request.get_json(silent=True) or {}
    document_ids = data.get("document_ids") or []
    if not isinstance(document_ids, list) or not document_ids:
        return jsonify({"error": "document_ids is required"}), 400
    updated = []
    for document_id in document_ids:
        document = _owned_document(document_id)
        if not document:
            return jsonify({"error": f"Document not found: {document_id}"}), 404
        document.collection_id = item.id
        updated.append(_document_json(document))
    db.session.commit()
    return jsonify({"collection_id": item.id, "documents": updated})


@api.get("/jobs/<job_id>")
@auth_required
def get_job(job_id):
    job = IngestionJob.query.filter_by(id=job_id, owner_id=g.user.id).first()
    if not job:
        return jsonify({"error": "Job not found"}), 404
    return jsonify({
        "id": job.id, "document_id": job.document_id, "status": job.status,
        "progress": job.progress, "attempts": job.attempts, "error": job.error,
    })


@api.post("/jobs/<job_id>/cancel")
@auth_required
def cancel_job(job_id):
    job = IngestionJob.query.filter_by(id=job_id, owner_id=g.user.id).first()
    if not job:
        return jsonify({"error": "Job not found"}), 404
    job.cancel_requested = True
    if job.status == "queued":
        job.status = "cancelled"
    celery = current_app.extensions.get("celery")
    if celery and job.task_id:
        celery.control.revoke(job.task_id, terminate=False)
    db.session.commit()
    return jsonify({"id": job.id, "status": job.status, "cancel_requested": True})


@api.post("/jobs/<job_id>/retry")
@auth_required
def retry_job(job_id):
    old = IngestionJob.query.filter_by(id=job_id, owner_id=g.user.id).first()
    if not old:
        return jsonify({"error": "Job not found"}), 404
    job = IngestionJob(owner_id=g.user.id, document_id=old.document_id)
    db.session.add(job)
    db.session.commit()
    enqueue_ingestion(job)
    return jsonify({"job_id": job.id, "status": job.status}), 202


def _session_json(session):
    return {
        "id": session.id, "title": session.title, "collection_id": session.collection_id,
        "model": session.model, "settings": session.settings_json,
        "created_at": session.created_at.isoformat(), "updated_at": session.updated_at.isoformat(),
    }


@api.route("/chat/sessions", methods=["GET", "POST"])
@auth_required
def chat_sessions():
    if request.method == "GET":
        items = ChatSession.query.filter_by(owner_id=g.user.id).order_by(ChatSession.updated_at.desc()).all()
        return jsonify({"sessions": [_session_json(item) for item in items]})
    data = request.get_json(silent=True) or {}
    collection_id = data.get("collection_id") or None
    if collection_id in ("", "null", "undefined"):
        collection_id = None
    if collection_id and not _owned_collection(collection_id):
        return jsonify({"error": "Collection not found"}), 404
    session = ChatSession(
        owner_id=g.user.id,
        title=(str(data.get("title") or "New chat").strip() or "New chat")[:300],
        collection_id=collection_id,
        model=data.get("model") or None,
        settings_json=data.get("settings") or {},
    )
    db.session.add(session)
    db.session.commit()
    return jsonify(_session_json(session)), 201


@api.route("/chat/sessions/<session_id>", methods=["GET", "PATCH", "DELETE"])
@auth_required
def chat_session_detail(session_id):
    session = ChatSession.query.filter_by(id=session_id, owner_id=g.user.id).first()
    if not session:
        return jsonify({"error": "Session not found"}), 404
    if request.method == "DELETE":
        db.session.delete(session)
        db.session.commit()
        return "", 204
    if request.method == "PATCH":
        data = request.get_json(silent=True) or {}
        session.title = data.get("title", session.title)
        session.model = data.get("model", session.model)
        session.settings_json = data.get("settings", session.settings_json)
        db.session.commit()
        return jsonify(_session_json(session))
    messages = ChatMessage.query.filter_by(session_id=session.id).order_by(ChatMessage.created_at).all()
    return jsonify({**_session_json(session), "messages": [{
        "id": message.id, "role": message.role, "content": message.content,
        "tool": message.tool, "feedback": message.feedback, "created_at": message.created_at.isoformat(),
    } for message in messages]})


def _invoke_model(prompt, settings):
    provider = current_app.config["LLM_PROVIDER"]
    try:
        if provider == "xai":
            key = current_app.config.get("XAI_API_KEY")
            if not key:
                return None
            from openai import OpenAI

            client = OpenAI(
                api_key=key,
                base_url=current_app.config["XAI_BASE_URL"],
                timeout=15.0,
                max_retries=0,
            )
            response = client.chat.completions.create(
                model=settings.get("model") or current_app.config["XAI_MODEL"],
                messages=[{"role": "user", "content": prompt}],
                temperature=float(settings.get("temperature", 0.3)),
                max_tokens=int(settings.get("max_tokens", 2048)),
            )
            return response.choices[0].message.content

        key = current_app.config.get("GROQ_API_KEY")
        if not key:
            return None
        from groq import Groq

        client = Groq(api_key=key)
        response = client.chat.completions.create(
            model=settings.get("model") or current_app.config["GROQ_MODEL"],
            messages=[{"role": "user", "content": prompt}],
            temperature=float(settings.get("temperature", 0.3)),
            max_tokens=int(settings.get("max_tokens", 2048)),
        )
        return response.choices[0].message.content
    except Exception:
        current_app.logger.exception("LLM invocation failed")
        return None


def _stream_model(prompt, settings):
    """Yield provider tokens as they arrive instead of buffering the full answer."""
    provider = current_app.config["LLM_PROVIDER"]
    if provider == "xai":
        key = current_app.config.get("XAI_API_KEY")
        if not key:
            return
        from openai import OpenAI

        client = OpenAI(
            api_key=key,
            base_url=current_app.config["XAI_BASE_URL"],
            timeout=15.0,
            max_retries=0,
        )
        stream = client.chat.completions.create(
            model=settings.get("model") or current_app.config["XAI_MODEL"],
            messages=[{"role": "user", "content": prompt}],
            temperature=float(settings.get("temperature", 0.3)),
            max_tokens=int(settings.get("max_tokens", 2048)),
            stream=True,
        )
        for chunk in stream:
            content = chunk.choices[0].delta.content if chunk.choices else None
            if content:
                yield content
        return

    key = current_app.config.get("GROQ_API_KEY")
    if not key:
        return
    from groq import Groq

    client = Groq(api_key=key)
    stream = client.chat.completions.create(
        model=settings.get("model") or current_app.config["GROQ_MODEL"],
        messages=[{"role": "user", "content": prompt}],
        temperature=float(settings.get("temperature", 0.3)),
        max_tokens=int(settings.get("max_tokens", 2048)),
        stream=True,
    )
    for chunk in stream:
        content = chunk.choices[0].delta.content if chunk.choices else None
        if content:
            yield content


def _prepare_chat(data):
    query = str(data.get("query") or data.get("message") or "").strip()
    if not query:
        raise ValueError("Query is required")
    session = None
    if data.get("session_id"):
        session = ChatSession.query.filter_by(id=data["session_id"], owner_id=g.user.id).first()
        if not session:
            raise LookupError("Session not found")
    incoming_settings = data.get("settings") or data.get("retrieval") or {}
    if session is None:
        session = ChatSession(
            owner_id=g.user.id, title=query[:100], collection_id=data.get("collection_id"),
            model=data.get("model"), settings_json=incoming_settings,
        )
        db.session.add(session)
        db.session.flush()
    settings = {**(session.settings_json or {}), **incoming_settings}
    if data.get("model"):
        settings["model"] = data["model"]
        session.model = data["model"]
    max_chunks = int(settings.get("max_chunks") or current_app.config["MAX_CONTEXT_CHUNKS"])
    results = hybrid_search(
        g.user.id, query, data.get("collection_id") or session.collection_id,
        data.get("document_ids"), max_chunks,
    )
    citations = [serialize_citation(chunk, rank, score) for rank, (chunk, score, *_rest) in enumerate(results, 1)]
    context = "\n\n".join(
        f"[{citation['document']} {citation['location']}] {chunk.text}"
        for (chunk, *_), citation in zip(results, citations)
    )
    recent = ChatMessage.query.filter_by(session_id=session.id).order_by(ChatMessage.created_at.desc()).limit(
        current_app.config["CHAT_MEMORY_MESSAGES"]
    ).all()
    memory = "\n".join(f"{item.role}: {item.content}" for item in reversed(recent))
    tool = data.get("tool", "concept_explainer")
    prompt = build_prompt(tool, query, context, memory)
    user_message = ChatMessage(session_id=session.id, role="user", content=query, tool=tool)
    db.session.add(user_message)
    db.session.commit()
    return session, settings, prompt, context, citations


def _finish_chat(session, answer, citations, tool, started):
    default_model = (
        current_app.config["XAI_MODEL"]
        if current_app.config["LLM_PROVIDER"] == "xai"
        else current_app.config["GROQ_MODEL"]
    )
    message = ChatMessage(
        session_id=session.id, role="assistant", content=answer, tool=tool,
        model=session.model or default_model,
        latency_ms=int((time.monotonic() - started) * 1000),
    )
    db.session.add(message)
    db.session.flush()
    for item in citations:
        db.session.add(Citation(
            message_id=message.id, chunk_id=item["chunk_id"], document_id=item["document_id"],
            rank=item["rank"], score=item["score"], quote=item["quote"], metadata_json=item["location"],
        ))
    db.session.commit()
    return message


@api.post("/chat")
@auth_required
def chat():
    data = request.get_json(silent=True) or {}
    started = time.monotonic()
    try:
        session, settings, prompt, context, citations = _prepare_chat(data)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except LookupError as exc:
        return jsonify({"error": str(exc)}), 404
    answer = _invoke_model(prompt, settings)
    if answer is None:
        answer = (
            "No LLM provider is configured. Here is the most relevant indexed context:\n\n" + context
            if context else "No relevant indexed context was found and no LLM provider is configured."
        )
    message = _finish_chat(session, answer, citations, data.get("tool", "concept_explainer"), started)
    return jsonify({
        "response": answer, "session_id": session.id, "message_id": message.id,
        "source": "documents" if citations else "model", "tool": data.get("tool", "concept_explainer"),
        "citations": citations,
    })


@api.post("/chat/stream")
@auth_required
def stream_chat():
    data = request.get_json(silent=True) or {}
    started = time.monotonic()
    try:
        session, settings, prompt, context, citations = _prepare_chat(data)
    except (ValueError, LookupError) as exc:
        return jsonify({"error": str(exc)}), 400
    @stream_with_context
    def events():
        parts = []
        try:
            for token in _stream_model(prompt, settings):
                parts.append(token)
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
        except Exception as exc:
            current_app.logger.exception("Streaming LLM invocation failed")
            status = getattr(exc, "status_code", None)
            if status == 403:
                failure = (
                    "Grok is configured, but the xAI account has no API credits or license. "
                    "Add credits in the xAI Console, then try again."
                )
            else:
                failure = f"The AI provider request failed: {exc}"
            parts.append(failure)
            yield f"data: {json.dumps({'type': 'token', 'content': failure, 'error': True})}\n\n"
        answer = "".join(parts)
        if not answer:
            answer = (
                "No LLM provider is configured. Here is the most relevant indexed context:\n\n" + context
                if context else "No relevant indexed context was found and no LLM provider is configured."
            )
            yield f"data: {json.dumps({'type': 'token', 'content': answer})}\n\n"
        message = _finish_chat(session, answer, citations, data.get("tool", "concept_explainer"), started)
        yield f"data: {json.dumps({'type': 'done', 'message_id': message.id, 'session_id': session.id, 'citations': citations, 'response': answer})}\n\n"

    return Response(events(), mimetype="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@api.post("/messages/<message_id>/feedback")
@api.post("/feedback")
@auth_required
def feedback(message_id=None):
    data = request.get_json(silent=True) or {}
    message_id = message_id or data.get("message_id")
    if not message_id:
        return jsonify({"error": "message_id is required"}), 400
    message = ChatMessage.query.join(ChatSession).filter(
        ChatMessage.id == message_id, ChatSession.owner_id == g.user.id
    ).first()
    if not message:
        return jsonify({"error": "Message not found"}), 404
    rating = data.get("rating", data.get("score"))
    try:
        rating = int(rating)
    except (TypeError, ValueError):
        rating = None
    if rating not in (-1, 0, 1):
        return jsonify({"error": "Rating must be -1, 0, or 1"}), 400
    message.feedback, message.feedback_comment = rating, data.get("comment")
    db.session.commit()
    return jsonify({"id": message.id, "feedback": rating})


@api.post("/chat/stop")
@auth_required
def stop_chat():
    # Client abort is the primary stop mechanism; this endpoint acknowledges best-effort stop requests.
    data = request.get_json(silent=True) or {}
    return jsonify({"ok": True, "session_id": data.get("session_id")})


@api.post("/export")
@auth_required
def export_content():
    data = request.get_json(silent=True) or {}
    fmt = str(data.get("format") or "md").lower()
    session_id = data.get("session_id")
    content = data.get("content")
    if session_id:
        return export_chat(session_id, fmt)
    if content is None:
        return jsonify({"error": "content or session_id is required"}), 400
    if fmt == "json":
        payload = json.dumps({"content": content, "message_id": data.get("message_id")}, indent=2).encode()
        return send_file(io.BytesIO(payload), as_attachment=True, download_name="export.json", mimetype="application/json")
    if fmt == "md":
        return send_file(io.BytesIO(str(content).encode()), as_attachment=True, download_name="export.md", mimetype="text/markdown")
    if fmt == "docx":
        try:
            from docx import Document as WordDocument
            output, doc = io.BytesIO(), WordDocument()
            doc.add_heading("Export", 0)
            doc.add_paragraph(str(content))
            doc.save(output)
            output.seek(0)
            return send_file(output, as_attachment=True, download_name="export.docx", mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        except ImportError:
            return jsonify({"error": "DOCX export dependency unavailable"}), 501
    if fmt == "pdf":
        try:
            from reportlab.lib.pagesizes import letter
            from reportlab.pdfgen import canvas
            output = io.BytesIO()
            pdf = canvas.Canvas(output, pagesize=letter)
            y = 750
            for line in str(content).splitlines() or [""]:
                for part in [line[i:i + 95] for i in range(0, max(1, len(line)), 95)]:
                    if y < 50:
                        pdf.showPage()
                        y = 750
                    pdf.drawString(50, y, part)
                    y -= 14
            pdf.save()
            output.seek(0)
            return send_file(output, as_attachment=True, download_name="export.pdf", mimetype="application/pdf")
        except ImportError:
            return jsonify({"error": "PDF export dependency unavailable"}), 501
    return jsonify({"error": "Unsupported export format"}), 400


@api.post("/tools/flashcards")
@auth_required
def tools_flashcards():
    data = request.get_json(silent=True) or {}
    data = {
        **data,
        "query": data.get("query") or f"Create {data.get('count', 10)} flashcards from the selected study materials.",
        "tool": "flashcard_generator",
    }
    started = time.monotonic()
    try:
        session, settings, prompt, context, citations = _prepare_chat(data)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except LookupError as exc:
        return jsonify({"error": str(exc)}), 404
    answer = _invoke_model(prompt, settings) or context
    message = _finish_chat(session, answer, citations, "flashcard_generator", started)
    cards = []
    for block in re.split(r"\n\s*\n", answer):
        q_match = re.search(r"(?:Q(?:uestion)?|Front)\s*[:.-]\s*(.+)", block, re.I)
        a_match = re.search(r"(?:A(?:nswer)?|Back)\s*[:.-]\s*(.+)", block, re.I | re.S)
        if q_match and a_match:
            cards.append({"front": q_match.group(1).strip(), "back": a_match.group(1).strip()})
    if not cards:
        cards = [{"front": "Study summary", "back": answer[:1200]}]
    return jsonify({
        "flashcards": cards[: int(data.get("count", 10))],
        "response": answer,
        "session_id": session.id,
        "message_id": message.id,
        "citations": citations,
    })


@api.post("/tools/compare")
@auth_required
def tools_compare():
    data = request.get_json(silent=True) or {}
    document_ids = data.get("document_ids") or []
    if len(document_ids) < 2:
        return jsonify({"error": "Select at least two documents"}), 400
    data = {
        **data,
        "query": data.get("query") or "Compare the selected documents and highlight agreements, contradictions, and unique topics.",
        "tool": "document_comparison",
        "document_ids": document_ids[:4],
    }
    started = time.monotonic()
    try:
        session, settings, prompt, context, citations = _prepare_chat(data)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except LookupError as exc:
        return jsonify({"error": str(exc)}), 404
    answer = _invoke_model(prompt, settings) or context or "No comparable content was found."
    message = _finish_chat(session, answer, citations, "document_comparison", started)
    return jsonify({
        "comparison": answer,
        "response": answer,
        "session_id": session.id,
        "message_id": message.id,
        "citations": citations,
    })


@api.get("/metrics")
@auth_required
def metrics():
    documents = Document.query.filter_by(owner_id=g.user.id)
    sessions = ChatSession.query.filter_by(owner_id=g.user.id)
    messages = ChatMessage.query.join(ChatSession).filter(ChatSession.owner_id == g.user.id)
    return jsonify({
        "documents": documents.count(),
        "ready_documents": documents.filter_by(status="ready").count(),
        "chunks": Chunk.query.filter_by(owner_id=g.user.id).count(),
        "sessions": sessions.count(),
        "messages": messages.count(),
        "average_latency_ms": db.session.query(func.avg(ChatMessage.latency_ms)).join(ChatSession).filter(
            ChatSession.owner_id == g.user.id
        ).scalar() or 0,
        "storage_bytes": g.user.storage_bytes,
    })


@api.get("/chat/sessions/<session_id>/export.<format>")
@auth_required
def export_chat(session_id, format):
    session = ChatSession.query.filter_by(id=session_id, owner_id=g.user.id).first()
    if not session:
        return jsonify({"error": "Session not found"}), 404
    messages = ChatMessage.query.filter_by(session_id=session.id).order_by(ChatMessage.created_at).all()
    records = [{"role": item.role, "content": item.content, "created_at": item.created_at.isoformat()} for item in messages]
    if format == "json":
        return send_file(io.BytesIO(json.dumps({"session": _session_json(session), "messages": records}, indent=2).encode()), as_attachment=True, download_name="chat.json", mimetype="application/json")
    markdown = f"# {session.title}\n\n" + "\n\n".join(f"## {item['role'].title()}\n{item['content']}" for item in records)
    if format == "md":
        return send_file(io.BytesIO(markdown.encode()), as_attachment=True, download_name="chat.md", mimetype="text/markdown")
    if format == "docx":
        try:
            from docx import Document as WordDocument
            output, doc = io.BytesIO(), WordDocument()
            doc.add_heading(session.title, 0)
            for item in records:
                doc.add_heading(item["role"].title(), level=1)
                doc.add_paragraph(item["content"])
            doc.save(output)
            output.seek(0)
            return send_file(output, as_attachment=True, download_name="chat.docx", mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        except ImportError:
            return jsonify({"error": "DOCX export dependency unavailable"}), 501
    if format == "pdf":
        try:
            from reportlab.lib.pagesizes import letter
            from reportlab.pdfgen import canvas
            output = io.BytesIO()
            pdf = canvas.Canvas(output, pagesize=letter)
            y = 750
            for line in markdown.splitlines():
                for part in [line[i:i + 95] for i in range(0, max(1, len(line)), 95)]:
                    if y < 50:
                        pdf.showPage()
                        y = 750
                    pdf.drawString(50, y, part)
                    y -= 14
            pdf.save()
            output.seek(0)
            return send_file(output, as_attachment=True, download_name="chat.pdf", mimetype="application/pdf")
        except ImportError:
            return jsonify({"error": "PDF export dependency unavailable"}), 501
    return jsonify({"error": "Unsupported export format"}), 400

