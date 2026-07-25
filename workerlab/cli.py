"""WorkerLab CLI — live agent monitor + durable file-backed jobs."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from workerlab import __version__
from workerlab.live import (
    collect_all,
    format_agents_table,
    format_live_report,
    watch_loop,
)
from workerlab.sources import check_catalog, format_catalog
from workerlab.state import (
    claim_next,
    enqueue_job,
    finish_job,
    init_project,
    load_state,
    status_report,
)
from workerlab.context import collect_context
from workerlab.upstream import format_probe, probe_self, repo_layout_summary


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
    probe = probe_self()
    print(format_probe(probe))
    if problems:
        print("sources: FAIL")
        for p in problems:
            print(f"  - {p}")
        return 1
    print("sources: PASS")
    if not (probe.package_ok and probe.state_module_ok):
        print("smoke=fail")
        return 1
    # live monitor self-check (must not crash)
    try:
        snaps = collect_all(include_idle_installed=True)
        print(f"live: agents_views={len(snaps)}")
        for s in snaps:
            if s.agent in ("grok", "hermes") and (s.alive or s.session_id):
                print(
                    f"  capture {s.agent}: alive={s.alive} phase={s.phase} "
                    f"tools={len(s.recent_tools or s.current_tools)}"
                )
    except Exception as e:
        print(f"live: FAIL {e}")
        print("smoke=fail")
        return 1
    print("smoke=pass")
    return 0


def _cmd_agents(args: argparse.Namespace) -> int:
    snaps = collect_all(include_idle_installed=True)
    if args.json:
        print(json.dumps([s.to_dict() for s in snaps], ensure_ascii=False, indent=2))
        return 0
    print(format_agents_table(snaps), end="")
    return 0


def _cmd_live(args: argparse.Namespace) -> int:
    snaps = collect_all(only_alive=args.alive)
    if args.agent:
        want = {a.strip().lower() for a in args.agent.split(",") if a.strip()}
        snaps = [s for s in snaps if s.agent in want]
    print(
        format_live_report(snaps, only_alive=args.alive, json_mode=args.json),
        end="" if args.json else None,
    )
    return 0


def _cmd_watch(args: argparse.Namespace) -> int:
    return watch_loop(
        interval=args.interval,
        only_alive=not args.all,
        count=args.count,
    )


def _cmd_sources(_: argparse.Namespace) -> int:
    print(format_catalog())
    return 0 if not check_catalog() else 1


def _cmd_upstream(_: argparse.Namespace) -> int:
    probe = probe_self()
    print(format_probe(probe))
    return 0 if (probe.package_ok and probe.state_module_ok) else 1


def _cmd_init(args: argparse.Namespace) -> int:
    path = Path(args.path)
    sp = init_project(path, name=args.name)
    print(f"initialized {path} (source=workerlab)")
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


def _cmd_context(args: argparse.Namespace) -> int:
    data = collect_context()
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0
    s = data.get("summary") or {}
    print(
        f"WorkerLab context @ {data.get('updatedAt')}\n"
        f"  model={s.get('modelDefault') or '-'}  "
        f"mcp={s.get('mcpOn')}/{s.get('mcpTotal')}  "
        f"skills={s.get('skills')}  workflows={s.get('workflows')}  "
        f"rules={s.get('rules')}  plugins={s.get('plugins')}  "
        f"subagents={s.get('subagents')}  projects={s.get('projects')}"
    )
    for g in data.get("groups") or []:
        print(f"\n[{g.get('kind')}] {g.get('title')} ({g.get('count')}) — {g.get('hint') or ''}")
        for it in (g.get("items") or [])[:40]:
            flag = ""
            if "enabled" in it:
                flag = " ON " if it.get("enabled") else " off"
            print(f"  -{flag} {it.get('label') or it.get('id')}")
        if (g.get("count") or 0) > 40:
            print(f"  … +{g['count'] - 40} more")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="workerlab",
        description=(
            "WorkerLab — live coding-agent activity monitor "
            "(thinking / tools / phase) + file-backed jobs"
        ),
    )
    p.add_argument("--version", action="store_true", help="print version")
    sub = p.add_subparsers(dest="cmd")

    sp = sub.add_parser("smoke", help="sanity check + self probe + live probe")
    sp.set_defaults(func=_cmd_smoke)

    sp = sub.add_parser(
        "agents",
        help="inventory of coding agents on this machine",
    )
    sp.add_argument("--json", action="store_true", help="JSON output")
    sp.set_defaults(func=_cmd_agents)

    sp = sub.add_parser(
        "live",
        help="snapshot: who is thinking / doing / calling tools",
    )
    sp.add_argument(
        "--alive",
        action="store_true",
        help="only sessions that look active",
    )
    sp.add_argument(
        "--agent",
        default=None,
        help="filter by agent id(s), comma-separated (grok,hermes,codex,...)",
    )
    sp.add_argument("--json", action="store_true", help="JSON output")
    sp.set_defaults(func=_cmd_live)

    sp = sub.add_parser("watch", help="refreshing live view (Ctrl+C to stop)")
    sp.add_argument(
        "--interval",
        type=float,
        default=2.0,
        help="refresh seconds (default 2)",
    )
    sp.add_argument(
        "--all",
        action="store_true",
        help="include idle installed agents",
    )
    sp.add_argument(
        "--count",
        type=int,
        default=None,
        help="stop after N refreshes (default: forever)",
    )
    sp.set_defaults(func=_cmd_watch)

    sp = sub.add_parser(
        "context",
        help="MCP / skills / rules / workflows / plugins the CLI references",
    )
    sp.add_argument("--json", action="store_true", help="JSON output")
    sp.set_defaults(func=_cmd_context)

    sp = sub.add_parser("sources", help="list reference source catalog")
    sp.set_defaults(func=_cmd_sources)

    sp = sub.add_parser("upstream", help="self probe (package + job model)")
    sp.set_defaults(func=_cmd_upstream)

    sp = sub.add_parser("version", help="print version")
    sp.set_defaults(func=_cmd_version)

    sp = sub.add_parser("init", help="init a worker project")
    sp.add_argument("path", help="project directory")
    sp.add_argument("--name", default=None, help="project name")
    sp.set_defaults(func=_cmd_init)

    sp = sub.add_parser("enqueue", help="enqueue a job")
    sp.add_argument("project", help="project directory")
    sp.add_argument("--title", required=True, help="job title")
    sp.add_argument("--instructions", default=None, help="job instructions")
    sp.add_argument("--payload", default=None, help="JSON payload")
    sp.add_argument(
        "--trigger",
        default="manual",
        choices=["manual", "schedule", "catchup"],
        help="job trigger",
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
