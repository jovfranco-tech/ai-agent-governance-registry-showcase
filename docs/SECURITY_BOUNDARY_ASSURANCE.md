# Security Boundary Assurance — `ai-agent-governance-registry-showcase`

## 1. Execution Scope & Trust Boundary

`ai-agent-governance-registry-showcase` is a **local-first, zero-dependency, synthetic-data interactive showcase and governance registry validator**.

- **Deployment Scope**: `COMPLETE_LOCAL_SCOPE_VERIFIED` (`gh_dep = 0`, loopback `127.0.0.1` default listener).
- **Commercial / Billing Scope**: `NOT_APPLICABLE_BY_PRODUCT_MODEL` (`isCommercialTarget = false`). Zero real-money payment processing, checkout flows, or billing SDKs exist in this repository.
- **Enterprise IAM & Data Scope**: Operates exclusively on synthetic sample records (`data/registry-seed.json`). It does not authenticate against production identity providers, store live credentials, or invoke external production APIs.

---

## 2. Implemented Security Controls

| Control ID | Security Domain | Enforcement Mechanism | Verification Evidence |
| :--- | :--- | :--- | :--- |
| `SEC-01` | Strict Content Security Policy | `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'` on all HTTP responses and HTML meta tag. Zero `unsafe-inline` or `unsafe-eval`. | `scripts/security-audit.mjs`, `tests/security-boundary.test.mjs` |
| `SEC-02` | DOM XSS Prevention | `public/index.html` has `0` inline `<script>` blocks and `0` `on*=` attributes; `public/app.js` renders exclusively via `document.createElement`, `document.createElementNS`, and `textContent` (`0` `innerHTML` assignments, `0` `eval`). `escapeHtml()` and `sanitizeText()` are provided in `src/governance-engine.js`. | `scripts/lint.mjs`, `tests/security-boundary.test.mjs` |
| `SEC-03` | Path Traversal & Null-Byte Defense | `src/server.mjs` rejects `..`, `%2e`, `%5c`, `%00`, backslashes, and canonical root escapes (`resolveSafeStaticPath`) before serving any static asset, returning `400`/`403` and never exposing repository source or manifest files. | `tests/security-boundary.test.mjs` |
| `SEC-04` | Prototype Pollution Defense | Both `src/cli.mjs` and `src/server.mjs` reject raw JSON payloads containing `__proto__`, `constructor`, or `prototype` keys via `hasRawForbiddenKeys()` and recursive `hasForbiddenKeys()`. | `tests/security-boundary.test.mjs` |
| `SEC-05` | Request Input & Resource Bounds | `POST /api/validate` and `POST /api/evaluate` enforce `Content-Type: application/json` (`415` otherwise), bounded body size (`256 KB`, `413` otherwise), and strict JSON parsing (`400` on malformed input). | `tests/security-boundary.test.mjs` |
| `SEC-06` | Browser Isolation & No-Payment Policy | Every HTTP response sends `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`. | `scripts/security-audit.mjs`, `tests/security-boundary.test.mjs` |
| `SEC-07` | Zero Hardcoded Secrets & PII | Static scan across all repository files plus runtime policy rejection (`SECRET_LEAK_DETECTED`) prevents credential patterns (`sk-`, `sk_live_`, `ghp_`, `AKIA`, private key blocks) from entering registry files. | `scripts/security-audit.mjs`, `tests/security-boundary.test.mjs` |
| `SEC-08` | Supply-Chain & CI Surface Minimization | Zero production npm dependencies (`dependencies: {}`, `0` production vulnerabilities under `npm audit --omit=dev`), `0` sourcemaps in `dist/`, and `0` active `.github/workflows/*.yml` files. | `npm audit --omit=dev`, `scripts/build.mjs`, `scripts/security-audit.mjs` |

---

## 3. Responsible AI & Governance Boundary Guardrails

- **Mandatory HITL on High-Risk Mutations**: `evaluateRiskAndGate()` and `validateRegistryDocument()` automatically flag `BLOCKED_BOUNDARY_VIOLATION` when any Critical-tier agent or Critical-system-connected agent requests `ReadWrite`, `Elevated`, or `Admin` permissions without `humanApprovalRequired: true`, or whenever `networkPolicy === 'UnrestrictedExternal'`.
- **Guarded Lifecycle Promotions**: `transitionAgentLifecycle()` blocks promotion of `High` or `Critical` agents directly to `Authorized` unless explicit HITL approval has been recorded.
- **Supervised Autonomy Disclaimer**: This local-first showcase demonstrates governance policy mechanics with deterministic synthetic data; production enterprise adoption requires backing IAM enforcement, signed immutable audit storage, and organizational policy review.
