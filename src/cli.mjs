#!/usr/bin/env node
/**
 * AI Agent Governance Registry — Zero-Dependency Validator & Summary CLI
 *
 * Usage:
 *   node src/cli.mjs validate [path] [--json]
 *   node src/cli.mjs summary [path] [--json]
 *   node src/cli.mjs check-agent <agentId> [path] [--json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeRegistryMetrics,
  evaluateRiskAndGate,
  hasRawForbiddenKeys,
  validateRegistryDocument
} from './governance-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REGISTRY_PATH = path.resolve(__dirname, '..', 'data', 'registry-seed.json');

/**
 * Resolves and reads a JSON registry file safely.
 * @param {string} targetPath
 * @returns {{ ok: boolean, filePath: string, data?: Record<string, any>, error?: string }}
 */
export function loadRegistryFile(targetPath) {
  if (typeof targetPath !== 'string' || targetPath.includes('\0')) {
    return { ok: false, filePath: String(targetPath || ''), error: 'Invalid file path.' };
  }
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    return { ok: false, filePath: resolved, error: `Registry file not found: ${resolved}` };
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    return { ok: false, filePath: resolved, error: `Target is not a file: ${resolved}` };
  }
  if (stat.size > 2 * 1024 * 1024) {
    return { ok: false, filePath: resolved, error: 'Registry file exceeds 2 MB safety limit.' };
  }

  const raw = fs.readFileSync(resolved, 'utf8');
  if (hasRawForbiddenKeys(raw)) {
    return {
      ok: false,
      filePath: resolved,
      error: 'Prohibited prototype-pollution keys detected in JSON payload.'
    };
  }
  try {
    const parsed = JSON.parse(raw);
    return { ok: true, filePath: resolved, data: parsed };
  } catch (err) {
    return {
      ok: false,
      filePath: resolved,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

/**
 * Executes the CLI command and returns exit code + formatted output.
 * @param {string[]} argv
 * @returns {{ exitCode: number, stdout: string, stderr: string }}
 */
export function runCli(argv) {
  const args = argv.filter((a) => a !== '--json');
  const asJson = argv.includes('--json');
  const command = args[0] || 'help';

  if (command === 'help' || command === '--help' || command === '-h') {
    const helpText = [
      'AI Agent Governance Registry CLI (Zero-Dependency Local Showcase)',
      '',
      'Commands:',
      '  validate [file] [--json]               Validate schema & permission boundaries',
      '  summary [file] [--json]                Compute executive KPIs & dependency counts',
      '  check-agent <agentId> [file] [--json]  Evaluate risk score & HITL gate for one agent'
    ].join('\n');
    return { exitCode: 0, stdout: `${helpText}\n`, stderr: '' };
  }

  if (command === 'validate') {
    const filePath = args[1] || DEFAULT_REGISTRY_PATH;
    const loaded = loadRegistryFile(filePath);
    if (!loaded.ok) {
      const payload = { valid: false, error: loaded.error, filePath: loaded.filePath };
      return {
        exitCode: 1,
        stdout: asJson ? `${JSON.stringify(payload, null, 2)}\n` : '',
        stderr: asJson ? '' : `ERROR: ${loaded.error}\n`
      };
    }

    const report = validateRegistryDocument(loaded.data);
    if (asJson) {
      return {
        exitCode: report.valid ? 0 : 1,
        stdout: `${JSON.stringify({ filePath: loaded.filePath, ...report }, null, 2)}\n`,
        stderr: ''
      };
    }

    const lines = [
      `Registry Validation: ${report.valid ? 'PASS' : 'FAIL'}`,
      `File: ${loaded.filePath}`,
      `Systems: ${report.summary.systemsCount} | Agents: ${report.summary.agentsCount} | Approvals: ${report.summary.approvalsCount} | Audit Entries: ${report.summary.auditEntriesCount}`,
      `Errors: ${report.errors.length} | Warnings: ${report.warnings.length}`
    ];
    for (const err of report.errors) {
      lines.push(`  [ERROR] ${err.code} (${err.path}): ${err.message}`);
    }
    for (const warn of report.warnings) {
      lines.push(`  [WARN]  ${warn.code} (${warn.path}): ${warn.message}`);
    }
    return {
      exitCode: report.valid ? 0 : 1,
      stdout: `${lines.join('\n')}\n`,
      stderr: ''
    };
  }

  if (command === 'summary') {
    const filePath = args[1] || DEFAULT_REGISTRY_PATH;
    const loaded = loadRegistryFile(filePath);
    if (!loaded.ok) {
      return { exitCode: 1, stdout: '', stderr: `ERROR: ${loaded.error}\n` };
    }
    const validation = validateRegistryDocument(loaded.data);
    const metrics = computeRegistryMetrics(loaded.data);
    const payload = {
      filePath: loaded.filePath,
      valid: validation.valid,
      metrics
    };
    if (asJson) {
      return {
        exitCode: validation.valid ? 0 : 1,
        stdout: `${JSON.stringify(payload, null, 2)}\n`,
        stderr: ''
      };
    }
    const lines = [
      `AI Agent Governance Registry Summary (${loaded.data.registryName || 'Unnamed'})`,
      `  Connected Systems:          ${metrics.connectedSystems}`,
      `  Critical Systems:           ${metrics.criticalSystems}`,
      `  Elevated Access Systems:    ${metrics.elevatedAccessSystems}`,
      `  Systems Requiring Review:   ${metrics.systemsRequiringReview}`,
      `  Agents on Critical Systems: ${metrics.agentsOnCriticalSystems}`,
      `  Total Registered Agents:    ${metrics.totalAgents}`,
      `  Pending HITL Approvals:     ${metrics.pendingApprovals}`,
      `  Policy Compliance Score:    ${metrics.policyComplianceScore}%`
    ];
    return { exitCode: validation.valid ? 0 : 1, stdout: `${lines.join('\n')}\n`, stderr: '' };
  }

  if (command === 'check-agent') {
    const agentId = args[1];
    if (!agentId) {
      return { exitCode: 1, stdout: '', stderr: 'ERROR: check-agent requires an <agentId> argument.\n' };
    }
    const filePath = args[2] || DEFAULT_REGISTRY_PATH;
    const loaded = loadRegistryFile(filePath);
    if (!loaded.ok) {
      return { exitCode: 1, stdout: '', stderr: `ERROR: ${loaded.error}\n` };
    }
    const agent = (loaded.data.agents || []).find((a) => a.id === agentId);
    if (!agent) {
      return { exitCode: 1, stdout: '', stderr: `ERROR: Agent "${agentId}" not found.\n` };
    }
    const systemsById = new Map((loaded.data.systems || []).map((s) => [s.id, s]));
    const evaluation = evaluateRiskAndGate(agent, systemsById);
    if (asJson) {
      return {
        exitCode: evaluation.decision === 'BLOCKED_BOUNDARY_VIOLATION' ? 1 : 0,
        stdout: `${JSON.stringify(evaluation, null, 2)}\n`,
        stderr: ''
      };
    }
    const lines = [
      `Agent Evaluation: ${agent.name} (${agent.id})`,
      `  Decision:   ${evaluation.decision}`,
      `  Risk Score: ${evaluation.riskScore}/100`,
      `  Critical Systems: ${evaluation.connectedCriticalSystems.join(', ') || 'None'}`,
      `  Reasons:    ${evaluation.reasons.join(' | ')}`
    ];
    return {
      exitCode: evaluation.decision === 'BLOCKED_BOUNDARY_VIOLATION' ? 1 : 0,
      stdout: `${lines.join('\n')}\n`,
      stderr: ''
    };
  }

  return {
    exitCode: 1,
    stdout: '',
    stderr: `ERROR: Unknown command "${command}". Run with --help for usage.\n`
  };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const result = runCli(process.argv.slice(2));
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  process.exitCode = result.exitCode;
}
