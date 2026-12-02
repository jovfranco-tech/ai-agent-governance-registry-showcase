import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createShowcaseServer } from '../src/server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SEED_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'registry-seed.json'), 'utf8'));

describe('Loopback HTTP E2E — Interactive Showcase & Validation API', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = createShowcaseServer({ repoRoot: ROOT });
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('renders the interactive showcase HTML and serves all static modules cleanly', async () => {
    const indexRes = await fetch(`${baseUrl}/`);
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.headers.get('content-type'), /text\/html/);
    const html = await indexRes.text();
    assert.match(html, /AI Agent Governance Registry/);
    assert.match(html, /Demo Mode · Synthetic Data/);
    assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);

    const assetChecks = [
      ['/styles.css', /text\/css/],
      ['/app.js', /text\/javascript/],
      ['/src/governance-engine.js', /text\/javascript/],
      ['/data/registry-seed.json', /application\/json/],
      ['/assets/agent-registry-overview.webp', /image\/webp/]
    ];
    for (const [assetPath, expectedMime] of assetChecks) {
      const res = await fetch(`${baseUrl}${assetPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      assert.match(res.headers.get('content-type') || '', expectedMime);
    }
  });

  it('reports local synthetic non-billing health at GET /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'ok');
    assert.equal(data.mode, 'LOCAL_SHOWCASE_SYNTHETIC');
    assert.equal(data.billingEnabled, false);
    assert.equal(data.liveEnterpriseIam, false);
  });

  it('serves the full seeded registry, metrics, and passing validation at GET /api/registry', async () => {
    const res = await fetch(`${baseUrl}/api/registry`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.validation.valid, true);
    assert.equal(data.registry.agents.length, 12);
    assert.equal(data.registry.systems.length, 12);
    assert.equal(data.metrics.policyComplianceScore, 100);
  });

  it('validates both clean and boundary-violating documents via POST /api/validate', async () => {
    const okRes = await fetch(`${baseUrl}/api/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SEED_DOC)
    });
    assert.equal(okRes.status, 200);
    const okData = await okRes.json();
    assert.equal(okData.valid, true);
    assert.equal(okData.errors.length, 0);

    const invalidDoc = structuredClone(SEED_DOC);
    invalidDoc.agents[1].humanApprovalRequired = false;
    invalidDoc.agents[1].networkPolicy = 'UnrestrictedExternal';

    const failRes = await fetch(`${baseUrl}/api/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(invalidDoc)
    });
    assert.equal(failRes.status, 200);
    const failData = await failRes.json();
    assert.equal(failData.valid, false);
    assert.ok(failData.errors.some((e) => e.code === 'BOUNDARY_POLICY_VIOLATION'));
  });

  it('evaluates agent risk and HITL control gates via POST /api/evaluate', async () => {
    const res = await fetch(`${baseUrl}/api/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agent: {
          id: 'agt-test-probe',
          riskTier: 'Critical',
          accessLevel: 'Elevated',
          networkPolicy: 'InternalOnly',
          humanApprovalRequired: false,
          connectedSystemIds: ['sys-erp']
        }
      })
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.decision, 'BLOCKED_BOUNDARY_VIOLATION');
    assert.ok(data.connectedCriticalSystems.includes('ERP'));
  });

  it('returns 404 for unknown API routes and 405 for unsupported static methods', async () => {
    const notFound = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFound.status, 404);

    const methodNotAllowed = await fetch(`${baseUrl}/index.html`, { method: 'DELETE' });
    assert.equal(methodNotAllowed.status, 405);
  });
});
