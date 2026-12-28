import hashlib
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
# Admins can also connect these on Admin -> Connected Apps (for the admin AI assistant's allowed actions).
ADMIN_TOOLKITS = {
    **TOOLKITS,
    "googlecalendar": "Google Calendar",
    "slack": "Slack",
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
        if not isinstance(schemas, dict) or not isinstance(results, list):
            raise AIError(502, "COMPOSIO_BAD_RESPONSE", "Composio returned invalid tool search results.")

        ordered_slugs = []
        for result in results:
            if not isinstance(result, dict):
                continue
            primary_slugs = result.get("primary_tool_slugs", [])
            related_slugs = result.get("related_tool_slugs", [])
            if not isinstance(primary_slugs, list) or not isinstance(related_slugs, list):
                continue
            for slug in primary_slugs + related_slugs:
                if slug not in ordered_slugs:
                    ordered_slugs.append(slug)

        unresolved_slugs = []
        for slug in ordered_slugs:
            schema = schemas.get(slug)
            if not isinstance(schema, dict) or not isinstance(schema.get("input_schema"), dict):
                unresolved_slugs.append(slug)
        schema_ref_count = len(unresolved_slugs)
        if unresolved_slugs:
            resolved = await self.execute_tool(
                session_id,
                "COMPOSIO_GET_TOOL_SCHEMAS",
                {"tool_slugs": unresolved_slugs},
            )
            if resolved.get("result_type") != "completed":
                log.warning(
                    "Composio schema lookup failed: result_type=%s tool_count=%d",
                    resolved.get("result_type", "missing"),
                    len(unresolved_slugs),
                )
                raise AIError(502, "COMPOSIO_SCHEMA_LOOKUP_FAILED", "Composio could not load the full tool schemas.")
            resolved_schemas = (resolved.get("data") or {}).get("tool_schemas")
            if not isinstance(resolved_schemas, dict):
                raise AIError(502, "COMPOSIO_BAD_RESPONSE", "Composio returned invalid full tool schemas.")
            schemas.update(resolved_schemas)

        tools = []
        for slug in ordered_slugs:
            schema = schemas.get(slug)
            if not isinstance(schema, dict):
                continue
            input_schema = schema.get("input_schema")
            if not isinstance(input_schema, dict):
                continue
            tools.append({
                "name": slug,
                "description": schema.get("description") or slug,
                "parameters": input_schema,
            })
            if len(tools) == 6:
                break
        log.info(
            "Composio tool discovery complete: loaded=%d schema_refs_requested=%d",
            len(tools),
            schema_ref_count,
        )
        return tools

    async def execute_tool(self, session_id, slug, arguments):
        return await self.request(
            "POST",
            f"/tool_router/session/{quote(session_id, safe='')}/execute",
            body={"tool_slug": slug, "arguments": arguments},
        )

    async def execute_action(self, slug, *, user_id, connected_account_id, arguments):
        """Runs one tool directly on a user's connected account, outside a tool-router session.
        Used only for actions the user confirmed in the app, such as sending a reviewed email."""
        return await self.request(
            "POST",
            f"/tools/execute/{quote(slug, safe='')}",
            body={
                "connected_account_id": connected_account_id,
                "user_id": user_id,
                "arguments": arguments,
            },
        )

    async def upload_file(self, *, toolkit_slug, tool_slug, filename, mimetype, data):
        """Stages a file in Composio's storage for one tool and returns the descriptor the tool takes
        ({name, mimetype, s3key}). Composio returns a presigned upload URL; the bytes go straight there."""
        staged = await self.request(
            "POST",
            "/files/upload/request",
            body={
                "toolkit_slug": toolkit_slug,
                "tool_slug": tool_slug,
                "filename": filename,
                "mimetype": mimetype,
                "md5": hashlib.md5(data, usedforsecurity=False).hexdigest(),
            },
        )
        upload_url = staged.get("new_presigned_url") or staged.get("newPresignedUrl")
        key = staged.get("key")
        if not isinstance(upload_url, str) or not upload_url.startswith("https://") or not isinstance(key, str) or not key:
            raise AIError(502, "COMPOSIO_BAD_RESPONSE", "Composio did not return a place to upload the attachment.")
        headers = {"Content-Type": mimetype}
        if (staged.get("metadata") or {}).get("storage_backend") == "azure_blob_storage":
            headers["x-ms-blob-type"] = "BlockBlob"
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                uploaded = await client.put(upload_url, content=data, headers=headers)
        except httpx.HTTPError as exc:
            log.warning("Composio file upload failed: %s", type(exc).__name__)
            raise AIError(502, "COMPOSIO_UPLOAD_FAILED", "The attachment could not be uploaded. Please try again.") from exc
        if not uploaded.is_success:
            log.warning("Composio file upload returned HTTP %s", uploaded.status_code)
            raise AIError(502, "COMPOSIO_UPLOAD_FAILED", f"The attachment could not be uploaded (HTTP {uploaded.status_code}).")
        return {"name": filename, "mimetype": mimetype, "s3key": key}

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


def integrations_status(accounts, toolkits=None):
    providers = []
    for slug, label in (toolkits or TOOLKITS).items():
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
