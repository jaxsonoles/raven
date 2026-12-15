"""python -m raven serve | pair | index | doctor"""

from __future__ import annotations

import logging
import sys
import urllib.parse

from . import config, db


def pair(cfg: config.Config) -> None:
    import segno

    q = urllib.parse.urlencode({"url": cfg.public_url, "token": cfg.token})
    web, native = f"{cfg.public_url}/connect#{q}", f"raven://connect?{q}"
    print("These links contain your access token. Don't share them.\n")
    print(f"Phone browser (works now):\n{web}\n")
    segno.make(web).terminal(compact=True)
    print(f"\nInstalled app (after TestFlight):\n{native}\n")
    segno.make(native).terminal(compact=True)


def doctor(cfg: config.Config) -> int:
    from pydantic import BaseModel

    from .brain import BrainError, ask
    from .knowledge import Knowledge

    class Ping(BaseModel):
        word: str

    db.migrate(cfg.db_path)
    kb = Knowledge(cfg.knowledge_dir, cfg.data_dir / "knowledge.db")
    print(f"database   {cfg.db_path}")
    print(f"token      {'set' if cfg.token else 'MISSING (RAVEN_TOKEN)'}")
    print(f"knowledge  {kb.ensure_index()} sections, {len(kb.supplements)} supplements, {len(kb.exercises)} exercises, {len(kb.programs)} programs, {len(kb.foods)} foods")
    try:
        ask(db.connect(cfg.db_path), cfg, "doctor", Ping, "Answer briefly.", "Say ok.")
        print(f"brain      ok ({cfg.brain}, {cfg.model})")
    except BrainError as e:
        print(f"brain      FAILED: {e}")
        return 1
    return 0 if cfg.token else 1


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    cfg, cmd = config.load(), (sys.argv[1:] or ["serve"])[0]
    if cmd == "serve":
        import uvicorn
        if not cfg.token:
            sys.exit("Set RAVEN_TOKEN first (see server/.env.example).")
        uvicorn.run("raven.app:app", host="127.0.0.1", port=cfg.port, access_log=False)
    elif cmd == "pair":
        pair(cfg)
    elif cmd == "doctor":
        return doctor(cfg)
    else:
        sys.exit(__doc__)
    return 0


if __name__ == "__main__":
    sys.exit(main())
