"""Políticas de contexto, límites y feature flags — Fase 3 Word RAG."""

from __future__ import annotations

import hashlib
import os
from difflib import SequenceMatcher
from collections.abc import Callable
from typing import Literal, TypeVar

from pydantic import BaseModel, Field

AgentMode = Literal["default", "corrector", "redactor", "analyst"]

# --- Límites configurables (env override) ---

def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return max(0, int(raw))
    except ValueError:
        return default


MAX_FILE_ID_CHUNKS = _env_int("ASSISTANT_MAX_FILE_ID_CHUNKS", 4)
MAX_MESSAGE_CHUNKS = _env_int("ASSISTANT_MAX_MESSAGE_CHUNKS", 2)
MAX_FILE_MESSAGE_CHUNKS = _env_int("ASSISTANT_MAX_FILE_MESSAGE_CHUNKS", 2)
MAX_SELECTION_TEXT_CHARS = _env_int("ASSISTANT_MAX_SELECTION_TEXT_CHARS", 4000)
MAX_SECTION_CHARS = _env_int("ASSISTANT_MAX_SECTION_CHARS", 12_000)
MAX_LIGHTRAG_CHARS_REDACTOR = _env_int("ASSISTANT_MAX_LIGHTRAG_CHARS_REDACTOR", 2500)
MIN_CHUNK_SCORE = float(os.getenv("ASSISTANT_MIN_CHUNK_SCORE", "0.35"))
TEXT_DEDUP_RATIO = float(os.getenv("ASSISTANT_TEXT_DEDUP_RATIO", "0.92"))


def is_lightrag_on_word_turn_enabled() -> bool:
    raw = os.getenv("LIGHTRAG_ON_WORD_TURN", "true").strip().lower()
    return raw in ("true", "1", "yes", "on")


def is_assistant_query_file_id_enabled() -> bool:
    """Fase 5: retrieval scoped por file_id (document-search + assistant/query)."""
    raw = os.getenv("ASSISTANT_QUERY_FILE_ID", "true").strip().lower()
    return raw in ("true", "1", "yes", "on")


class AgentModeProfile(BaseModel):
    temperature: float = Field(ge=0.0, le=2.0)
    max_tokens: int = Field(ge=256, le=8192)
    system_prompt_suffix: str = ""
    retrieval_k_multiplier: float = 1.0
    lightrag_default: bool = True


AGENT_MODE_PROFILES: dict[AgentMode, AgentModeProfile] = {
    "corrector": AgentModeProfile(
        temperature=0.1,
        max_tokens=1200,
        system_prompt_suffix=(
            "Modo corrector: prioriza precisión, conserva el texto existente del documento, "
            "evita reformulaciones innecesarias y señala errores concretos."
        ),
        retrieval_k_multiplier=0.85,
        lightrag_default=False,
    ),
    "redactor": AgentModeProfile(
        temperature=0.55,
        max_tokens=1500,
        system_prompt_suffix=(
            "Modo redactor: puedes reformular con claridad jurídica manteniendo el sentido legal."
        ),
        retrieval_k_multiplier=1.0,
        lightrag_default=True,
    ),
    "analyst": AgentModeProfile(
        temperature=0.25,
        max_tokens=2000,
        system_prompt_suffix=(
            "Modo analista: profundiza en riesgos, implicaciones y referencias normativas relevantes."
        ),
        retrieval_k_multiplier=1.25,
        lightrag_default=True,
    ),
    "default": AgentModeProfile(
        temperature=0.0,
        max_tokens=1000,
        system_prompt_suffix="",
        retrieval_k_multiplier=1.0,
        lightrag_default=True,
    ),
}


def normalize_agent_mode(mode: str | None) -> AgentMode:
    if mode in ("corrector", "redactor", "analyst", "default"):
        return mode
    return "default"


def get_agent_mode_profile(mode: str | None) -> AgentModeProfile:
    return AGENT_MODE_PROFILES[normalize_agent_mode(mode)]


def should_run_lightrag(
    *,
    file_id: str | None,
    agent_mode: str | None,
) -> bool:
    if not is_lightrag_on_word_turn_enabled():
        return False

    profile = get_agent_mode_profile(agent_mode)
    mode = normalize_agent_mode(agent_mode)

    if not file_id:
        return True

    if mode == "corrector":
        return False

    if mode == "analyst":
        return True

    if mode == "redactor":
        return True

    return profile.lightrag_default


def truncate_text(text: str, max_chars: int) -> str:
    cleaned = (text or "").strip()
    if len(cleaned) <= max_chars:
        return cleaned
    return cleaned[: max_chars - 3].rstrip() + "..."


def normalize_text(text: str) -> str:
    return " ".join((text or "").split()).lower().strip()


def text_fingerprint(text: str) -> str:
    return hashlib.sha256(normalize_text(text).encode("utf-8")).hexdigest()[:16]


def is_near_duplicate_text(a: str, b: str, threshold: float = TEXT_DEDUP_RATIO) -> bool:
    na = normalize_text(a)
    nb = normalize_text(b)
    if not na or not nb:
        return False
    if na == nb:
        return True
    if len(na) < 48 or len(nb) < 48:
        return na in nb or nb in na
    return SequenceMatcher(None, na, nb).ratio() >= threshold


T = TypeVar("T")


def dedupe_by_content(
    items: list[T],
    *,
    content_getter: Callable[[T], str],
    id_getter: Callable[[T], str] | None = None,
    max_items: int,
) -> tuple[list[T], dict[str, int]]:
    seen_ids: set[str] = set()
    seen_hashes: set[str] = set()
    kept: list[T] = []
    stats = {"input": len(items), "removed": 0, "kept": 0}

    for item in items:
        if len(kept) >= max_items:
            stats["removed"] += 1
            continue

        content = (content_getter(item) or "").strip()
        if not content:
            stats["removed"] += 1
            continue

        if id_getter is not None:
            point_id = str(id_getter(item) or "")
            if point_id and point_id in seen_ids:
                stats["removed"] += 1
                continue
            if point_id:
                seen_ids.add(point_id)

        fp = text_fingerprint(content)
        if fp in seen_hashes:
            stats["removed"] += 1
            continue

        if any(is_near_duplicate_text(content, content_getter(prev) or "") for prev in kept):
            stats["removed"] += 1
            continue

        seen_hashes.add(fp)
        kept.append(item)

    stats["kept"] = len(kept)
    return kept, stats
