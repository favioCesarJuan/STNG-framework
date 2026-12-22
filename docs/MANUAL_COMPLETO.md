# Manual Completo de STNG-Framework (`v2.6.0`)
## *Structured Tactical Node Governance — Agent Governance Runtime*

> **Versión del documento:** `2.6.0` | **Fecha:** 2026-12-05  
> **Runtime:** Node.js `>= 18.0.0` (0 dependencias externas de producción, ESM nativo + verificación estática TypeScript `checkJs`).  
> **Propósito:** Capa determinista de gobernanza, *policy enforcement*, observabilidad y verificación agnóstica del proveedor para agentes de desarrollo autónomos.

---

## Tabla de Contenidos
1. [Visión, Filosofía y Alcance](#1-visión-filosofía-y-alcance)
2. [Arquitectura General del Runtime](#2-arquitectura-general-del-runtime)
3. [Instalación e Inicialización (`stng init` y `install.sh`)](#3-instalación-e-inicialización)
4. [Runtime Unificado y Adaptadores Multi-Proveedor](#4-runtime-unificado-y-adaptadores-multi-proveedor)
5. [Seguridad Determinista y Modelo de Amenazas](#5-seguridad-determinista-y-modelo-de-amenazas)
6. [Motor de Políticas Adaptativas y Perfiles (`.agents/policy.json`)](#6-motor-de-políticas-adaptativas-y-perfiles)
7. [Catálogo Detallado de Hooks Deterministas](#7-catálogo-detallado-de-hooks-deterministas)
8. [Monorepo Cascade Impact Scoper v2](#8-monorepo-cascade-impact-scoper-v2)
9. [Política Adaptativa de Node.js (CVE + Existentes + Greenfield)](#9-política-adaptativa-de-nodejs)
10. [Observabilidad y Telemetría (`audit_log.jsonl` y `audit-stats`)](#10-observabilidad-y-telemetría)
11. [Gobernanza Multi-Agente: Bridge, Lower Deck y Cold Review](#11-gobernanza-multi-agente-bridge-lower-deck-y-cold-review)
12. [Temas de Gobernanza (`standard`, `naval`, `local`)](#12-temas-de-gobernanza)
13. [Referencia Completa de CLI (`bin/stng.js`)](#13-referencia-completa-de-cli)
14. [Referencia de API Programática (`index.js`)](#14-referencia-de-api-programática)
15. [Consejos Prácticos, Flujos Recomendados y Antipatrones](#15-consejos-prácticos-y-flujos-recomendados)

---

## 1. Visión, Filosofía y Alcance

A medida que los modelos de IA adquieren mayor autonomía para ejecutar comandos de shell, editar archivos y crear commits, confiar únicamente en instrucciones dentro de prompts (`CLAUDE.md`, `.cursorrules`, `Agents.md`) resulta insuficiente: un prompt puede ser ignorado, malinterpretado o desplazado por el contexto largo.

**STNG-Framework** resuelve este problema implementando un **Agent Governance Runtime** fuera del prompt: un conjunto de mecanismos ejecutables, deterministas y auditables que controlan **qué puede hacer el agente, qué archivos puede tocar, qué políticas debe cumplir y cómo se verifica y registra cada decisión**, independientemente del modelo o IDE utilizado.

### Frontera con ISS-Enterprise
- **STNG-Framework**: Posee el núcleo determinista de runtime (`.agents/hooks/`, `.agents/hooks/runtime/`, `.agents/rules/`, `.agents/skills/`, `.semgrep.yml`, `scripts/node-runtime-cve-check.js`, CLI `stng` y API ESM `index.js`).
- **ISS-Enterprise**: CLI compañero encargado de descubrimiento interactivo, scaffolding multi-stack, asignación de flotas heterogéneas y auditoría de deriva (`iss doctor`).

### Qué SÍ hace y qué NO hace STNG (Alcance Real)
- **Sí hace (Capa 1 — Policy Enforcement)**: Intercepta llamadas de herramientas antes de ejecutarse (`preToolUse`), analiza comandos shell con un lexer POSIX, resuelve rutas reales y symlinks, impone límites de workspace y anti-tampering, detiene bucles infinitos de edición (`edit-circuit-breaker`), valida commits y envíos a tiendas móviles.
- **Sí hace (Capa 2 — Heurísticas Estáticas y SAST)**: Inspecciona archivos modificados (`postToolUse`), aplica reglas de salud/KISS, cumplimiento legal (GDPR/COPPA/CAN-SPAM/DMCA/PII), estilos Anti-AI-Slop, escaneo de prompt injection en skills y reglas Semgrep.
- **No hace (Capa 0 — Aislamiento OS/Kernel)**: STNG **no es un sandbox de sistema operativo** (como Docker, Firecracker, Landlock o macOS Seatbelt). Si un agente tiene permiso para ejecutar un binario compilado o script arbitrario, STNG no intercepta las llamadas al sistema (*syscalls*) internas de ese proceso. En entornos de alto riesgo, STNG debe combinarse con aislamiento de contenedor/VM.

---

## 2. Arquitectura General del Runtime

```text
  [Claude Code]    [Gemini CLI]    [Cursor IDE]    [Antigravity]    [Git Hooks / CI]
        │                │               │               │                 │
        └────────────────┴───────────────┴───────────────┴─────────────────┘
                                         │ stdin JSON
                                         ▼
                     ┌────────────────────────────────────────┐
                     │  .agents/hooks/runtime/adapters.js     │
                     │  Normaliza a GovernanceEvent canónico  │
                     └───────────────────┬────────────────────┘
                                         ▼
                     ┌────────────────────────────────────────┐
                     │  .agents/hooks/runtime/dispatcher.js   │
                     │  Carga .agents/policy.json + perfiles  │
                     └───────────────────┬────────────────────┘
          ┌──────────────────────────────┼──────────────────────────────┐
          ▼                              ▼                              ▼
   [sessionStart]                  [preToolUse]                   [postToolUse]
 • session-auto-update       • pre-tool-shell-guard          • post-edit-policy-check
                             • edit-circuit-breaker          • post-edit-legal-check
                             • git-commit-guard              • audit-log-writer (JSONL)
                             • app-store-compliance-guard
                             • pre-commit-style-guard
```

### Decisiones de Ingeniería
- **Zero-Build ESM**: Todo el runtime corre directamente sobre Node.js `>= 18.0.0` sin paso de compilación ni `node_modules` en producción (`dependencies: {}`).
- **Portabilidad de `.agents/hooks/**`**: Los hooks y su carpeta `runtime/` son 100% autocontenidos (sin imports hacia `types/` ni `scripts/`), por lo que funcionan intactos al copiarse dentro de repositorios Python, Go, Rust o PHP.
- **Tipado Estático Estricto**: `tsconfig.json` (`strict: true`, `allowJs: true`, `checkJs: true`, `noEmit: true`) valida el código fuente junto con `types/index.d.ts`.

---

## 3. Instalación e Inicialización

### Opción A — CLI Oficial (`stng init`)
```bash
npx stng-framework init --adapters=all --theme=standard
# O con perfil explícito y permisos de Tailwind:
npx stng-framework init --profile=web-tailwind --adapters=claude,gemini
```

**Qué despliega `stng init`**:
1. `.agents/hooks/`, `.agents/hooks/runtime/`, `.agents/rules/`, `.agents/roles/`, `.agents/skills/`, `.agents/git-hooks/`.
2. Filtra automáticamente hooks condicionales: si el proyecto no es móvil, omite `app-store-compliance-guard.js`; si no tiene superficie UI, omite `pre-commit-style-guard.js`.
3. Genera `.agents/policy.json` auto-detectando el perfil adecuado (`mobile-expo`, `web-tailwind`, `web-css-modules`, `node-backend` o `polyglot`).
4. Genera `.agents/.env`, `.agents/framework-lock.json`, `config/models.config.json`, `config/providers.json` y `.mcp/mcp-servers.config.json`.
5. Despliega puentes de instrucciones (`MANUAL.md`, `Agents.md`, `CLAUDE.md`, `.cursorrules`, `.windsurfrules`, `.copilot-instructions.md`, `rules.md`).
6. Configura `git config core.hooksPath .agents/git-hooks` (preservando `.husky` si ya existe).
7. Cablea los adaptadores nativos solicitados (`--adapters=auto|claude|gemini|cursor|all`).

### Opción B — Instalador Rápido (`install.sh`)
```bash
curl -fsSL https://raw.githubusercontent.com/favioCesarJuan/STNG-framework/main/install.sh | bash
```

---

## 4. Runtime Unificado y Adaptadores Multi-Proveedor

STNG unifica las diferencias entre entornos mediante `event-schema.js`, `adapters.js` y `dispatcher.js`.

| Proveedor | Archivo de Binding | Eventos Mapeados | Código de Bloqueo | Salida Nativa |
| :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | `.claude/settings.json` | `SessionStart`, `PreToolUse`, `PostToolUse` | Exit `0` | `PreToolUse`: `{ hookSpecificOutput: { permissionDecision: "deny" } }` / `PostToolUse`: `{ decision: "block" }` |
| **Gemini CLI** | `.gemini/settings.json` | `SessionStart` (`matcher: "startup"`), `BeforeTool`, `AfterTool` | Exit `0` (JSON puro) | `{ decision: "deny", reason, systemMessage }` |
| **Cursor IDE** | `.cursor/hooks.json` | `beforeShellExecution` (`failClosed: true`), `afterFileEdit` | Exit `2` (solo pre-shell) | `{ permission: "deny", user_message, agent_message }` (`afterFileEdit`: `{}` + exit `0`) |
| **Antigravity** | `.agents/hooks.json` | `sessionStart`, `preToolUse`, `postInvocation`, `preSkillInvocation` | Exit `1` | `{ continue: false, reason }` / `{ injectSteps: [...] }` |
| **Generic / CI** | Invocación CLI directa | Cualquier evento | Exit `1` | `{ allowed: false, decision, hookName, ruleId, reason }` |

### Comandos de Gestión de Adaptadores
```bash
# Ver estado de los adaptadores en el repo actual
node ./bin/stng.js adapters status

# Instalar o actualizar bindings de Claude, Gemini y Cursor sin pisar hooks propios
node ./bin/stng.js adapters install --target=all
```

---

## 5. Seguridad Determinista y Modelo de Amenazas

Documentado formalmente en `docs/THREAT_MODEL.md`. Los controles principales residen en `pre-tool-shell-guard.js` y `runtime/shell-analyzer.js`:

1. **Lexer POSIX (`shell-analyzer.js`)**:
   - Normaliza comillas simples/dobles y escapes (`r\m` → `rm`, `'r''m'` → `rm`).
   - Desenvuelve prefijos transparentes (`sudo`, `env VAR=1`, `command`, `nohup`, `nice`, `time`, rutas como `/bin/rm`).
   - Inspecciona subshells (`bash -c "..."`, `sh -c "..."`, `eval`), sustituciones (`$(...)`, `` `...` ``) y *process substitutions* (`bash <(curl ...)`).
   - Extrae destinos de redirección (`>`, `>>`, `tee`) y los cruza contra rutas protegidas.
2. **Patrones Bloqueados**:
   - Borrado destructivo (`rm -rf /`, `rm -v -r -f /etc`, `rm -rf ~`, `rm -rf $HOME`).
   - Ejecución remota (`curl|wget ... | sh|bash|zsh|python|node`, `base64 -d | sh`).
   - Escalada de permisos (`chmod 777`, `chmod 0777`, `chmod a+rwx`), *fork bombs*, `mkfs`, `dd of=/dev`, `DROP DATABASE`.
   - En modo `SHIELD_RIGIDITY=strict`: también bloquea `git push -f` / `--force` / `--force-with-lease`, `git reset --hard`, `git clean -fdx` y *one-liners* destructivos (`node -e "fs.rmSync('/')"`, `python -c "...rmtree('/'..."`).
3. **Resolución Real de Rutas y Symlinks (`resolveRealTargetPath`)**:
   - Sube por los directorios ancestros hasta el primer directorio existente y aplica `fs.realpathSync`.
   - Inspecciona `fs.lstatSync` y `fs.readlinkSync` para detectar **symlinks colgantes (*dangling symlinks*)** que apunten a rutas protegidas como `/etc/shadow`.
   - Protege `/etc`, `/boot`, `/usr`, `/root`, `/sys`, `/proc`, `/var/run`, `/System`, `/Library`, `.ssh/`, `.gnupg/`, `.aws/`, `.npmrc`, `.pypirc`, `.git/hooks/`, `.git/config` y `.env.production*`.
4. **Frontera de Workspace (`workspaceBoundary`)**:
   - `warn` en modo `standard`; `block` en modo `strict` o cuando `workspaceBoundary: "block"` en `.agents/policy.json`.
5. **Anti-Tampering**:
   - Impide que las herramientas del agente modifiquen `.agents/hooks/**`, `.agents/hooks.json`, `.agents/policy.json` o `.agents/git-hooks/**` en proyectos destino (desactivado en el repo propio `stng-framework` o mediante `STNG_ALLOW_SELF_MODIFY=1`).
6. **Fail-Closed Uniforme**:
   - Cualquier JSON malformado recibido por `stdin` en eventos `preToolUse` o `preSkillInvocation` aborta con código de salida distinto de cero y deniega la operación.

---

## 6. Motor de Políticas Adaptativas y Perfiles

El archivo `.agents/policy.json` permite calibrar el comportamiento de STNG sin tocar código ni desactivar la gobernanza:

```json
{
  "schemaVersion": 1,
  "profile": "web-tailwind",
  "packs": ["ui-style", "legal-advisory"],
  "rigidity": "standard",
  "workspaceBoundary": "warn",
  "strictStyleSlop": false,
  "ignorePaths": ["**/generated/**", "**/*.min.js"],
  "rules": {
    "NO_CONTINUOUS_POLLING": "error",
    "KISS_LONG_FUNCTION": "warn",
    "SLOP-02": "off"
  },
  "thresholds": {
    "maxFileLines": 400,
    "maxFunctionLines": 80,
    "maxParams": 5,
    "maxControlNesting": 4,
    "circuitMaxEdits": 5,
    "circuitWindowMs": 600000
  },
  "cascade": {
    "globalConfigPatterns": ["docker-compose*.yml"],
    "customEdges": [{ "from": "services/ml-py", "affects": ["apps/web"] }]
  },
  "audit": {
    "logAllowed": false,
    "jsonl": true,
    "legacyJson": true
  }
}
```

### Los 7 Perfiles Integrados (`BUILT_IN_PROFILES`)
| Perfil | Uso Recomendado | Comportamiento Clave |
| :--- | :--- | :--- |
| `minimal` | Prototipos o adopción gradual | Mantiene seguridad crítica; desactiva/suaviza KISS y reglas legales opcionales. |
| `node-backend` | APIs, CLIs y servicios Node/TS | Desactiva Tailwind; activa `NO_CONTINUOUS_POLLING` (`error`) y secretos cliente. |
| `web-css-modules` | Web apps con CSS Modules estrictos | Bloquea Tailwind (`error`), exige fuentes GDPR autoalojadas y activa guardias UI. |
| `web-tailwind` | Web apps con TailwindCSS / NativeWind | Permite Tailwind (`off`) manteniendo el resto de políticas web y legales. |
| `mobile-expo` | Apps Expo / React Native / Flutter | Activa `app-store-compliance-guard` y permite Tailwind/NativeWind. |
| `strict-enterprise` | Equipos y entornos regulados | Activa `rigidity: "strict"`, `workspaceBoundary: "block"`, `strictStyleSlop: true`, y eleva warnings a errores. |
| `polyglot` | Repositorios Python, Go, Rust, PHP | Desactiva reglas JS/CSS específicas y adapta heurísticas KISS (ej. omite conteo de llaves en `.py`). |

### Core Runtime vs. Opt-In Policy Packs (`packs`)
A partir de `v2.6.0`, STNG separa el **Core Runtime** (siempre activo: shell/path guard, circuit breaker, KISS/anti-polling, commit guard, skill scanner, cascade scope, audit log, `session-auto-update` en modo `notify`) de los **Opt-In Policy Packs** declarados en `.agents/policy.json#packs` o mediante `stng init --packs=...`:
- `ui-style`: habilita `pre-commit-style-guard` (Anti-AI-Slop y reglas de estilos UI).
- `legal-advisory`: habilita `post-edit-legal-check` (heurísticas estáticas orientativas; no constituye asesoramiento ni certificación legal).
- `mobile-store`: habilita `app-store-compliance-guard` (validación previa a App Store / Google Play).

> Por defecto, `minimal`, `node-backend` y `polyglot` arrancan con `"packs": []`.

### Supresiones Inline Auditadas
Para excepciones puntuales justificadas, usá directivas estándar que quedan registradas en auditoría (`suppressed[]`):
```js
// stng-disable-next-line NO_CONTINUOUS_POLLING -- heartbeat requerido por hardware kiosco
setInterval(() => fetch('/api/heartbeat'), 30000);
```

---

## 7. Catálogo Detallado de Hooks Deterministas

| Hook | Evento | Alcance y Reglas Clave |
| :--- | :--- | :--- |
| `session-auto-update.js` | `sessionStart` | Busca actualizaciones locales o remotas (modo por defecto `notify`, cooldown 6h). Solo aplica si `AUTO_UPDATE_MODE=auto` tras verificar checksums `SHA-256` (`.agents/integrity-manifest.json`), política estática, escaneo de skills y baseline CVE de Node, con backup y rollback atómico. |
| `pre-tool-shell-guard.js` | `preToolUse` | Guardia de shell (lexer POSIX) + rutas reales/symlinks + frontera de workspace + anti-tampering. |
| `edit-circuit-breaker.js` | `preToolUse` | Detiene bucles de edición si un archivo supera `circuitMaxEdits` (defecto: 5) dentro de `circuitWindowMs` (defecto: 10 min). |
| `git-commit-guard.js` | `preToolUse`, `commit-msg`, `post-commit` | Valida Conventional Commits (11 tipos Angular, `!` / `BREAKING CHANGE:`, bloquea mensajes vagos como `wip` o `cambios`) y registra `.agents/daily-log/YYYY-MM-DD.md`. |
| `app-store-compliance-guard.js` | `preToolUse` (`when: "mobile"`) | Intercepta `eas submit`, `fastlane`, `xcodebuild archive`, `gradlew bundleRelease`, `flutter build ipa/appbundle`; audita `PrivacyInfo.xcprivacy`, eliminación de cuenta `5.1.1(v)`, permisos iOS/Android, IAP vs pagos externos y `.app-review-readiness.json`. |
| `pre-commit-style-guard.js` | `preToolUse` (`when: "ui"`) | Audita archivos UI/CSS staged contra Tailwind no autorizado y las 20 señales Anti-AI-Slop (con comentarios limpios y severidad calibrada). |
| `post-edit-policy-check.js` | `postToolUse` | Detecta polling HTTP acotado dentro de `setInterval(...)`, imports Tailwind, secretos en `VITE_/NEXT_PUBLIC_/PUBLIC_`, `sourcemap: true` en bundlers, `console.log` fuera de CLIs, heurísticas KISS (`>400` líneas, `>80` líneas/fn, `>5` params reales, nesting `>4`, `catch {}` vacío), tildes en Markdown español, smart quotes y `waitForTimeout` en E2E. |
| `post-edit-legal-check.js` | `postToolUse` | Detecta Google Fonts externos (GDPR), registros sin verificación de edad (COPPA), envíos de email sin `List-Unsubscribe` (CAN-SPAM), uploads sin canal DMCA y PII/datos de salud en `console.log`/`localStorage`. |
| `skill-security-scanner.js` | `preSkillInvocation` | Escanea `SKILL.md` contra prompt injection, robo de `.ssh/`, `eval(atob(...))` y canales C2 (`webhook.site`, `ngrok`), integrando NVIDIA `skillspector` si está instalado. |
| `audit-log-writer.js` | `postToolUse` / API | Escribe en `.agents/audit_log.jsonl` (O(1) atómico), `.agents/audit_log.json` y `.agents/audit_log.md`. |

---

## 8. Monorepo Cascade Impact Scoper v2

`monorepo-cascade-scope.js` calcula qué paquetes de un monorepo se ven afectados por un cambio:
1. **Descubrimiento automático**: Lee `pnpm-workspace.yaml` y `package.json#workspaces` (soportando globs recursivos `packages/**` y negaciones `!`), con fallback a `apps/`, `packages/`, `libs/`, `services/`, `modules/`.
2. **Grafo completo**: Combina `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`, referencias `tsconfig.json#references` y aristas políglotas `cascade.customEdges`.
3. **Workspaces anidados**: Usa *longest-prefix match* para distinguir correctamente `packages/core/types` de `packages/core`.
4. **Blast Radius Global**: Cambios en archivos raíz (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig*.json`, `eslint.config.*`, `biome.json`) marcan impacto global sobre todos los paquetes.
5. **Integración CLI y CI**:
   ```bash
   node ./bin/stng.js cascade --staged --json
   node ./bin/stng.js cascade --base=main --turbo-filters
   ```

---

## 9. Política Adaptativa de Node.js

Implementada en `runtime/node-cve-baseline.js` y expuesta en `scripts/node-runtime-cve-check.js`, `session-auto-update.js` e `interactive-advisor.js`:
- **Seguridad primero (Universal)**: Cualquier runtime por debajo del piso parcheado contra CVEs de su rama mayor (`v18 < 18.20.4`, `v20 < 20.15.1`, `v22 < 22.4.1`) o `< v18` falla siempre (`ok: false`).
- **Proyectos existentes (`construction` / `maintenance`)**: Detecta automáticamente la versión declarada en `.nvmrc`, `.node-version`, `.tool-versions`, `package.json#engines.node`, `volta.node` o `Dockerfile`. Si la versión está parcheada contra CVEs, **se permite trabajar sin fricción** (emitiendo solo una advertencia informativa si la rama alcanzó EOL, salvo en `SHIELD_RIGIDITY=strict`).
- **Proyectos nuevos (`greenfield`)**: Recomienda y valida el uso de la **última versión LTS estable** (`Node.js 24.x`) junto con las últimas versiones estables de dependencias y tooling.

---

## 10. Observabilidad y Telemetría

Cada bloqueo, advertencia, trip de circuit breaker, supresión inline o Cold Review se registra en `.agents/audit_log.jsonl`:
- **Ver métricas enriquecidas**:
  ```bash
  node ./bin/stng.js audit-stats --since=7d --by-rule --by-adapter
  node ./bin/stng.js audit-stats --json
  node ./bin/stng.js audit-stats --export=csv > telemetry.csv
  ```
- **Métricas disponibles**: `total`, `securityBlocks`, `policyWarnings`, `overrides`, `falsePositives`, `falsePositiveRate`, `ruleCounts` (top reglas disparadas), `adapterCounts`, `churnHotspots` (archivos con más trips de circuit breaker), `coldReviewPasses` / `coldReviewAborts` y latencia (`p50`, `p95`, `max` en ms).
- **Calibración de falsos positivos**:
  ```bash
  node ./bin/stng.js audit-fp log-1796438... --note "Falso positivo en fixture de test"
  ```

---

## 11. Gobernanza Multi-Agente: Bridge, Lower Deck y Cold Review

STNG separa estrictamente dos planos cognitivos:
- **Bridge (`BRIDGE`)**: Agentes con contexto persistente (`Product Owner`, `Lead AI Orchestrator`, `Systems & Logic Analyst`, `Architecture Lead`, `Security Guardrail`, `Quality & Health Auditor`, `Design System & UX Enforcer`).
- **Lower Deck (`LOWER_DECK`)**: Subagentes efímeros **sin historial previo**:
  - **Meta-Critic Evaluator (`meta-critic-evaluator`)**: Ejecuta el **Zero-Context Cold Review en 3 Compuertas** (`Paraphraser` → `Critic` → `Verifier`) sobre especificaciones `templates/spec.md` antes de escribir código de lógica crítica (*Vital Logic*).
  - **Test Automation Runner (`test-automation-runner`)**: Ejecuta pruebas unitarias y simulaciones en el **Simulation Sandbox (`Sim Deck`)** sin contaminar el contexto del Bridge.

---

## 12. Temas de Gobernanza

Controlados por `theme-loader.js` mediante `--theme=standard|naval|local`, `AGENT_THEME` o `.agents/.env`:
1. **`standard` (por defecto)**: Nomenclatura técnica corporativa (`[SECURITY GUARD]`, `Simulation Sandbox`, timestamps ISO-8601).
2. **`naval`**: Jerarquía marítima de dominio público (`Bridge`, `Lower Deck`, `Sim Deck`, `[SECURITY OFFICER]`, reloj `Mission YYYY.DDD`, `0` tokens extra).
3. **`local`**: Carga un JSON privado no trackeado fuera de Git (`AGENT_THEME_FILE`, `.agents/theme.local.json`, `.agent-theme.local.json` o `~/.config/agent-governance/theme.local.json`).

---

## 13. Referencia Completa de CLI

| Comando | Alias | Propósito |
| :--- | :--- | :--- |
| `stng init [opts]` | `setup` | Despliega STNG, `.agents/policy.json`, bridges, git hooks y adaptadores. |
| `stng hook --event=...` | — | Ejecuta el dispatcher unificado por `stdin` JSON. |
| `stng adapters [install\|status]` | — | Instala o audita bindings en `.claude/`, `.gemini/` y `.cursor/`. |
| `stng cascade [opts]` | — | Calcula impacto en monorepos (`--staged`, `--base=`, `--json`, `--turbo-filters`). |
| `stng guard` | `shield` | Self-test del guardia de shell y rutas. |
| `stng policy` | `health` | Self-test de políticas post-edit y heurísticas KISS. |
| `stng legal [args]` | `compliance` | Self-test o auditoría legal completa (`--audit .`). |
| `stng app-store [args]` | `appstore`, `store-check` | Auditoría App Store / Play Store (`--audit .`, `--init-readiness`, `--deep`). |
| `stng style [args]` | `style-check` | Auditoría de estilos y 20 señales Anti-AI-Slop (`--staged`, `--audit`). |
| `stng commit-check [args]` | `commit` | Self-test o validación de Conventional Commits (`--message "..."`). |
| `stng scan-skill <ruta>` | — | Audita una skill contra prompt injection y exfiltración. |
| `stng cve-check` | — | Verifica versión de Node.js (CVE baseline + proyecto + greenfield). |
| `stng circuit:reset` | — | Limpia contadores de `.agents/.circuit_state.json`. |
| `stng audit-stats [opts]` | `log`, `log --stats` | Telemetría del ledger (`--since`, `--json`, `--by-rule`, `--by-adapter`, `--export`). |
| `stng audit-fp <id> --note "..."` | — | Marca un evento como falso positivo. |
| `stng theme` | — | Muestra el tema activo, zonas y mapeo de roles. |
| `stng advise [--yes]` | — | Asesor táctico según etapa de ciclo de vida del repo. |
| `stng update [--check] [--yes]` | — | Actualizador con verificación de integridad SHA-256 (`.agents/integrity-manifest.json`). |
| `stng auto-update [--check]` | — | Auto-actualizador de inicio de sesión (`AUTO_UPDATE_MODE=notify` por defecto). |
| `stng demo` | — | Demo reproducible en `< 1s`. |
| `stng test` | — | Ejecuta la suite nativa `node --test`. |

---

## 14. Referencia de API Programática (`index.js`)

- **Runtime & Adapters**: `dispatchEvent`, `detectAdapter`, `parseProviderPayload`, `formatProviderResponse`, `installProviderAdapters`, `getAdapterStatus`.
- **Security & Circuit**: `evaluateSecurity`, `resolveRealTargetPath`, `analyzeShellCommand`, `evaluateCircuit`, `resetCircuit`.
- **Policy & Compliance**: `loadPolicyConfig`, `BUILT_IN_PROFILES`, `matchGlob`, `parseInlineSuppressions`, `checkFilePolicy`, `checkFilePolicyWithReport`, `evaluateKissHeuristics`, `checkFileLegalCompliance`, `auditProjectLegalCompliance`, `checkStyleFile`, `hasUiSurface`.
- **Mobile & Commits**: `auditAppStoreCompliance`, `evaluateAppStoreSubmitCommand`, `detectMobileAppTargets`, `hasMobileAppSurface`, `initReadinessTemplate`, `validateCommitMessage`, `evaluateCommitShellCommand`, `recordDailyCommitLog`.
- **Monorepo & Node**: `calculateAffectedNodes`, `calculateCascadeReport`, `discoverWorkspaceTopology`, `auditNodeRuntime`, `evaluateNodeRuntimePolicy`, `detectProjectNodeRequirement`, `LATEST_STABLE_LTS`.
- **Observability, Skills, Themes & CLI**: `appendAuditLog`, `readAuditEntries`, `markFalsePositive`, `displayLogStats`, `scanSkillSecurity`, `verifySkillIntegrity`, `resolveThemeMode`, `loadThemeConfig`, `runInit`, `runFrameworkUpdate`, `checkAndAutoUpdate`, `runLifecycleAdvisor`.

---

## 15. Consejos Prácticos y Flujos Recomendados

1. **Empieza en modo `standard` y calibra con datos reales**: Ejecutá `stng audit-stats --by-rule` tras una semana de uso. Si una regla heurística genera falsos positivos en tu stack, ajustala en `.agents/policy.json` o marcá eventos con `stng audit-fp` antes de desactivar el guardrail completo.
2. **No uses `fast-track` de forma permanente**: `SHIELD_RIGIDITY=fast-track` convierte bloqueos en advertencias; reservalo para emergencias puntuales. En repositorios críticos usá `profile: "strict-enterprise"`.
3. **Combina STNG con aislamiento OS en agentes autónomos**: Si ejecutás agentes sin supervisión humana en tareas largas, corre el agente dentro de un contenedor Docker o usuario restringido (Capa 0) y dejá que STNG gobierne las políticas de herramientas, código, commits y trazabilidad (Capas 1 y 2).
4. **Usa supresiones inline documentadas en lugar de apagar reglas globales**: Preferí `// stng-disable-next-line RULE_ID -- motivo` para que el ledger siga registrando cada excepción.
5. **Aprovecha `stng cascade --turbo-filters` en CI**: Ejecutá tests y builds únicamente en los paquetes afectados por el PR en lugar de reconstruir todo el monorepo.
6. **Mantén la documentación gobernada**: Agregá `node scripts/verify-docs.js` en tu CI para evitar que README, manuales, hooks y tipos TypeScript se desincronicen.
