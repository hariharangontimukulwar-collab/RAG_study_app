import io

HEADERS = {"X-Test-User": "user-tools", "X-Test-Email": "tools@example.com"}


def _upload_txt(client, name, content, collection_id=None):
    data = {"files": (io.BytesIO(content.encode("utf-8")), name)}
    if collection_id:
        data["collection_id"] = collection_id
    response = client.post(
        "/api/documents/upload",
        data=data,
        headers=HEADERS,
        content_type="multipart/form-data",
    )
    assert response.status_code == 202
    return response.get_json()


def test_assign_collection_feedback_and_export(client):
    collection = client.post("/api/collections", json={"name": "Pack"}, headers=HEADERS)
    collection_id = collection.get_json()["id"]
    upload = _upload_txt(client, "a.txt", "Mitochondria produce ATP.")
    document_id = upload["documents"][0]["id"]

    assigned = client.post(
        f"/api/collections/{collection_id}/documents",
        json={"document_ids": [document_id]},
        headers=HEADERS,
    )
    assert assigned.status_code == 200

    chat = client.post(
        "/api/chat",
        json={"query": "What produce ATP?", "document_ids": [document_id], "tool": "ai_chat"},
        headers=HEADERS,
    )
    assert chat.status_code == 200
    body = chat.get_json()
    message_id = body["message_id"]
    session_id = body["session_id"]

    feedback = client.post(
        "/api/feedback",
        json={"message_id": message_id, "score": 1},
        headers=HEADERS,
    )
    assert feedback.status_code == 200

    exported = client.get(
        f"/api/chat/sessions/{session_id}/export.md",
        headers=HEADERS,
    )
    assert exported.status_code == 200
    assert b"ATP" in exported.data or b"What produce" in exported.data


def test_flashcards_and_compare_tools(client):
    first = _upload_txt(client, "one.txt", "Photosynthesis converts light into chemical energy.")
    second = _upload_txt(client, "two.txt", "Cellular respiration releases energy from glucose.")
    ids = [first["documents"][0]["id"], second["documents"][0]["id"]]

    cards = client.post(
        "/api/tools/flashcards",
        json={"document_ids": ids, "count": 3},
        headers=HEADERS,
    )
    assert cards.status_code == 200
    assert cards.get_json()["flashcards"]

    compare = client.post(
        "/api/tools/compare",
        json={"document_ids": ids},
        headers=HEADERS,
    )
    assert compare.status_code == 200
    assert compare.get_json()["comparison"]
