#!/usr/bin/env bash
# Capture Hub-side CPU, memory, and socket counters during a load test.
# Run this on the Hub host BEFORE starting run-hammer.sh from the laptop.
#
# Output: cpu.csv with one row per sample.
# Columns: epoch,unix_dt,cpu_pct,rss_kb,threads,sock_estab,sock_listen
#
# Usage:
#   ./bench/capture-hub-cpu.sh                  # auto-detect Hub PID
#   HUB_PID=12345 ./bench/capture-hub-cpu.sh    # explicit PID
#   OUT=/tmp/cpu.csv ./bench/capture-hub-cpu.sh # custom output path
#   INTERVAL=2 ./bench/capture-hub-cpu.sh       # sample every 2s (default 1)
#
# Stop with Ctrl-C. Then copy cpu.csv into the run output dir on the laptop:
#   scp lab:/path/to/cpu.csv bench/results/hammer-<ts>/cpu.csv

set -euo pipefail

INTERVAL="${INTERVAL:-1}"
OUT="${OUT:-cpu.csv}"

if [ -z "${HUB_PID:-}" ]; then
  # Prefer the actual Hub process, not the npm/run.sh wrapper.
  HUB_PID="$(pgrep -f 'node.*dist/cli.*hub' | head -1 || true)"
  if [ -z "$HUB_PID" ]; then
    HUB_PID="$(pgrep -f 'node.*hub' | head -1 || true)"
  fi
fi

if [ -z "$HUB_PID" ] || ! kill -0 "$HUB_PID" 2>/dev/null; then
  echo "ERROR: could not find Hub PID. Set HUB_PID=<pid> explicitly." >&2
  echo "Hint: pgrep -af node" >&2
  exit 1
fi

echo "Hub PID:   $HUB_PID"
echo "Output:    $OUT"
echo "Interval:  ${INTERVAL}s"
echo "Stop with Ctrl-C."
echo

echo "epoch,unix_dt,cpu_pct,rss_kb,threads,sock_estab,sock_listen" > "$OUT"

# /proc-based sampler. Avoids pidstat dependency and gives us memory
# + thread count + socket counters in one place.
prev_total=0
prev_proc=0
first=1

while kill -0 "$HUB_PID" 2>/dev/null; do
  epoch="$(date +%s)"
  dt="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

  # Aggregate CPU jiffies (sum of user+nice+system+idle+iowait+irq+softirq).
  total="$(awk '/^cpu /{for(i=2;i<=NF;i++)s+=$i; print s}' /proc/stat)"

  # Process CPU jiffies (utime + stime, fields 14 and 15 of /proc/<pid>/stat).
  if ! proc_stat="$(cat /proc/$HUB_PID/stat 2>/dev/null)"; then
    break
  fi
  proc="$(echo "$proc_stat" | awk '{print $14 + $15}')"

  # Threads (field 20 of /proc/<pid>/stat).
  threads="$(echo "$proc_stat" | awk '{print $20}')"

  # Resident set size in kB.
  rss_kb="$(awk '/^VmRSS:/{print $2}' /proc/$HUB_PID/status 2>/dev/null || echo 0)"

  # Socket counters. ss -s prints a single summary block.
  ss_out="$(ss -s 2>/dev/null || true)"
  estab="$(echo "$ss_out" | awk '/^TCP:/{for(i=1;i<=NF;i++) if($i=="estab") print $(i+1)}' | tr -d '(),')"
  listen="$(echo "$ss_out" | awk '/^TCP:/{for(i=1;i<=NF;i++) if($i=="listen") print $(i+1)}' | tr -d '(),')"
  estab="${estab:-0}"
  listen="${listen:-0}"

  if [ "$first" -eq 0 ]; then
    dtotal=$(( total - prev_total ))
    dproc=$(( proc - prev_proc ))
    if [ "$dtotal" -gt 0 ]; then
      # cpu_pct relative to ONE core: 100 means one core pegged.
      ncpu="$(nproc)"
      cpu_pct="$(awk -v p="$dproc" -v t="$dtotal" -v n="$ncpu" \
        'BEGIN{printf "%.2f", (p / t) * 100 * n}')"
    else
      cpu_pct="0.00"
    fi
    echo "$epoch,$dt,$cpu_pct,$rss_kb,$threads,$estab,$listen" >> "$OUT"
  else
    first=0
  fi

  prev_total=$total
  prev_proc=$proc
  sleep "$INTERVAL"
done

echo
echo "Hub process is gone. Wrote samples to $OUT."
