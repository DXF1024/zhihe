"""Start a loopback-only Zhihe instance, with fictional examples on first use."""
import argparse
import getpass
import os
from pathlib import Path
import shutil
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "server"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--empty", action="store_true", help="Start without the example vault")
    parser.add_argument("--port", type=int, default=3200)
    args = parser.parse_args()
    os.chdir(ROOT)
    from envutil import load_env
    load_env(ROOT / "server" / ".env")
    os.environ.setdefault("COOKIE_SECURE", "0")  # This launcher binds only to loopback.
    import auth
    import config
    import db
    import uvicorn
    import sync_members

    db.init_db()
    with db.connection() as conn:
        first_run = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0

    if first_run:
        if not os.environ.get("ADMIN_PASSWORD"):
            if not sys.stdin.isatty():
                parser.error("Set ADMIN_PASSWORD for unattended first-time setup.")
            password = getpass.getpass("Choose the initial administrator password: ")
            if password != getpass.getpass("Confirm password: "):
                parser.error("Passwords do not match.")
            os.environ["ADMIN_PASSWORD"] = password
        problem = auth.strong_password_problem(os.environ["ADMIN_PASSWORD"])
        if problem:
            parser.error(problem)
        if not config.VAULT.exists() and not args.empty and not os.environ.get("VAULT_PATH"):
            shutil.copytree(ROOT / "examples" / "vault", config.VAULT)
        config.VAULT.mkdir(parents=True, exist_ok=True)
        sync_members.main()

    print(f"Zhihe: http://127.0.0.1:{args.port}/", flush=True)
    uvicorn.run("main:app", host="127.0.0.1", port=args.port, app_dir=str(ROOT / "server"))


if __name__ == "__main__":
    main()
