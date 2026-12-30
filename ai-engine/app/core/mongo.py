"""One MongoDB client for the whole AI engine (memories, learning profile, knowledge base)."""
import threading

from pymongo import MongoClient

from .config import settings

_client = None
_lock = threading.Lock()


def configured() -> bool:
    return bool(settings.MONGODB_URI.strip())


def mongo_client() -> MongoClient:
    """The shared client. MongoClient is thread-safe, keeps its own pool and reconnects by itself."""
    global _client
    with _lock:
        if _client is None:
            _client = MongoClient(
                settings.MONGODB_URI, serverSelectionTimeoutMS=5000, maxPoolSize=10, appname="feham-ai-engine",
            )
        return _client
