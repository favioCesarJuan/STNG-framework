/**
 * Type declarations for STNG-Framework (Structured Tactical Node Governance).
 * Zero-build runtime: implementation lives in ES modules with strict JSDoc + checkJs.
 */

export type ThemeMode = 'standard' | 'naval' | 'local';
export type ShieldRigidity = 'standard' | 'strict' | 'fast-track';

export interface ThemeOptions {
  theme?: ThemeMode | string;
  themeFile?: string;
  rootDir?: string;
  args?: string[];
}

export interface RoleDefinition {
  key: string;
  standardRole: string;
  navalAlias: string;
  deck: string;
  responsibility: string;
}

export interface BaseThemeConfig {
  name: string;
  zones: Record<string, string>;
  labels: Record<string, string>;
  defaults: {
    from: string;
    to: string;
  };
  clockPrefix: string | null;
}

export interface ThemeConfig extends BaseThemeConfig {
  roles: Record<string, string>;
  mode: ThemeMode;
  source: string;
}

export interface SecurityPayload {
  tool?: string;
  args?: {
    CommandLine?: string;
    command?: string;
    cmd?: string;
    TargetFile?: string;
    Path?: string;
    path?: string;
    file?: string;
    target_file?: string;
  };
}

export interface SecurityEvaluationOptions {
  rigidity?: ShieldRigidity | string;
}

export interface SecurityVerdict {
  allowed: boolean;
  reason?: string;
  warning?: string;
}

export interface PolicyRule {
  id: string;
  name: string;
  regex: RegExp;
  message: string;
  severity: string;
}

export interface KissRule {
  id: string;
  name: string;
  message: string;
  severity: string;
}

export interface KissConfig {
  maxFileLines?: number;
  maxControlNesting?: number;
  maxParams?: number;
  maxFunctionLines?: number;
}

export interface PolicyCheckOptions extends KissConfig {
  allowTailwind?: boolean;
  rigidity?: string;
  strictConsoleLog?: boolean;
  enableKiss?: boolean;
}

export interface PolicyViolation {
  ruleId: string;
  ruleName: string;
  message: string;
  severity: string;
  file: string;
}

export interface LegalRule {
  id: string;
  name: string;
  category: string;
  message: string;
  severity: string;
}

export interface LegalCheckOptions {
  allowExternalFonts?: boolean;
  rigidity?: string;
}

export interface LegalViolation {
  ruleId: string;
  ruleName: string;
  category: string;
  message: string;
  severity: string;
  file: string;
}

export interface LegalAuditReport {
  targetDir: string;
  appSurfaceDetected: boolean;
  filesScanned: number;
  ok: boolean;
  issues: LegalViolation[];
  passed: string[];
  warnings: string[];
  failures: string[];
}

export type KissViolation = PolicyViolation;
export type PolicyCheckResult = PolicyViolation[];
export type KissReport = KissViolation[];
export type HealthDiagnosis = PolicyCheckResult;

export interface SpecAuditMeta {
  specId?: string | null;
  gate?: string | null;
  verdict?: string | null;
  reviewerModel?: string | null;
  crossModel?: boolean;
}

export interface AuditEntryInput {
  from?: string;
  to?: string;
  event?: string;
  mission?: string;
  healthStatus?: string;
  securityStatus?: string;
  details?: string;
  filesTouched?: string[];
  specMeta?: SpecAuditMeta;
}

export interface AuditLogEntry {
  id: string;
  epochMs: number;
  timestamp: string;
  from: string;
  to: string;
  event: string;
  mission: string;
  healthStatus: string;
  securityStatus: string;
  details: string;
  filesTouched: string[];
  missionClock?: string;
  specMeta?: SpecAuditMeta;
}

export type AppendAuditOptions = ThemeOptions;

export interface AuditLogStats {
  total: number;
  roleCounts: Record<string, number>;
  ruleCounts?: Record<string, number>;
  adapterCounts?: Record<string, number>;
  securityBlocks: number;
  policyWarnings: number;
  overrides?: number;
  falsePositives?: number;
  falsePositiveRate?: number;
  coldReviewPasses: number;
  coldReviewAborts: number;
  churnHotspots?: Record<string, number>;
  latencyMs?: { p50: number; p95: number; max: number };
}

export interface SkillSuspiciousPattern {
  pattern: RegExp;
  risk: string;
  label: string;
}

export interface SkillFinding {
  file: string;
  risk: string;
  label: string;
  message?: string;
}

export interface SkillScanResult {
  passed: boolean;
  findings: SkillFinding[];
}

export interface SkillIntegrityResult {
  passed: boolean;
  score: number;
  engine: string;
  findings: SkillFinding[];
}

export interface TopologyRule {
  sourceMatch: RegExp;
  affects: string[];
}

export interface WorkspaceTopology {
  dirToName: Map<string, string>;
  nameToDir: Map<string, string>;
  dependentsOf: Map<string, Set<string>>;
}

export type CascadeScope = string[];

export interface CircuitPayload {
  tool?: string;
  args?: {
    TargetFile?: string;
    target_file?: string;
    file?: string;
    path?: string;
  };
}

export interface CircuitBreakerOptions {
  rootDir?: string;
  maxThreshold?: number;
  windowMs?: number;
}

export interface CircuitState {
  targets: Record<string, number[]>;
}

export interface CircuitEvaluationResult {
  allowed: boolean;
  reason?: string;
  count: number;
}

export interface NodeBaselineEntry {
  min: string;
  eol?: boolean;
  cves: string[];
}

export type NodeBaseline = Record<string, NodeBaselineEntry>;

export interface ProjectNodeRequirement {
  source: string;
  raw: string;
  minMajor: number | null;
  exactMajor: number | null;
}

export interface NodeRuntimeAudit {
  ok: boolean;
  currentVersion: string;
  findings: string[];
  eolWarning: string | null;
  greenfieldWarning?: string | null;
  compatibilityWarning?: string | null;
  projectRequirement?: ProjectNodeRequirement | null;
  recommendedLts?: string;
}

export interface LifecycleGaps {
  hasTests: boolean;
  hasLinter: boolean;
  hasMcp: boolean;
  hasCrew: boolean;
  hasSemgrep: boolean;
  hasGitHooks: boolean;
}

export interface LifecycleDetection {
  inferredStage: string;
  commitCount: number;
  hasPkg: boolean;
  hasPy: boolean;
  hasGo: boolean;
  hasRust: boolean;
  hasGit: boolean;
  gaps: LifecycleGaps;
}

export interface LifecycleRecommendation {
  category: string;
  title: string;
  details: string;
}

export interface LifecycleResult {
  evaluatedAt: string;
  lifecycleStage: string;
  targetDir: string;
  metrics: {
    commitCount: number;
    gaps: LifecycleGaps;
  };
  recommendations: LifecycleRecommendation[];
}

export interface SecurityGateOutcome {
  gate: string;
  passed: boolean;
  details: string;
}

export interface FrameworkUpdateOptions {
  source?: string | null;
  checkOnly?: boolean;
  yes?: boolean;
}

export interface FrameworkUpdateResult {
  updateAvailable?: boolean;
  currentVersion?: string;
  upstreamVersion?: string;
  aborted?: boolean;
  reason?: string;
  success?: boolean;
  version?: string;
  backupDir?: string;
  rollback?: boolean;
  error?: string;
}

export interface AutoUpdateOptions {
  checkOnly?: boolean;
  force?: boolean;
  source?: string | null;
  cooldownMs?: number;
  quiet?: boolean;
  framework?: string;
}

export interface AutoUpdateSource {
  framework: string;
  source: string;
  isLocal: boolean;
}

export interface AutoUpdateResult {
  status: string;
  framework: string;
  currentVersion: string;
  upstreamVersion: string | null;
  source: string | null;
  updated: boolean;
  backupDir?: string;
  reason?: string;
  error?: string;
  missingHooks?: string[];
}

export interface InitOptions {
  allowTailwind?: boolean;
  force?: boolean;
  theme?: string;
  mobile?: boolean;
}

export interface MobileAppTarget {
  relPath: string;
  absPath: string;
  framework: string;
  platforms: Array<'ios' | 'android'>;
  hasNativeIos: boolean;
  hasNativeAndroid: boolean;
  hasExpoConfig: boolean;
}

export interface AppStoreRule {
  id: string;
  name: string;
  platform: string;
  guideline: string;
  severity: string;
  message: string;
  fix: string;
}

export interface AppStoreFinding {
  ruleId: string;
  platform: string;
  guideline: string;
  severity: string;
  target: string;
  file: string;
  message: string;
  fix: string;
}

export interface UpstreamPlaybookInfo {
  installed: boolean;
  rootDir: string | null;
  guardPath: string | null;
  version: string | null;
  license: string;
}

export interface AppStoreDeepResult {
  target: string;
  status: number;
  critical: number;
  high: number;
  medium: number;
  verdictLine: string;
}

export interface AppStoreAuditReport {
  targetDir: string;
  mobileSurfaceDetected: boolean;
  targets: MobileAppTarget[];
  desktopMacosTargets: string[];
  ok: boolean;
  criticalCount: number;
  highCount: number;
  warningCount: number;
  issues: AppStoreFinding[];
  passed: string[];
  warnings: string[];
  failures: string[];
  upstreamPlaybook: UpstreamPlaybookInfo;
  deepResults: AppStoreDeepResult[];
}

export type SemverBump = 'MAJOR' | 'MINOR' | 'PATCH' | 'NONE';

export interface ConventionalTypeEntry {
  type: string;
  semverBump: SemverBump | string;
  description: string;
}

export interface CommitValidationResult {
  valid: boolean;
  bypassed: boolean;
  type: string | null;
  scope: string | null;
  breaking: boolean;
  semverBump: SemverBump | string;
  header: string;
  description: string;
  warnings: string[];
  errors: string[];
}

export interface DailyCommitInput {
  shortHash?: string;
  timestamp?: string;
  subject?: string;
  header?: string;
  body?: string;
}

export interface DailyCommitLogResult {
  recorded: boolean;
  logPath?: string;
  entry?: string;
  semverBump?: SemverBump | string;
  reason?: string;
  error?: string;
}

export interface StyleFinding {
  ruleId: string;
  signal: string;
  message: string;
  line?: number;
}

export interface StyleCheckResult {
  passed: boolean;
  findings: StyleFinding[];
}

export const ROLES_CATALOG: RoleDefinition[];
export const POLICY_RULES: PolicyRule[];
export const HEALTH_RULES: PolicyRule[];
export const LEGAL_RULES: LegalRule[];
export const KISS_DEFAULTS: Required<KissConfig>;
export const KISS_RULES: KissRule[];
export const SPEC_AUDIT_EVENTS: {
  SPEC_DRAFTED: string;
  COLD_REVIEW_ABORT: string;
  COLD_REVIEW_PASS: string;
  SPEC_APPROVED: string;
};
export const SUSPICIOUS_PATTERNS: SkillSuspiciousPattern[];
export const TOPOLOGY_RULES: TopologyRule[];
export const SECURE_BASELINE: NodeBaseline;
export const DEFAULT_COOLDOWN_MS: number;
export const MOBILE_ONLY_HOOKS: Set<string>;
export const MOBILE_ONLY_RULES: Set<string>;
export const MOBILE_ONLY_SKILLS: Set<string>;
export const UI_ONLY_HOOKS: Set<string>;
export const APP_STORE_RULES: AppStoreRule[];
export const CONVENTIONAL_TYPES: ConventionalTypeEntry[];
export const VAGUE_DESCRIPTIONS: Set<string>;
export const PROJECT_LIFECYCLE: {
  GREENFIELD: string;
  IN_CONSTRUCTION: string;
  MAINTENANCE: string;
};

export function evaluateSecurity(
  payload?: SecurityPayload,
  options?: SecurityEvaluationOptions
): SecurityVerdict;

export function checkFilePolicy(
  filePath: string,
  content: string,
  options?: PolicyCheckOptions
): PolicyCheckResult;
export const diagnoseFileContent: typeof checkFilePolicy;

export function checkFileLegalCompliance(
  filePath: string,
  content: string,
  options?: LegalCheckOptions
): LegalViolation[];

export function auditProjectLegalCompliance(
  rootDir?: string,
  options?: LegalCheckOptions
): LegalAuditReport;

export function evaluateKissHeuristics(
  filePath: string,
  content?: string,
  options?: KissConfig
): KissReport;

export function appendAuditLog(
  entry?: AuditEntryInput,
  options?: AppendAuditOptions
): AuditLogEntry;
export const appendLogEntry: typeof appendAuditLog;

export function formatAuditTimestamp(date?: Date, options?: ThemeOptions): string;
export function formatMissionClock(date?: Date, options?: ThemeOptions): string;
export function computeMissionDateCode(date?: Date): string;

export function resolveThemeMode(args?: string[], options?: ThemeOptions): ThemeMode;
export function loadThemeConfig(options?: ThemeOptions): ThemeConfig;
export function getHookLabel(labelKey: string, options?: ThemeOptions): string;
export function getZoneName(zoneKey: string, options?: ThemeOptions): string;
export function getRoleAlias(roleKey: string, options?: ThemeOptions): string;

export function scanSkillSecurity(targetPath: string): SkillScanResult;
export const auditSkillPath: typeof scanSkillSecurity;

export function verifySkillIntegrity(
  targetPath: string,
  options?: { minScore?: number }
): SkillIntegrityResult;
export const auditWithSkillSpector: typeof verifySkillIntegrity;

export function discoverWorkspaceTopology(rootDir?: string): WorkspaceTopology | null;
export function calculateAffectedNodes(changedFiles?: string[], rootDir?: string): CascadeScope;

export function evaluateCircuit(
  payload?: CircuitPayload,
  options?: CircuitBreakerOptions
): CircuitEvaluationResult;
export function resetCircuit(rootDir?: string): void;

export function validateCommitMessage(
  rawMessage?: string,
  options?: { rigidity?: string }
): CommitValidationResult;
export function evaluateCommitShellCommand(
  payload?: SecurityPayload,
  options?: { rigidity?: string }
): SecurityVerdict;
export function recordDailyCommitLog(
  commitInfo?: DailyCommitInput | null,
  options?: { rootDir?: string }
): DailyCommitLogResult;

export function auditNodeRuntime(options?: {
  version?: string;
  rootDir?: string;
  lifecycleStage?: string;
  rigidity?: string;
}): Promise<NodeRuntimeAudit>;
export function getInstalledVersion(targetDir: string): string;
export function runFrameworkUpdate(
  targetDir?: string,
  options?: FrameworkUpdateOptions
): Promise<FrameworkUpdateResult>;

export function compareSemver(a?: string, b?: string): -1 | 0 | 1;
export function mergeHooksJson(
  srcHooksPath: string,
  destHooksPath: string,
  options?: { targetDir?: string; isMobile?: boolean }
): boolean;
export function hasMobileAppSurface(rootDir?: string): boolean;
export function detectMobileAppTargets(rootDir?: string): MobileAppTarget[];
export function resolveUpstreamPlaybook(rootDir?: string): UpstreamPlaybookInfo;
export function runUpstreamPlaybookGuard(
  targetDir: string,
  playbook?: UpstreamPlaybookInfo
): { ran: boolean; status: number; critical: number; high: number; medium: number; verdictLine: string; rulePackLine: string };
export function auditAppStoreCompliance(
  rootDir?: string,
  options?: { deep?: boolean }
): AppStoreAuditReport;
export function initReadinessTemplate(
  targetDir?: string,
  options?: { force?: boolean }
): { created: boolean; path: string; reason?: string };
export function evaluateAppStoreSubmitCommand(
  payload?: SecurityPayload & { tool_name?: string; tool_input?: Record<string, any>; cwd?: string },
  options?: { rootDir?: string; env?: Record<string, string | undefined> }
): SecurityVerdict & { findings?: AppStoreFinding[] };
export function resolveUpdateSource(
  targetDir: string,
  lockInfo?: { framework?: string; source?: string | null },
  options?: { source?: string | null; framework?: string; envSource?: string | null }
): AutoUpdateSource;
export function checkAndAutoUpdate(
  targetDir?: string,
  options?: AutoUpdateOptions
): AutoUpdateResult;

export function detectProjectLifecycle(targetDir?: string): LifecycleDetection;
export function runLifecycleAdvisor(
  targetDir?: string,
  options?: { yes?: boolean }
): Promise<LifecycleResult>;

export function hasUiSurface(rootDir?: string): boolean;
export function checkStyleFile(
  filePath: string,
  content: string,
  options?: { allowTailwind?: boolean }
): StyleCheckResult;

export function displayLogStats(
  targetDir?: string,
  options?: { since?: string; json?: boolean; byRule?: boolean; byAdapter?: boolean; exportFormat?: string }
): AuditLogStats | null;
export function runInit(options?: InitOptions): void;
export function printCrewThemeNotice(
  activeTheme?: string,
  options?: { rootDir?: string }
): void;
export interface CascadeReport {
  affected: string[];
  direct: string[];
  transitive: string[];
  globalTriggerFiles: string[];
  graph: Record<string, string[]>;
}

export const LATEST_STABLE_LTS: { major: number; recommended: string; min: string };
export const BUILT_IN_PROFILES: Record<string, Record<string, any>>;

export function resolveRealTargetPath(
  target?: string,
  rootDir?: string
): { lexical: string; real: string; symlinkTarget: string | null };

export function checkFilePolicyWithReport(
  filePath: string,
  content: string,
  options?: PolicyCheckOptions & { rootDir?: string }
): { issues: PolicyCheckResult; suppressed: Array<{ ruleId: string; reason: string; file: string }> };

export function readAuditEntries(rootDir?: string): AuditLogEntry[];
export function markFalsePositive(
  eventId: string,
  note?: string,
  options?: { rootDir?: string }
): { marked: boolean; eventId: string; note: string };

export function calculateCascadeReport(changedFiles?: string[], rootDir?: string): CascadeReport;
export function detectProjectNodeRequirement(rootDir?: string): ProjectNodeRequirement | null;
export function evaluateNodeRuntimePolicy(options?: {
  version?: string;
  rootDir?: string;
  lifecycleStage?: string;
  rigidity?: string;
  label?: string;
}): NodeRuntimeAudit & { major: number };

export function dispatchEvent(event: Record<string, any>, options?: { skipAudit?: boolean }): Record<string, any>;
export function detectAdapter(raw?: Record<string, any>, explicitAdapter?: string): string;
export function parseProviderPayload(
  raw?: Record<string, any>,
  options?: { adapter?: string; eventType?: string; cwd?: string }
): Record<string, any>;
export function formatProviderResponse(
  decision: Record<string, any>,
  event: Record<string, any>
): { exitCode: number; stdoutJson: Record<string, any>; stderrText: string | null };
export function installProviderAdapters(
  rootDir: string,
  targets?: string[]
): Array<{ target: string; path: string; updated: boolean }>;
export function getAdapterStatus(
  rootDir: string
): Array<{ target: string; path: string; exists: boolean; wired: boolean }>;
export function loadPolicyConfig(rootDir?: string): Record<string, any>;
export function matchGlob(relPath: string, patterns?: string[]): boolean;
export function parseInlineSuppressions(content?: string): Array<{ line: number; rules: string[]; reason: string; scope: string }>;
export function analyzeShellCommand(command?: string): {
  segments: string[];
  normalizedCommands: string[][];
  redirectionTargets: string[];
  subCommands: string[];
};

export const printThemeNotice: typeof printCrewThemeNotice;
