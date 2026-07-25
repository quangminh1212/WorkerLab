"""WorkerLab CLI — init, enqueue, run, status, attach Hermes."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from workerlab import __version__
from workerlab.state import (
    claim_next,
    enqueue_job,
    finish_job,
    init_project,
    load_state,
    status_report,
)


def _ensure_utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconf = getattr(stream, "reconfigure", None)
        if callable(reconf):
            try:
                reconf(encoding="utf-8", errors="replace")
            except Exception:
                pass


def _cmd_smoke(_: argparse.Namespace) -> int:
    print(f"workerlab {__version__} OK")
    print("smoke=pass")
    return 0


def _cmd_init(args: argparse.Namespace) -> int:
    path = Path(args.path)
    sp = init_project(path, name=args.name)
    print(f"initialized {path}")
    print(f"  state: {sp}")
    return 0


def _cmd_enqueue(args: argparse.Namespace) -> int:
    payload = {}
    if args.payload:
        payload = json.loads(args.payload)
    job = enqueue_job(Path(args.project), title=args.title, payload=payload)
    print(f"enqueued job_id={job['job_id']} title={job['title']}")
    return 0


def _cmd_list(args: argparse.Namespace) -> int:
    state = load_state(Path(args.project))
    jobs = state.get("jobs") or []
    if not jobs:
        print("(empty queue)")
        return 0
    for j in jobs:
        print(f"{j.get('job_id')}\t{j.get('status')}\t{j.get('title')}")
    return 0


def _cmd_run(args: argparse.Namespace) -> int:
    project = Path(args.project)
    processed = 0
    while True:
        job = claim_next(project)
        if not job:
            break
        title = job.get("title") or ""
        jid = job["job_id"]
        try:
            # Default worker: acknowledge payload (extend later with real runners)
            result = {"echo": title, "payload": job.get("payload") or {}}
            finish_job(project, jid, ok=True, result=result)
            print(f"done {jid} {title}")
            processed += 1
        except Exception as e:
            finish_job(project, jid, ok=False, error=str(e))
            print(f"failed {jid} {e}", file=sys.stderr)
            processed += 1
        if args.once:
            break
    if processed == 0:
        print("no queued jobs")
    else:
        print(f"processed={processed}")
    return 0


def _cmd_status(args: argparse.Namespace) -> int:
    print(status_report(Path(args.project)))
    return 0


def _cmd_version(_: argparse.Namespace) -> int:
    print(__version__)
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="workerlab",
        description="WorkerLab — durable worker jobs for Hermes / local agents",
    )
    p.add_argument("--version", action="store_true", help="print version")
    sub = p.add_subparsers(dest="cmd")

    sp = sub.add_parser("smoke", help="sanity check")
    sp.set_defaults(func=_cmd_smoke)

    sp = sub.add_parser("version", help="print version")
    sp.set_defaults(func=_cmd_version)

    sp = sub.add_parser("init", help="init a worker project")
    sp.add_argument("path", help="project directory")
    sp.add_argument("--name", default=None, help="project name")
    sp.set_defaults(func=_cmd_init)

    sp = sub.add_parser("enqueue", help="enqueue a job")
    sp.add_argument("project", help="project directory")
    sp.add_argument("--title", required=True, help="job title")
    sp.add_argument("--payload", default=None, help="JSON payload")
    sp.set_defaults(func=_cmd_enqueue)

    sp = sub.add_parser("list", help="list jobs")
    sp.add_argument("project", help="project directory")
    sp.set_defaults(func=_cmd_list)

    sp = sub.add_parser("run", help="claim and run queued jobs")
    sp.add_argument("project", help="project directory")
    sp.add_argument("--once", action="store_true", help="run at most one job")
    sp.set_defaults(func=_cmd_run)

    sp = sub.add_parser("status", help="status report")
    sp.add_argument("project", help="project directory")
    sp.set_defaults(func=_cmd_status)

    return p


def main(argv: list[str] | None = None) -> int:
    _ensure_utf8_stdio()
    parser = build_parser()
    args = parser.parse_args(argv)
    if getattr(args, "version", False) and not getattr(args, "cmd", None):
        print(__version__)
        return 0
    func = getattr(args, "func", None)
    if func is None:
        parser.print_help()
        return 2
    return int(func(args))


if __name__ == "__main__":
    raise SystemExit(main())
