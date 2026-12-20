import logging
from urllib.parse import quote

import httpx

from ..core.config import settings
from ..core.errors import AIError

log = logging.getLogger("edupulse.ai")

API_BASE = "https://backend.composio.dev/api/v3.1"
TOOLKITS = {
    "gmail": "Gmail",
    "googledrive": "Google Drive",
    "googlesheets": "Google Sheets",
    "notion": "Notion",
}


class ComposioClient:
    @property
    def configured(self):
        return bool(settings.COMPOSIO_API_KEY.strip())

    async def request(self, method, path, *, params=None, body=None):
        api_key = settings.COMPOSIO_API_KEY.strip()
        if not api_key:
            raise AIError(503, "COMPOSIO_NOT_CONFIGURED", "Add COMPOSIO_API_KEY to ai-engine/.env and restart the AI service.")

        try:
            async with httpx.AsyncClient(timeout=25) as client:
                response = await client.request(
                    method,
                    f"{API_BASE}{path}",
                    headers={"x-api-key": api_key},
                    params=params,
                    json=body,
                )
        except httpx.RequestError as exc:
            log.warning("Composio request failed: %s", type(exc).__name__)
            raise AIError(503, "COMPOSIO_UNAVAILABLE", "Composio could not be reached. Please try again.")

        if response.status_code >= 400:
            try:
                payload = response.json()
            except ValueError:
                payload = {}
            error = payload.get("error", {})
            message = error.get("message") if isinstance(error, dict) else None
            log.warning("Composio returned HTTP %s for %s", response.status_code, path)
            if response.status_code == 401:
                raise AIError(503, "COMPOSIO_AUTH_FAILED", "Composio rejected its API key. Check COMPOSIO_API_KEY in ai-engine/.env.")
            if response.status_code == 404:
                raise AIError(502, "COMPOSIO_SETUP_ERROR", message or "Composio could not find this connection setup.")
            raise AIError(502, "COMPOSIO_REQUEST_FAILED", message or f"Composio request failed (HTTP {response.status_code}).")

        if response.status_code == 204:
            return {}
        try:
            return response.json()
        except ValueError:
            raise AIError(502, "COMPOSIO_BAD_RESPONSE", "Composio returned an invalid response.")

    async def list_accounts(self, user_id):
        response = await self.request(
            "GET",
            "/connected_accounts",
            params=[("user_ids", user_id), ("limit", "100")],
        )
        accounts = response.get("items")
        if not isinstance(accounts, list):
            raise AIError(502, "COMPOSIO_BAD_RESPONSE", "Composio returned an invalid connections list.")
        return accounts

    async def create_session(self, user_id, toolkits):
        response = await self.request(
            "POST",
            "/tool_router/session",
            body={
                "user_id": user_id,
                "toolkits": {"enable": toolkits},
                "tags": {"enable": ["readOnlyHint"]},
                "manage_connections": {"enable": False},
                "instant": False,
                "workbench": {"enable": False},
                "proxy_execute": {"enable": False},
            },
        )
        session_id = response.get("session_id")
        if not isinstance(session_id, str) or not session_id:
            raise AIError(502, "COMPOSIO_BAD_RESPONSE", "Composio did not return a tool session.")
        return session_id

    async def create_link(self, session_id, toolkit, callback_url):
        response = await self.request(
            "POST",
            f"/tool_router/session/{quote(session_id, safe='')}/link",
            body={"toolkit": toolkit, "callback_url": callback_url},
        )
        redirect_url = response.get("redirect_url")
        if not isinstance(redirect_url, str) or not redirect_url.startswith("https://"):
            raise AIError(502, "COMPOSIO_BAD_RESPONSE", "Composio did not return a secure connection link.")
        return redirect_url

    async def search_tools(self, session_id, query):
        response = await self.request(
            "POST",
            f"/tool_router/session/{quote(session_id, safe='')}/search",
            body={
                "queries": [{"use_case": query[:1024]}],
                "search_strategy": "tool_search",
            },
        )
        if response.get("success") is not True:
            raise AIError(502, "COMPOSIO_SEARCH_FAILED", "Composio could not find a read-only tool for this request.")

        schemas = response.get("tool_schemas", {})
        results = response.get("results", [])
        ordered_slugs = []
        for result in results:
            if not isinstance(result, dict):
                continue
            for slug in result.get("primary_tool_slugs", []) + result.get("related_tool_slugs", []):
                if slug not in ordered_slugs:
                    ordered_slugs.append(slug)

        tools = []
        for slug in ordered_slugs:
            schema = schemas.get(slug, {})
            input_schema = schema.get("input_schema")
            if schema.get("hasFullSchema") is not True or not isinstance(input_schema, dict):
                continue
            tools.append({
                "name": slug,
                "description": schema.get("description") or slug,
                "parameters": input_schema,
            })
            if len(tools) == 6:
                break
        return tools

    async def execute_tool(self, session_id, slug, arguments):
        return await self.request(
            "POST",
            f"/tool_router/session/{quote(session_id, safe='')}/execute",
            body={"tool_slug": slug, "arguments": arguments},
        )

    async def delete_session(self, session_id):
        try:
            await self.request("DELETE", f"/tool_router/session/{quote(session_id, safe='')}")
        except AIError as exc:
            log.warning("Could not clean up Composio session: %s", exc.code)

    async def disconnect_account(self, account_id):
        await self.request(
            "DELETE",
            f"/connected_accounts/{quote(account_id, safe='')}",
            params={"revoke_on_delete": "true"},
        )


def toolkit_slug(account):
    toolkit = account.get("toolkit")
    if isinstance(toolkit, dict):
        return toolkit.get("slug")
    return account.get("toolkit_slug")


def integrations_status(accounts):
    providers = []
    for slug, label in TOOLKITS.items():
        matching = [account for account in accounts if toolkit_slug(account) == slug]
        active = next((a for a in matching if str(a.get("status", "")).upper() == "ACTIVE"), None)
        pending = next((a for a in matching if str(a.get("status", "")).upper() in {"INITIATED", "INITIALIZING"}), None)
        account = active or pending or (matching[0] if matching else None)
        status = "connected" if active else (
            "pending" if pending else (
                str(account.get("status", "disconnected")).lower() if account else "disconnected"
            )
        )
        providers.append({
            "slug": slug,
            "label": label,
            "status": status,
            "connectedAccountId": account.get("id") if account else None,
        })
    return providers


composio = ComposioClient()
