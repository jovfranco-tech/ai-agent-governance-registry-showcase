import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  containsSecretPattern,
  escapeHtml,
  hasForbiddenKeys,
  hasRawForbiddenKeys,
  sanitizeText,
  validateRegistryDocument
} from '../src/governance-engine.js';
import { createShowcaseServer, resolveSafeStaticPath } from '../src/server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SEED_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'registry-seed.json'), 'utf8'));

function rawHttpRequest(port, method, rawPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: rawPath,
        headers
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );
    req.on('error', reject);
    if (body !== null) {
      req.write(body);
    }
    req.end();
  });
}

describe('Security Boundary — XSS, Secrets, CSP & Prototype Pollution', () => {
  it('neutralizes XSS payloads with escapeHtml and strips control chars with sanitizeText', () => {
    const payload = '<img src=x onerror="alert(1)"> & \'script\'';
    const escaped = escapeHtml(payload);
    assert.equal(escaped.includes('<'), false);
    assert.equal(escaped.includes('>'), false);
    assert.match(escaped, /&lt;img/);
    assert.match(escaped, /&quot;alert\(1\)&quot;/);

    const noisy = '  hello\u0000\u0007world  ';
    assert.equal(sanitizeText(noisy), 'helloworld');
  });

  it('detects and blocks secret-like patterns in registry payloads', () => {
    const syntheticApiKey = ['sk', 'live', '1234567890abcdef'].join('_');
    assert.equal(containsSecretPattern(syntheticApiKey), true);

    const leaked = structuredClone(SEED_DOC);
    leaked.agents[0].description = `Uses ${syntheticApiKey} token`;
    const report = validateRegistryDocument(leaked);
    assert.equal(report.valid, false);
    assert.ok(report.errors.some((e) => e.code === 'SECRET_LEAK_DETECTED'));
  });

  it('blocks prototype-pollution keys in both raw JSON and parsed objects', () => {
    const rawAttack = '{"__proto__":{"polluted":true}}';
    assert.equal(hasRawForbiddenKeys(rawAttack), true);

    const objAttack = { constructor: { prototype: {} } };
    assert.equal(hasForbiddenKeys(objAttack), true);
  });

  it('enforces zero inline scripts, zero inline event handlers, and zero innerHTML in public UI', () => {
    const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const appJs = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');

    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false);
    assert.equal(/\bon[a-z]+\s*=/i.test(html), false);
    assert.equal(/\.innerHTML\s*=/.test(appJs), false);
    assert.equal(/\beval\s*\(/.test(appJs), false);
  });

  it('enforces zero active GitHub Actions workflows in repository', () => {
    const wfDir = path.join(ROOT, '.github', 'workflows');
    const count = fs.existsSync(wfDir)
      ? fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/i.test(f)).length
      : 0;
    assert.equal(count, 0);
  });

  it('rejects directory traversal in resolveSafeStaticPath unit checks', () => {
    const root = path.join(ROOT, 'public');
    assert.equal(resolveSafeStaticPath('/../package.json', root).ok, false);
    assert.equal(resolveSafeStaticPath('/%2e%2e/package.json', root).ok, false);
    assert.equal(resolveSafeStaticPath('/..\\package.json', root).ok, false);
    assert.equal(resolveSafeStaticPath('/index.html\0.png', root).ok, false);
    assert.equal(resolveSafeStaticPath('/index.html', root).ok, true);
  });
});

describe('Security Boundary — HTTP Traversal, Headers & Input Guards', () => {
  let server;
  let port;

  before(async () => {
    server = createShowcaseServer({ repoRoot: ROOT });
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        port = server.address().port;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('blocks path traversal probes via raw HTTP requests and never leaks package.json or README', async () => {
    const probes = [
      '/../package.json',
      '/%2e%2e/package.json',
      '/..%5cpackage.json',
      '/assets/../../README.md',
      '/%00index.html'
    ];
    for (const probe of probes) {
      const res = await rawHttpRequest(port, 'GET', probe);
      assert.ok([400, 403, 404].includes(res.status), `Expected 4xx for ${probe}, got ${res.status}`);
      assert.equal(res.body.includes('"scripts"'), false, `Leaked package.json on ${probe}`);
    }
  });

  it('returns strict CSP, X-Frame-Options, nosniff, and Permissions-Policy payment=() headers', async () => {
    const res = await rawHttpRequest(port, 'GET', '/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-security-policy'], /script-src 'self'/);
    assert.equal(res.headers['content-security-policy'].includes('unsafe-inline'), false);
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.match(res.headers['permissions-policy'], /payment=\(\)/);
  });

  it('rejects prototype-pollution JSON, wrong Content-Type, and oversized payloads on /api/validate', async () => {
    const protoRes = await rawHttpRequest(
      port,
      'POST',
      '/api/validate',
      { 'Content-Type': 'application/json' },
      '{"__proto__":{"admin":true}}'
    );
    assert.equal(protoRes.status, 400);

    const wrongType = await rawHttpRequest(
      port,
      'POST',
      '/api/validate',
      { 'Content-Type': 'text/plain' },
      '{}'
    );
    assert.equal(wrongType.status, 415);

    const oversized = await rawHttpRequest(
      port,
      'POST',
      '/api/validate',
      { 'Content-Type': 'application/json' },
      JSON.stringify({ padding: 'x'.repeat(300 * 1024) })
    );
    assert.equal(oversized.status, 413);
  });
});
