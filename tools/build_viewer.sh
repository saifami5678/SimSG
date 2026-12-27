#!/usr/bin/env bash
# Test and build the map viewer, then save it as OPEN_MAP.html in the project folder.
# Packages are installed in ~/sgsim-build, outside the project, so OneDrive does not sync thousands of small files.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
build="${SGSIM_BUILD:-$HOME/sgsim-build}"
mkdir -p "$build/game" "$build/shared"
for d in src tests public data; do rm -rf "$build/game/$d"; cp -r "$root/game/$d" "$build/game/$d"; done
cp "$root"/game/{package.json,package-lock.json,tsconfig.json,vite.config.ts,index.html} "$build/game/"
cp "$root"/shared/* "$build/shared/"
cd "$build/game"
[ -d node_modules ] && cmp -s package-lock.json .installed-lock || { npm ci --no-fund --no-audit --loglevel=error; cp package-lock.json .installed-lock; }
npm test
npm run build
cp dist/index.html "$root/OPEN_MAP.html"
echo "Saved OPEN_MAP.html"
