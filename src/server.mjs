#!/usr/bin/env node
/**
 * AI Agent Governance Registry — Local-First Zero-Dependency HTTP Showcase Server
 *
 * Serves the CSP-hardened interactive UI and deterministic validation APIs strictly
 * on loopback (127.0.0.1 by default), with path-traversal protection and zero billing/IAM side effects.
 */

import fs from 'node:fs';
import http from 'node:http';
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
const REPO_ROOT = path.resolve(__dirname, '..');

const MAX_BODY_BYTES = 256 * 1024;

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Resource-Policy': 'same-origin'
});

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
});

/**
 * Applies strict security headers and writes a JSON response.
 * @param {http.ServerResponse} res
 * @param {number} statusCode
 * @param {Record<string, unknown>} payload
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

/**
 * Safely reads a bounded JSON request body.
 * @param {http.IncomingMessage} req
 * @returns {Promise<{ ok: boolean, statusCode?: number, error?: string, data?: unknown }>}
 */
function readJsonBody(req) {
  return new Promise((resolve) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      resolve({ ok: false, statusCode: 415, error: 'Content-Type must be application/json.' });
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true;
        resolve({ ok: false, statusCode: 413, error: 'Request payload exceeds 256 KB limit.' });
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (hasRawForbiddenKeys(raw)) {
        resolve({
          ok: false,
          statusCode: 400,
          error: 'Prohibited prototype-pollution keys detected in JSON body.'
        });
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolve({ ok: true, data: parsed });
      } catch {
        resolve({ ok: false, statusCode: 400, error: 'Malformed JSON body.' });
      }
    });

    req.on('error', () => {
      if (!aborted) {
        aborted = true;
        resolve({ ok: false, statusCode: 400, error: 'Error reading request stream.' });
      }
    });
  });
}

/**
 * Resolves a request pathname safely inside an allowed root directory.
 * Rejects traversal attempts (`..`, encoded dots, null bytes, backslashes, or root escapes).
 * @param {string} rawUrlPath
 * @param {string} allowedRoot
 * @returns {{ ok: boolean, statusCode?: number, filePath?: string }}
 */
export function resolveSafeStaticPath(rawUrlPath, allowedRoot) {
  if (typeof rawUrlPath !== 'string' || rawUrlPath.includes('\0') || rawUrlPath.includes('\\')) {
    return { ok: false, statusCode: 400 };
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawUrlPath);
  } catch {
    return { ok: false, statusCode: 400 };
  }

  if (
    decoded.includes('\0') ||
    decoded.includes('\\') ||
    decoded.split('/').some((seg) => seg === '..' || seg === '.')
  ) {
    return { ok: false, statusCode: 403 };
  }

  const normalized = decoded === '/' ? '/index.html' : decoded;
  const relativePath = normalized.replace(/^\/+/, '');
  const rootCanonical = path.resolve(allowedRoot);
  const candidate = path.resolve(rootCanonical, relativePath);

  if (candidate !== rootCanonical && !candidate.startsWith(`${rootCanonical}${path.sep}`)) {
    return { ok: false, statusCode: 403 };
  }

  return { ok: true, filePath: candidate };
}

/**
 * Creates the local-first showcase HTTP server instance.
 * @param {{ staticDir?: string, registryPath?: string, repoRoot?: string }} [options]
 * @returns {http.Server}
 */
export function createShowcaseServer(options = {}) {
  const repoRoot = path.resolve(options.repoRoot || REPO_ROOT);
  const distDir = path.join(repoRoot, 'dist');
  const publicDir = path.join(repoRoot, 'public');
  const staticDir = path.resolve(
    options.staticDir || (fs.existsSync(path.join(distDir, 'index.html')) ? distDir : publicDir)
  );
  const registryPath = path.resolve(
    options.registryPath || path.join(repoRoot, 'data', 'registry-seed.json')
  );

  const seedRegistry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));

  const mountPoints = [
    { prefix: '/src/', root: path.join(repoRoot, 'src') },
    { prefix: '/data/', root: path.join(repoRoot, 'data') },
    { prefix: '/assets/', root: path.join(repoRoot, 'assets') }
  ];

  return http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const rawUrl = req.url || '/';

    // Reject obvious traversal markers before URL normalization can collapse "/../" segments.
    const rawPathPart = rawUrl.split('?')[0];
    if (
      rawPathPart.includes('..') ||
      /%2e/i.test(rawPathPart) ||
      /%5c/i.test(rawPathPart) ||
      /%00/i.test(rawPathPart) ||
      rawPathPart.includes('\\')
    ) {
      sendJson(res, 403, { error: 'Forbidden path sequence.' });
      return;
    }

    let pathname;
    try {
      pathname = new URL(rawUrl, 'http://127.0.0.1').pathname;
    } catch {
      sendJson(res, 400, { error: 'Invalid request URL.' });
      return;
    }

    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, {
          status: 'ok',
          service: 'ai-agent-governance-registry-showcase',
          mode: 'LOCAL_SHOWCASE_SYNTHETIC',
          billingEnabled: false,
          liveEnterpriseIam: false,
          version: '1.0.0'
        });
        return;
      }

      if (pathname === '/api/registry' && method === 'GET') {
        const validation = validateRegistryDocument(seedRegistry);
        const metrics = computeRegistryMetrics(seedRegistry);
        sendJson(res, 200, {
          registry: seedRegistry,
          metrics,
          validation
        });
        return;
      }

      if (pathname === '/api/validate' && method === 'POST') {
        const parsed = await readJsonBody(req);
        if (!parsed.ok) {
          sendJson(res, parsed.statusCode || 400, { error: parsed.error });
          return;
        }
        const report = validateRegistryDocument(parsed.data);
        const metrics = report.valid ? computeRegistryMetrics(/** @type {Record<string, any>} */ (parsed.data)) : null;
        sendJson(res, 200, { ...report, metrics });
        return;
      }

      if (pathname === '/api/evaluate' && method === 'POST') {
        const parsed = await readJsonBody(req);
        if (!parsed.ok) {
          sendJson(res, parsed.statusCode || 400, { error: parsed.error });
          return;
        }
        const payload = /** @type {Record<string, any>} */ (parsed.data);
        if (!payload || typeof payload !== 'object' || !payload.agent) {
          sendJson(res, 400, { error: 'Body must contain an "agent" object.' });
          return;
        }
        const systemsList = Array.isArray(payload.systems) ? payload.systems : seedRegistry.systems;
        const systemsById = new Map(systemsList.map((s) => [s.id, s]));
        const evaluation = evaluateRiskAndGate(payload.agent, systemsById);
        sendJson(res, 200, evaluation);
        return;
      }

      sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed for static showcase assets.' });
      return;
    }

    let resolvedResult = resolveSafeStaticPath(pathname, staticDir);
    let candidatePath = resolvedResult.ok ? resolvedResult.filePath : null;

    // Fallback to controlled source/data/assets mount points when running directly from public/
    if (candidatePath && !fs.existsSync(candidatePath)) {
      for (const mount of mountPoints) {
        if (pathname.startsWith(mount.prefix)) {
          const subPath = pathname.slice(mount.prefix.length - 1);
          const mountCheck = resolveSafeStaticPath(subPath, mount.root);
          if (!mountCheck.ok) {
            sendJson(res, mountCheck.statusCode || 403, { error: 'Forbidden path.' });
            return;
          }
          candidatePath = mountCheck.filePath;
          break;
        }
      }
    }

    if (!resolvedResult.ok || !candidatePath) {
      sendJson(res, resolvedResult.statusCode || 403, { error: 'Forbidden path.' });
      return;
    }

    if (!fs.existsSync(candidatePath) || !fs.statSync(candidatePath).isFile()) {
      sendJson(res, 404, { error: 'Asset not found.' });
      return;
    }

    const ext = path.extname(candidatePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = fs.readFileSync(candidatePath);

    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      'Content-Length': content.length
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    res.end(content);
  });
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.HOST || '127.0.0.1';
  const server = createShowcaseServer();
  server.listen(port, host, () => {
    process.stdout.write(
      `AI Agent Governance Registry Showcase running at http://${host}:${port} (Demo Mode · Synthetic Data)\n`
    );
  });
}
