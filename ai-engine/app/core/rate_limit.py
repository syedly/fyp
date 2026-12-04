import threading
import time
from collections import defaultdict, deque


class RateLimiter:
    """In-memory sliding window per key (e.g. per user id). Resets when the process restarts."""

    # shortcut: per-process memory; use Redis if the AI engine ever runs as several processes.
    def __init__(self, window_seconds: float = 60, clock=time.monotonic):
        self.window = window_seconds
        self.clock = clock
        self._hits: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int) -> bool:
        now = self.clock()
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] >= self.window:
                hits.popleft()
            if len(hits) >= limit:
                return False
            hits.append(now)
            return True
