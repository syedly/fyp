from urllib.parse import urlparse

import requests
from bs4 import BeautifulSoup

from ..core.errors import AIError


def validate_url(url: str) -> None:
    # shortcut: only the scheme and host are checked; private/loopback addresses (SSRF) are blocked in Step 3.
    parsed = urlparse((url or "").strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise AIError(422, "INVALID_URL", "Please enter a web address starting with http:// or https://.")


def extract_text_from_url(url: str) -> str:
    """Synchronous (network); call it with asyncio.to_thread."""
    validate_url(url)
    try:
        res = requests.get(url.strip(), timeout=15, headers={"User-Agent": "Mozilla/5.0"})
        res.raise_for_status()
    except requests.RequestException as e:
        raise AIError(422, "URL_FETCH_FAILED", f"Could not load that web page: {e}")
    soup = BeautifulSoup(res.text, "html.parser")
    for tag in soup(["nav", "footer", "script", "style", "header", "aside"]):
        tag.decompose()
    main = soup.find("article") or soup.find("main") or soup.body
    return main.get_text(separator="\n", strip=True) if main else ""
