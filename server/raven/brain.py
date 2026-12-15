"""The only place that talks to Claude. Two interchangeable providers:

- `cli`: spawns `claude -p`, which uses the logged-in Claude subscription on
  this machine. No tools, no MCP, no project settings: text and images in,
  schema-checked JSON out.
- `api`: the Anthropic SDK with ANTHROPIC_API_KEY, billed per token.

Callers get a validated pydantic object or a BrainError they can show the user.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import sqlite3
import subprocess
import tempfile
import threading
import time
from typing import TypeVar

from pydantic import BaseModel, ValidationError

from .config import Config
from .db import now

log = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)
TIMEOUT_S = 150
_slots = threading.BoundedSemaphore(3)


class BrainError(RuntimeError):
    """The message is safe to show to the user."""


def strict_schema(model: type[BaseModel]) -> dict:
    """Pydantic schema → the subset structured outputs accept."""
    keep = {"type", "properties", "items", "enum", "const", "anyOf", "$ref", "$defs", "description"}

    def walk(node):
        if isinstance(node, list):
            return [walk(x) for x in node]
        if not isinstance(node, dict):
            return node
        out = {}
        for k, v in node.items():
            if k in ("properties", "$defs"):
                out[k] = {name: walk(sub) for name, sub in v.items()}
            elif k in keep:
                out[k] = walk(v)
        if out.get("type") == "object":
            out["required"] = list(out.get("properties", {}))
            out["additionalProperties"] = False
        return out

    return walk(model.model_json_schema())


def ask(conn: sqlite3.Connection, cfg: Config, kind: str, out: type[T], system: str, prompt: str,
        images: list[bytes] = (), effort: str | None = None) -> T:
    """One question, one validated answer. `images` are JPEG bytes."""
    started, error = time.monotonic(), ""
    content = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                            "data": base64.b64encode(i).decode()}} for i in images]
    content.append({"type": "text", "text": prompt})
    run = _cli if cfg.brain == "cli" else _api
    if not _slots.acquire(timeout=60):
        raise BrainError("The coach is busy with other requests. Try again in a moment.")
    try:
        return out.model_validate(run(cfg, system, content, strict_schema(out), effort or cfg.effort))
    except ValidationError as e:
        error = f"bad shape: {e.errors()[:3]}"
        raise BrainError("The coach gave an answer I couldn't read. Try again.") from e
    except BrainError as e:
        error = str(e)
        raise
    finally:
        _slots.release()
        if error:
            log.warning("%s failed: %s", kind, error)
        conn.execute("INSERT INTO ai_calls (kind, provider, model, ms, ok, error, created_at) VALUES (?,?,?,?,?,?,?)",
                     (kind, cfg.brain, cfg.model, int((time.monotonic() - started) * 1000), not error, error[:500], now()))
        conn.commit()


def _cli(cfg: Config, system: str, content: list[dict], schema: dict, effort: str) -> dict:
    # Dropping ANTHROPIC_* guarantees this path can never bill an API key by accident.
    env = {k: v for k, v in os.environ.items()
           if not k.startswith("ANTHROPIC_") and (not k.startswith("CLAUDE") or k == "CLAUDE_CODE_OAUTH_TOKEN")}
    argv = ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
            "--model", cfg.model, "--effort", effort, "--tools", "", "--strict-mcp-config", "--setting-sources", "",
            "--no-session-persistence", "--system-prompt", system, "--json-schema", json.dumps(schema)]
    line = json.dumps({"type": "user", "message": {"role": "user", "content": content}}) + "\n"
    try:
        # A neutral cwd keeps CLAUDE.md files out of the prompt.
        p = subprocess.run(argv, input=line, capture_output=True, text=True, env=env, timeout=TIMEOUT_S, cwd=tempfile.gettempdir())
    except subprocess.TimeoutExpired as e:
        raise BrainError("The coach took too long to answer. Try again.") from e
    except FileNotFoundError as e:
        raise BrainError("The claude CLI isn't installed on the server.") from e
    result = None
    for raw in p.stdout.splitlines():
        try:
            event = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if event.get("type") == "result":
            result = event
    if not result:
        raise BrainError(f"The claude CLI gave no answer ({(p.stderr or 'no output').strip()[:160]}).")
    if result.get("is_error") or not isinstance(result.get("structured_output"), dict):
        raise BrainError(f"Claude couldn't answer: {str(result.get('result') or result.get('subtype'))[:200]}")
    return result["structured_output"]


def _api(cfg: Config, system: str, content: list[dict], schema: dict, effort: str) -> dict:
    import anthropic

    try:
        r = anthropic.Anthropic(timeout=TIMEOUT_S, max_retries=1).beta.messages.create(
            model=cfg.model, max_tokens=16000,
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
            system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
            output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
            messages=[{"role": "user", "content": content}],
        )
    except anthropic.AuthenticationError as e:
        raise BrainError("The Anthropic API key was rejected.") from e
    except anthropic.RateLimitError as e:
        raise BrainError("Claude is rate-limited right now. Try again in a minute.") from e
    except anthropic.APIStatusError as e:
        raise BrainError(f"Claude API error {e.status_code}: {e.message[:160]}") from e
    except anthropic.APIConnectionError as e:
        raise BrainError("Couldn't reach the Claude API.") from e
    if r.stop_reason == "refusal":
        raise BrainError("Claude declined to answer that.")
    if r.stop_reason == "max_tokens":
        raise BrainError("The answer was cut off. Try a shorter question.")
    try:
        return json.loads("".join(b.text for b in r.content if b.type == "text"))
    except json.JSONDecodeError as e:
        raise BrainError("The coach gave an answer I couldn't read. Try again.") from e
