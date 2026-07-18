import uuid
from datetime import datetime, timezone

from extensions import db
from sqlalchemy.types import JSON, TypeDecorator

try:
    from pgvector.sqlalchemy import Vector
except ImportError:
    Vector = None


class EmbeddingType(TypeDecorator):
    """Native pgvector on Postgres and portable JSON elsewhere."""

    impl = JSON
    cache_ok = True

    def load_dialect_impl(self, dialect):
        # Prefer native pgvector only when the extension is available.
        # On managed Postgres without pgvector, fall back to JSON so create_all works.
        if dialect.name == "postgresql" and Vector is not None:
            try:
                from flask import current_app

                if current_app.config.get("_PGVECTOR_AVAILABLE", True):
                    return dialect.type_descriptor(Vector(384))
            except RuntimeError:
                # Outside app context during import — try native type; create_all
                # will still succeed if the extension exists.
                return dialect.type_descriptor(Vector(384))
        return dialect.type_descriptor(JSON())


def uid():
    return str(uuid.uuid4())


def utcnow():
    return datetime.now(timezone.utc)


class TimestampMixin:
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class User(TimestampMixin, db.Model):
    id = db.Column(db.String(64), primary_key=True)
    email = db.Column(db.String(320), unique=True, index=True)
    display_name = db.Column(db.String(200))
    storage_bytes = db.Column(db.BigInteger, default=0, nullable=False)


class Collection(TimestampMixin, db.Model):
    id = db.Column(db.String(36), primary_key=True, default=uid)
    owner_id = db.Column(db.String(64), db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text)


class CollectionMembership(TimestampMixin, db.Model):
    id = db.Column(db.String(36), primary_key=True, default=uid)
    collection_id = db.Column(db.String(36), db.ForeignKey("collection.id", ondelete="CASCADE"), nullable=False)
    user_id = db.Column(db.String(64), db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    role = db.Column(db.String(20), default="viewer", nullable=False)
    __table_args__ = (db.UniqueConstraint("collection_id", "user_id"),)


class Document(TimestampMixin, db.Model):
    id = db.Column(db.String(36), primary_key=True, default=uid)
    owner_id = db.Column(db.String(64), db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    collection_id = db.Column(db.String(36), db.ForeignKey("collection.id", ondelete="SET NULL"), index=True)
    filename = db.Column(db.String(500), nullable=False)
    object_key = db.Column(db.String(700), nullable=False)
    mime_type = db.Column(db.String(150), nullable=False)
    extension = db.Column(db.String(20), nullable=False)
    sha256 = db.Column(db.String(64), nullable=False, index=True)
    size_bytes = db.Column(db.BigInteger, nullable=False)
    status = db.Column(db.String(30), default="queued", nullable=False, index=True)
    error = db.Column(db.Text)
    page_count = db.Column(db.Integer)
    metadata_json = db.Column(db.JSON, default=dict, nullable=False)
    __table_args__ = (db.UniqueConstraint("owner_id", "sha256", name="uq_owner_document_hash"),)


class IngestionJob(TimestampMixin, db.Model):
    id = db.Column(db.String(36), primary_key=True, default=uid)
    owner_id = db.Column(db.String(64), db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = db.Column(db.String(36), db.ForeignKey("document.id", ondelete="CASCADE"), nullable=False, index=True)
    task_id = db.Column(db.String(100))
    status = db.Column(db.String(30), default="queued", nullable=False)
    progress = db.Column(db.Integer, default=0, nullable=False)
    attempts = db.Column(db.Integer, default=0, nullable=False)
    cancel_requested = db.Column(db.Boolean, default=False, nullable=False)
    error = db.Column(db.Text)


class Chunk(TimestampMixin, db.Model):
    id = db.Column(db.String(36), primary_key=True, default=uid)
    document_id = db.Column(db.String(36), db.ForeignKey("document.id", ondelete="CASCADE"), nullable=False, index=True)
    owner_id = db.Column(db.String(64), db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    ordinal = db.Column(db.Integer, nullable=False)
    text = db.Column(db.Text, nullable=False)
    token_count = db.Column(db.Integer)
    embedding = db.Column(EmbeddingType())
    metadata_json = db.Column(db.JSON, default=dict, nullable=False)
    __table_args__ = (db.UniqueConstraint("document_id", "ordinal"),)


class ChatSession(TimestampMixin, db.Model):
    id = db.Column(db.String(36), primary_key=True, default=uid)
    owner_id = db.Column(db.String(64), db.ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    title = db.Column(db.String(300), default="New chat", nullable=False)
    collection_id = db.Column(db.String(36), db.ForeignKey("collection.id", ondelete="SET NULL"))
    model = db.Column(db.String(120))
    settings_json = db.Column(db.JSON, default=dict, nullable=False)


class ChatMessage(TimestampMixin, db.Model):
    id = db.Column(db.String(36), primary_key=True, default=uid)
    session_id = db.Column(db.String(36), db.ForeignKey("chat_session.id", ondelete="CASCADE"), nullable=False, index=True)
    role = db.Column(db.String(20), nullable=False)
    content = db.Column(db.Text, nullable=False)
    tool = db.Column(db.String(50))
    model = db.Column(db.String(120))
    latency_ms = db.Column(db.Integer)
    prompt_tokens = db.Column(db.Integer)
    completion_tokens = db.Column(db.Integer)
    feedback = db.Column(db.Integer)
    feedback_comment = db.Column(db.Text)


class Citation(TimestampMixin, db.Model):
    id = db.Column(db.String(36), primary_key=True, default=uid)
    message_id = db.Column(db.String(36), db.ForeignKey("chat_message.id", ondelete="CASCADE"), nullable=False, index=True)
    chunk_id = db.Column(db.String(36), db.ForeignKey("chunk.id", ondelete="SET NULL"))
    document_id = db.Column(db.String(36), db.ForeignKey("document.id", ondelete="SET NULL"))
    rank = db.Column(db.Integer, nullable=False)
    score = db.Column(db.Float)
    quote = db.Column(db.Text)
    metadata_json = db.Column(db.JSON, default=dict, nullable=False)

