import asyncio
import hashlib
import logging
import math
import os
import threading
from datetime import datetime, timezone
from urllib.parse import urlparse

from ..core.config import settings
from ..core.errors import AIError
from ..core.provider_credentials import AIProviderCredentials
from .url_scraper import check_url

log = logging.getLogger("edupulse.ai")
_mongo_client = None
_mongo_collection = None
_memory_lock = threading.RLock()
MAX_STORED_MEMORIES = 1000
MAX_LISTED_MEMORIES = 100
MEMORY_EMBEDDING_DIMS = 384


def _get_collection():
    global _mongo_client, _mongo_collection
    if not settings.MONGODB_URI:
        raise AIError(503, "MEMORY_NOT_CONFIGURED", "Set MONGODB_URI for the AI engine to enable persistent memories.")
    with _memory_lock:
        if _mongo_collection is None:
            from pymongo import ASCENDING, DESCENDING, MongoClient

            _mongo_client = MongoClient(settings.MONGODB_URI, serverSelectionTimeoutMS=5000)
            _mongo_collection = _mongo_client[settings.MEM0_DB_NAME]["user_memories"]
            _mongo_collection.create_index(
                [("user_id", ASCENDING), ("hash", ASCENDING)],
                unique=True,
                name="user_memory_hash",
            )
            _mongo_collection.create_index(
                [("user_id", ASCENDING), ("updated_at", DESCENDING)],
                name="user_memory_updated",
            )
        return _mongo_collection


def _get_memory(credentials: AIProviderCredentials):
    if not settings.MONGODB_URI:
        raise AIError(503, "MEMORY_NOT_CONFIGURED", "Set MONGODB_URI for the AI engine to enable persistent memories.")
    llm_provider = credentials.provider
    model = credentials.model
    if llm_provider == "gemini" and model == "default":
        model = settings.model_chain()[0]
    llm_config = {
        "model": model,
        "api_key": credentials.api_key,
        "temperature": 0.1,
    }
    if credentials.provider in ("openai", "openrouter", "custom"):
        llm_provider = "openai"
        if credentials.provider == "openrouter":
            llm_config["openai_base_url"] = "https://openrouter.ai/api/v1"
        elif credentials.provider == "custom":
            parsed = urlparse(credentials.base_url or "")
            if parsed.scheme != "https" or not parsed.hostname or parsed.query or parsed.fragment:
                raise AIError(422, "INVALID_PROVIDER_URL", "Use a public HTTPS API base URL without query parameters.")
            check_url(credentials.base_url)
            llm_config["openai_base_url"] = credentials.base_url

    os.environ["MEM0_TELEMETRY"] = "false"
    from mem0 import Memory
    from mem0.utils.factory import EmbedderFactory

    EmbedderFactory.provider_to_class["fastembed"] = (
        "app.services.local_embedding.CachedFastEmbedEmbedding"
    )

    return Memory.from_config({
        "llm": {"provider": llm_provider, "config": llm_config},
        "embedder": {
            "provider": "fastembed",
            "config": {
                "model": "BAAI/bge-small-en-v1.5",
                "embedding_dims": MEMORY_EMBEDDING_DIMS,
            },
        },
        "vector_store": {
            "provider": "qdrant",
            "config": {
                "collection_name": "user_memories",
                "embedding_model_dims": MEMORY_EMBEDDING_DIMS,
                "path": ":memory:",
            },
        },
        "history_db_path": ":memory:",
    })


def _results(value):
    if isinstance(value, dict):
        rows = value.get("results", [])
        return rows if isinstance(rows, list) else []
    return value if isinstance(value, list) else []


def _qdrant_payload(user_id, row):
    memory_text = row.get("memory")
    return {
        "user_id": user_id,
        "data": memory_text,
        "hash": row.get("hash") or hashlib.md5(memory_text.encode("utf-8")).hexdigest(),
        "created_at": row.get("created_at"),
        "updated_at": row.get("updated_at"),
        "text_lemmatized": memory_text,
    }


def _hydrate_user(memory, user_id: str):
    collection = _get_collection()
    rows = list(collection.find(
        {"user_id": user_id},
        {"memory": 1, "embedding": 1, "hash": 1, "created_at": 1, "updated_at": 1},
    ).sort("updated_at", -1).limit(MAX_STORED_MEMORIES))
    vectors = []
    ids = []
    payloads = []
    for row in rows:
        vector = row.get("embedding")
        memory_text = row.get("memory")
        memory_id = str(row.get("_id") or "")
        if not isinstance(memory_text, str) or not memory_id:
            continue
        if not isinstance(vector, list) or len(vector) != MEMORY_EMBEDDING_DIMS:
            vector = memory.embedding_model.embed(memory_text, "add")
            collection.update_one(
                {"_id": row.get("_id"), "user_id": user_id},
                {"$set": {"embedding": [float(value) for value in vector]}},
            )
        vectors.append([float(value) for value in vector])
        ids.append(memory_id)
        payloads.append(_qdrant_payload(user_id, row))
    if vectors:
        memory.vector_store.insert(vectors=vectors, ids=ids, payloads=payloads)


def _fallback_credentials(credentials: AIProviderCredentials):
    """The credentials to try in turn: with the default Gemini setting, each model of the fallback chain (mem0 itself
    tries only one, so a busy or rate-limited model lost the memory, e.g. a changed language preference)."""
    if credentials.provider != "gemini" or credentials.model != "default":
        return [credentials]
    return [credentials.model_copy(update={"model": model}) for model in settings.model_chain()] or [credentials]


def _remember(user_id: str, user_message: str, assistant_message: str, credentials: AIProviderCredentials):
    attempts = _fallback_credentials(credentials)
    for attempt, attempt_credentials in enumerate(attempts, start=1):
        try:
            return _remember_with(user_id, user_message, assistant_message, attempt_credentials)
        except AIError:
            raise
        except Exception as exc:
            if attempt == len(attempts):
                raise
            log.warning(
                "Mem0 memory extraction failed with model=%s (%s); trying the next model.",
                attempt_credentials.model, type(exc).__name__,
            )


def _remember_with(user_id: str, user_message: str, assistant_message: str, credentials: AIProviderCredentials):
    memory = _get_memory(credentials)
    _hydrate_user(memory, user_id)
    extracted = _results(memory.add(
        [
            {"role": "user", "content": user_message},
            {"role": "assistant", "content": assistant_message},
        ],
        user_id=user_id,
        metadata={"source": "edupulse-chat"},
    ))
    collection = _get_collection()
    now = datetime.now(timezone.utc).isoformat()
    persistable = [
        row for row in extracted
        if isinstance(row, dict)
        and str(row.get("event") or "ADD").upper() != "DELETE"
        and isinstance(row.get("memory"), str)
        and row.get("memory", "").strip()
        and (row.get("id") or row.get("memory_id"))
    ]
    texts = [row["memory"].strip()[:2000] for row in persistable]
    vectors = memory.embedding_model.embed_batch(texts, memory_action="add") if texts else []
    vector_by_text = dict(zip(texts, vectors))
    for row in extracted:
        if not isinstance(row, dict):
            continue
        memory_id = str(row.get("id") or row.get("memory_id") or "")
        text = row.get("memory")
        event = str(row.get("event") or "ADD").upper()
        if not memory_id:
            continue
        if event == "DELETE":
            collection.delete_one({"_id": memory_id, "user_id": user_id})
            continue
        if not isinstance(text, str) or not text.strip():
            continue
        text = text.strip()[:2000]
        vector = [float(value) for value in vector_by_text[text]]
        memory_hash = hashlib.md5(text.encode("utf-8")).hexdigest()
        fields = {
            "memory": text,
            "embedding": vector,
            "updated_at": now,
            "source": "edupulse-chat",
        }
        if event == "UPDATE":
            updated = collection.update_one(
                {"_id": memory_id, "user_id": user_id},
                {"$set": {**fields, "hash": memory_hash}},
            )
            if updated.matched_count:
                continue
        collection.update_one(
            {"user_id": user_id, "hash": memory_hash},
            {
                "$set": fields,
                "$setOnInsert": {
                    "_id": memory_id,
                    "user_id": user_id,
                    "hash": memory_hash,
                    "created_at": now,
                },
            },
            upsert=True,
        )
    return extracted


async def remember_conversation(
    user_id: str,
    user_message: str,
    assistant_message: str,
    credentials: AIProviderCredentials,
):
    if not user_message.strip() or not assistant_message.strip():
        return None
    try:
        result = await asyncio.to_thread(_remember, user_id, user_message, assistant_message, credentials)
        log.info("Mem0 extracted and stored user-scoped chat memories in MongoDB")
        return result
    except Exception:
        log.exception("Mem0 could not save chat memory")
        raise


def _search(user_id: str, query: str, credentials: AIProviderCredentials):
    memory = _get_memory(credentials)
    query_vector = memory.embedding_model.embed(query, "search")
    query_norm = math.sqrt(sum(value * value for value in query_vector))
    if not query_norm:
        return []
    collection = _get_collection()
    rows = collection.find(
        {"user_id": user_id},
        {"memory": 1, "embedding": 1, "created_at": 1, "updated_at": 1},
    ).sort("updated_at", -1).limit(MAX_STORED_MEMORIES)
    scored = []
    for row in rows:
        vector = row.get("embedding")
        if not isinstance(vector, list):
            continue
        if len(vector) != len(query_vector):
            vector = memory.embedding_model.embed(str(row.get("memory") or ""), "add")
            collection.update_one(
                {"_id": row.get("_id"), "user_id": user_id},
                {"$set": {"embedding": [float(value) for value in vector]}},
            )
        norm = math.sqrt(sum(value * value for value in vector))
        if not norm:
            continue
        score = sum(left * right for left, right in zip(query_vector, vector)) / (query_norm * norm)
        if score >= 0.1:
            scored.append({
                "id": str(row.get("_id") or ""),
                "memory": row.get("memory", ""),
                "score": score,
                "created_at": row.get("created_at"),
                "updated_at": row.get("updated_at"),
            })
    return sorted(scored, key=lambda row: row["score"], reverse=True)[:5]


async def search_memories(user_id: str, query: str, credentials: AIProviderCredentials):
    return await asyncio.to_thread(_search, user_id, query, credentials)


def _get_all(user_id: str):
    from pymongo import DESCENDING

    return list(_get_collection().find(
        {"user_id": user_id},
        {"memory": 1, "created_at": 1, "updated_at": 1},
    ).sort("updated_at", DESCENDING).limit(MAX_LISTED_MEMORIES))


async def get_memories(user_id: str):
    try:
        rows = await asyncio.to_thread(_get_all, user_id)
        return [{
            "id": str(row.get("_id") or ""),
            "memory": row.get("memory", ""),
            "created_at": row.get("created_at"),
            "updated_at": row.get("updated_at"),
        } for row in rows]
    except AIError:
        raise
    except Exception as exc:
        log.exception("Mem0 could not list user memories")
        raise AIError(503, "MEMORY_UNAVAILABLE", "Memories are temporarily unavailable.") from exc


def _delete(user_id: str, memory_id: str):
    collection = _get_collection()
    if not collection.find_one({"_id": memory_id, "user_id": user_id}, {"_id": 1}):
        return False
    collection.delete_one({"_id": memory_id, "user_id": user_id})
    return True


async def delete_memory(user_id: str, memory_id: str):
    try:
        return await asyncio.to_thread(_delete, user_id, memory_id)
    except AIError:
        raise
    except Exception as exc:
        log.exception("Mem0 could not delete a user memory")
        raise AIError(503, "MEMORY_UNAVAILABLE", "Memories are temporarily unavailable.") from exc


def _delete_all(user_id: str):
    _get_collection().delete_many({"user_id": user_id})


async def delete_all_memories(user_id: str):
    try:
        await asyncio.to_thread(_delete_all, user_id)
    except AIError:
        raise
    except Exception as exc:
        log.exception("Mem0 could not clear user memories")
        raise AIError(503, "MEMORY_UNAVAILABLE", "Memories are temporarily unavailable.") from exc
