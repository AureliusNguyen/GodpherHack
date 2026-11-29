#!/usr/bin/env bash
# Hammer sweep: run zero-wait Locust at increasing user counts to find
# the bend point in the saturation curve. Pairs with capture-hub-cpu.sh
# (run on the Hub host) to correlate latency degradation with CPU.
#
# Usage:
#   LOCUST_JWT=<token> ./bench/run-hammer.sh
#   LOCUST_JWT=<token> ./bench/run-hammer.sh 10 25 50 100 200 400 800
#   LOCUST_JWT=<token> RUN_S=90 ./bench/run-hammer.sh
#   LOCUST_JWT=<token> HOST=http://lab:3000 ./bench/run-hammer.sh

set -euo pipefail

USERS_LIST=("${@}")
[ "$#" -eq 0 ] && USERS_LIST=(10 25 50 100 200 400 800 1600 3200 6400 10000)

HOST="${HOST:-${HUB_BASE_URL:-http://localhost:3000}}"
RUN_S="${RUN_S:-60}"
TOKEN="${LOCUST_JWT:-}"

if [ -z "$TOKEN" ]; then
  echo "WARNING: LOCUST_JWT not set. If the Hub has auth enabled,"
  echo "every request will return 401. Get a token via:"
  echo "  jq -r .token ~/.godpherhack/auth.json"
  echo
fi

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

ts="$(date +%Y%m%d-%H%M%S)"
out_dir="bench/results/hammer-${ts}"
mkdir -p "$out_dir"

echo "Output: $out_dir"
echo "Users:  ${USERS_LIST[*]}"
echo "Step:   ${RUN_S}s flat per user count"
echo "Host:   $HOST"
echo

# On the Hub host, start capture-hub-cpu.sh in another shell before
# kicking this off. It will write cpu.csv covering the same window.
echo "$ts" > "$out_dir/run.timestamp"
echo "$HOST" > "$out_dir/run.host"

LOCUST="$REPO_ROOT/bench/.venv/bin/locust"
if [ ! -x "$LOCUST" ]; then
  LOCUST="$(command -v locust || true)"
  [ -z "$LOCUST" ] && LOCUST="python3 -m locust"
fi

for u in "${USERS_LIST[@]}"; do
  spawn_rate=$(( u / 5 ))
  [ "$spawn_rate" -lt 1 ] && spawn_rate=1
  echo
  echo "=== $u users (zero wait) for ${RUN_S}s ==="
  # --exit-code-on-error 0 keeps Locust from killing the whole sweep
  # on transient failures (e.g. RemoteDisconnected at high user count).
  # The trailing `|| true` is belt-and-suspenders for anything else
  # (timeouts, signals) so set -e never aborts the loop.
  LOCUST_JWT="$TOKEN" $LOCUST \
    -f bench/locustfile-hammer.py \
    --host "$HOST" \
    --users "$u" --spawn-rate "$spawn_rate" \
    --run-time "${RUN_S}s" --headless --only-summary \
    --exit-code-on-error 0 \
    --csv "$out_dir/run-${u}u" \
    --html "$out_dir/run-${u}u.html" || \
    echo "  (step $u exited non-zero; continuing)"
done

echo
echo "=== Plotting ==="
# plot-hammer.py overlays cpu.csv if present, otherwise behaves like
# plot-saturation.py.
python3 bench/plot-hammer.py "$out_dir" || {
  echo "plot-hammer.py failed; falling back to plot-saturation.py"
  python3 bench/plot-saturation.py "$out_dir" || \
    echo "plot failed; raw CSVs are in $out_dir/"
}

echo
echo "Done. Output: $out_dir/"
echo
echo "If you captured CPU on the Hub host, copy cpu.csv into $out_dir/"
echo "and rerun:  python3 bench/plot-hammer.py $out_dir"
