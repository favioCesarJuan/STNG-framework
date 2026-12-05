# Threat Model & Security Boundaries — STNG-Framework

> **Classification**: Deterministic **Policy Enforcement Layer** (Layer 1) + **Static Heuristics/SAST** (Layer 2).  
> STNG is **not** an OS kernel sandbox or container runtime.

---

## 1. Three-Layer Security Architecture

| Layer | Responsibility | Examples | Owned by STNG? |
| :--- | :--- | :--- | :--- |
| **Layer 0: OS / Kernel Isolation** | Process namespaces, seccomp, Landlock, Seatbelt, network egress firewall, filesystem mounts | Docker/Podman, Firecracker, macOS Seatbelt, bubblewrap | **No** (Host / Runtime responsibility) |
| **Layer 1: Deterministic Policy Enforcement** | Pre-execution interception of tool payloads, shell lexer normalization, symlink/realpath resolution, workspace boundary, anti-tampering, circuit breaker, commit & submit guards | `pre-tool-shell-guard.js`, `edit-circuit-breaker.js`, `git-commit-guard.js`, `app-store-compliance-guard.js`, `runtime/dispatcher.js` | **Yes** |
| **Layer 2: Static Heuristics & SAST** | Post-edit code policy checks, KISS complexity, legal/GDPR checks, Anti-AI-Slop style checks, skill prompt-injection scanning, Semgrep AST rules, Node.js CVE baseline | `post-edit-policy-check.js`, `post-edit-legal-check.js`, `pre-commit-style-guard.js`, `skill-security-scanner.js`, `.semgrep.yml`, `node-cve-baseline.js` | **Yes** |

---

## 2. What STNG Prevents (In Scope)
- **Destructive & Obfuscated Shell Commands**: Detects `rm -rf /`, separated flags (`rm -v -r -f`), backslash/quote escapes (`r\m`), transparent wrappers (`sudo`, `env`, `/bin/rm`), subshells (`bash -c "..."`, `$(...)`), process substitution (`bash <(curl ...)`), remote pipe execution (`curl | zsh`, `base64 -d | sh`), `chmod 0777`, fork bombs, and shell redirections (`> /etc/passwd`, `tee ~/.ssh/authorized_keys`).
- **Path Traversal & Symlink Escapes**: Resolves deepest existing ancestors via `fs.realpathSync` and inspects `fs.lstatSync`/`fs.readlinkSync` (catching dangling symlinks to `/etc/shadow`).
- **Workspace Boundary & Anti-Tampering**: Warns (`standard`) or blocks (`strict` / `workspaceBoundary: "block"`) writes outside the repository root, and protects `.agents/hooks/**` and `.agents/policy.json` from unauthorized agent modification in target projects.
- **Runaway Agent Edit Loops**: Trips `edit-circuit-breaker.js` when a file is edited beyond threshold within the sliding window.
- **Supply-Chain & Skill Injection**: Scans `SKILL.md` and skill folders for prompt-injection overrides, credential harvesting, and C2 exfiltration before `preSkillInvocation` or `session-auto-update`.
- **Fail-Closed Hook Parsing**: Malformed JSON on `preToolUse` and `preSkillInvocation` exits non-zero and denies execution.

---

## 3. Explicit Limitations (Out of Scope for Layer 1/2)
- **Indirect Execution Inside Compiled Binaries or Scripts**: If an agent is permitted to run `node build.js` or `python3 script.py`, STNG cannot inspect arbitrary runtime syscalls made inside that process. Run untrusted agents inside a Layer 0 OS sandbox (container / VM / restricted user).
- **Kernel-Level TOCTOU Races**: A race condition between `preToolUse` validation and OS filesystem write syscall can only be closed by OS-level mandatory access control (Layer 0).
- **Dynamic Runtime Variable Expansion**: Shell variables populated from external files or network responses before execution cannot be statically resolved with 100% certainty without a sandboxed shell.
