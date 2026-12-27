#!/usr/bin/env bash
# Build everything: check the raw files, make the map, test it, and save OPEN_MAP.html.
# It can take several minutes, so run it in the background and read reports/build.log.
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONDONTWRITEBYTECODE=1
py="${SGSIM_PYTHON:-$HOME/venv/bin/python}"
if [ ! -x "$py" ]; then
  python3 -m venv "$HOME/venv"
  "$HOME/venv/bin/pip" install -q -r pipeline/requirements.txt
  py="$HOME/venv/bin/python"
fi
{
  echo "START $(date '+%d %b %Y %H:%M')"
  "$py" -m pipeline all
  "$py" -m pytest -q -p no:cacheprovider pipeline
  bash tools/build_viewer.sh
  echo "FINISHED $(date '+%H:%M')"
} > reports/build.log 2>&1 || { echo "FAILED" >> reports/build.log; exit 1; }
