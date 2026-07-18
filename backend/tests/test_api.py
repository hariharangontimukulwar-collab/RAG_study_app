import io
from datetime import datetime, timedelta, timezone


HEADERS = {"X-Test-User": "user-1", "X-Test-Email": "learner@example.com"}


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.get_json()["database"] == "ok"


def test_collection_document_chat_flow(client):
    collection = client.post(
        "/api/collections", json={"name": "Biology"}, headers=HEADERS
    )
    assert collection.status_code == 201
    collection_id = collection.get_json()["id"]

    upload = client.post(
        "/api/documents",
        data={
            "collection_id": collection_id,
            "files": (io.BytesIO(b"Cells contain DNA and produce proteins."), "cells.txt"),
        },
        headers=HEADERS,
        content_type="multipart/form-data",
    )
    assert upload.status_code == 202
    payload = upload.get_json()
    assert payload["failures"] == []

    listing = client.get("/api/documents", headers=HEADERS).get_json()
    assert listing["documents"][0]["status"] == "ready"

    chat = client.post(
        "/api/chat",
        json={"query": "What do cells contain?", "collection_id": collection_id, "tool": "concept_explainer"},
        headers=HEADERS,
    )
    assert chat.status_code == 200
    assert chat.get_json()["citations"]
    assert "DNA" in chat.get_json()["response"]


def test_auth_is_required_when_enabled(app):
    app.config["AUTH_DISABLED"] = False
    response = app.test_client().get("/api/documents")
    assert response.status_code == 401


def test_auth_reuses_existing_email_identity(app):
    import jwt

    from extensions import db
    from models import User

    app.config["AUTH_DISABLED"] = False
    app.config["JWT_SECRET"] = "unit-test-jwt-secret-key-32bytes!"
    app.config["JWT_ISSUER"] = "docmind-frontend"
    app.config["JWT_AUDIENCE"] = "docmind-backend"

    with app.app_context():
        db.session.add(User(id="old-id", email="learner@example.com", display_name="Old"))
        db.session.commit()
        token = jwt.encode(
            {
                "sub": "new-id",
                "email": "learner@example.com",
                "name": "New",
                "iss": app.config["JWT_ISSUER"],
                "aud": app.config["JWT_AUDIENCE"],
                "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
            },
            app.config["JWT_SECRET"],
            algorithm="HS256",
        )

    client = app.test_client()
    response = client.get(
        "/api/documents",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200, response.get_json()
    with app.app_context():
        users = User.query.filter_by(email="learner@example.com").all()
        assert len(users) == 1
        assert users[0].id == "old-id"
