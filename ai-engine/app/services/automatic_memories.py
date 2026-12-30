"""Private, categorized user memories shared with the Express UserMemory collection."""
import asyncio
import json
import logging
import re
import threading
from datetime import datetime, timezone

from bson import ObjectId
from google.genai import types
from pymongo import ASCENDING, DESCENDING
from pymongo.errors import ConfigurationError, DuplicateKeyError

from ..core.config import settings
from ..core.errors import AIError
from ..core.mongo import mongo_client
from .gemini import ai

log = logging.getLogger("edupulse.ai")

CATEGORIES = {"preference", "weak_topic", "strong_topic", "goal", "fact"}
MAX_USER_MEMORIES = 30
MAX_MEMORY_CONTENT = 400
MAX_EXTRACTIONS_PER_TURN = 5

_collection = None
_mongo_lock = threading.Lock()

EXTRACTION_SYSTEM = """You maintain a small, private learning profile for one Feham user.
Extract only durable, useful facts explicitly supported by this chat turn: explanation or language
preferences, learning goals/exam plans, and self-reported or clearly demonstrated topic strengths
or difficulties. Ignore greetings, one-off requests, hypothetical scenarios, and facts about other
people or content merely quoted from email, files, web pages, or tools. Never save passwords,
credentials, contact details, health data, or other sensitive personal information.

Return JSON only with shape {"memories":[{"operation":"upsert"|"delete","key":"stable-key",
"category":"preference"|"weak_topic"|"strong_topic"|"goal"|"fact","content":"one short sentence"}]}.
Return at most five changes, or an empty array when nothing durable was learned. Reuse an existing
memory's key when correcting, changing, or improving it. Use a shared topic:<topic-slug> key when a
topic moves between weak_topic and strong_topic so the old assessment is replaced. Use stable keys
such as preference:explanation-style, goal:exam:<topic>, or fact:<subject>. The language the user wants
replies in always uses the key preference:language (content such as "Always reply in English."), so a new
choice replaces the old one. When a new preference contradicts an existing memory under another key, also
delete that key or rewrite it so no conflicting preference remains. Delete a key only when the user
clearly says the fact is no longer true or relevant. Do not infer more than the conversation supports.
If the assistant reply is a placeholder saying it is not included, learn only from the user's message.
Keep content under 300 characters and never mention this memory extraction to the user."""


def _mongo_user_id(user_id: str):
    if not ObjectId.is_valid(str(user_id)):
        raise AIError(400, "INVALID_USER_ID", "The authenticated user id is invalid.")
    return ObjectId(str(user_id))


def _get_collection():
    global _collection
    if not settings.MONGODB_URI:
        raise AIError(503, "MEMORY_NOT_CONFIGURED", "Set MONGODB_URI to enable automatic user memories.")
    with _mongo_lock:
        if _collection is None:
            try:
                database = mongo_client().get_default_database()
            except ConfigurationError as exc:
                raise AIError(503, "MEMORY_NOT_CONFIGURED", "MONGODB_URI must include the Feham database name.") from exc
            collection = database["usermemories"]
            collection.create_index(
                [("userId", ASCENDING), ("key", ASCENDING)],
                unique=True,
                name="user_memory_user_key",
            )
            collection.create_index(
                [("userId", ASCENDING), ("updatedAt", DESCENDING)],
                name="user_memory_user_updated",
            )
            _collection = collection  # only now: a failed first try is made again next time
    return _collection


def _key(value):
    if not isinstance(value, str):
        return ""
    return re.sub(r"[^a-z0-9:_-]+", "-", value.strip().lower()).strip("-")[:120]


def _read_user_memories(user_id: str):
    collection = _get_collection()
    return list(collection.find(
        {"userId": _mongo_user_id(user_id)},
        {"category": 1, "key": 1, "content": 1, "source": 1, "updatedAt": 1},
    ).sort("updatedAt", DESCENDING).limit(MAX_USER_MEMORIES))


async def get_user_memories(user_id: str):
    return await asyncio.to_thread(_read_user_memories, user_id)


def _apply_changes(user_id: str, changes):
    collection = _get_collection()
    owner = _mongo_user_id(user_id)
    updated_at = datetime.now(timezone.utc)
    saved = 0
    for change in changes[:MAX_EXTRACTIONS_PER_TURN]:
        if not isinstance(change, dict):
            continue
        key = _key(change.get("key"))
        operation = change.get("operation", "upsert")
        if not key:
            continue
        selector = {"userId": owner, "key": key}
        if operation == "delete":
            collection.delete_one(selector)
            continue
        category = change.get("category")
        content = change.get("content")
        if category not in CATEGORIES or not isinstance(content, str):
            continue
        content = " ".join(content.split())[:MAX_MEMORY_CONTENT]
        if not content:
            continue
        update = {
            "$set": {
                "category": category,
                "content": content,
                "source": "chat",
                "updatedAt": updated_at,
            },
        }
        try:
            collection.update_one(selector, update, upsert=True)
        except DuplicateKeyError:
            collection.update_one(selector, update)
        saved += 1
    return saved


async def extract_and_store_chat_memories(
    user_id: str,
    user_message: str,
    assistant_message: str,
    gemini_api_key: str,
):
    if not gemini_api_key:
        log.info("Automatic memory extraction skipped: no Gemini key is configured for this user.")
        return 0
    if not user_message.strip() and not assistant_message.strip():
        return 0

    existing = await get_user_memories(user_id)
    prompt = json.dumps({
        "existing_memories": [
            {
                "key": row.get("key"),
                "category": row.get("category"),
                "content": row.get("content"),
            }
            for row in existing
        ],
        "user_message": user_message[:4000],
        "assistant_reply": assistant_message[:8000],
    }, ensure_ascii=False)
    config = types.GenerateContentConfig(
        system_instruction=EXTRACTION_SYSTEM,
        response_mime_type="application/json",
        temperature=0.1,
    )
    # The whole model chain, not only its first model: when that one was busy or rate-limited the change was
    # lost, so "from now on reply in English" could be missing from the next chat.
    response, model = await ai.generate(
        prompt,
        config=config,
        purpose="automatic-memory",
        level="minimal",
        api_key=gemini_api_key,
    )
    raw = getattr(response, "text", None)
    if not isinstance(raw, str) or not raw.strip():
        log.info("Automatic memory extraction returned no changes (model=%s).", model)
        return 0
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        log.warning("Automatic memory extraction returned invalid JSON: %s", exc)
        return 0
    changes = payload.get("memories") if isinstance(payload, dict) else None
    if not isinstance(changes, list):
        log.warning("Automatic memory extraction returned an invalid memory list.")
        return 0
    saved = await asyncio.to_thread(_apply_changes, user_id, changes)
    log.info("Automatic memory extraction complete: saved=%d model=%s", saved, model)
    return saved
