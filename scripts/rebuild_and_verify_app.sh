#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "=== 1. Checking N4 Sets 11-15 compiled artifact ==="
if [ -f "data/compiled_n4_chunk3_11_15.json" ]; then
  echo "  OK: data/compiled_n4_chunk3_11_15.json present"
else
  echo "  NOTE: data/compiled_n4_chunk3_11_15.json not locally present (gitignored artifact)"
fi

echo "=== 2. Type-check & Production Build ==="
if node -e "const p=require('./package.json'); process.exit(p.scripts && p.scripts['type-check'] ? 0 : 1)" 2>/dev/null; then
  NODE_OPTIONS="--require ./fix-android-net.js" npm run type-check
fi
NODE_OPTIONS="--require ./fix-android-net.js" npm run build

echo "=== 3. Git Status ==="
git status -s
