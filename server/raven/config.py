"""Environment → Config. Nothing else reads os.environ."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class Config:
    token: str
    data_dir: Path
    knowledge_dir: Path
    web_dir: Path
    brain: str  # "cli" (Claude subscription) or "api" (ANTHROPIC_API_KEY)
    model: str
    effort: str
    port: int
    public_url: str

    @property
    def db_path(self) -> Path:
        return self.data_dir / "raven.db"

    @property
    def photo_dir(self) -> Path:
        return self.data_dir / "photos"


def load() -> Config:
    def env(key: str, default: str) -> str:
        return os.environ.get(key) or default  # an empty line in the env file means "use the default"

    return Config(
        token=env("RAVEN_TOKEN", ""),
        data_dir=Path(env("RAVEN_DATA_DIR", str(REPO / "server" / "data"))),
        knowledge_dir=Path(env("RAVEN_KNOWLEDGE_DIR", str(REPO / "knowledge"))),
        web_dir=Path(env("RAVEN_WEB_DIR", str(REPO / "app" / "dist"))),
        brain=env("RAVEN_BRAIN", "cli"),
        model=env("RAVEN_MODEL", "claude-opus-5-5"),
        effort=env("RAVEN_EFFORT", "low"),
        port=int(env("RAVEN_PORT", "8960")),
        public_url=env("RAVEN_PUBLIC_URL", ""),
    )
