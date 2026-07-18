import os

from flask import Flask, jsonify
from flask_cors import CORS
from sqlalchemy import event

from api import api
from config import Config
from extensions import db
from tasks import celery_app, init_celery


def create_app(config_object=None):
    app = Flask(__name__)
    app.config.from_object(config_object or Config)
    CORS(app, origins=app.config["CORS_ORIGINS"], supports_credentials=True)
    db.init_app(app)
    app.register_blueprint(api)
    init_celery(app)

    @app.get("/")
    def root():
        return jsonify({
            "service": "docmind-backend",
            "status": "ok",
            "health": "/health",
            "api": "/api",
        })

    @app.get("/health")
    @app.get("/api/health")
    def health():
        database = "ok"
        try:
            db.session.execute(db.text("SELECT 1"))
        except Exception:
            database = "error"
        return jsonify({
            "status": "healthy" if database == "ok" else "degraded",
            "database": database,
            "storage": "minio" if app.config.get("MINIO_ENDPOINT") else "local",
            "queue": "eager" if app.config["CELERY_TASK_ALWAYS_EAGER"] else "celery",
        }), 200 if database == "ok" else 503

    @app.errorhandler(413)
    def too_large(_error):
        return jsonify({"error": "Upload exceeds configured size limit"}), 413

    with app.app_context():
        if db.engine.dialect.name == "sqlite":
            @event.listens_for(db.engine, "connect")
            def enable_sqlite_foreign_keys(connection, _record):
                cursor = connection.cursor()
                cursor.execute("PRAGMA foreign_keys=ON")
                cursor.close()
        elif db.engine.dialect.name == "postgresql":
            try:
                with db.engine.begin() as connection:
                    connection.execute(db.text("CREATE EXTENSION IF NOT EXISTS vector"))
                app.config["_PGVECTOR_AVAILABLE"] = True
            except Exception:
                app.config["_PGVECTOR_AVAILABLE"] = False
                app.logger.warning(
                    "Could not create pgvector extension; embeddings will use JSON storage"
                )
        db.create_all()
    return app


app = create_app()


if __name__ == "__main__":
    app.run(
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "5000")),
        debug=os.getenv("FLASK_DEBUG", "false").lower() == "true",
    )