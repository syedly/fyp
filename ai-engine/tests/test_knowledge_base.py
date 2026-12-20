import asyncio
from datetime import datetime, timezone

import jwt
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services import knowledge_base


class FakeCursor:
    def __init__(self, rows):
        self.rows = list(rows)

    def sort(self, *_args):
        return self

    def limit(self, count):
        self.rows = self.rows[:count]
        return self

    def __iter__(self):
        return iter(self.rows)


class FakeCollection:
    def __init__(self, rows=None):
        self.rows = list(rows or [])
        self.queries = []

    def find(self, query, _projection=None):
        self.queries.append(query)
        return FakeCursor([
            row for row in self.rows
            if all(row.get(key) == value for key, value in query.items())
        ])

    def find_one(self, query, _projection=None):
        return next((
            row for row in self.rows
            if all(row.get(key) == value for key, value in query.items())
        ), None)

    def count_documents(self, query):
        return sum(
            all(row.get(key) == value for key, value in query.items())
            for row in self.rows
        )

    def insert_one(self, row):
        self.rows.append(dict(row))

    def insert_many(self, rows, ordered=True):
        self.rows.extend(dict(row) for row in rows)

    def delete_many(self, query):
        before = len(self.rows)
        self.rows = [
            row for row in self.rows
            if not all(row.get(key) == value for key, value in query.items())
        ]
        return type("DeleteResult", (), {"deleted_count": before - len(self.rows)})()

    def delete_one(self, query):
        row = self.find_one(query)
        if row:
            self.rows.remove(row)
        return type("DeleteResult", (), {"deleted_count": 1 if row else 0})()


def access_token(user_id):
    return jwt.encode(
        {"sub": user_id, "type": "access"},
        settings.JWT_SECRET,
        algorithm="HS256",
    )


def test_search_uses_only_the_current_users_relevant_pdf_chunks(monkeypatch):
    documents = FakeCollection()
    chunks = FakeCollection([
        {"user_id": "student-1", "filename": "biology.pdf", "text": "Cell structure", "embedding": [1.0, 0.0]},
        {"user_id": "student-2", "filename": "private.pdf", "text": "Other user's data", "embedding": [1.0, 0.0]},
        {"user_id": "student-1", "filename": "history.pdf", "text": "Unrelated content", "embedding": [0.0, 1.0]},
    ])
    monkeypatch.setattr(knowledge_base, "_get_collections", lambda: (documents, chunks))
    monkeypatch.setattr(knowledge_base, "embed_texts", lambda _texts: [[1.0, 0.0]])

    results = asyncio.run(knowledge_base.search_knowledge("student-1", "cell structure"))

    assert [row["filename"] for row in results] == ["biology.pdf"]
    assert chunks.queries == [{"user_id": "student-1"}]


def test_pdf_upload_extracts_chunks_and_persists_embeddings(monkeypatch):
    observed = {}

    monkeypatch.setattr(knowledge_base, "extract_text_from_pdf", lambda _data: "Extracted PDF text")
    monkeypatch.setattr(knowledge_base, "chunk_text", lambda text, size, overlap: [text])
    monkeypatch.setattr(knowledge_base, "_check_capacity", lambda user_id, count: observed.update(
        user_id=user_id, chunk_count=count,
    ))
    monkeypatch.setattr(knowledge_base, "embed_texts", lambda chunks: [[0.5, 0.5] for _ in chunks])

    def insert(user_id, filename, size_bytes, chunks, embeddings):
        observed.update(filename=filename, size_bytes=size_bytes, chunks=chunks, embeddings=embeddings)
        return {"id": "document-1", "filename": filename, "chunkCount": len(chunks)}

    monkeypatch.setattr(knowledge_base, "_insert_document", insert)
    result = asyncio.run(knowledge_base.add_pdf("student-1", "notes.pdf", b"pdf-bytes"))

    assert result["id"] == "document-1"
    assert observed == {
        "user_id": "student-1",
        "chunk_count": 1,
        "filename": "notes.pdf",
        "size_bytes": 9,
        "chunks": ["Extracted PDF text"],
        "embeddings": [[0.5, 0.5]],
    }


def test_document_storage_persists_user_scoped_chunks(monkeypatch):
    documents = FakeCollection()
    chunks = FakeCollection()
    monkeypatch.setattr(knowledge_base, "_get_collections", lambda: (documents, chunks))

    result = knowledge_base._insert_document(
        "student-1",
        "notes.pdf",
        9,
        ["Passage one"],
        [[0.25, 0.75]],
    )

    assert result["filename"] == "notes.pdf"
    assert len(documents.rows) == 1
    assert documents.rows[0]["user_id"] == "student-1"
    assert len(chunks.rows) == 1
    assert chunks.rows[0]["user_id"] == "student-1"
    assert chunks.rows[0]["document_id"] == documents.rows[0]["_id"]
    assert chunks.rows[0]["embedding"] == [0.25, 0.75]


def test_delete_cannot_remove_another_users_pdf(monkeypatch):
    from bson import ObjectId

    document_id = ObjectId()
    documents = FakeCollection([{
        "_id": document_id,
        "user_id": "student-2",
        "filename": "private.pdf",
        "created_at": datetime.now(timezone.utc),
    }])
    chunks = FakeCollection([{"user_id": "student-2", "document_id": document_id}])
    monkeypatch.setattr(knowledge_base, "_get_collections", lambda: (documents, chunks))

    assert asyncio.run(knowledge_base.delete_document("student-1", str(document_id))) is False
    assert len(documents.rows) == 1
    assert len(chunks.rows) == 1


def test_knowledge_upload_route_requires_auth_and_forwards_user_scope(monkeypatch):
    calls = []

    async def fake_add_pdf(user_id, filename, file_bytes):
        calls.append((user_id, filename, file_bytes))
        return {"id": "doc-1", "filename": filename, "chunkCount": 1}

    monkeypatch.setattr(knowledge_base, "add_pdf", fake_add_pdf)
    with TestClient(app) as client:
        response = client.post(
            "/knowledge/documents",
            headers={"Authorization": f"Bearer {access_token('student-1')}"},
            files={"file": ("C:\\uploads\\notes.pdf", b"pdf-bytes", "application/pdf")},
        )
        unauthenticated = client.get("/knowledge/documents")

    assert response.status_code == 201
    assert response.json()["document"]["filename"] == "notes.pdf"
    assert calls == [("student-1", "notes.pdf", b"pdf-bytes")]
    assert unauthenticated.status_code in (401, 422)


def test_pdf_upload_rejects_other_file_types():
    with TestClient(app) as client:
        response = client.post(
            "/knowledge/documents",
            headers={"Authorization": f"Bearer {access_token('student-1')}"},
            files={"file": ("notes.txt", b"not a pdf", "text/plain")},
        )

    assert response.status_code == 415
    assert response.json()["detail"]["code"] == "UNSUPPORTED_KNOWLEDGE_FILE"
