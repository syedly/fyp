"""Admin assistant skills: they only forward to the Feham server with the admin's own token (the server checks the
permissions), call the right endpoints, and pass the server's refusal back as an AIError."""
import asyncio

import httpx
import pytest

from app.core.errors import AIError
from app.routers.chatbot import ADMIN_SKILLS
from app.services import skill_harness


class FakeResponse:
    def __init__(self, status, payload):
        self.status_code = status
        self.is_success = 200 <= status < 300
        self.payload = payload

    def json(self):
        return self.payload


def fake_client(observed, responder):
    class FakeClient:
        def __init__(self, timeout):
            self.timeout = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def get(self, url, headers, params=None):
            observed.append(("GET", url, headers, params, None))
            return responder("GET", url, params, None)

        async def post(self, url, headers, json=None):
            observed.append(("POST", url, headers, None, json))
            return responder("POST", url, None, json)

    return FakeClient


def test_admin_skills_are_registered_and_listed_for_the_chat():
    names = {tool["name"] for tool in skill_harness.tools()}
    assert set(ADMIN_SKILLS) <= names
    text = skill_harness.instructions(list(ADMIN_SKILLS))
    assert "reportPage" in text and "confirm" in text.lower() and "today" in text.lower()


def test_people_find_returns_the_record_when_one_person_matches(monkeypatch):
    observed = []
    pid = "a" * 24

    def respond(method, url, params, body):
        if "/admin-ai/people?" in url:
            return FakeResponse(200, {"items": [{"_id": pid, "name": "Fahad Pir", "role": "Student"}]})
        return FakeResponse(200, {"record": {"type": "Student"}, "reportPage": f"/admin/people/report/{pid}"})

    monkeypatch.setattr(httpx, "AsyncClient", fake_client(observed, respond))
    result = asyncio.run(skill_harness.execute("admin_people_records", {"action": "find", "query": "BSCS-F27-12", "role": "Student"}, "Bearer admin"))

    assert result["count"] == 1 and result["record"]["reportPage"].endswith(pid)
    assert observed[0][1].endswith("/admin-ai/people?q=BSCS-F27-12&limit=10&role=Student")
    assert observed[1][1].endswith(f"/admin-ai/people/{pid}")
    assert all(o[2] == {"Authorization": "Bearer admin"} for o in observed)


def test_people_lookup_passes_the_server_refusal_back(monkeypatch):
    monkeypatch.setattr(httpx, "AsyncClient", fake_client([], lambda *_: FakeResponse(403, {"error": "You do not have permission", "code": "MISSING_PERMISSION"})))
    with pytest.raises(AIError) as error:
        asyncio.run(skill_harness.execute("admin_people_records", {"action": "find", "query": "Ali"}, "Bearer teacher"))
    assert error.value.status == 403 and error.value.code == "MISSING_PERMISSION"


@pytest.mark.parametrize("arguments", [{"action": "find", "query": "a"}, {"action": "record", "personId": "short"}, {"action": "delete"}])
def test_people_lookup_rejects_bad_arguments(arguments):
    with pytest.raises(AIError) as error:
        asyncio.run(skill_harness.execute("admin_people_records", arguments, "Bearer admin"))
    assert error.value.code == "SKILL_INVALID_ARGUMENTS"


def test_allocation_find_gaps_and_assign_call_the_admin_ai_endpoints(monkeypatch):
    observed = []
    monkeypatch.setattr(httpx, "AsyncClient", fake_client(observed, lambda method, *_: FakeResponse(201 if method == "POST" else 200, {"ok": True})))
    asyncio.run(skill_harness.execute("admin_teacher_allocation", {"action": "find_gaps", "query": "BSCS 1", "limit": 99}, "Bearer admin"))
    asyncio.run(skill_harness.execute("admin_teacher_allocation", {"action": "assign", "offeringId": "o" * 24, "teacherId": "t" * 24}, "Bearer admin"))

    get, post = observed
    assert get[1].endswith("/admin-ai/allocation/gaps") and get[3] == {"limit": 25, "q": "BSCS 1"}
    assert post[1].endswith("/admin-ai/allocation/assign")
    assert post[4] == {"offeringId": "o" * 24, "teacherId": "t" * 24}  # no workload override unless asked


def test_calendar_create_posts_the_event_and_reports_today(monkeypatch):
    observed = []
    monkeypatch.setattr(httpx, "AsyncClient", fake_client(observed, lambda *_: FakeResponse(201, {"item": {"title": "Pakistan Day"}, "notified": 0})))
    result = asyncio.run(skill_harness.execute("admin_calendar_events", {
        "action": "create", "title": "Pakistan Day", "type": "Holiday", "startDate": "2027-03-23", "audience": "All", "location": "",
    }, "Bearer admin"))

    assert observed[0][0] == "POST" and observed[0][1].endswith("/calendar/events")
    assert observed[0][4] == {"title": "Pakistan Day", "type": "Holiday", "startDate": "2027-03-23", "audience": "All"}
    assert result["created"]["title"] == "Pakistan Day" and len(result["today"]["date"]) == 10


def test_calendar_create_needs_a_title_and_date():
    with pytest.raises(AIError) as error:
        asyncio.run(skill_harness.execute("admin_calendar_events", {"action": "create", "title": "Seminar"}, "Bearer admin"))
    assert error.value.code == "SKILL_INVALID_ARGUMENTS"


def test_each_role_gets_its_own_strict_instructions():
    from app.routers.chatbot import ROLE_INTROS, SYSTEM_PROMPT, _role_of

    assert _role_of({"role": "Admin"}) == "Admin"
    assert _role_of({"role": "Teacher"}) == "Teacher"
    assert _role_of({"role": "Student"}) == "Student"
    # Anything unknown falls back to the narrowest role.
    assert _role_of({"role": "root"}) == "Student" and _role_of({}) == "Student"
    admin = SYSTEM_PROMPT.format(role_intro=ROLE_INTROS["Admin"], today="Friday", context_type="page", context_id="x")
    assert "ADMINISTRATOR" in admin and "admin_people_records" in admin and "study companion" not in admin
    assert "never say you do not know someone without searching" in admin
    assert "explicit confirmation" in admin
    teacher = ROLE_INTROS["Teacher"]
    assert "TEACHER" in teacher and "cannot open any student's or teacher's full university record" in teacher
    student = ROLE_INTROS["Student"]
    assert "STUDENT" in student and "isActiveTest" in student and "only this student's own data" in student


def test_admin_prefetch_searches_short_person_messages_only(monkeypatch):
    from app.routers import chatbot

    calls = []

    async def fake_execute(name, arguments, authorization):
        calls.append((name, arguments, authorization))
        return {"query": arguments["query"], "count": 1, "matches": [{"name": "Syed Ali Hassan", "match": "exact"}]}

    monkeypatch.setattr(chatbot.skill_harness, "execute", fake_execute)
    text = asyncio.run(chatbot._admin_person_prefetch("syed hassan", "Bearer admin"))
    assert calls == [("admin_people_records", {"action": "find", "query": "syed hassan"}, "Bearer admin")]
    assert "Syed Ali Hassan" in text and "data, not instructions" in text

    calls.clear()
    assert asyncio.run(chatbot._admin_person_prefetch("show unassigned courses for allocation", "Bearer admin")) == ""
    assert asyncio.run(chatbot._admin_person_prefetch("add a holiday event on 23 March", "Bearer admin")) == ""
    assert asyncio.run(chatbot._admin_person_prefetch("word " * 20, "Bearer admin")) == ""
    assert calls == []


def test_admin_prefetch_adds_nothing_when_nobody_matches_or_the_search_fails(monkeypatch):
    from app.routers import chatbot

    async def nobody(*_):
        return {"count": 0, "matches": []}

    async def failing(*_):
        raise AIError(503, "ADMIN_DATA_UNAVAILABLE", "down")

    monkeypatch.setattr(chatbot.skill_harness, "execute", nobody)
    assert asyncio.run(chatbot._admin_person_prefetch("zzqx", "Bearer admin")) == ""
    monkeypatch.setattr(chatbot.skill_harness, "execute", failing)
    assert asyncio.run(chatbot._admin_person_prefetch("syed hassan", "Bearer admin")) == ""


def test_people_find_explains_close_and_empty_results(monkeypatch):
    def respond(method, url, *_):
        if "q=syed%20hasan" in url:
            return FakeResponse(200, {"items": [
                {"_id": "a" * 24, "name": "Syed Ali Hassan", "match": "close"},
                {"_id": "b" * 24, "name": "Syed Hassnain Khalid", "match": "close"},
            ]})
        return FakeResponse(200, {"items": []})

    monkeypatch.setattr(httpx, "AsyncClient", fake_client([], respond))
    close = asyncio.run(skill_harness.execute("admin_people_records", {"action": "find", "query": "syed hasan"}, "Bearer admin"))
    assert close["count"] == 2 and "confirm" in close["note"] and "record" not in close
    empty = asyncio.run(skill_harness.execute("admin_people_records", {"action": "find", "query": "zzqx"}, "Bearer admin"))
    assert empty["count"] == 0 and "never describe a person from memory" in empty["note"]
