"""Reading files kept in EduPulse storage: this app's /uploads/ folders or Cloudinary.

Only those locations can be read, so a stored URL cannot be used to reach other hosts."""
import re
from urllib.parse import urlparse

import httpx

from ..core.config import settings
from ..core.errors import AIError

# Matches the Workspace upload limit.
MAX_FILE_BYTES = 20 * 1024 * 1024
TIMEOUT_SECONDS = 20
_LOCAL_FILE = re.compile(r"^/uploads/(?:workspace|generated)/[a-f0-9-]{36}\.[a-z0-9]{1,5}$")


def file_url(value):
    """An absolute URL for a stored file this app may read, or None for anything else."""
    if not isinstance(value, str):
        return None
    if _LOCAL_FILE.fullmatch(value):
        origin = re.sub(r"/api/?$", "", settings.EDUPULSE_API_URL.rstrip("/"))
        return f"{origin}{value}"
    parsed = urlparse(value)
    if parsed.scheme == "https" and parsed.hostname == "res.cloudinary.com" and parsed.port is None:
        return value
    return None


async def download(url, max_bytes=MAX_FILE_BYTES):
    """The file's bytes; AIError FILE_TOO_LARGE past max_bytes, FILE_UNAVAILABLE when it cannot be read."""
    data = bytearray()
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, follow_redirects=False) as client:
            async with client.stream("GET", url) as response:
                if not response.is_success:
                    raise AIError(502, "FILE_UNAVAILABLE", f"The file could not be read (HTTP {response.status_code}).")
                async for chunk in response.aiter_bytes():
                    data.extend(chunk)
                    if len(data) > max_bytes:
                        raise AIError(413, "FILE_TOO_LARGE", "The file is too large.")
    except httpx.HTTPError as exc:
        raise AIError(502, "FILE_UNAVAILABLE", "The file could not be downloaded.") from exc
    return bytes(data)
