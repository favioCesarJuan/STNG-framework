#!/usr/bin/env bash
# ==============================================================================
# STNG-FRAMEWORK: LIVE PROVIDER CLI VERIFICATION HARNESS
# ==============================================================================
# Detects installed AI agent CLIs (claude, gemini, cursor) on PATH and reports
# live binary availability vs. contract simulation coverage.
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DISPATCHER="$ROOT_DIR/.agents/hooks/runtime/dispatcher.js"

echo "[STNG LIVE CHECK]: Inspecting installed provider CLIs..."
FOUND_ANY=0

for bin in claude gemini cursor; do
  if command -v "$bin" >/dev/null 2>&1; then
    echo "  + $bin detected at $(command -v "$bin")"
    FOUND_ANY=1
  else
    echo "  - $bin not installed on PATH (live binary execution skipped)"
  fi
done

echo "[STNG LIVE CHECK]: Running strict JSON stdout contract checks across adapters..."
for adapter in claude gemini cursor antigravity generic; do
  OUT=$(echo '{"tool_name":"Bash","tool_input":{"command":"pnpm test"}}' | node "$DISPATCHER" --adapter="$adapter" --event=preToolUse)
  node -e "JSON.parse(process.argv[1])" "$OUT"
  echo "  + $adapter stdout JSON valid: $OUT"
done

if [ "$FOUND_ANY" -eq 0 ]; then
  echo "[STNG LIVE CHECK]: Contract verification passed. Install claude/gemini/cursor to run live session tests."
fi
