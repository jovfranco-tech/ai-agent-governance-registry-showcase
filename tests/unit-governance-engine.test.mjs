import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  computeRegistryMetrics,
  evaluateRiskAndGate,
  filterAgents,
  resolveApprovalRequest,
  transitionAgentLifecycle,
  validateRegistryDocument
} from '../src/governance-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SEED_PATH = path.resolve(__dirname, '..', 'data', 'registry-seed.json');
const SEED_DOC = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));

describe('Governance Engine — Schema & Policy Validation', () => {
  it('validates the canonical synthetic seed registry with 0 errors', () => {
    const report = validateRegistryDocument(SEED_DOC);
    assert.equal(report.valid, true);
    assert.equal(report.errors.length, 0);
    assert.equal(report.summary.systemsCount, 12);
    assert.equal(report.summary.agentsCount, 12);
    assert.equal(report.summary.blockedAgentsCount, 0);
  });

  it('rejects dangling system references and duplicate agent IDs', () => {
    const broken = structuredClone(SEED_DOC);
    broken.agents[0].connectedSystemIds.push('sys-nonexistent');
    broken.agents[1].id = broken.agents[0].id;

    const report = validateRegistryDocument(broken);
    assert.equal(report.valid, false);
    const codes = new Set(report.errors.map((e) => e.code));
    assert.ok(codes.has('DANGLING_SYSTEM_REF'));
    assert.ok(codes.has('DUPLICATE_AGENT_ID'));
  });

  it('blocks Critical-tier mutating agents without Human-in-the-Loop approval', () => {
    const broken = structuredClone(SEED_DOC);
    broken.agents[1].humanApprovalRequired = false;

    const report = validateRegistryDocument(broken);
    assert.equal(report.valid, false);
    assert.ok(report.summary.blockedAgentsCount >= 1);
    assert.ok(report.errors.some((e) => e.code === 'BOUNDARY_POLICY_VIOLATION'));
  });

  it('blocks agents configured with UnrestrictedExternal network policy', () => {
    const broken = structuredClone(SEED_DOC);
    broken.agents[4].networkPolicy = 'UnrestrictedExternal';

    const report = validateRegistryDocument(broken);
    assert.equal(report.valid, false);
    assert.ok(report.errors.some((e) => e.code === 'BOUNDARY_POLICY_VIOLATION'));
  });

  it('rejects non-object root and invalid semver schemaVersion', () => {
    const nullReport = validateRegistryDocument(null);
    assert.equal(nullReport.valid, false);
    assert.equal(nullReport.errors[0].code, 'INVALID_ROOT');

    const badVer = structuredClone(SEED_DOC);
    badVer.schemaVersion = 'v1';
    const verReport = validateRegistryDocument(badVer);
    assert.equal(verReport.valid, false);
    assert.ok(verReport.errors.some((e) => e.code === 'INVALID_SCHEMA_VERSION'));
  });
});

describe('Governance Engine — Risk Scoring, Metrics, Filters & Workflows', () => {
  it('evaluates deterministic HITL gate decisions across risk profiles', () => {
    const systemsById = new Map(SEED_DOC.systems.map((s) => [s.id, s]));

    const lowAgent = SEED_DOC.agents.find((a) => a.id === 'agt-itsm-l1');
    const lowVerdict = evaluateRiskAndGate(lowAgent, systemsById);
    assert.equal(lowVerdict.decision, 'AUTO_PERMITTED');
    assert.ok(lowVerdict.riskScore <= 30);

    const criticalAgent = SEED_DOC.agents.find((a) => a.id === 'agt-edr-containment');
    const critVerdict = evaluateRiskAndGate(criticalAgent, systemsById);
    assert.equal(critVerdict.decision, 'HUMAN_APPROVAL_REQUIRED');
    assert.ok(critVerdict.connectedCriticalSystems.includes('EDR'));

    const adminAgent = { ...criticalAgent, accessLevel: 'Admin', humanApprovalRequired: true };
    const adminVerdict = evaluateRiskAndGate(adminAgent, systemsById);
    assert.equal(adminVerdict.decision, 'POLICY_EXCEPTION_REQUIRED');
  });

  it('computes accurate executive KPIs and system dependency counts', () => {
    const metrics = computeRegistryMetrics(SEED_DOC);
    assert.equal(metrics.connectedSystems, 12);
    assert.equal(metrics.criticalSystems, 5);
    assert.equal(metrics.elevatedAccessSystems, 5);
    assert.equal(metrics.systemsRequiringReview, 6);
    assert.equal(metrics.totalAgents, 12);
    assert.equal(metrics.pendingApprovals, 3);
    assert.equal(metrics.policyComplianceScore, 100);
    assert.ok(metrics.agentsBySystem[0].agentCount >= metrics.agentsBySystem[1].agentCount);
  });

  it('filters agents by search query, risk tier, lifecycle state, and systemId', () => {
    const bySystem = filterAgents(SEED_DOC.agents, { systemId: 'sys-erp' });
    assert.equal(bySystem.length, 2);

    const byRiskAndState = filterAgents(SEED_DOC.agents, {
      riskTier: 'Critical',
      lifecycleState: 'Evaluation'
    });
    assert.equal(byRiskAndState.length, 2);

    const byText = filterAgents(SEED_DOC.agents, { query: 'quarantine' });
    assert.equal(byText.length, 1);
    assert.equal(byText[0].id, 'agt-edr-containment');

    const byNoMatch = filterAgents(SEED_DOC.agents, { query: 'nonexistent-governance-query-xyz' });
    assert.equal(byNoMatch.length, 0);

    const byToolText = filterAgents(SEED_DOC.agents, { query: 'proposeHostQuarantine' });
    assert.equal(byToolText.length, 1);
    assert.equal(byToolText[0].id, 'agt-edr-containment');
  });

  it('enforces HITL approval on High/Critical promotion and records audit trail', () => {
    const blocked = transitionAgentLifecycle(
      SEED_DOC,
      'agt-edr-containment',
      'Authorized',
      'Operator',
      'Attempt direct promotion without HITL',
      { hitlApproved: false }
    );
    assert.equal(blocked.ok, false);
    assert.match(blocked.error, /Human-in-the-Loop approval is required/);

    const allowed = transitionAgentLifecycle(
      SEED_DOC,
      'agt-edr-containment',
      'Authorized',
      'CISO Committee',
      'Dual human sign-off completed',
      { hitlApproved: true, timestamp: '2026-12-02T07:00:00Z' }
    );
    assert.equal(allowed.ok, true);
    assert.equal(
      allowed.doc.agents.find((a) => a.id === 'agt-edr-containment').lifecycleState,
      'Authorized'
    );
    assert.equal(allowed.doc.auditLog[0].action, 'LIFECYCLE_AUTHORIZED');
    // Original seed must remain unmutated
    assert.equal(
      SEED_DOC.agents.find((a) => a.id === 'agt-edr-containment').lifecycleState,
      'Evaluation'
    );
  });

  it('resolves pending approval requests and auto-promotes LIFECYCLE_PROMOTION targets', () => {
    const res = resolveApprovalRequest(
      SEED_DOC,
      'apr-001',
      'Approved',
      'Committee Chair',
      'Verified quarantine guardrails',
      { timestamp: '2026-12-02T07:05:00Z' }
    );
    assert.equal(res.ok, true);
    assert.equal(res.doc.approvalRequests.find((r) => r.id === 'apr-001').status, 'Approved');
    assert.equal(
      res.doc.agents.find((a) => a.id === 'agt-edr-containment').lifecycleState,
      'Authorized'
    );
    assert.equal(res.doc.auditLog[0].action, 'APPROVAL_GRANTED');

    const doubleResolve = resolveApprovalRequest(
      res.doc,
      'apr-001',
      'Rejected',
      'Committee Chair',
      'Duplicate'
    );
    assert.equal(doubleResolve.ok, false);
  });
});
