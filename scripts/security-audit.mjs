#!/usr/bin/env node
/**
 * Zero-dependency security boundary audit script.
 * Verifies CSP headers, zero secrets, zero billing SDKs, zero active GH Actions, and zero prod deps.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SECURITY_HEADERS } from '../src/server.mjs';
import { containsSecretPattern, validateRegistryDocument } from '../src/governance-engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist']);

function collectTextFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTextFiles(full, out);
    } else if (/\.(js|mjs|json|html|css|md)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const checks = [];
const record = (name, passed, detail) => {
  checks.push({ name, passed, detail });
};

// 1. Zero production dependencies in package.json
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const prodDeps = Object.keys(pkg.dependencies || {});
record('ZERO_PROD_DEPS', prodDeps.length === 0, `dependencies count = ${prodDeps.length}`);

// 2. Zero active GitHub Actions workflows
const ghWorkflowsDir = path.join(ROOT, '.github', 'workflows');
const workflowFiles = fs.existsSync(ghWorkflowsDir)
  ? fs.readdirSync(ghWorkflowsDir).filter((f) => /\.ya?ml$/i.test(f))
  : [];
record('ZERO_GH_ACTIONS', workflowFiles.length === 0, `active workflows = ${workflowFiles.length}`);

// 3. Strict CSP without unsafe-inline or unsafe-eval
const csp = SECURITY_HEADERS['Content-Security-Policy'] || '';
const cspStrict =
  csp.includes("script-src 'self'") &&
  !csp.includes('unsafe-inline') &&
  !csp.includes('unsafe-eval') &&
  csp.includes("object-src 'none'");
record('STRICT_CSP_HEADER', cspStrict, csp);

// 4. Permissions-Policy explicitly disables payment=()
const permPolicy = SECURITY_HEADERS['Permissions-Policy'] || '';
record('PERMISSIONS_POLICY_NO_PAYMENT', permPolicy.includes('payment=()'), permPolicy);

// 5. Anti-clickjacking & MIME sniffing headers
record(
  'FRAME_AND_MIME_HEADERS',
  SECURITY_HEADERS['X-Frame-Options'] === 'DENY' &&
    SECURITY_HEADERS['X-Content-Type-Options'] === 'nosniff',
  'X-Frame-Options=DENY, X-Content-Type-Options=nosniff'
);

// 6. Zero hardcoded secrets across all tracked text files (excluding test fixtures intentionally testing secret detection)
const textFiles = collectTextFiles(ROOT);
const secretHits = [];
for (const file of textFiles) {
  const rel = path.relative(ROOT, file);
  if (rel.startsWith('tests' + path.sep)) continue;
  const content = fs.readFileSync(file, 'utf8');
  if (containsSecretPattern(content)) {
    secretHits.push(rel);
  }
}
record('ZERO_HARDCODED_SECRETS', secretHits.length === 0, `hits = ${secretHits.length}`);

// 7. Zero live billing/payment SDK imports
const billingHits = [];
for (const file of textFiles) {
  const rel = path.relative(ROOT, file);
  if (rel.endsWith('.md') || rel.startsWith('tests' + path.sep) || rel.startsWith('scripts' + path.sep)) continue;
  const content = fs.readFileSync(file, 'utf8');
  if (/\b(stripe|mercadopago|paypal|checkout\.sessions)\b/i.test(content)) {
    billingHits.push(rel);
  }
}
record('ZERO_LIVE_BILLING_SDKS', billingHits.length === 0, `billing hits = ${billingHits.length}`);

// 8. Seed registry validates cleanly with 0 errors
const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'registry-seed.json'), 'utf8'));
const seedReport = validateRegistryDocument(seed);
record(
  'SEED_REGISTRY_POLICY_VALID',
  seedReport.valid && seedReport.summary.blockedAgentsCount === 0,
  `valid=${seedReport.valid}, errors=${seedReport.errors.length}, blocked=${seedReport.summary.blockedAgentsCount}`
);

// 9. Public HTML has zero inline scripts or inline handlers
const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const htmlClean = !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html) && !/\bon[a-z]+\s*=/i.test(html);
record('HTML_CSP_SAFE', htmlClean, '0 inline scripts, 0 inline event handlers');

// 10. Public JS has zero innerHTML or eval usage
const appJs = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
const appClean = !/\.innerHTML\s*=/.test(appJs) && !/\beval\s*\(/.test(appJs);
record('DOM_XSS_SAFE_RENDERING', appClean, '0 innerHTML assignments, 0 eval calls');

const failed = checks.filter((c) => !c.passed);
for (const c of checks) {
  process.stdout.write(`[${c.passed ? 'PASS' : 'FAIL'}] ${c.name}: ${c.detail}\n`);
}

if (failed.length > 0) {
  process.stderr.write(`[SECURITY AUDIT FAIL] ${failed.length}/${checks.length} controls failed.\n`);
  process.exit(1);
}

process.stdout.write(`[SECURITY AUDIT PASS] ${checks.length}/${checks.length} security controls verified.\n`);
