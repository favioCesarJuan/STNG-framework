/**
 * ==============================================================================
 * STNG-FRAMEWORK: CORE GOVERNANCE RUNTIME API ENTRYPOINT
 * ==============================================================================
 * Exposes deterministic model hooks, security guards, policy checks, circuit
 * breakers, skill scanners, and monorepo cascade scoping.
 * ==============================================================================
 */

export { evaluateSecurity } from './.agents/hooks/pre-tool-shell-guard.js';
export {
  checkFilePolicy,
  POLICY_RULES,
  diagnoseFileContent,
  HEALTH_RULES,
  KISS_DEFAULTS,
  KISS_RULES,
  evaluateKissHeuristics
} from './.agents/hooks/post-edit-policy-check.js';
export {
  checkFileLegalCompliance,
  auditProjectLegalCompliance,
  LEGAL_RULES
} from './.agents/hooks/post-edit-legal-check.js';
export {
  APP_STORE_RULES,
  detectMobileAppTargets,
  hasMobileAppSurface,
  auditAppStoreCompliance,
  evaluateAppStoreSubmitCommand,
  resolveUpstreamPlaybook,
  initReadinessTemplate
} from './.agents/hooks/app-store-compliance-guard.js';
export {
  appendAuditLog,
  formatAuditTimestamp,
  appendLogEntry,
  formatMissionClock,
  computeMissionDateCode,
  SPEC_AUDIT_EVENTS
} from './.agents/hooks/audit-log-writer.js';
export {
  resolveThemeMode,
  loadThemeConfig,
  getHookLabel,
  getZoneName,
  getRoleAlias,
  ROLES_CATALOG
} from './.agents/hooks/theme-loader.js';
export {
  scanSkillSecurity,
  verifySkillIntegrity,
  auditSkillPath,
  auditWithSkillSpector,
  SUSPICIOUS_PATTERNS
} from './.agents/hooks/skill-security-scanner.js';
export {
  calculateAffectedNodes,
  discoverWorkspaceTopology,
  TOPOLOGY_RULES
} from './.agents/hooks/monorepo-cascade-scope.js';
export {
  evaluateCircuit,
  resetCircuit
} from './.agents/hooks/edit-circuit-breaker.js';
export {
  CONVENTIONAL_TYPES,
  VAGUE_DESCRIPTIONS,
  validateCommitMessage,
  evaluateCommitShellCommand,
  recordDailyCommitLog
} from './.agents/hooks/git-commit-guard.js';
export { auditNodeRuntime, SECURE_BASELINE } from './scripts/node-runtime-cve-check.js';
export { runFrameworkUpdate, getInstalledVersion } from './scripts/framework-updater.js';
export {
  checkAndAutoUpdate,
  compareSemver,
  mergeHooksJson,
  resolveUpdateSource,
  DEFAULT_COOLDOWN_MS
} from './.agents/hooks/session-auto-update.js';
export { runLifecycleAdvisor, detectProjectLifecycle, PROJECT_LIFECYCLE } from './scripts/interactive-advisor.js';
export { displayLogStats, runInit, printCrewThemeNotice, printThemeNotice } from './bin/stng.js';
