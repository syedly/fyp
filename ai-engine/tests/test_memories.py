"""Mem0 extraction and Mongo memory operations stay scoped to the authenticated user."""
import asyncio
import hashlib
from types import SimpleNamespace

from app.services import memories


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows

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
        self.calls = []

    def find(self, query, _projection=None):
        self.calls.append(("find", query))
        return FakeCursor([
            row for row in self.rows
            if all(row.get(key) == value for key, value in query.items())
        ])

    def find_one(self, query, _projection=None):
        return next((
            row for row in self.rows
            if all(row.get(key) == value for key, value in query.items())
        ), None)

    def update_one(self, query, update, upsert=False):
        row = self.find_one(query)
        if row is not None:
            row.update(update.get("$set", {}))
            return type("UpdateResult", (), {"matched_count": 1})()
        if upsert:
            inserted = dict(update.get("$setOnInsert", {}))
            inserted.update(update.get("$set", {}))
            self.rows.append(inserted)
        return type("UpdateResult", (), {"matched_count": 0})()

    def delete_one(self, query):
        before = len(self.rows)
        self.rows = [
            row for row in self.rows
            if not all(row.get(key) == value for key, value in query.items())
        ]
        return type("DeleteResult", (), {"deleted_count": before - len(self.rows)})()

    def delete_many(self, query):
        return self.delete_one(query)


class FakeEmbedding:
    def embed(self, _text, _action):
        return [1.0, 0.0]

    def embed_batch(self, texts, memory_action=None):
        return [self.embed(text, memory_action) for text in texts]


class FakeMemory:
    def __init__(self):
        self.embedding_model = FakeEmbedding()
        self.vector_store = type("VectorStore", (), {"insert": lambda *_args, **_kwargs: None, "delete": lambda *_args: None})()
        self.add_calls = []

    def add(self, messages, *, user_id, metadata):
        self.add_calls.append((messages, user_id, metadata))
        return {"results": [{"id": "mem-1", "memory": "Student prefers visual examples.", "event": "ADD"}]}


def install_fakes(monkeypatch, rows=None):
    collection = FakeCollection(rows)
    memory = FakeMemory()
    monkeypatch.setattr(memories, "_get_collection", lambda: collection)
    monkeypatch.setattr(memories, "_get_memory", lambda *_args: memory)
    monkeypatch.setattr(memories, "embed_texts", lambda texts: [[1.0, 0.0] for _ in texts])
    return collection, memory


def credentials():
    return SimpleNamespace(
        provider="gemini",
        api_key="test-key",
        model="test-model",
        base_url=None,
    )


def test_search_uses_user_scoped_mongo_vectors(monkeypatch):
    collection, _ = install_fakes(monkeypatch, [
        {"_id": "own", "user_id": "student-1", "memory": "Own memory", "embedding": [1.0, 0.0]},
        {"_id": "other", "user_id": "student-2", "memory": "Other user's memory", "embedding": [1.0, 0.0]},
        {"_id": "unrelated", "user_id": "student-1", "memory": "Unrelated", "embedding": [0.0, 1.0]},
    ])

    result = asyncio.run(memories.search_memories("student-1", "study preference"))

    assert [row["id"] for row in result] == ["own"]
    assert collection.calls[0] == ("find", {"user_id": "student-1"})


def test_search_reembeds_legacy_vectors_to_the_local_dimension(monkeypatch):
    collection, _ = install_fakes(monkeypatch, [
        {"_id": "legacy", "user_id": "student-1", "memory": "Own memory", "embedding": [1.0, 0.0, 0.0]},
    ])

    result = asyncio.run(memories.search_memories("student-1", "study preference"))

    assert [row["id"] for row in result] == ["legacy"]
    assert collection.rows[0]["embedding"] == [1.0, 0.0]


def test_list_and_delete_are_scoped_by_user(monkeypatch):
    collection, _ = install_fakes(monkeypatch, [
        {"_id": "own", "user_id": "student-1", "memory": "Own memory"},
        {"_id": "foreign", "user_id": "student-2", "memory": "Foreign memory"},
    ])

    rows = asyncio.run(memories.get_memories("student-1"))
    deleted = asyncio.run(memories.delete_memory("student-1", "own"))
    foreign_deleted = asyncio.run(memories.delete_memory("student-1", "foreign"))

    assert [row["id"] for row in rows] == ["own"]
    assert deleted is True
    assert foreign_deleted is False
    assert all(row["user_id"] != "student-1" for row in collection.rows)


def test_mem0_extraction_persists_memory_and_embedding_to_mongodb(monkeypatch):
    collection, memory = install_fakes(monkeypatch)

    asyncio.run(memories.remember_conversation(
        "student-1", "I like diagrams.", "I'll use diagrams.", credentials(),
    ))

    assert memory.add_calls[0][1:] == ("student-1", {"source": "edupulse-chat"})
    assert len(collection.rows) == 1
    saved = collection.rows[0]
    assert saved["_id"] == "mem-1"
    assert saved["user_id"] == "student-1"
    assert saved["memory"] == "Student prefers visual examples."
    assert saved["embedding"] == [1.0, 0.0]
    assert saved["hash"] == hashlib.md5(saved["memory"].encode("utf-8")).hexdigest()
    assert saved["created_at"] and saved["updated_at"]


def test_search_without_saved_memories_skips_the_embedding_model(monkeypatch):
    install_fakes(monkeypatch)
    monkeypatch.setattr(memories, "embed_texts", lambda _texts: (_ for _ in ()).throw(AssertionError("not needed")))

    assert asyncio.run(memories.search_memories("student-1", "hello")) == []


def test_two_chats_can_save_memories_at_the_same_time():
    """mem0's telemetry keeps a lock file that lets only one Memory exist; it must stay off (app/__init__.py)."""
    from mem0.memory import telemetry

    assert telemetry.MEM0_TELEMETRY is False
