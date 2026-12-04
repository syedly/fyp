import ipaddress
import socket
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

from ..core.errors import AIError

ALLOWED_PORTS = {80, 443}
MAX_REDIRECTS = 5
MAX_BYTES = 5 * 1024 * 1024  # 5 MB of HTML is far more than any article needs
BLOCKED_MESSAGE = "That address points to a private or local network, which isn't allowed. Use a public web page."


def _invalid(message: str) -> AIError:
    return AIError(422, "INVALID_URL", message)


def is_public_ip(raw: str) -> bool:
    """True only for globally routable unicast addresses (no private, loopback, link-local, reserved, multicast)."""
    ip = ipaddress.ip_address(raw.split("%", 1)[0])  # drop an IPv6 zone id such as fe80::1%12
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_global and not (
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified
    )


def check_url(url: str, resolve=socket.getaddrinfo) -> None:
    """Raises AIError(422, INVALID_URL) unless url is http(s) on port 80/443 and every resolved IP is public."""
    parsed = urlparse((url or "").strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise _invalid("Please enter a web address starting with http:// or https://.")
    if parsed.username or parsed.password:
        raise _invalid("Web addresses with a username or password aren't allowed.")
    try:
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
    except ValueError:
        raise _invalid("That web address has an invalid port.")
    if port not in ALLOWED_PORTS:
        raise _invalid("Only normal web addresses (ports 80 and 443) are allowed.")
    try:
        infos = resolve(parsed.hostname, port, proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError):
        raise AIError(422, "URL_FETCH_FAILED", "We couldn't find that website. Check the address.")
    ips = {info[4][0] for info in infos}
    try:
        if not ips or not all(is_public_ip(ip) for ip in ips):
            raise _invalid(BLOCKED_MESSAGE)
    except ValueError:
        raise _invalid(BLOCKED_MESSAGE)


def fetch_html(url: str) -> bytes:
    """GET a public page, checking the address of every redirect hop ourselves."""
    # shortcut: requests resolves the hostname again after check_url (DNS-rebinding window); pin the checked IP if this becomes a public service.
    current = url.strip()
    with requests.Session() as session:
        for _ in range(MAX_REDIRECTS + 1):
            check_url(current)
            try:
                res = session.get(current, timeout=15, allow_redirects=False, stream=True, headers={"User-Agent": "Mozilla/5.0"})
            except requests.RequestException as e:
                raise AIError(422, "URL_FETCH_FAILED", f"Could not load that web page: {e}")
            with res:
                if res.is_redirect:
                    location = res.headers.get("Location")
                    if not location:
                        raise AIError(422, "URL_FETCH_FAILED", "The web page redirected without an address.")
                    current = urljoin(current, location)
                    continue
                if res.status_code >= 400:
                    raise AIError(422, "URL_FETCH_FAILED", f"Could not load that web page (HTTP {res.status_code}).")
                content_type = res.headers.get("Content-Type", "text/html").lower()
                if not (content_type.startswith("text/") or "html" in content_type or "xml" in content_type):
                    raise AIError(422, "URL_FETCH_FAILED", "That link is not a web page. For PDFs, use the PDF upload.")
                body = res.raw.read(MAX_BYTES + 1, decode_content=True)
                if len(body) > MAX_BYTES:
                    raise AIError(422, "URL_FETCH_FAILED", "That web page is too large.")
                return body
    raise AIError(422, "URL_FETCH_FAILED", "The web page redirected too many times.")


def extract_text_from_url(url: str) -> str:
    """Synchronous (network); call it with asyncio.to_thread."""
    soup = BeautifulSoup(fetch_html(url), "html.parser")  # bytes: the parser reads the page's own charset
    for tag in soup(["nav", "footer", "script", "style", "header", "aside"]):
        tag.decompose()
    main = soup.find("article") or soup.find("main") or soup.body
    return main.get_text(separator="\n", strip=True) if main else ""
