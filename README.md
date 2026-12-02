# AI Agent Governance Registry — Local Interactive Showcase & Policy Validator

<p align="center">
  <img src="assets/agent-registry-overview.webp" alt="AI Agent Governance Registry — Connected Systems Map & Agent Detail Overview" width="840" style="border-radius: 8px; margin-bottom: 16px;" />
</p>

<p align="center">
  <strong>Autonomous Agent Inventory, Risk Classification, Human-in-the-Loop Control Gates & Schema Validator</strong><br />
  Zero-Dependency Local-First Executive Showcase & Governance Policy Engine
</p>

<p align="center">
  <a href="https://ai-governance-registry.vercel.app/"><strong>External Portfolio Preview</strong></a> •
  <a href="https://www.jovanfranco.com"><strong>Website & Executive Insights</strong></a> •
  <a href="https://github.com/jovfranco-tech"><strong>GitHub Profile</strong></a>
</p>

---

## Executive Overview

The **AI Agent Governance Registry Showcase** is a self-contained, zero-dependency, local-first interactive web application and CLI policy validator for governing autonomous AI agents, multi-agent orchestrations, and tool-calling workflows.

It demonstrates and enforces four enterprise AI governance pillars using deterministic synthetic data (`Demo Mode · Synthetic Data`):
1. **Centralized Agent Inventory & Lifecycle Ownership** (`Draft`, `Evaluation`, `Authorized`, `Suspended`, `Decommissioned`).
2. **Risk Tiering & Permission Boundary Validation** (`Low`, `Medium`, `High`, `Critical`; read/write/elevated/admin scopes, API rate caps, and egress policies).
3. **Human-in-the-Loop (HITL) Approval Gates & Audit Ledger** blocking unapproved promotion of high-impact agents and recording every decision.
4. **Connected System Dependency Mapping** across 12 representative enterprise domains (`CRM`, `ITSM`, `Knowledge Base`, `SharePoint / M365`, `SIEM`, `EDR`, `Identity Platform`, `ERP`, `Data Platform`, `HRIS / ATS`, `Document Mgmt`, `Procurement Platform`).

> [!NOTE]
> **Local-First Synthetic Showcase Scope (`COMPLETE_LOCAL_SCOPE_VERIFIED`)**:
> This application executes locally on Node.js (`>=20`) with zero external runtime dependencies and deterministic synthetic data (`data/registry-seed.json`). It does not connect to production IAM systems, store live credentials, or implement commercial B2B SaaS billing (`NOT_APPLICABLE_BY_PRODUCT_MODEL`).

---

## High-Level System Architecture

```mermaid
flowchart TD
    A["Agent Registration & Tool Inventory"] --> B{"Deterministic Risk & Policy Engine"}
    B -->|"Low / Medium Read-Only"| C["AUTO_PERMITTED"]
    B -->|"High / Critical / Mutating"| D["HUMAN_APPROVAL_REQUIRED"]
    B -->|"Unrestricted Egress / Unprotected Critical Write"| E["BLOCKED_BOUNDARY_VIOLATION"]
    C --> F["Lifecycle State Management"]
    D --> F
    F --> G["Structured Audit & Escalation Ledger"]
    G --> H["Interactive Local Showcase UI & Validator CLI"]
```

---

## Repository Structure

| Path | Role |
| :--- | :--- |
| `src/governance-engine.js` | Isomorphic zero-dependency domain, schema validation, risk/HITL gate, and lifecycle engine |
| `src/cli.mjs` | Executable governance registry CLI (`validate`, `summary`, `check-agent`) |
| `src/server.mjs` | Loopback (`127.0.0.1`) HTTP showcase server with strict CSP, path-traversal guards, and JSON validation APIs |
| `public/` | CSP-safe interactive executive dashboard (`index.html`, `styles.css`, `app.js` — 0 inline scripts, 0 `innerHTML`) |
| `data/registry-seed.json` | Deterministic synthetic dataset (12 systems, 12 AI agents, 4 HITL approval records, 4 audit events) |
| `scripts/` | Zero-dependency `lint.mjs`, `typecheck.mjs`, `security-audit.mjs`, and `build.mjs` toolchain |
| `tests/` | Automated `node --test` suite (unit, security/XSS/path-traversal, CLI, and loopback HTTP E2E) |
| `docs/AEAS_CORE_01_ACCEPTANCE_BRIEF.md` | AEAS `CORE-01` acceptance brief and requirements reconciliation (`REQ-0019`–`REQ-0021`) |
| `docs/SECURITY_BOUNDARY_ASSURANCE.md` | Security boundary model, CSP/XSS/traversal guarantees, and non-commercial scope attestation |

---

## Quick Start (Local Execution & Verification)

Requires **Node.js 20+** (zero `npm install` packages required; `0` production dependencies).

```bash
# 1. Validate the synthetic governance registry via CLI
npm run validate
npm run summary

# 2. Run the full quality, security, build, and automated test suite
npm run lint
npm run typecheck
npm run audit:security
npm run build
npm test

# 3. Launch the local interactive showcase on http://127.0.0.1:4173
npm start
```

### CLI Examples

```bash
# Validate any registry JSON document (exits 0 on pass, 1 on policy/schema violation)
node src/cli.mjs validate data/registry-seed.json --json

# Print executive KPI summary
node src/cli.mjs summary data/registry-seed.json

# Evaluate a specific agent's risk score and HITL gate verdict
node src/cli.mjs check-agent agt-edr-containment data/registry-seed.json
```

### Local HTTP API Endpoints (`127.0.0.1:4173`)

- `GET /` — Interactive CSP-hardened executive showcase UI
- `GET /api/health` — Local synthetic showcase health & boundary flags (`billingEnabled: false`)
- `GET /api/registry` — Full seeded registry, computed KPIs, and schema validation status
- `POST /api/validate` — Validates submitted registry JSON against schema and permission boundaries
- `POST /api/evaluate` — Evaluates an agent definition and returns deterministic HITL control verdict

---

## Security & Responsible AI Posture

See [docs/SECURITY_BOUNDARY_ASSURANCE.md](docs/SECURITY_BOUNDARY_ASSURANCE.md) and [docs/AEAS_CORE_01_ACCEPTANCE_BRIEF.md](docs/AEAS_CORE_01_ACCEPTANCE_BRIEF.md):
- **Strict CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`)** with zero inline scripts and zero `innerHTML` DOM rendering.
- **Path Traversal & Prototype Pollution Guards** validated by automated security tests.
- **Zero Production Dependencies & Zero Vulnerabilities** (`npm audit --omit=dev` = `0` vulnerabilities).
- **Supervised Autonomy**: High/Critical agents cannot bypass Human-in-the-Loop approval gates.

---

## Intellectual Property & Licensing

© Jovan Franco. All Rights Reserved.  
This repository is provided strictly as a portfolio showcase and local governance validator prototype. Reproduction, redistribution, or commercial use of this material without prior written consent is strictly prohibited.

## Repository consolidation (2026-11-25)

Historical branch artifacts recovered during repository consolidation remain archived under [docs/history/recovered-20261125/](docs/history/recovered-20261125/INDEX.md).
