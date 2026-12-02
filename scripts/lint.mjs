#!/usr/bin/env node
/**
 * Zero-dependency linter for JS/MJS/HTML/JSON across the repository.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist']);

function collectFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

const files = collectFiles(ROOT);
const errors = [];

const jsFiles = files.filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const jsonFiles = files.filter((f) => f.endsWith('.json'));

for (const file of jsFiles) {
  const rel = path.relative(ROOT, file);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (check.status !== 0) {
    errors.push(`Syntax error in ${rel}: ${check.stderr.trim()}`);
  }

  const content = fs.readFileSync(file, 'utf8');
  if (rel !== path.join('scripts', 'lint.mjs') && rel !== path.join('scripts', 'security-audit.mjs')) {
    if (/\beval\s*\(/.test(content) || /\bnew\s+Function\s*\(/.test(content)) {
      errors.push(`Forbidden dynamic code execution in ${rel}`);
    }
    if (!rel.startsWith('tests' + path.sep) && /\.innerHTML\s*=/.test(content)) {
      errors.push(`Forbidden innerHTML assignment in ${rel}`);
    }
    if (/\bdocument\.write\s*\(/.test(content)) {
      errors.push(`Forbidden document.write call in ${rel}`);
    }
  }
  if (/^(<{7}|={7}|>{7})/m.test(content)) {
    errors.push(`Unresolved merge conflict marker in ${rel}`);
  }
}

for (const file of htmlFiles) {
  const rel = path.relative(ROOT, file);
  const content = fs.readFileSync(file, 'utf8');
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(content)) {
    errors.push(`Forbidden inline <script> tag in ${rel}`);
  }
  if (/\bon[a-z]+\s*=/i.test(content)) {
    errors.push(`Forbidden inline event handler attribute in ${rel}`);
  }
}

for (const file of jsonFiles) {
  const rel = path.relative(ROOT, file);
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in ${rel}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (errors.length > 0) {
  for (const err of errors) {
    process.stderr.write(`[LINT FAIL] ${err}\n`);
  }
  process.exit(1);
}

process.stdout.write(
  `[LINT PASS] Checked ${jsFiles.length} JS/MJS, ${htmlFiles.length} HTML, and ${jsonFiles.length} JSON files with 0 errors.\n`
);
