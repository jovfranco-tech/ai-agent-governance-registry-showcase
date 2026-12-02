/**
 * AI Agent Governance Registry — Deterministic Domain, Policy & Schema Engine
 * Zero-dependency isomorphic ES module shared by the CLI validator, HTTP API, and browser UI.
 */

export const LIFECYCLE_STATES = Object.freeze([
  'Draft',
  'Evaluation',
  'Authorized',
  'Suspended',
  'Decommissioned'
]);

export const RISK_TIERS = Object.freeze(['Low', 'Medium', 'High', 'Critical']);

export const ACCESS_LEVELS = Object.freeze(['Read', 'ReadWrite', 'Elevated', 'Admin']);

export const NETWORK_POLICIES = Object.freeze([
  'InternalOnly',
  'AllowlistedExternal',
  'UnrestrictedExternal'
]);

export const APPROVAL_STATUSES = Object.freeze(['Pending', 'Approved', 'Rejected']);

export const VALID_TRANSITIONS = Object.freeze({
  Draft: Object.freeze(['Evaluation', 'Decommissioned']),
  Evaluation: Object.freeze(['Authorized', 'Draft', 'Suspended', 'Decommissioned']),
  Authorized: Object.freeze(['Suspended', 'Evaluation', 'Decommissioned']),
  Suspended: Object.freeze(['Evaluation', 'Authorized', 'Decommissioned']),
  Decommissioned: Object.freeze([])
});

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9]{16,}\b/,
  /\bsk_(?:live|test)_[A-Za-z0-9]{12,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bAIza[0-9A-Za-z\-_]{30,}\b/
];

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{2,63}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}/;

/**
 * Escapes HTML special characters to neutralize XSS when rendering text.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  const str = value === null || value === undefined ? '' : String(value);
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Strips control characters and normalizes untrusted text input.
 * @param {unknown} value
 * @param {number} [maxLength=280]
 * @returns {string}
 */
export function sanitizeText(value, maxLength = 280) {
  if (typeof value !== 'string') {
    return '';
  }
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

/**
 * Detects prototype-pollution keys anywhere inside a parsed JSON structure.
 * @param {unknown} value
 * @param {number} [depth=0]
 * @returns {boolean}
 */
export function hasForbiddenKeys(value, depth = 0) {
  if (depth > 25 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenKeys(item, depth + 1));
  }
  const keys = Object.keys(value);
  for (const key of keys) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenKeys(value[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a string contains patterns resembling live credentials or private keys.
 * @param {unknown} text
 * @returns {boolean}
 */
export function containsSecretPattern(text) {
  if (typeof text !== 'string' || text.length === 0) {
    return false;
  }
  return SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Checks if a JSON text string contains raw prototype-pollution key literals.
 * @param {string} rawJson
 * @returns {boolean}
 */
export function hasRawForbiddenKeys(rawJson) {
  if (typeof rawJson !== 'string') {
    return false;
  }
  return /"(?:__proto__|constructor|prototype)"\s*:/.test(rawJson);
}

/**
 * Evaluates an agent's deterministic risk score and Human-in-the-Loop (HITL) control gate.
 * @param {Record<string, any>} agent
 * @param {Map<string, Record<string, any>> | Record<string, Record<string, any>>} [systemsLookup]
 * @returns {{
 *   agentId: string,
 *   decision: 'AUTO_PERMITTED' | 'HUMAN_APPROVAL_REQUIRED' | 'POLICY_EXCEPTION_REQUIRED' | 'BLOCKED_BOUNDARY_VIOLATION',
 *   riskScore: number,
 *   connectedCriticalSystems: string[],
 *   reasons: string[]
 * }}
 */
export function evaluateRiskAndGate(agent, systemsLookup = new Map()) {
  const reasons = [];
  const lookup =
    systemsLookup instanceof Map
      ? systemsLookup
      : new Map(Object.entries(systemsLookup || {}));

  const tierScoreMap = { Low: 15, Medium: 35, High: 65, Critical: 85 };
  const accessScoreMap = { Read: 5, ReadWrite: 20, Elevated: 35, Admin: 45 };
  const networkScoreMap = {
    InternalOnly: 0,
    AllowlistedExternal: 10,
    UnrestrictedExternal: 35
  };

  let score =
    (tierScoreMap[agent?.riskTier] ?? 50) +
    (accessScoreMap[agent?.accessLevel] ?? 25) +
    (networkScoreMap[agent?.networkPolicy] ?? 15);

  const connectedIds = Array.isArray(agent?.connectedSystemIds)
    ? agent.connectedSystemIds
    : [];
  const connectedCriticalSystems = [];

  for (const sysId of connectedIds) {
    const sys = lookup.get(sysId);
    if (sys && sys.criticality === 'Critical') {
      connectedCriticalSystems.push(sys.name || sysId);
    }
  }

  if (connectedCriticalSystems.length > 0) {
    score = Math.min(100, score + connectedCriticalSystems.length * 5);
  }
  score = Math.min(100, Math.max(0, score));

  const isHighOrCritical = agent?.riskTier === 'High' || agent?.riskTier === 'Critical';
  const isMutatingAccess =
    agent?.accessLevel === 'ReadWrite' ||
    agent?.accessLevel === 'Elevated' ||
    agent?.accessLevel === 'Admin';
  const hasHitl = agent?.humanApprovalRequired === true;

  if (agent?.networkPolicy === 'UnrestrictedExternal') {
    reasons.push('Unrestricted external network access violates enterprise egress policy.');
    return {
      agentId: String(agent?.id || 'unknown'),
      decision: 'BLOCKED_BOUNDARY_VIOLATION',
      riskScore: score,
      connectedCriticalSystems,
      reasons
    };
  }

  if ((agent?.riskTier === 'Critical' || connectedCriticalSystems.length > 0) && isMutatingAccess && !hasHitl) {
    reasons.push(
      'Mutating or elevated access on Critical-tier agents/systems requires mandatory Human-in-the-Loop approval.'
    );
    return {
      agentId: String(agent?.id || 'unknown'),
      decision: 'BLOCKED_BOUNDARY_VIOLATION',
      riskScore: score,
      connectedCriticalSystems,
      reasons
    };
  }

  if (agent?.accessLevel === 'Admin') {
    reasons.push('Admin-level agent permissions require a formal time-bound policy exception.');
    return {
      agentId: String(agent?.id || 'unknown'),
      decision: 'POLICY_EXCEPTION_REQUIRED',
      riskScore: score,
      connectedCriticalSystems,
      reasons
    };
  }

  if (isHighOrCritical || isMutatingAccess || connectedCriticalSystems.length > 0) {
    if (isHighOrCritical) {
      reasons.push(`Risk tier ${agent.riskTier} requires human oversight before production actions.`);
    }
    if (isMutatingAccess) {
      reasons.push(`Access level ${agent.accessLevel} modifies connected system state.`);
    }
    if (connectedCriticalSystems.length > 0) {
      reasons.push(`Connected to critical systems: ${connectedCriticalSystems.join(', ')}.`);
    }
    return {
      agentId: String(agent?.id || 'unknown'),
      decision: 'HUMAN_APPROVAL_REQUIRED',
      riskScore: score,
      connectedCriticalSystems,
      reasons
    };
  }

  reasons.push('Read-only low/medium-risk agent within approved internal/allowlisted boundaries.');
  return {
    agentId: String(agent?.id || 'unknown'),
    decision: 'AUTO_PERMITTED',
    riskScore: score,
    connectedCriticalSystems,
    reasons
  };
}

/**
 * Validates a full governance registry document against structural schema and policy boundaries.
 * @param {unknown} doc
 * @returns {{
 *   valid: boolean,
 *   errors: Array<{ path: string, code: string, message: string }>,
 *   warnings: Array<{ path: string, code: string, message: string }>,
 *   summary: {
 *     systemsCount: number,
 *     agentsCount: number,
 *     approvalsCount: number,
 *     auditEntriesCount: number,
 *     blockedAgentsCount: number
 *   }
 * }}
 */
export function validateRegistryDocument(doc) {
  const errors = [];
  const warnings = [];

  const addError = (path, code, message) => {
    errors.push({ path, code, message });
  };
  const addWarning = (path, code, message) => {
    warnings.push({ path, code, message });
  };

  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    addError('$', 'INVALID_ROOT', 'Registry document must be a JSON object.');
    return {
      valid: false,
      errors,
      warnings,
      summary: {
        systemsCount: 0,
        agentsCount: 0,
        approvalsCount: 0,
        auditEntriesCount: 0,
        blockedAgentsCount: 0
      }
    };
  }

  if (hasForbiddenKeys(doc)) {
    addError('$', 'FORBIDDEN_KEY', 'Prototype-pollution keys (__proto__, constructor, prototype) are forbidden.');
  }

  const record = /** @type {Record<string, any>} */ (doc);

  if (typeof record.schemaVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(record.schemaVersion)) {
    addError('$.schemaVersion', 'INVALID_SCHEMA_VERSION', 'schemaVersion must follow semver (e.g. 1.0.0).');
  }
  if (typeof record.registryId !== 'string' || !ID_PATTERN.test(record.registryId)) {
    addError('$.registryId', 'INVALID_REGISTRY_ID', 'registryId must be a 3-64 char lowercase slug.');
  }
  if (typeof record.registryName !== 'string' || record.registryName.trim().length < 3) {
    addError('$.registryName', 'INVALID_REGISTRY_NAME', 'registryName must be a non-empty string.');
  }

  if (!Array.isArray(record.systems) || record.systems.length === 0) {
    addError('$.systems', 'MISSING_SYSTEMS', 'systems must be a non-empty array.');
  }
  if (!Array.isArray(record.agents) || record.agents.length === 0) {
    addError('$.agents', 'MISSING_AGENTS', 'agents must be a non-empty array.');
  }

  const systemsById = new Map();
  if (Array.isArray(record.systems)) {
    record.systems.forEach((sys, idx) => {
      const prefix = `$.systems[${idx}]`;
      if (!sys || typeof sys !== 'object' || Array.isArray(sys)) {
        addError(prefix, 'INVALID_SYSTEM', 'System entry must be an object.');
        return;
      }
      if (typeof sys.id !== 'string' || !ID_PATTERN.test(sys.id)) {
        addError(`${prefix}.id`, 'INVALID_ID', 'System id must be a valid slug.');
      } else if (systemsById.has(sys.id)) {
        addError(`${prefix}.id`, 'DUPLICATE_SYSTEM_ID', `Duplicate system id "${sys.id}".`);
      } else {
        systemsById.set(sys.id, sys);
      }
      if (typeof sys.name !== 'string' || sys.name.trim().length < 2) {
        addError(`${prefix}.name`, 'INVALID_NAME', 'System name must be at least 2 characters.');
      }
      if (!RISK_TIERS.includes(sys.criticality)) {
        addError(`${prefix}.criticality`, 'INVALID_CRITICALITY', `criticality must be one of ${RISK_TIERS.join(', ')}.`);
      }
      if (!RISK_TIERS.includes(sys.risk)) {
        addError(`${prefix}.risk`, 'INVALID_RISK', `risk must be one of ${RISK_TIERS.join(', ')}.`);
      }
      if (typeof sys.lastReview !== 'string' || !ISO_DATE_PATTERN.test(sys.lastReview)) {
        addError(`${prefix}.lastReview`, 'INVALID_DATE', 'lastReview must be an ISO date (YYYY-MM-DD).');
      }
      if (containsSecretPattern(sys.recommendedAction) || containsSecretPattern(sys.name)) {
        addError(prefix, 'SECRET_LEAK_DETECTED', 'System record contains a prohibited secret-like pattern.');
      }
    });
  }

  const agentsById = new Map();
  let blockedAgentsCount = 0;

  if (Array.isArray(record.agents)) {
    record.agents.forEach((agent, idx) => {
      const prefix = `$.agents[${idx}]`;
      if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
        addError(prefix, 'INVALID_AGENT', 'Agent entry must be an object.');
        return;
      }
      if (typeof agent.id !== 'string' || !ID_PATTERN.test(agent.id)) {
        addError(`${prefix}.id`, 'INVALID_ID', 'Agent id must be a valid slug.');
      } else if (agentsById.has(agent.id)) {
        addError(`${prefix}.id`, 'DUPLICATE_AGENT_ID', `Duplicate agent id "${agent.id}".`);
      } else {
        agentsById.set(agent.id, agent);
      }
      if (typeof agent.name !== 'string' || agent.name.trim().length < 3) {
        addError(`${prefix}.name`, 'INVALID_NAME', 'Agent name must be at least 3 characters.');
      }
      if (typeof agent.owner !== 'string' || agent.owner.trim().length < 3) {
        addError(`${prefix}.owner`, 'MISSING_OWNER', 'Every registered agent must have an explicit business owner.');
      }
      if (!LIFECYCLE_STATES.includes(agent.lifecycleState)) {
        addError(
          `${prefix}.lifecycleState`,
          'INVALID_LIFECYCLE_STATE',
          `lifecycleState must be one of ${LIFECYCLE_STATES.join(', ')}.`
        );
      }
      if (!RISK_TIERS.includes(agent.riskTier)) {
        addError(`${prefix}.riskTier`, 'INVALID_RISK_TIER', `riskTier must be one of ${RISK_TIERS.join(', ')}.`);
      }
      if (!ACCESS_LEVELS.includes(agent.accessLevel)) {
        addError(
          `${prefix}.accessLevel`,
          'INVALID_ACCESS_LEVEL',
          `accessLevel must be one of ${ACCESS_LEVELS.join(', ')}.`
        );
      }
      if (!NETWORK_POLICIES.includes(agent.networkPolicy)) {
        addError(
          `${prefix}.networkPolicy`,
          'INVALID_NETWORK_POLICY',
          `networkPolicy must be one of ${NETWORK_POLICIES.join(', ')}.`
        );
      }
      if (typeof agent.humanApprovalRequired !== 'boolean') {
        addError(`${prefix}.humanApprovalRequired`, 'INVALID_HITL_FLAG', 'humanApprovalRequired must be boolean.');
      }
      if (
        typeof agent.maxApiCallsPerMin !== 'number' ||
        !Number.isFinite(agent.maxApiCallsPerMin) ||
        agent.maxApiCallsPerMin <= 0 ||
        agent.maxApiCallsPerMin > 10000
      ) {
        addError(
          `${prefix}.maxApiCallsPerMin`,
          'INVALID_RATE_LIMIT',
          'maxApiCallsPerMin must be a finite number between 1 and 10000.'
        );
      }
      if (!Array.isArray(agent.connectedSystemIds) || agent.connectedSystemIds.length === 0) {
        addError(`${prefix}.connectedSystemIds`, 'MISSING_CONNECTED_SYSTEMS', 'Agent must declare connectedSystemIds.');
      } else {
        for (const sysId of agent.connectedSystemIds) {
          if (!systemsById.has(sysId)) {
            addError(
              `${prefix}.connectedSystemIds`,
              'DANGLING_SYSTEM_REF',
              `Referenced system "${sysId}" does not exist in $.systems.`
            );
          }
        }
      }
      if (!Array.isArray(agent.tools) || agent.tools.length === 0) {
        addError(`${prefix}.tools`, 'MISSING_TOOLS', 'Agent must explicitly declare at least one tool boundary.');
      }
      if (
        containsSecretPattern(agent.description) ||
        containsSecretPattern(agent.owner) ||
        containsSecretPattern(agent.name)
      ) {
        addError(prefix, 'SECRET_LEAK_DETECTED', 'Agent metadata contains a prohibited secret-like pattern.');
      }

      const gate = evaluateRiskAndGate(agent, systemsById);
      if (gate.decision === 'BLOCKED_BOUNDARY_VIOLATION') {
        blockedAgentsCount += 1;
        addError(
          prefix,
          'BOUNDARY_POLICY_VIOLATION',
          `Agent "${agent.id}" violates permission boundary policy: ${gate.reasons.join(' ')}`
        );
      } else if (agent.lifecycleState === 'Authorized' && agent.riskTier === 'Critical' && !agent.humanApprovalRequired) {
        addError(
          `${prefix}.humanApprovalRequired`,
          'CRITICAL_HITL_REQUIRED',
          `Authorized Critical-tier agent "${agent.id}" must enforce humanApprovalRequired=true.`
        );
      }

      if (agent.lifecycleState === 'Suspended') {
        addWarning(prefix, 'SUSPENDED_AGENT', `Agent "${agent.id}" is currently Suspended and pending remediation.`);
      }
    });
  }

  const approvals = Array.isArray(record.approvalRequests) ? record.approvalRequests : [];
  approvals.forEach((req, idx) => {
    const prefix = `$.approvalRequests[${idx}]`;
    if (!req || typeof req !== 'object' || Array.isArray(req)) {
      addError(prefix, 'INVALID_APPROVAL', 'Approval request must be an object.');
      return;
    }
    if (typeof req.id !== 'string' || !ID_PATTERN.test(req.id)) {
      addError(`${prefix}.id`, 'INVALID_ID', 'Approval request id must be a valid slug.');
    }
    if (!agentsById.has(req.agentId)) {
      addError(`${prefix}.agentId`, 'DANGLING_AGENT_REF', `Approval references unknown agent "${req.agentId}".`);
    }
    if (!APPROVAL_STATUSES.includes(req.status)) {
      addError(`${prefix}.status`, 'INVALID_STATUS', `Approval status must be one of ${APPROVAL_STATUSES.join(', ')}.`);
    }
    if (containsSecretPattern(req.requestedChange) || containsSecretPattern(req.decisionNote)) {
      addError(prefix, 'SECRET_LEAK_DETECTED', 'Approval request contains a prohibited secret-like pattern.');
    }
  });

  const auditEntries = Array.isArray(record.auditLog) ? record.auditLog : [];
  auditEntries.forEach((entry, idx) => {
    const prefix = `$.auditLog[${idx}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      addError(prefix, 'INVALID_AUDIT_ENTRY', 'Audit entry must be an object.');
      return;
    }
    if (typeof entry.timestamp !== 'string' || !ISO_DATE_PATTERN.test(entry.timestamp)) {
      addError(`${prefix}.timestamp`, 'INVALID_TIMESTAMP', 'Audit entry requires an ISO timestamp.');
    }
    if (containsSecretPattern(entry.summary)) {
      addError(prefix, 'SECRET_LEAK_DETECTED', 'Audit entry contains a prohibited secret-like pattern.');
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: {
      systemsCount: systemsById.size,
      agentsCount: agentsById.size,
      approvalsCount: approvals.length,
      auditEntriesCount: auditEntries.length,
      blockedAgentsCount
    }
  };
}

/**
 * Computes executive KPIs and dependency metrics from a registry document.
 * @param {Record<string, any>} doc
 * @returns {{
 *   connectedSystems: number,
 *   criticalSystems: number,
 *   elevatedAccessSystems: number,
 *   systemsRequiringReview: number,
 *   agentsOnCriticalSystems: number,
 *   totalAgents: number,
 *   pendingApprovals: number,
 *   policyComplianceScore: number,
 *   lifecycleDistribution: Record<string, number>,
 *   riskDistribution: Record<string, number>,
 *   agentsBySystem: Array<{ systemId: string, name: string, criticality: string, exposure: string, agentCount: number }>
 * }}
 */
export function computeRegistryMetrics(doc) {
  const systems = Array.isArray(doc?.systems) ? doc.systems : [];
  const agents = Array.isArray(doc?.agents) ? doc.agents : [];
  const approvals = Array.isArray(doc?.approvalRequests) ? doc.approvalRequests : [];

  const systemsById = new Map(systems.map((s) => [s.id, s]));
  const criticalSystemIds = new Set(
    systems.filter((s) => s.criticality === 'Critical').map((s) => s.id)
  );

  const lifecycleDistribution = Object.fromEntries(LIFECYCLE_STATES.map((s) => [s, 0]));
  const riskDistribution = Object.fromEntries(RISK_TIERS.map((r) => [r, 0]));
  const countBySystemId = new Map(systems.map((s) => [s.id, 0]));

  let agentsOnCriticalSystems = 0;
  let compliantAgents = 0;

  for (const agent of agents) {
    if (Object.prototype.hasOwnProperty.call(lifecycleDistribution, agent.lifecycleState)) {
      lifecycleDistribution[agent.lifecycleState] += 1;
    }
    if (Object.prototype.hasOwnProperty.call(riskDistribution, agent.riskTier)) {
      riskDistribution[agent.riskTier] += 1;
    }
    const sysIds = Array.isArray(agent.connectedSystemIds) ? agent.connectedSystemIds : [];
    let touchesCritical = false;
    for (const sysId of sysIds) {
      if (countBySystemId.has(sysId)) {
        countBySystemId.set(sysId, (countBySystemId.get(sysId) || 0) + 1);
      }
      if (criticalSystemIds.has(sysId)) {
        touchesCritical = true;
      }
    }
    if (touchesCritical) {
      agentsOnCriticalSystems += 1;
    }
    const gate = evaluateRiskAndGate(agent, systemsById);
    if (gate.decision !== 'BLOCKED_BOUNDARY_VIOLATION') {
      compliantAgents += 1;
    }
  }

  const agentsBySystem = systems
    .map((sys) => ({
      systemId: sys.id,
      name: sys.name,
      criticality: sys.criticality,
      exposure: sys.exposure,
      agentCount: countBySystemId.get(sys.id) || 0
    }))
    .sort((a, b) => b.agentCount - a.agentCount || a.name.localeCompare(b.name));

  return {
    connectedSystems: systems.length,
    criticalSystems: criticalSystemIds.size,
    elevatedAccessSystems: systems.filter((s) => s.exposure === 'Elevated').length,
    systemsRequiringReview: systems.filter((s) => s.requiresReview === true).length,
    agentsOnCriticalSystems,
    totalAgents: agents.length,
    pendingApprovals: approvals.filter((a) => a.status === 'Pending').length,
    policyComplianceScore:
      agents.length === 0 ? 100 : Math.round((compliantAgents / agents.length) * 100),
    lifecycleDistribution,
    riskDistribution,
    agentsBySystem
  };
}

/**
 * Filters agents by text search, risk tier, lifecycle state, and connected system.
 * @param {Array<Record<string, any>>} agents
 * @param {{ query?: string, riskTier?: string, lifecycleState?: string, systemId?: string }} [filters]
 * @returns {Array<Record<string, any>>}
 */
export function filterAgents(agents, filters = {}) {
  const list = Array.isArray(agents) ? agents : [];
  const query = sanitizeText(filters.query || '', 120).toLowerCase();
  const riskTier = filters.riskTier && filters.riskTier !== 'ALL' ? filters.riskTier : null;
  const lifecycleState =
    filters.lifecycleState && filters.lifecycleState !== 'ALL' ? filters.lifecycleState : null;
  const systemId = filters.systemId && filters.systemId !== 'ALL' ? filters.systemId : null;

  return list.filter((agent) => {
    if (riskTier && agent.riskTier !== riskTier) {
      return false;
    }
    if (lifecycleState && agent.lifecycleState !== lifecycleState) {
      return false;
    }
    if (systemId && !(Array.isArray(agent.connectedSystemIds) && agent.connectedSystemIds.includes(systemId))) {
      return false;
    }
    if (query) {
      const haystack = [
        agent.id,
        agent.name,
        agent.owner,
        agent.domain,
        agent.provider,
        agent.description,
        ...(Array.isArray(agent.tools) ? agent.tools : [])
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Transitions an agent's lifecycle state with deterministic HITL guardrails and audit logging.
 * Returns a new cloned document without mutating the caller's object.
 * @param {Record<string, any>} doc
 * @param {string} agentId
 * @param {string} nextState
 * @param {string} actor
 * @param {string} rationale
 * @param {{ hitlApproved?: boolean, timestamp?: string }} [options]
 * @returns {{ ok: boolean, error?: string, doc: Record<string, any>, auditEntry?: Record<string, any> }}
 */
export function transitionAgentLifecycle(doc, agentId, nextState, actor, rationale, options = {}) {
  const cloned = structuredClone(doc);
  const agent = (cloned.agents || []).find((a) => a.id === agentId);
  if (!agent) {
    return { ok: false, error: `Agent "${agentId}" not found.`, doc: cloned };
  }
  if (!LIFECYCLE_STATES.includes(nextState)) {
    return { ok: false, error: `Unsupported lifecycle state "${nextState}".`, doc: cloned };
  }
  const allowed = VALID_TRANSITIONS[agent.lifecycleState] || [];
  if (!allowed.includes(nextState)) {
    return {
      ok: false,
      error: `Invalid lifecycle transition: ${agent.lifecycleState} -> ${nextState}.`,
      doc: cloned
    };
  }

  const systemsById = new Map((cloned.systems || []).map((s) => [s.id, s]));
  const gate = evaluateRiskAndGate(agent, systemsById);
  if (nextState === 'Authorized' && gate.decision === 'BLOCKED_BOUNDARY_VIOLATION') {
    return {
      ok: false,
      error: `Authorization blocked due to policy boundary violation: ${gate.reasons.join(' ')}`,
      doc: cloned
    };
  }
  if (
    nextState === 'Authorized' &&
    (agent.riskTier === 'High' || agent.riskTier === 'Critical') &&
    options.hitlApproved !== true
  ) {
    return {
      ok: false,
      error: `Human-in-the-Loop approval is required before promoting ${agent.riskTier}-risk agent "${agent.id}" to Authorized.`,
      doc: cloned
    };
  }

  const previousState = agent.lifecycleState;
  agent.lifecycleState = nextState;

  const auditEntry = {
    id: `aud-${String((cloned.auditLog?.length || 0) + 1).padStart(3, '0')}`,
    timestamp: options.timestamp || new Date().toISOString(),
    actor: sanitizeText(actor || 'Governance Reviewer (Synthetic)', 80),
    action: `LIFECYCLE_${nextState.toUpperCase()}`,
    targetId: agent.id,
    severity: nextState === 'Suspended' ? 'WARNING' : 'INFO',
    summary: `${previousState} -> ${nextState}: ${sanitizeText(rationale || 'Lifecycle state updated.', 200)}`
  };
  cloned.auditLog = [auditEntry, ...(cloned.auditLog || [])];

  return { ok: true, doc: cloned, auditEntry };
}

/**
 * Resolves a pending Human-in-the-Loop approval request and records an audit ledger event.
 * @param {Record<string, any>} doc
 * @param {string} requestId
 * @param {'Approved' | 'Rejected'} decision
 * @param {string} reviewer
 * @param {string} note
 * @param {{ timestamp?: string }} [options]
 * @returns {{ ok: boolean, error?: string, doc: Record<string, any>, auditEntry?: Record<string, any> }}
 */
export function resolveApprovalRequest(doc, requestId, decision, reviewer, note, options = {}) {
  if (decision !== 'Approved' && decision !== 'Rejected') {
    return { ok: false, error: 'Decision must be Approved or Rejected.', doc };
  }
  const cloned = structuredClone(doc);
  const request = (cloned.approvalRequests || []).find((r) => r.id === requestId);
  if (!request) {
    return { ok: false, error: `Approval request "${requestId}" not found.`, doc: cloned };
  }
  if (request.status !== 'Pending') {
    return { ok: false, error: `Approval request "${requestId}" is already ${request.status}.`, doc: cloned };
  }

  const cleanReviewer = sanitizeText(reviewer || 'CISO Reviewer (Synthetic)', 80);
  const cleanNote = sanitizeText(note || `${decision} via local showcase review.`, 220);

  request.status = decision;
  request.reviewer = cleanReviewer;
  request.decisionNote = cleanNote;

  if (decision === 'Approved' && request.actionType === 'LIFECYCLE_PROMOTION') {
    const agent = (cloned.agents || []).find((a) => a.id === request.agentId);
    if (agent && VALID_TRANSITIONS[agent.lifecycleState]?.includes('Authorized')) {
      agent.lifecycleState = 'Authorized';
    }
  }

  const auditEntry = {
    id: `aud-${String((cloned.auditLog?.length || 0) + 1).padStart(3, '0')}`,
    timestamp: options.timestamp || new Date().toISOString(),
    actor: cleanReviewer,
    action: decision === 'Approved' ? 'APPROVAL_GRANTED' : 'APPROVAL_REJECTED',
    targetId: request.agentId,
    severity: decision === 'Approved' ? 'INFO' : 'WARNING',
    summary: `${request.id} (${request.actionType}) ${decision}: ${cleanNote}`
  };
  cloned.auditLog = [auditEntry, ...(cloned.auditLog || [])];

  return { ok: true, doc: cloned, auditEntry };
}
