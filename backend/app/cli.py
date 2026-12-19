"""
Management commands:

    uv run python -m app.cli serve [--reload]   start the API
    uv run python -m app.cli migrate            upgrade the database to the newest schema
    uv run python -m app.cli seed               load the demo dataset into an empty database
    uv run python -m app.cli reset-db --yes     drop everything, migrate and seed again
    uv run python -m app.cli roll-dates         slide demo dates forward to today
    uv run python -m app.cli status             settings, schema revision and row counts
    uv run python -m app.cli openapi [file]     write the OpenAPI document (default: openapi.json)
"""

import argparse
import json
import sys
from pathlib import Path

from sqlalchemy import func, select

from app.core.config import BACKEND_DIR, get_settings


def _serve(args: argparse.Namespace) -> None:
    import uvicorn

    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=args.host or settings.api_host,
        port=args.port or settings.api_port,
        reload=args.reload,
        reload_dirs=[str(BACKEND_DIR / "app")] if args.reload else None,
        log_level=settings.log_level.lower(),
    )


def _migrate(_: argparse.Namespace) -> None:
    from app.db.migrations import upgrade_to_head

    upgrade_to_head()
    print("Database is at the newest schema.")


def _seed(args: argparse.Namespace) -> None:
    from app.db.migrations import upgrade_to_head
    from app.db.session import database
    from app.seed.loader import is_empty, seed_database

    upgrade_to_head()
    with database.session() as db:
        if not is_empty(db):
            print("The database already holds data. Use `reset-db --yes` to start again.")
            sys.exit(1)
        report = seed_database(db, password=args.password)
    print(f"Seeded for {report.loaded_for} (dates shifted {report.shifted_days:+d} days):")
    for table, count in report.counts.items():
        print(f"  {table:22} {count:6}")


def _reset(args: argparse.Namespace) -> None:
    if not args.yes:
        print("This deletes every row. Run again with --yes to confirm.")
        sys.exit(1)
    from alembic import command

    from app.db.migrations import alembic_config
    from app.db.session import database, sqlite_file

    settings = get_settings()
    path = sqlite_file(settings.database_url)
    if path is not None:
        database.engine.dispose()
        for suffix in ("", "-wal", "-shm"):
            Path(f"{path}{suffix}").unlink(missing_ok=True)
        print(f"Deleted {path}.")
    else:
        command.downgrade(alembic_config(), "base")
    database.configure()
    _seed(argparse.Namespace(password=args.password))


def _roll(_: argparse.Namespace) -> None:
    from app.db.session import database
    from app.seed.rolling import roll_dates

    with database.session() as db:
        days = roll_dates(db)
    print(f"Moved the data forward {days} days." if days else "The data is already current.")


def _status(_: argparse.Namespace) -> None:
    import app.models as models
    from app.db.migrations import current_revision
    from app.db.session import database

    settings = get_settings()
    print(f"Environment   {settings.app_env}")
    print(f"Database      {database.engine.url.render_as_string(hide_password=True)}")
    print(f"Schema        {current_revision(database.engine) or 'not migrated'}")
    if not current_revision(database.engine):
        return
    with database.session() as db:
        for name in ("Staff", "Lot", "Bag", "PackBatch", "QualityTest", "Invoice", "ChangeLog", "ActivityLog"):
            model = getattr(models, name)
            print(f"  {model.__tablename__:22} {db.scalar(select(func.count()).select_from(model)):6}")
        meta = {row.key: row.value for row in db.scalars(select(models.AppMeta))}
        for key, value in sorted(meta.items()):
            print(f"  {key:22} {value}")


def _openapi(args: argparse.Namespace) -> None:
    from app.main import app

    target = Path(args.file)
    target.write_text(json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {target}.")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Bizpata ERP API management")
    commands = parser.add_subparsers(dest="command", required=True)

    serve = commands.add_parser("serve", help="start the API")
    serve.add_argument("--host")
    serve.add_argument("--port", type=int)
    serve.add_argument("--reload", action="store_true", help="restart on code changes (development)")
    serve.set_defaults(run=_serve)

    commands.add_parser("migrate", help="upgrade the database schema").set_defaults(run=_migrate)

    seed = commands.add_parser("seed", help="load the demo dataset into an empty database")
    seed.add_argument("--password", help="password for every demo login (default: SEED_DEMO_PASSWORD)")
    seed.set_defaults(run=_seed)

    reset = commands.add_parser("reset-db", help="delete all data, migrate and seed")
    reset.add_argument("--yes", action="store_true")
    reset.add_argument("--password")
    reset.set_defaults(run=_reset)

    commands.add_parser("roll-dates", help="slide demo dates forward to today").set_defaults(run=_roll)
    commands.add_parser("status", help="show settings, schema and counts").set_defaults(run=_status)

    openapi = commands.add_parser("openapi", help="write the OpenAPI document")
    openapi.add_argument("file", nargs="?", default="openapi.json")
    openapi.set_defaults(run=_openapi)

    args = parser.parse_args(argv)
    args.run(args)


if __name__ == "__main__":
    main()
