"""Celery worker entrypoint that bootstraps the Flask app before consuming jobs."""

from app import create_app
from tasks import celery_app, init_celery

flask_app = create_app()
init_celery(flask_app)

# Expose for: celery -A celery_worker.celery_app worker
__all__ = ["celery_app", "flask_app"]
