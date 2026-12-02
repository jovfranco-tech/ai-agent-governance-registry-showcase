import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(ROOT, 'src', 'cli.mjs');
const SEED_PATH = path.join(ROOT, 'data', 'registry-seed.json');

describe('Governance Registry CLI Validator', () => {
  it('validates data/registry-seed.json with exit code 0 and JSON output', () => {
    const res = spawnSync(process.execPath, [CLI_PATH, 'validate', SEED_PATH, '--json'], {
      encoding: 'utf8'
    });
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.valid, true);
    assert.equal(parsed.summary.agentsCount, 12);
    assert.equal(parsed.summary.systemsCount, 12);
  });

  it('produces executive summary KPIs in JSON mode', () => {
    const res = spawnSync(process.execPath, [CLI_PATH, 'summary', SEED_PATH, '--json'], {
      encoding: 'utf8'
    });
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.valid, true);
    assert.equal(parsed.metrics.connectedSystems, 12);
    assert.equal(parsed.metrics.policyComplianceScore, 100);
  });

  it('evaluates a specific agent via check-agent subcommand', () => {
    const res = spawnSync(
      process.execPath,
      [CLI_PATH, 'check-agent', 'agt-edr-containment', SEED_PATH, '--json'],
      { encoding: 'utf8' }
    );
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.agentId, 'agt-edr-containment');
    assert.equal(parsed.decision, 'HUMAN_APPROVAL_REQUIRED');
  });

  it('exits non-zero when validating a boundary-violating temporary registry file', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-gov-cli-'));
    try {
      const badFile = path.join(tmpDir, 'bad-registry.json');
      const broken = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
      broken.agents[1].humanApprovalRequired = false;
      fs.writeFileSync(badFile, JSON.stringify(broken), 'utf8');

      const res = spawnSync(process.execPath, [CLI_PATH, 'validate', badFile, '--json'], {
        encoding: 'utf8'
      });
      assert.equal(res.status, 1);
      const parsed = JSON.parse(res.stdout);
      assert.equal(parsed.valid, false);
      assert.ok(parsed.errors.some((e) => e.code === 'BOUNDARY_POLICY_VIOLATION'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exits non-zero on missing registry file or unknown command', () => {
    const missing = spawnSync(process.execPath, [CLI_PATH, 'validate', 'does-not-exist.json'], {
      encoding: 'utf8'
    });
    assert.equal(missing.status, 1);

    const unknown = spawnSync(process.execPath, [CLI_PATH, 'unknown-cmd'], {
      encoding: 'utf8'
    });
    assert.equal(unknown.status, 1);
  });
});
