import pytest

pytest.importorskip("flask_sqlalchemy")

from app import create_app
from config import TestConfig
from extensions import db


@pytest.fixture()
def app(tmp_path):
    class LocalTestConfig(TestConfig):
        UPLOAD_ROOT = tmp_path / "objects"

    application = create_app(LocalTestConfig)
    with application.app_context():
        db.drop_all()
        db.create_all()
    yield application
    with application.app_context():
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def app_context(app):
    with app.app_context():
        yield

