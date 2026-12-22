#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRAMEWORK_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "[SECURITY GUARD]: Running pre-commit shell & path guard..."
node "$FRAMEWORK_ROOT/.agents/hooks/pre-tool-shell-guard.js" --test

STAGED_FILES=()
if command -v git >/dev/null 2>&1 && git -C "$FRAMEWORK_ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  while IFS= read -r file; do
    if [ -n "$file" ] && [ -f "$FRAMEWORK_ROOT/$file" ]; then
      STAGED_FILES+=("$FRAMEWORK_ROOT/$file")
    fi
  done < <(git -C "$FRAMEWORK_ROOT" diff --cached --name-only --diff-filter=ACMR)
fi

if [ "${#STAGED_FILES[@]}" -gt 0 ]; then
  echo "[POLICY CHECK]: Scanning ${#STAGED_FILES[@]} staged file(s)..."
  node "$FRAMEWORK_ROOT/.agents/hooks/post-edit-policy-check.js" "${STAGED_FILES[@]}"
  echo "[LEGAL COMPLIANCE]: Scanning ${#STAGED_FILES[@]} staged file(s)..."
  node "$FRAMEWORK_ROOT/.agents/hooks/post-edit-legal-check.js" "${STAGED_FILES[@]}"
  if [ -f "$FRAMEWORK_ROOT/.agents/hooks/pre-commit-style-guard.js" ]; then
    echo "[STYLE GUARD]: Checking staged UI/style files..."
    node "$FRAMEWORK_ROOT/.agents/hooks/pre-commit-style-guard.js" "${STAGED_FILES[@]}"
  fi
  for f in "${STAGED_FILES[@]}"; do
    case "$f" in
      */.agents/skills/*)
        echo "[SKILL SCANNER]: Auditing staged skills..."
        node "$FRAMEWORK_ROOT/.agents/hooks/skill-security-scanner.js" "$FRAMEWORK_ROOT/.agents/skills"
        break
        ;;
    esac
  done
else
  echo "[POLICY CHECK]: Running post-edit policy check self-test..."
  node "$FRAMEWORK_ROOT/.agents/hooks/post-edit-policy-check.js" --test
  echo "[LEGAL COMPLIANCE]: Running legal compliance hook self-test..."
  node "$FRAMEWORK_ROOT/.agents/hooks/post-edit-legal-check.js" --test
  if [ -f "$FRAMEWORK_ROOT/.agents/hooks/pre-commit-style-guard.js" ]; then
    echo "[STYLE GUARD]: Running pre-commit style guard self-test..."
    node "$FRAMEWORK_ROOT/.agents/hooks/pre-commit-style-guard.js" --test
  fi
fi

echo "[NODE CVE CHECK]: Verifying Node.js host runtime baseline..."
node "$FRAMEWORK_ROOT/scripts/node-runtime-cve-check.js" --test

if command -v semgrep >/dev/null 2>&1 && [ -f "$FRAMEWORK_ROOT/.semgrep.yml" ]; then
  echo "[SAST]: Running Semgrep AST code scan..."
  semgrep scan --config "$FRAMEWORK_ROOT/.semgrep.yml" --error --disable-version-check --metrics=off "$FRAMEWORK_ROOT"
fi

echo "[AUDIT LOG]: Verifying audit log writer..."
node "$FRAMEWORK_ROOT/.agents/hooks/audit-log-writer.js" --test >/dev/null

echo "[COMMIT GUARD]: Verifying Conventional Commits guard..."
node "$FRAMEWORK_ROOT/.agents/hooks/git-commit-guard.js" --test >/dev/null

echo "[AUTO-UPDATE]: Verifying session-auto-update hook..."
node "$FRAMEWORK_ROOT/.agents/hooks/session-auto-update.js" --test >/dev/null

if [ -f "$FRAMEWORK_ROOT/.agents/hooks/app-store-compliance-guard.js" ]; then
  echo "[APP-STORE GUARD]: Verifying App Store & Google Play guard..."
  node "$FRAMEWORK_ROOT/.agents/hooks/app-store-compliance-guard.js" --test >/dev/null
fi

if [ -x "$FRAMEWORK_ROOT/node_modules/.bin/tsc" ] && [ -f "$FRAMEWORK_ROOT/tsconfig.json" ]; then
  echo "[TYPECHECK]: Running TypeScript static check (tsc --noEmit)..."
  "$FRAMEWORK_ROOT/node_modules/.bin/tsc" --noEmit -p "$FRAMEWORK_ROOT/tsconfig.json"
fi

if [ -f "$FRAMEWORK_ROOT/scripts/self-audit.js" ]; then
  echo "[SELF-AUDIT]: Enforcing 0 warnings/errors across STNG runtime..."
  node "$FRAMEWORK_ROOT/scripts/self-audit.js"
fi

if [ -f "$FRAMEWORK_ROOT/scripts/verify-docs.js" ]; then
  echo "[DOCS VERIFY]: Verifying documentation, integrity manifest, CLI, and API parity..."
  node "$FRAMEWORK_ROOT/scripts/verify-docs.js"
fi

echo "[OK]: All pre-commit validation checks PASSED."
exit 0
