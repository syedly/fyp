import importlib.util
import inspect
from pathlib import Path

from ..core.errors import AIError

SKILLS_DIRECTORY = Path(__file__).resolve().parents[2] / "skills"


def _load_skills():
    skills = {}
    for directory in sorted(
        path for path in SKILLS_DIRECTORY.iterdir()
        if path.is_dir() and not path.name.startswith((".", "__"))
    ):
        skill_file = directory / "skill.py"
        instructions_file = directory / "SKILL.md"
        if not skill_file.is_file() or not instructions_file.is_file():
            raise RuntimeError(f"Skill {directory.name!r} must include skill.py and SKILL.md.")

        spec = importlib.util.spec_from_file_location(f"edupulse_skill_{directory.name}", skill_file)
        if not spec or not spec.loader:
            raise RuntimeError(f"Could not load skill {directory.name!r}.")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)

        tool = getattr(module, "TOOL", None)
        execute = getattr(module, "execute", None)
        if (
            not isinstance(tool, dict)
            or not isinstance(tool.get("name"), str)
            or not tool["name"]
            or not isinstance(tool.get("description"), str)
            or not isinstance(tool.get("parameters"), dict)
            or not callable(execute)
        ):
            raise RuntimeError(f"Skill {directory.name!r} must export a tool definition and execute function.")
        if tool["name"] in skills:
            raise RuntimeError(f"Duplicate skill tool name: {tool['name']}.")
        skills[tool["name"]] = {
            "tool": tool,
            "execute": execute,
            "instructions": instructions_file.read_text(encoding="utf-8").strip(),
        }
    return skills


_SKILLS = _load_skills()


def tools(names=None):
    selected = _SKILLS if names is None else {
        name: _SKILLS[name] for name in names if name in _SKILLS
    }
    return [skill["tool"] for skill in selected.values()]


def instructions(names=None):
    selected = _SKILLS if names is None else {
        name: _SKILLS[name] for name in names if name in _SKILLS
    }
    return "\n\n".join(skill["instructions"] for skill in selected.values())


def has_tool(name):
    return name in _SKILLS


async def execute(name, arguments, authorization, context=None):
    skill = _SKILLS.get(name)
    if not skill:
        raise AIError(400, "SKILL_NOT_FOUND", "That skill is not available.")
    # A skill that needs the chat (e.g. to link the file it makes) takes a context argument.
    if "context" in inspect.signature(skill["execute"]).parameters:
        return await skill["execute"](arguments, authorization, context=context)
    return await skill["execute"](arguments, authorization)
