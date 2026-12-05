#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "[CASCADE SCOPE]: Computing cascade impact across monorepo topology..."
if [ "$#" -gt 0 ]; then
  node "$ROOT_DIR/.agents/hooks/monorepo-cascade-scope.js" "$@"
else
  node "$ROOT_DIR/.agents/hooks/monorepo-cascade-scope.js" --staged
fi
