# Simulación Multi-Agente de Mercado, AppSec y Adopción — STNG-framework

> **Metodología:** Auditoría estática y ejecución verificada sobre [README.md](../../README.md) (`node --test`: 39/39 passed; `tsc --noEmit`: 0 errores) combinada con simulación poblacional *bottom-up* estilo MiroFish (8 perfiles del ecosistema DevTools/AppSec en 2 rondas con estado compartido para medir contagio social + 3 escenarios estratégicos "What-If" a 90–180 días). Ejecución 100% local sin modificación del código fuente.

---

## 1. Resumen Ejecutivo y KPIs de la Simulación

**STNG-framework v2.1.0** posee una base técnica poco común en el ecosistema de gobernanza para agentes IA: **0 dependencias externas en runtime**, arquitectura ESM pura compatible con Node.js 18–24, tipado estático estricto vía JSDoc (`checkJs: true`, `strict: true`, [types/index.d.ts](../../types/index.d.ts)) y **39/39 pruebas nativas (`node --test`, 18 suites en ~1,37 s)** aprobadas. Piezas como `edit-circuit-breaker.js`, `monorepo-cascade-scope.js` y la normalización anti-traversal de `pre-tool-shell-guard.js` demuestran disciplina de ingeniería real.

Sin embargo, el enjambre concluye por amplia mayoría que el proyecto sufre hoy una desconexión severa entre su calidad interna y su despliegue real en repositorios: **sus hooks propietarios en `.agents/hooks.json` no se ejecutan automáticamente en Claude Code, Cursor, Gemini CLI ni Copilot**, el guardarraíl de shell presenta evasiones triviales y conflictos destructivos con Husky/Tailwind, y la duplicación idéntica del runtime con **ISS-Enterprise** fragmenta la tracción y erosiona la confianza corporativa.

| Indicador del Enjambre (8 Actores) | Ronda 1 (Reacción Independiente) | Ronda 2 (Tras Contagio Social) | Variación / Veredicto |
| :--- | :---: | :---: | :---: |
| **Sentimiento Neto Promedio** (`-100` a `+100`) | **-30,2** | **-41,1** | **-10,9 pts** (contagio AppSec y DX) |
| **Probabilidad Promedio de Adopción Real** | **10,9%** | **6,1%** | **-4,8 pp** (-44,0% caída relativa) |
| **Cambios Explícitos de Postura (`true`)** | — | **4 / 8 perfiles** (4 endurecieron) | Veto de CISO, Fintech y Power Users IDE |
| **Techo Realista Escenario C (Día 180)** | — | **1.200–2.800 ★ GitHub** | 2.500–6.500 npm/sem · Retención 42%–58% |

> **Hallazgo Central del Contagio Social:** En Ronda 2, la especialista en AppSec y Red Team (`appsec_redteam`) actuó como el nodo detonante del colapso de adopción: al demostrar que incluso cableando los hooks a mano se evaden mediante `'Bash'` en mayúscula, `cat .env` / `~/.ssh/id_rsa`, `node -e`, `python3 -c` o un updater sobre `main` sin pinning SHA, redujo a la mitad la intención de uso entre `power_user_ide` (12% → 7%), `oss_maintainer` (15% → 8%), `ai_team_lead` (12% → 5%) y `devrel_growth` (15% → 8%).

---

## 2. Auditoría Factual Verificada en Código y Documentación

### 2.1 Activos Reales Verificados en el Repositorio

- **Runtime Zero-Dependency & Tipado Estático (`tsc --noEmit` en verde):** Cero paquetes en `dependencies`; verificación estricta de tipos por JSDoc y `39/39` pruebas aprobadas ([test/hooks.test.js](../../test/hooks.test.js)).
- **Controles con valor genuino probado:** [edit-circuit-breaker.js](../../.agents/hooks/edit-circuit-breaker.js) corta bucles >5 ediciones/10 min; [post-edit-policy-check.js](../../.agents/hooks/post-edit-policy-check.js) limpia literales/comentarios antes de escanear polling `setInterval` y heurísticas KISS; [node-runtime-cve-check.js](../../scripts/node-runtime-cve-check.js) valida offline Node 24 LTS y EOL v18; [theme-loader.js](../../.agents/hooks/theme-loader.js) desacopla temas (`standard`, `naval`, `local`).

### 2.2 Brechas Críticas de Integración, Seguridad, DX y Ecosistema

| Categoría | Evidencia Exacta en el Repositorio | Impacto Real en Mercado / Seguridad |
| :--- | :--- | :--- |
| **1. "Hooks Fantasma" en harnesses reales (`NO_NATIVE_HARNESS_CONFIGS_FOUND`)** | [.agents/hooks.json](../../.agents/hooks.json) usa eventos propios (`preToolUse`, `postInvocation`), sin generar `.claude/settings.json` (`PreToolUse`/`PostToolUse`), `.gemini/settings.json` ni `.cursor/hooks.json`. [pre-tool-shell-guard.js](../../.agents/hooks/pre-tool-shell-guard.js#L55-L118) lee `payload.tool`/`args` y `SHELL_TOOLS` en minúscula (`bash`), ignorando `{ tool_name: "Bash"\|"Write"\|"Edit", tool_input }` de Claude Code. [bin/stng.js](../../bin/stng.js#L201) e [install.sh](../../install.sh#L114) copian `.copilot-instructions.md` en raíz en vez de `.github/copilot-instructions.md`. | En proyectos reales con Claude Code, Cursor, Gemini CLI o Copilot, los controles no disparan automáticamente. |
| **2. Evasiones triviales y contradicciones AppSec** | [pre-tool-shell-guard.js](../../.agents/hooks/pre-tool-shell-guard.js#L19-L44) solo valida `PROTECTED_PATHS` en `WRITE_TOOLS`: permite `cat ~/.ssh/id_rsa`, lectura de `.env`, redirecciones `>` e intérpretes (`python3 -c`, `node -e`, `bash -c`). [install.sh](../../install.sh#L6) recomienda `curl -fsSL ... \| bash` — bloqueado por el propio guard (L22). [framework-updater.js](../../scripts/framework-updater.js#L101-L122) clona `main` sin pinning SHA ni firma y hace fail-open si falta `semgrep`. [skill-security-scanner.js](../../.agents/hooks/skill-security-scanner.js#L23-L32) usa solo 8 regex en inglés. | Genera "teatro de seguridad" ante un Red Team o CISO; cadena de suministro expuesta. |
| **3. Instalación invasiva, CI y empaquetado npm** | [bin/stng.js](../../bin/stng.js#L238) e [install.sh](../../install.sh#L134) ejecutan `git config core.hooksPath .agents/git-hooks`, rompiendo **Husky/Lefthook**; `stng init` siembra 7+ artefactos en raíz; `post-edit-policy-check.js` (L34) prohíbe TailwindCSS por defecto (`ERROR`). [package.json](../../package.json#L43) carece de whitelist `"files"` y fija `pnpm@9.15.0` vs `pnpm@9.0.0` de `ISS-Enterprise`. [.github/workflows/ci.yml](../../.github/workflows/ci.yml#L18-L79) prueba Node `[18, 20, 22]` (sin Node 24) y usa `returntocorp/semgrep-action@v1`. | Desinstalación >90% en la primera semana en monorepos productivos Next.js/Tailwind. |
| **4. Duplicación 100% con `ISS-Enterprise` y brecha Enterprise** | `diff -rq STNG-framework/.agents/hooks ISS-Enterprise/.agents/hooks` da **0 diferencias**; ambos duplican `init`, `advise`, `update`, `theme` y `demo`. `audit_log.json` es JSON plano sin hash-chain, SARIF ni SIEM, y el nombre `STNG-framework` (Star Trek) choca en Compras/Seguridad. | Dilución de comunidad y rechazo en auditorías corporativas. |

---

## 3. Resultados del Enjambre (8 Personas × 2 Rondas)

### 3.1 Matriz Cuantitativa y Veredictos

| Perfil Simulado | Rol en el Ecosistema | Sent. R1 → R2 | Adop. R1 → R2 | Cambio R2 | Influencia Principal y Dealbreaker |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Ing. Santiago Morales** (`staff_engineer`) | Staff Platform Fintech | `-35 → -45` (-10) | `5% → 3%` | `false` | `appsec_redteam` + `ciso_enterprise` · Pisar `core.hooksPath` y updater sin SHA. |
| **Elena Vargas** (`appsec_redteam`) | AppSec Lead & Red Team IA | `-40 → -45` (-5) | `8% → 5%` | `false` | `ciso_enterprise` + `staff_engineer` · Bypass `Bash`/`node -e` y ledger editable. |
| **Tomás Aguirre** (`power_user_ide`) | Senior Full-Stack IDE | `-35 → -45` (-10) | `12% → 7%` | **`true`** | `appsec_redteam` · Copilot/Claude/Cursor rotos + bypasses + Tailwind ERROR. |
| **Lucía Castellanos** (`oss_maintainer`) | Mantenedora OSS npm | `-15 → -32` (-17) | `15% → 8%` | **`true`** | `appsec_redteam` + `staff_engineer` · Sin `"files"`, `curl \| bash`, Husky roto. |
| **Dr. Roberto Benítez** (`ciso_enterprise`) | CISO Corporativo (150 devs) | `-55 → -62` (-7) | `5% → 3%` | `false` | `appsec_redteam` + `oss_maintainer` · Sin SARIF, hash-chain, SIEM ni naming neutro. |
| **Camila Rossi** (`ai_team_lead`) | Tech Lead Monorepo 12 devs | `-12 → -30` (-18) | `12% → 5%` | **`true`** | `appsec_redteam` + `staff_engineer` · Confusión `stng`/`iss` + falsa seguridad. |
| **Matías Herrera** (`devrel_growth`) | Estratega DevRel OSS | `-25 → -38` (-13) | `15% → 8%` | **`true`** | `appsec_redteam` · Riesgo reputacional por "teatro de seguridad" y doble repo. |
| **Federico Luna** (`indie_dev`) | Indie Builder Ollama/Qwen | `-25 → -32` (-7) | `15% → 10%` | `false` | `power_user_ide` + `appsec_redteam` · Hooks no disparan + ceremonia excesiva. |

### 3.2 Grafo de Contagio Social en Ronda 2

```mermaid
flowchart LR
    SEC["Elena Vargas<br/>(appsec_redteam)<br/>-40 -> -45 | 5%"]
    STA["Ing. Santiago Morales<br/>(staff_engineer)<br/>-35 -> -45 | 3%"]
    CISO["Dr. Roberto Benítez<br/>(ciso_enterprise)<br/>-55 -> -62 | 3%"]

    IDE["Tomás Aguirre<br/>(power_user_ide)<br/>12% -> 7%"]
    OSS["Lucía Castellanos<br/>(oss_maintainer)<br/>15% -> 8%"]
    TL["Camila Rossi<br/>(ai_team_lead)<br/>12% -> 5%"]
    DR["Matías Herrera<br/>(devrel_growth)<br/>15% -> 8%"]
    IN["Federico Luna<br/>(indie_dev)<br/>15% -> 10%"]

    SEC -->|"Bypass Bash, node -e,<br/>cat .env/SSH, updater sin SHA"| IDE
    SEC -->|"Teoría rota + curl\|bash"| OSS
    SEC -->|"Falsa seguridad en equipo"| TL
    SEC -->|"Riesgo reputacional DevRel"| DR
    SEC -->|"Sin enforcement ni hash-chain"| CISO
    STA -->|"core.hooksPath rompe Husky"| TL
    STA -->|"Desalineación pnpm / PRs"| OSS
    CISO -->|"Ledger JSON sin firma"| SEC
    IDE -->|"Rompe Next+Tailwind min 1"| IN
```

### 3.3 Voces Verificadas del Debate

- **Elena Vargas (`appsec_redteam`):** *"Hoy no pasa una auditoría mínima: `stng init` instala hooks fantasma que Claude Code y Cursor ni disparan, y si los cableas manualmente basta con `Bash` en mayúscula, `python3 -c`, una redirección `>` o `cat ~/.ssh/id_rsa` para saltarse `pre-tool-shell-guard.js`."*
- **Ing. Santiago Morales (`staff_engineer`):** *"Se valora ver un runtime ESM zero-dependency con `tsc` estricto y `node --test` al 100%, pero hoy `stng init` pisa `git config core.hooksPath` rompiendo Husky/lint-staged y llena la raíz de archivos."*
- **Dr. Roberto Benítez (`ciso_enterprise`):** *"El updater clona `main` sin firma ni pinning, el ledger es un JSON plano editable sin hash-chain, SARIF ni salida a SIEM, y el branding de Star Trek frente a Compras más la duplicación con `ISS-Enterprise` lo descartan para 150 ingenieros."*
- **Lucía Castellanos (`oss_maintainer`):** *"Falta `\"files\"` en `package.json`, CI sigue con Node 18 EOL y `semgrep-action@v1`, y mantener el mismo código duplicado en `ISS-Enterprise` con desajuste `pnpm@9.15.0` vs `9.0.0` pide a gritos consolidar un solo paquete."*

---

## 4. Simulación "What-If": Comparativa de 3 Escenarios a 90–180 Días

| Dimensión Estratégica | Escenario A: Status Quo | Escenario B: Adaptadores Nativos + Hardening AppSec + npm Limpio | Escenario C (Recomendado): SDK `@stng/core` en ISS + SARIF & Benchmark OWASP Agentic |
| :--- | :--- | :--- | :--- |
| **Adopción GitHub / npm (90–180 días)** | 90d: 15–45 ★ / 5–25 npm/sem. 180d: **25–75 ★**, **10–40 npm/sem**, 1–3 forks rescatando scripts sueltos. | 90d: 180–450 ★ / 400–1.200 npm/sem. 180d: **450–1.100 ★**, **1.200–3.500 npm/sem**, 45–110 repos activos. | 90d: 350–750 ★ / 600–1.500 npm/sem. 180d: **1.200–2.800 ★**, **2.500–6.500 npm/sem**, **180–450 repos/pipelines CI**. |
| **Retención y Abandono (Día 180)** | Retención **<2%–5%** tras `stng init`. Reversión **~90%–95%** en semana 1 por Husky/Tailwind/hooks inactivos. | Retención **28%–42%** en equipos 5–25 devs (<10%–15% en Enterprise); abandono 18%–28% por sprawl y duplicación CLI. | Retención **42%–58%** (especialmente en CI/PR Guardrails + circuit breaker); desinstalación cae a 18%–28%. |
| **Riesgo de Seguridad y Evasión** | **Alto:** hooks fantasma, bypass `Bash`/lecturas/`.env`/`python3 -c`, updater fail-open sin SHA y `curl \| bash`. | **Medio:** adapta `.claude/settings.json`/`Bash`/`Write`/`Edit`, cierra bypass básicos y pinning SHA; resta ofuscación shell y ledger editable. | **Medio:** añade **hash-chain criptográfico + SARIF/SIEM**, explicita rol como defensa en profundidad (complementaria a sandbox de SO). |
| **Riesgo Ecosistema y Branding** | **Alto:** 100% duplicación con `ISS-Enterprise`, desajuste `pnpm` y nombre STNG rechazado en Compras. | **Alto:** persiste competencia interna y duplicación de CLI contra `ISS-Enterprise`. | **Medio:** separa **SDK técnico (`@stng/core`)** consumido por **CLI unificada en ISS**, aunque exige mantener esquemas cambiantes de 4 IDEs. |

---

## 5. Hoja de Ruta Accionable para el Equipo de `STNG-framework`

### P0 — Bloqueantes de Ejecución Real, AppSec y DX (Semanas 1–3)
1. **Conectar Harnesses Reales y Adaptar Esquemas (`bin/stng.js` + `pre-tool-shell-guard.js`):**
   - Generar `.claude/settings.json` (`PreToolUse`/`PostToolUse`), `.gemini/settings.json` y `.cursor/hooks.json` / `.cursor/rules/*.mdc` y mover `.copilot-instructions.md` a **`.github/copilot-instructions.md`**.
   - Soportar ambos formatos de entrada en [pre-tool-shell-guard.js](../../.agents/hooks/pre-tool-shell-guard.js): `{ tool_name, tool_input }` y `{ tool, args }`, normalizando tool names sin distinguir mayúsculas (`Bash`, `Write`, `Edit`, `bash`, `run_command`).
2. **Cerrar Evasiones de Shell, Secretos y Supply Chain:**
   - Aplicar `PROTECTED_PATHS` (incluyendo `.env*`, `~/.ssh/`, `~/.aws/`, credenciales) también ante **comandos de lectura, redirecciones `>` y ejecución inline** (`python3 -c`, `node -e`, `bash -c`).
   - Retirar `curl | bash` de [install.sh](../../install.sh#L6) (priorizar `npx` / checksum verificado); exigir pinning por tag/SHA, verificación de integridad y opción fail-closed en [framework-updater.js](../../scripts/framework-updater.js); ampliar [skill-security-scanner.js](../../.agents/hooks/skill-security-scanner.js) más allá de 8 regex en inglés.
3. **Instalación Respetuosa del Repositorio y Empaquetado npm:**
   - **No sobrescribir `git config core.hooksPath`** automáticamente si ya existe Husky/Lefthook (encadenar `.husky/pre-commit` u ofrecer opt-in `--install-git-hooks`).
   - Cambiar el bloqueo de TailwindCSS en [post-edit-policy-check.js](../../.agents/hooks/post-edit-policy-check.js#L34) a **auto-detección de `package.json`** / warning configurable.
   - Añadir whitelist `"files"` en [package.json](../../package.json), alinear versión `pnpm` con `ISS-Enterprise` y actualizar [ci.yml](../../.github/workflows/ci.yml) a Node `[20, 22, 24]` más `semgrep ci` actual.

### P1 — Consolidación Arquitectónica con `ISS-Enterprise` y Trazabilidad (Semanas 4–8 · Escenario B → C)
4. **Convertir `STNG-framework` en el SDK Motor `@stng/core` (0-Duplicación):** publicar los hooks, guardrails y validadores como paquete npm versionado consumido directamente por `ISS-Enterprise`, eliminando los comandos solapados (`init`/`advise`) y la copia manual de `.agents/hooks/`.
5. **Trazabilidad Audit-Grade (SARIF + Hash-Chain + JSONL/SIEM):** agregar encadenado SHA-256 por entrada en [audit-log-writer.js](../../.agents/hooks/audit-log-writer.js) y exportador **SARIF 2.1.0** para GitHub Code Scanning y plataformas SIEM/OTel.

### P2 — Tracción Orgánica AppSec y Posicionamiento Enterprise (Días 60–180 · Escenario C)
6. **Publicar Suite & Benchmark Abierto OWASP Agentic:** suite reproducible de pruebas de evasión y detección (prompt injection en skills, fuga de `.env`/SSH, loops infinitos de edición) junto a una **GitHub Action de PR Guardrails** para generar tráfico técnico y adopción corporativa con nombre neutral (`@agent-guard/core` / preset `--theme=naval` opcional).

---

## 6. Apéndice Metodológico

- **Verificación empírica previa:** Resultados ejecutados directamente en el workspace (`39/39 passed` en `node --test`, `STNG_TSC_OK` en `tsc --noEmit`, `0` diferencias en `diff -rq` de hooks frente a `ISS-Enterprise` y `NO_NATIVE_HARNESS_CONFIGS_FOUND`).
- **Trazabilidad:** Simulación multi-agente stateful ejecutada en local sobre 8 perfiles del ecosistema en 2 rondas + 3 escenarios What-If.
