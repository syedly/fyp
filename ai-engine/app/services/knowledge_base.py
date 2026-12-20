import asyncio
import logging
import math
import threading
from datetime import datetime, timezone

from bson import ObjectId
from pymongo import ASCENDING, DESCENDING, MongoClient

from ..core.config import settings
from ..core.errors import AIError
from .chunker import chunk_text
from .local_embedding import embed_texts
from .pdf_parser import extract_text_from_pdf

log = logging.getLogger("edupulse.ai")

MAX_DOCUMENTS_PER_USER = 100
MAX_TOTAL_CHUNKS_PER_USER = 5000
MAX_DOCUMENT_CHARS = 1_000_000
CHUNK_TOKENS = 250
CHUNK_OVERLAP = 40
MAX_SEARCH_CHUNKS = 5000
MAX_RESULTS = 5
MIN_RELEVANCE_SCORE = 0.1

_mongo_client = None
_documents = None
_chunks = None
_mongo_lock = threading.Lock()


def _get_collections():
    global _mongo_client, _documents, _chunks
    if not settings.MONGODB_URI:
        raise AIError(503, "KNOWLEDGE_NOT_CONFIGURED", "Set MONGODB_URI for persistent knowledge files.")
    with _mongo_lock:
        if _documents is None or _chunks is None:
            _mongo_client = MongoClient(settings.MONGODB_URI, serverSelectionTimeoutMS=5000)
            database = _mongo_client[settings.MEM0_DB_NAME]
            _documents = database["knowledge_documents"]
            _chunks = database["knowledge_chunks"]
            _documents.create_index(
                [("user_id", ASCENDING), ("created_at", DESCENDING)],
                name="knowledge_documents_by_user",
            )
            _chunks.create_index(
                [("user_id", ASCENDING), ("document_id", ASCENDING), ("chunk_index", ASCENDING)],
                name="knowledge_chunks_by_document",
            )
    return _documents, _chunks


def _check_capacity(user_id, chunk_count):
    documents, chunks = _get_collections()
    if documents.count_documents({"user_id": user_id}) >= MAX_DOCUMENTS_PER_USER:
        raise AIError(413, "KNOWLEDGE_DOCUMENT_LIMIT", "Your knowledge base has reached its 100-file limit.")
    if chunks.count_documents({"user_id": user_id}) + chunk_count > MAX_TOTAL_CHUNKS_PER_USER:
        raise AIError(413, "KNOWLEDGE_SIZE_LIMIT", "Your knowledge base has reached its storage limit.")


def _insert_document(user_id, filename, size_bytes, text_chunks, embeddings):
    documents, chunks = _get_collections()
    _check_capacity(user_id, len(text_chunks))
    document_id = ObjectId()
    created_at = datetime.now(timezone.utc)
    document = {
        "_id": document_id,
        "user_id": user_id,
        "filename": filename,
        "size_bytes": size_bytes,
        "chunk_count": len(text_chunks),
        "created_at": created_at,
    }
    chunk_rows = [{
        "user_id": user_id,
        "document_id": document_id,
        "filename": filename,
        "chunk_index": index,
        "text": text,
        "embedding": [float(value) for value in embedding],
    } for index, (text, embedding) in enumerate(zip(text_chunks, embeddings))]
    try:
        documents.insert_one(document)
        chunks.insert_many(chunk_rows, ordered=True)
    except Exception as exc:
        try:
            chunks.delete_many({"user_id": user_id, "document_id": document_id})
            documents.delete_one({"user_id": user_id, "_id": document_id})
        except Exception:
            log.exception("Could not clean up an incomplete knowledge file upload")
        log.exception("Could not store an uploaded knowledge file")
        raise AIError(503, "KNOWLEDGE_STORAGE_FAILED", "The knowledge file could not be saved.") from exc
    return _document_summary(document)


def _document_summary(document):
    created_at = document.get("created_at")
    return {
        "id": str(document.get("_id") or ""),
        "filename": document.get("filename") or "",
        "sizeBytes": document.get("size_bytes", 0),
        "chunkCount": document.get("chunk_count", 0),
        "createdAt": created_at.isoformat() if hasattr(created_at, "isoformat") else created_at,
    }


async def add_pdf(user_id, filename, file_bytes):
    try:
        text = await asyncio.to_thread(extract_text_from_pdf, file_bytes)
    except AIError:
        raise
    except Exception as exc:
        log.exception("Could not extract text from an uploaded knowledge file")
        raise AIError(422, "INVALID_PDF", "Could not read that PDF.") from exc
    text = text.strip()
    if not text:
        raise AIError(422, "NO_ATTACHMENT_TEXT", "No selectable text was found in that PDF.")
    if len(text) > MAX_DOCUMENT_CHARS:
        raise AIError(413, "KNOWLEDGE_FILE_TOO_LARGE", "Extracted PDF text must be 1,000,000 characters or fewer.")

    text_chunks = chunk_text(text, CHUNK_TOKENS, CHUNK_OVERLAP)
    try:
        await asyncio.to_thread(_check_capacity, user_id, len(text_chunks))
    except AIError:
        raise
    except Exception as exc:
        log.exception("Could not check knowledge base storage limits")
        raise AIError(503, "KNOWLEDGE_UNAVAILABLE", "The knowledge base is temporarily unavailable.") from exc
    try:
        embeddings = await asyncio.to_thread(embed_texts, text_chunks)
    except Exception as exc:
        log.exception("Could not create embeddings for an uploaded knowledge file")
        raise AIError(503, "KNOWLEDGE_EMBEDDING_FAILED", "The knowledge file could not be indexed.") from exc
    if len(embeddings) != len(text_chunks):
        raise AIError(503, "KNOWLEDGE_EMBEDDING_FAILED", "The knowledge file could not be indexed.")
    try:
        return await asyncio.to_thread(
            _insert_document,
            user_id,
            filename,
            len(file_bytes),
            text_chunks,
            embeddings,
        )
    except AIError:
        raise
    except Exception as exc:
        log.exception("Knowledge file storage is unavailable")
        raise AIError(503, "KNOWLEDGE_UNAVAILABLE", "The knowledge base is temporarily unavailable.") from exc


def _list_documents(user_id):
    documents, _ = _get_collections()
    rows = documents.find({"user_id": user_id}).sort("created_at", DESCENDING).limit(MAX_DOCUMENTS_PER_USER)
    return [_document_summary(row) for row in rows]


async def list_documents(user_id):
    try:
        return await asyncio.to_thread(_list_documents, user_id)
    except AIError:
        raise
    except Exception as exc:
        log.exception("Could not list knowledge files")
        raise AIError(503, "KNOWLEDGE_UNAVAILABLE", "The knowledge base is temporarily unavailable.") from exc


def _delete_document(user_id, document_id):
    documents, chunks = _get_collections()
    if not ObjectId.is_valid(document_id):
        return False
    object_id = ObjectId(document_id)
    if not documents.find_one({"_id": object_id, "user_id": user_id}, {"_id": 1}):
        return False
    chunks.delete_many({"user_id": user_id, "document_id": object_id})
    documents.delete_one({"_id": object_id, "user_id": user_id})
    return True


async def delete_document(user_id, document_id):
    try:
        return await asyncio.to_thread(_delete_document, user_id, document_id)
    except AIError:
        raise
    except Exception as exc:
        log.exception("Could not delete a knowledge file")
        raise AIError(503, "KNOWLEDGE_UNAVAILABLE", "The knowledge base is temporarily unavailable.") from exc


def _search(user_id, query):
    _, chunks = _get_collections()
    rows = chunks.find(
        {"user_id": user_id},
        {"filename": 1, "text": 1, "embedding": 1, "document_id": 1, "chunk_index": 1},
    ).limit(MAX_SEARCH_CHUNKS)
    rows = list(rows)
    if not rows:
        return []

    query_vector = embed_texts([query])[0]
    query_norm = math.sqrt(sum(value * value for value in query_vector))
    if not query_norm:
        return []
    scored = []
    for row in rows:
        vector = row.get("embedding")
        if not isinstance(vector, list) or len(vector) != len(query_vector):
            log.warning("Skipping malformed knowledge embedding for user-scoped document")
            continue
        norm = math.sqrt(sum(value * value for value in vector))
        if not norm:
            continue
        score = sum(left * right for left, right in zip(query_vector, vector)) / (query_norm * norm)
        if score >= MIN_RELEVANCE_SCORE:
            scored.append({
                "filename": row.get("filename") or "Uploaded file",
                "text": row.get("text") or "",
                "score": score,
                "chunkIndex": row.get("chunk_index", 0),
            })
    return sorted(scored, key=lambda row: row["score"], reverse=True)[:MAX_RESULTS]


async def search_knowledge(user_id, query):
    if not query.strip():
        return []
    try:
        return await asyncio.to_thread(_search, user_id, query)
    except AIError:
        raise
    except Exception as exc:
        log.exception("Could not retrieve uploaded knowledge")
        raise AIError(503, "KNOWLEDGE_UNAVAILABLE", "The knowledge base is temporarily unavailable.") from exc
