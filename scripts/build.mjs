#!/usr/bin/env node
/**
 * Deterministic zero-dependency build script.
 * Validates registry seed, assembles dist/ bundle (0 sourcemaps), and writes SHA-256 build manifest.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeRegistryMetrics, validateRegistryDocument } from '../src/governance-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const seedPath = path.join(ROOT, 'data', 'registry-seed.json');
const seedDoc = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
const report = validateRegistryDocument(seedDoc);
if (!report.valid) {
  process.stderr.write(`[BUILD FAIL] Seed registry validation failed (${report.errors.length} errors).\n`);
  process.exit(1);
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'src'), { recursive: true });
fs.mkdirSync(path.join(DIST, 'data'), { recursive: true });
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });

const copyPlan = [
  ['public/index.html', 'index.html'],
  ['public/styles.css', 'styles.css'],
  ['public/app.js', 'app.js'],
  ['src/governance-engine.js', 'src/governance-engine.js'],
  ['data/registry-seed.json', 'data/registry-seed.json'],
  ['assets/agent-registry-overview.webp', 'assets/agent-registry-overview.webp']
];

const artifacts = [];

for (const [srcRel, dstRel] of copyPlan) {
  const srcFull = path.join(ROOT, srcRel);
  const dstFull = path.join(DIST, dstRel);
  fs.copyFileSync(srcFull, dstFull);
  const bytes = fs.readFileSync(dstFull);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  artifacts.push({ path: dstRel, bytes: bytes.length, sha256 });
}

// Verify zero sourcemaps in dist/
const sourcemaps = artifacts.filter((a) => a.path.endsWith('.map'));
if (sourcemaps.length > 0) {
  process.stderr.write(`[BUILD FAIL] Found ${sourcemaps.length} sourcemaps in dist/.\n`);
  process.exit(1);
}

const metrics = computeRegistryMetrics(seedDoc);
const manifest = {
  package: 'ai-agent-governance-registry-showcase',
  version: '1.0.0',
  mode: 'LOCAL_SHOWCASE_SYNTHETIC',
  sourcemapCount: 0,
  seedSummary: report.summary,
  metrics: {
    connectedSystems: metrics.connectedSystems,
    criticalSystems: metrics.criticalSystems,
    totalAgents: metrics.totalAgents,
    policyComplianceScore: metrics.policyComplianceScore
  },
  artifacts
};

fs.writeFileSync(path.join(DIST, 'build-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

process.stdout.write(
  `[BUILD PASS] Built ${artifacts.length} deterministic assets into dist/ (0 sourcemaps, policy score ${metrics.policyComplianceScore}%).\n`
);
