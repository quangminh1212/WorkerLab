"""WorkerLab CLI — OpenWorker-backed jobs + Hermes attach."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from workerlab import __version__
from workerlab.sources import check_catalog, format_catalog
from workerlab.state import (
    claim_next,
    enqueue_job,
    finish_job,
    init_project,
    load_state,
    status_report,
)
from workerlab.upstream import format_probe, probe_upstream, repo_layout_summary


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
    print(repo_layout_summary().rstrip())
    problems = check_catalog()
    probe = probe_upstream()
    print(format_probe(probe))
    if problems:
        print("sources: FAIL")
        for p in problems:
            print(f"  - {p}")
        return 1
    print("sources: PASS")
    if not (probe.openworker_ok and probe.openwork_ok and probe.models_ok):
        print("smoke=fail")
        return 1
    print("smoke=pass")
    return 0


def _cmd_sources(_: argparse.Namespace) -> int:
    print(format_catalog())
    return 0 if not check_catalog() else 1


def _cmd_upstream(_: argparse.Namespace) -> int:
    probe = probe_upstream()
    print(format_probe(probe))
    return 0 if (probe.openworker_ok and probe.openwork_ok and probe.models_ok) else 1


def _cmd_init(args: argparse.Namespace) -> int:
    path = Path(args.path)
    sp = init_project(path, name=args.name)
    print(f"initialized {path} (source=openworker)")
    print(f"  state: {sp}")
    return 0


def _cmd_enqueue(args: argparse.Namespace) -> int:
    payload = {}
    if args.payload:
        payload = json.loads(args.payload)
    job = enqueue_job(
        Path(args.project),
        title=args.title,
        payload=payload,
        instructions=args.instructions,
        trigger=args.trigger,
    )
    print(
        f"enqueued run_id={job['run_id']} title={job['title']} "
        f"trigger={job['trigger']}"
    )
    return 0


def _cmd_list(args: argparse.Namespace) -> int:
    state = load_state(Path(args.project))
    jobs = state.get("jobs") or []
    if not jobs:
        print("(empty queue)")
        return 0
    for j in jobs:
        rid = j.get("run_id") or j.get("job_id")
        print(f"{rid}\t{j.get('status')}\t{j.get('title')}")
    return 0


def _cmd_run(args: argparse.Namespace) -> int:
    project = Path(args.project)
    processed = 0
    while True:
        job = claim_next(project)
        if not job:
            break
        title = job.get("title") or ""
        rid = job.get("run_id") or job["job_id"]
        try:
            # Default worker: OpenWorker-shaped receipt (no LLM required)
            result = {
                "echo": title,
                "instructions": job.get("instructions"),
                "payload": job.get("payload") or {},
                "engine": "workerlab-local",
                "upstream": "andrewyng/openworker TaskRun shape",
            }
            finish_job(
                project,
                rid,
                ok=True,
                result=result,
                result_text=f"ok: {title}",
            )
            print(f"ok {rid} {title}")
            processed += 1
        except Exception as e:
            finish_job(project, rid, ok=False, error=str(e))
            print(f"error {rid} {e}", file=sys.stderr)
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
        description=(
            "WorkerLab — OpenWorker-backed durable jobs for Hermes "
            "(labs/openworker + labs/openwork)"
        ),
    )
    p.add_argument("--version", action="store_true", help="print version")
    sub = p.add_subparsers(dest="cmd")

    sp = sub.add_parser("smoke", help="sanity check + upstream probe")
    sp.set_defaults(func=_cmd_smoke)

    sp = sub.add_parser("sources", help="list OpenWorker/OpenWork catalog")
    sp.set_defaults(func=_cmd_sources)

    sp = sub.add_parser("upstream", help="probe labs/openworker + labs/openwork")
    sp.set_defaults(func=_cmd_upstream)

    sp = sub.add_parser("version", help="print version")
    sp.set_defaults(func=_cmd_version)

    sp = sub.add_parser("init", help="init a worker project")
    sp.add_argument("path", help="project directory")
    sp.add_argument("--name", default=None, help="project name")
    sp.set_defaults(func=_cmd_init)

    sp = sub.add_parser("enqueue", help="enqueue a job (OpenWorker TaskRun shape)")
    sp.add_argument("project", help="project directory")
    sp.add_argument("--title", required=True, help="job title")
    sp.add_argument("--instructions", default=None, help="OpenWorker-style instructions")
    sp.add_argument("--payload", default=None, help="JSON payload")
    sp.add_argument(
        "--trigger",
        default="manual",
        choices=["manual", "schedule", "catchup"],
        help="OpenWorker TaskRun trigger",
    )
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
