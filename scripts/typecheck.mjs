#!/usr/bin/env node
/**
 * Zero-dependency static contract & JSDoc type verifier.
 * Verifies exported module signatures, relative import integrity, and JSDoc annotations.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as engine from '../src/governance-engine.js';
import * as cli from '../src/cli.mjs';
import * as server from '../src/server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const errors = [];

const expectedEngineExports = {
  LIFECYCLE_STATES: 'object',
  RISK_TIERS: 'object',
  ACCESS_LEVELS: 'object',
  NETWORK_POLICIES: 'object',
  APPROVAL_STATUSES: 'object',
  VALID_TRANSITIONS: 'object',
  escapeHtml: 'function',
  sanitizeText: 'function',
  hasForbiddenKeys: 'function',
  hasRawForbiddenKeys: 'function',
  containsSecretPattern: 'function',
  evaluateRiskAndGate: 'function',
  validateRegistryDocument: 'function',
  computeRegistryMetrics: 'function',
  filterAgents: 'function',
  transitionAgentLifecycle: 'function',
  resolveApprovalRequest: 'function'
};

for (const [name, expectedType] of Object.entries(expectedEngineExports)) {
  if (typeof engine[name] !== expectedType) {
    errors.push(`src/governance-engine.js export "${name}" expected ${expectedType}, got ${typeof engine[name]}`);
  }
}

if (typeof cli.loadRegistryFile !== 'function' || typeof cli.runCli !== 'function') {
  errors.push('src/cli.mjs missing expected exported functions (loadRegistryFile, runCli).');
}

if (
  typeof server.createShowcaseServer !== 'function' ||
  typeof server.resolveSafeStaticPath !== 'function' ||
  typeof server.SECURITY_HEADERS !== 'object'
) {
  errors.push('src/server.mjs missing expected exports.');
}

// Verify JSDoc annotations exist for all exported functions in src/governance-engine.js
const engineSource = fs.readFileSync(path.join(ROOT, 'src', 'governance-engine.js'), 'utf8');
const exportedFns = [...engineSource.matchAll(/export function (\w+)\(/g)].map((m) => m[1]);
const jsdocBlocks = engineSource.match(/\/\*\*[\s\S]*?@returns[\s\S]*?\*\//g) || [];
if (jsdocBlocks.length < exportedFns.length) {
  errors.push(
    `Expected at least ${exportedFns.length} JSDoc @returns annotations in src/governance-engine.js, found ${jsdocBlocks.length}.`
  );
}

// Verify relative ESM imports resolve on disk
const moduleFiles = [
  'src/governance-engine.js',
  'src/cli.mjs',
  'src/server.mjs',
  'public/app.js',
  'scripts/build.mjs',
  'scripts/lint.mjs',
  'scripts/security-audit.mjs'
];

for (const rel of moduleFiles) {
  const fullPath = path.join(ROOT, rel);
  const src = fs.readFileSync(fullPath, 'utf8');
  const imports = [...src.matchAll(/from\s+['"](\.\.?\/[^'"]+|\/src\/[^'"]+)['"]/g)];
  for (const match of imports) {
    const spec = match[1];
    const target = spec.startsWith('/src/')
      ? path.join(ROOT, spec.slice(1))
      : path.resolve(path.dirname(fullPath), spec);
    if (!fs.existsSync(target)) {
      errors.push(`Broken ESM import "${spec}" in ${rel} (resolved: ${target})`);
    }
  }
}

if (errors.length > 0) {
  for (const err of errors) {
    process.stderr.write(`[TYPECHECK FAIL] ${err}\n`);
  }
  process.exit(1);
}

process.stdout.write(
  `[TYPECHECK PASS] Verified ${Object.keys(expectedEngineExports).length} engine exports, ${exportedFns.length} JSDoc contracts, and ${moduleFiles.length} ESM module graphs.\n`
);
