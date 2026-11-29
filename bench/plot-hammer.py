"""
Plot a hammer sweep (zero wait-time saturation) and overlay Hub-side
CPU if cpu.csv is present in the same directory.

Reads:
  <out_dir>/run-<N>u_stats.csv      one per user count (Locust output)
  <out_dir>/cpu.csv                 optional, from capture-hub-cpu.sh

Writes:
  <out_dir>/hammer.png              3-panel chart (latency, RPS+fail, CPU)
                                    or 2-panel if no cpu.csv

Usage:
  python bench/plot-hammer.py bench/results/hammer-<ts>/
"""
from __future__ import annotations

import csv
import re
import sys
from pathlib import Path

import matplotlib.pyplot as plt


def num(v: str | None) -> float:
    if v in (None, "", "N/A"):
        return 0.0
    try:
        return float(v)
    except ValueError:
        return 0.0


def load_aggregated(stats_csv: Path) -> dict[str, float] | None:
    if not stats_csv.exists():
        return None
    with stats_csv.open() as f:
        for row in csv.DictReader(f):
            if row.get("Name") == "Aggregated":
                return {k: num(v) for k, v in row.items() if k not in ("Type", "Name")}
    return None


def load_cpu(cpu_csv: Path) -> list[dict[str, float]]:
    if not cpu_csv.exists():
        return []
    rows: list[dict[str, float]] = []
    with cpu_csv.open() as f:
        for row in csv.DictReader(f):
            try:
                rows.append({
                    "epoch": float(row["epoch"]),
                    "cpu_pct": float(row["cpu_pct"]),
                    "rss_kb": float(row["rss_kb"]),
                    "sock_estab": float(row.get("sock_estab", 0) or 0),
                })
            except (KeyError, ValueError):
                continue
    return rows


def main() -> None:
    if len(sys.argv) < 2:
        print("usage: plot-hammer.py <out_dir>", file=sys.stderr)
        sys.exit(1)
    out_dir = Path(sys.argv[1])

    runs: list[tuple[int, dict[str, float]]] = []
    for csv_path in sorted(out_dir.glob("run-*u_stats.csv")):
        m = re.search(r"run-(\d+)u_stats\.csv$", csv_path.name)
        if not m:
            continue
        users = int(m.group(1))
        agg = load_aggregated(csv_path)
        if agg is None:
            print(f"  skip {csv_path.name}: no Aggregated row")
            continue
        runs.append((users, agg))

    if len(runs) < 2:
        print("Need at least 2 runs to plot a sweep.", file=sys.stderr)
        sys.exit(1)

    runs.sort()
    users_x = [u for u, _ in runs]
    p50 = [r.get("50%", 0.0) for _, r in runs]
    p95 = [r.get("95%", 0.0) for _, r in runs]
    p99 = [r.get("99%", 0.0) for _, r in runs]
    rps = [r.get("Requests/s", 0.0) for _, r in runs]
    fail_rate_pct = [
        100.0 * r.get("Failure Count", 0.0) / max(r.get("Request Count", 1.0), 1.0)
        for _, r in runs
    ]

    cpu_rows = load_cpu(out_dir / "cpu.csv")
    has_cpu = len(cpu_rows) > 0

    print(f"\n{'users':>6}  {'p50':>6}  {'p95':>6}  {'p99':>6}  {'RPS':>8}  {'fail %':>7}")
    for u, p5, p9, p99v, r, f in zip(users_x, p50, p95, p99, rps, fail_rate_pct):
        print(f"{u:>6}  {p5:>6.1f}  {p9:>6.1f}  {p99v:>6.1f}  {r:>8.1f}  {f:>7.2f}")

    if has_cpu:
        avg_cpu = sum(r["cpu_pct"] for r in cpu_rows) / len(cpu_rows)
        max_cpu = max(r["cpu_pct"] for r in cpu_rows)
        max_rss_mb = max(r["rss_kb"] for r in cpu_rows) / 1024.0
        print(f"\nHub CPU samples: {len(cpu_rows)}  "
              f"avg {avg_cpu:.1f}%  peak {max_cpu:.1f}%  "
              f"peak RSS {max_rss_mb:.1f} MB")

    n_panels = 3 if has_cpu else 2
    fig, axes = plt.subplots(n_panels, 1, figsize=(11, 3.0 * n_panels),
                             sharex=False)
    ax_lat = axes[0]
    ax_rps = axes[1]

    ax_lat.plot(users_x, p50, marker="o", color="#ff9f43", label="p50", linewidth=1.5)
    ax_lat.plot(users_x, p95, marker="o", color="#ee5253", label="p95", linewidth=2)
    ax_lat.plot(users_x, p99, marker="o", color="#a55eea", label="p99",
                linewidth=1.5, linestyle="--")
    ax_lat.set_ylabel("Latency (ms)")
    ax_lat.set_title("Hub API hammer sweep (zero wait-time)")
    ax_lat.set_xlabel("Concurrent users")
    ax_lat.legend(loc="upper left")
    ax_lat.grid(True, alpha=0.3)

    ax_rps.plot(users_x, rps, marker="o", color="#2ca02c", label="RPS", linewidth=2)
    ax_rps.set_ylabel("Throughput (RPS)", color="#2ca02c")
    ax_rps.tick_params(axis="y", labelcolor="#2ca02c")
    ax_rps.set_xlabel("Concurrent users")
    ax_rps.grid(True, alpha=0.3)

    if any(f > 0 for f in fail_rate_pct):
        ax_rps_fail = ax_rps.twinx()
        ax_rps_fail.plot(users_x, fail_rate_pct, marker="x", color="#e74c3c",
                         label="failure %", linewidth=1.5)
        ax_rps_fail.set_ylabel("Failure rate (%)", color="#e74c3c")
        ax_rps_fail.tick_params(axis="y", labelcolor="#e74c3c")

    if has_cpu:
        ax_cpu = axes[2]
        t0 = cpu_rows[0]["epoch"]
        ts = [r["epoch"] - t0 for r in cpu_rows]
        cpus = [r["cpu_pct"] for r in cpu_rows]
        socks = [r["sock_estab"] for r in cpu_rows]

        ax_cpu.plot(ts, cpus, color="#3742fa", label="Hub CPU %", linewidth=1.2)
        ax_cpu.set_ylabel("CPU % (100 = one core)", color="#3742fa")
        ax_cpu.tick_params(axis="y", labelcolor="#3742fa")
        ax_cpu.set_xlabel("Time since CPU capture start (s)")
        ax_cpu.grid(True, alpha=0.3)
        ax_cpu.set_title("Hub-side CPU during sweep")

        ax_sock = ax_cpu.twinx()
        ax_sock.plot(ts, socks, color="#7f8c8d", label="TCP estab",
                     linewidth=1.0, alpha=0.7)
        ax_sock.set_ylabel("TCP estab sockets", color="#7f8c8d")
        ax_sock.tick_params(axis="y", labelcolor="#7f8c8d")

    fig.tight_layout()
    chart_path = out_dir / "hammer.png"
    fig.savefig(chart_path, dpi=150, bbox_inches="tight")
    print(f"\nsaved {chart_path}")


if __name__ == "__main__":
    main()
