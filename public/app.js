/**
 * AI Agent Governance Registry — CSP-Safe Interactive Showcase Controller
 * Zero inline scripts, zero innerHTML assignments, deterministic synthetic state.
 */

import {
  LIFECYCLE_STATES,
  RISK_TIERS,
  VALID_TRANSITIONS,
  computeRegistryMetrics,
  evaluateRiskAndGate,
  filterAgents,
  hasRawForbiddenKeys,
  resolveApprovalRequest,
  transitionAgentLifecycle,
  validateRegistryDocument
} from '/src/governance-engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const VIEW_META = {
  systems: {
    eyebrow: 'PLATFORM',
    title: 'Connected Systems Map',
    description:
      'Systems connected to AI agents — criticality, permission exposure, and domain dependencies.'
  },
  inventory: {
    eyebrow: 'REGISTRY',
    title: 'Agent Inventory & Lifecycle',
    description:
      'Centralized autonomous agent ownership, risk tiering, permission boundaries, and HITL transitions.'
  },
  approvals: {
    eyebrow: 'OVERSIGHT',
    title: 'Human Approval Gates',
    description:
      'Mandatory human-in-the-loop review queue for High/Critical agent promotions and policy exceptions.'
  },
  validator: {
    eyebrow: 'POLICY ENGINE',
    title: 'Schema & Policy Validator',
    description:
      'Deterministic JSON registry validation enforcing ownership, system references, and HITL boundaries.'
  },
  audit: {
    eyebrow: 'ACCOUNTABILITY',
    title: 'Audit & Escalation Ledger',
    description:
      'Append-only synthetic governance log capturing approvals, suspensions, and lifecycle decisions.'
  }
};

const state = {
  seedDoc: null,
  doc: null,
  activeView: 'systems',
  searchQuery: '',
  filterRisk: 'ALL',
  filterLifecycle: 'ALL',
  filterSystemId: 'ALL',
  selectedAgentId: null,
  feedback: null,
  validatorText: '',
  validatorReport: null
};

/**
 * Helper to create an HTML element safely without innerHTML.
 * @param {string} tag
 * @param {Record<string, string>} [attrs]
 * @param {Array<Node | string>} [children]
 * @returns {HTMLElement}
 */
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') {
      node.className = v;
    } else {
      node.setAttribute(k, v);
    }
  }
  for (const child of children) {
    if (typeof child === 'string') {
      node.appendChild(document.createTextNode(child));
    } else if (child) {
      node.appendChild(child);
    }
  }
  return node;
}

/**
 * Helper to create an SVG element safely.
 * @param {string} tag
 * @param {Record<string, string | number>} [attrs]
 * @returns {SVGElement}
 */
function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function pillClass(value) {
  return `pill ${String(value || '').toLowerCase().replace(/[^a-z]/g, '')}`;
}

function renderKpis(metrics) {
  const kpiGrid = document.getElementById('kpi-grid');
  const cards = [
    { label: 'Connected Systems', value: metrics.connectedSystems, tone: 'medium' },
    { label: 'Critical Systems', value: metrics.criticalSystems, tone: 'critical' },
    { label: 'Elevated Access', value: metrics.elevatedAccessSystems, tone: 'high' },
    { label: 'Requires Review', value: metrics.systemsRequiringReview, tone: 'high' },
    { label: 'Agents on Critical', value: metrics.agentsOnCriticalSystems, tone: 'critical' },
    { label: 'Pending HITL Gates', value: metrics.pendingApprovals, tone: 'low' }
  ];

  const nodes = cards.map((item) =>
    el('article', { className: `kpi-card ${item.tone}` }, [
      el('div', { className: 'kpi-label' }, [item.label]),
      el('div', { className: 'kpi-value' }, [String(item.value)])
    ])
  );
  kpiGrid.replaceChildren(...nodes);

  const badge = document.getElementById('compliance-badge');
  badge.textContent = `Policy Score: ${metrics.policyComplianceScore}%`;

  const pendingBadge = document.getElementById('nav-pending-count');
  pendingBadge.textContent = String(metrics.pendingApprovals);
}

function renderNetworkSvg(systems) {
  const svg = svgEl('svg', {
    class: 'network-svg',
    viewBox: '0 0 680 360',
    role: 'img',
    'aria-label': 'Connected enterprise systems hub-and-spoke dependency map'
  });

  const cx = 340;
  const cy = 180;
  const rx = 245;
  const ry = 132;

  systems.forEach((sys, index) => {
    const angle = (index / Math.max(systems.length, 1)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.round(cx + rx * Math.cos(angle));
    const y = Math.round(cy + ry * Math.sin(angle));

    const stroke =
      sys.criticality === 'Critical'
        ? '#dc2626'
        : sys.criticality === 'High'
          ? '#d97706'
          : '#94a3b8';

    const line = svgEl('line', {
      x1: cx,
      y1: cy,
      x2: x,
      y2: y,
      stroke,
      'stroke-width': sys.criticality === 'Critical' ? 2 : 1.3,
      'stroke-dasharray': sys.criticality === 'Critical' ? '5 3' : '3 3'
    });
    svg.appendChild(line);

    const group = svgEl('g', { style: 'cursor:pointer' });
    const boxWidth = Math.max(94, sys.name.length * 7 + 18);
    const rect = svgEl('rect', {
      x: x - boxWidth / 2,
      y: y - 16,
      width: boxWidth,
      height: 32,
      rx: 7,
      fill: '#ffffff',
      stroke,
      'stroke-width': 1.5
    });
    const text = svgEl('text', {
      x,
      y: y + 4,
      'text-anchor': 'middle',
      'font-size': 11,
      'font-weight': 600,
      fill: '#141824'
    });
    text.textContent = sys.name;

    group.appendChild(rect);
    group.appendChild(text);
    group.addEventListener('click', () => {
      state.filterSystemId = sys.id;
      state.activeView = 'inventory';
      render();
    });
    svg.appendChild(group);
  });

  const hubRect = svgEl('rect', {
    x: cx - 54,
    y: cy - 22,
    width: 108,
    height: 44,
    rx: 10,
    fill: '#ffffff',
    stroke: '#4f46e5',
    'stroke-width': 2
  });
  const hubText = svgEl('text', {
    x: cx,
    y: cy + 4,
    'text-anchor': 'middle',
    'font-size': 12,
    'font-weight': 700,
    fill: '#4f46e5'
  });
  hubText.textContent = 'REGISTRY';
  svg.appendChild(hubRect);
  svg.appendChild(hubText);

  return svg;
}

function renderSystemsView(metrics) {
  const query = state.searchQuery.trim().toLowerCase();
  const visibleSystems = state.doc.systems.filter((sys) => {
    if (!query) return true;
    return [sys.name, sys.domain, sys.criticality, sys.classification, sys.recommendedAction]
      .join(' ')
      .toLowerCase()
      .includes(query);
  });

  const mapCard = el('article', { className: 'card' }, [
    el('h2', { className: 'card-title' }, ['Dependency Network Map']),
    el('p', { className: 'card-subtitle' }, [
      'Click any connected enterprise system node to inspect its bound AI agents.'
    ]),
    renderNetworkSvg(visibleSystems)
  ]);

  const maxCount = Math.max(1, ...metrics.agentsBySystem.map((s) => s.agentCount));
  const barRows = metrics.agentsBySystem.slice(0, 8).map((item) => {
    const pct = Math.max(8, Math.round((item.agentCount / maxCount) * 100));
    const fill = el('div', {
      className: `bar-fill ${item.criticality.toLowerCase()}`,
      style: `width: ${pct}%`
    });
    return el('div', { className: 'bar-row' }, [
      el('span', {}, [item.name]),
      el('div', { className: 'bar-track' }, [fill]),
      el('strong', {}, [String(item.agentCount)])
    ]);
  });

  const barsCard = el('article', { className: 'card' }, [
    el('h2', { className: 'card-title' }, ['Agents per System']),
    el('p', { className: 'card-subtitle' }, ['Top 8 connected domains by registered agent count']),
    el('div', { className: 'bar-list' }, barRows)
  ]);

  const topGrid = el('div', { className: 'two-col' }, [mapCard, barsCard]);

  const tbody = el('tbody');
  const countMap = new Map(metrics.agentsBySystem.map((s) => [s.systemId, s.agentCount]));

  for (const sys of visibleSystems) {
    const tr = el('tr', { className: 'clickable' }, [
      el('td', {}, [el('strong', {}, [sys.name])]),
      el('td', {}, [String(countMap.get(sys.id) || 0)]),
      el('td', {}, [el('span', { className: pillClass(sys.criticality) }, [sys.criticality])]),
      el('td', {}, [sys.classification]),
      el('td', {}, [sys.exposure]),
      el('td', {}, [el('span', { className: pillClass(sys.risk) }, [sys.risk])]),
      el('td', {}, [sys.lastReview]),
      el('td', {}, [sys.recommendedAction])
    ]);
    tr.addEventListener('click', () => {
      state.filterSystemId = sys.id;
      state.activeView = 'inventory';
      render();
    });
    tbody.appendChild(tr);
  }

  const table = el('table', {}, [
    el('thead', {}, [
      el('tr', {}, [
        el('th', {}, ['System']),
        el('th', {}, ['Agents']),
        el('th', {}, ['Criticality']),
        el('th', {}, ['Classification']),
        el('th', {}, ['Exposure']),
        el('th', {}, ['Risk']),
        el('th', {}, ['Last Review']),
        el('th', {}, ['Recommended Action'])
      ])
    ]),
    tbody
  ]);

  const tableCard = el('article', { className: 'card' }, [
    el('h2', { className: 'card-title' }, ['Connected Systems Registry']),
    el('p', { className: 'card-subtitle' }, [
      `${visibleSystems.length} registered enterprise systems — corporate classification, exposure, and control action.`
    ]),
    el('div', { className: 'table-wrap' }, [table])
  ]);

  return el('div', { className: 'view-stack' }, [topGrid, el('div', { style: 'height:16px' }), tableCard]);
}

function renderInventoryView() {
  const systemsById = new Map(state.doc.systems.map((s) => [s.id, s]));
  const filtered = filterAgents(state.doc.agents, {
    query: state.searchQuery,
    riskTier: state.filterRisk,
    lifecycleState: state.filterLifecycle,
    systemId: state.filterSystemId
  });

  if (!state.selectedAgentId || !filtered.some((a) => a.id === state.selectedAgentId)) {
    state.selectedAgentId = filtered[0]?.id || null;
  }

  const riskSelect = el('select', { 'aria-label': 'Filter by Risk Tier' }, [
    el('option', { value: 'ALL' }, ['All Risk Tiers']),
    ...RISK_TIERS.map((r) => el('option', { value: r }, [r]))
  ]);
  riskSelect.value = state.filterRisk;
  riskSelect.addEventListener('change', (e) => {
    state.filterRisk = e.target.value;
    render();
  });

  const lifeSelect = el('select', { 'aria-label': 'Filter by Lifecycle State' }, [
    el('option', { value: 'ALL' }, ['All Lifecycle States']),
    ...LIFECYCLE_STATES.map((s) => el('option', { value: s }, [s]))
  ]);
  lifeSelect.value = state.filterLifecycle;
  lifeSelect.addEventListener('change', (e) => {
    state.filterLifecycle = e.target.value;
    render();
  });

  const sysSelect = el('select', { 'aria-label': 'Filter by Connected System' }, [
    el('option', { value: 'ALL' }, ['All Connected Systems']),
    ...state.doc.systems.map((s) => el('option', { value: s.id }, [s.name]))
  ]);
  sysSelect.value = state.filterSystemId;
  sysSelect.addEventListener('change', (e) => {
    state.filterSystemId = e.target.value;
    render();
  });

  const clearBtn = el('button', { type: 'button', className: 'btn-secondary' }, ['Clear Filters']);
  clearBtn.addEventListener('click', () => {
    state.filterRisk = 'ALL';
    state.filterLifecycle = 'ALL';
    state.filterSystemId = 'ALL';
    state.searchQuery = '';
    document.getElementById('global-search').value = '';
    render();
  });

  const filterBar = el('div', { className: 'filter-bar' }, [
    riskSelect,
    lifeSelect,
    sysSelect,
    clearBtn
  ]);

  const tbody = el('tbody');
  for (const agent of filtered) {
    const gate = evaluateRiskAndGate(agent, systemsById);
    const tr = el('tr', { className: 'clickable' }, [
      el('td', {}, [el('strong', {}, [agent.name]), el('div', { className: 'card-subtitle' }, [agent.id])]),
      el('td', {}, [agent.owner]),
      el('td', {}, [el('span', { className: pillClass(agent.lifecycleState) }, [agent.lifecycleState])]),
      el('td', {}, [el('span', { className: pillClass(agent.riskTier) }, [agent.riskTier])]),
      el('td', {}, [`${agent.accessLevel} (${agent.maxApiCallsPerMin}/min)`]),
      el('td', {}, [gate.decision])
    ]);
    tr.addEventListener('click', () => {
      state.selectedAgentId = agent.id;
      state.feedback = null;
      render();
    });
    tbody.appendChild(tr);
  }

  const table = el('table', {}, [
    el('thead', {}, [
      el('tr', {}, [
        el('th', {}, ['Agent']),
        el('th', {}, ['Owner']),
        el('th', {}, ['Lifecycle']),
        el('th', {}, ['Risk Tier']),
        el('th', {}, ['Access & Cap']),
        el('th', {}, ['Control Gate'])
      ])
    ]),
    tbody
  ]);

  const cardChildren = [
    el('h2', { className: 'card-title' }, [`Registered AI Agents (${filtered.length})`]),
    el('p', { className: 'card-subtitle' }, [
      'Select an agent row to inspect tool permissions, HITL gate verdict, and lifecycle transitions.'
    ]),
    filterBar,
    el('div', { className: 'table-wrap' }, [table])
  ];

  const selected = filtered.find((a) => a.id === state.selectedAgentId);
  if (selected) {
    const gate = evaluateRiskAndGate(selected, systemsById);
    const allowedNext = VALID_TRANSITIONS[selected.lifecycleState] || [];
    const actionsRow = el('div', { className: 'action-row' });

    for (const nextState of allowedNext) {
      const btn = el(
        'button',
        {
          type: 'button',
          className: nextState === 'Suspended' ? 'btn-danger' : 'btn-primary'
        },
        [`Transition -> ${nextState}`]
      );
      btn.addEventListener('click', () => {
        const res = transitionAgentLifecycle(
          state.doc,
          selected.id,
          nextState,
          'J. Franco (Synthetic CISO)',
          `Interactive showcase lifecycle transition to ${nextState}`,
          { hitlApproved: false }
        );
        if (res.ok) {
          state.doc = res.doc;
          state.feedback = { ok: true, text: `Transitioned ${selected.id} to ${nextState}. Audit entry recorded.` };
        } else {
          state.feedback = { ok: false, text: res.error };
        }
        render();
      });
      actionsRow.appendChild(btn);
    }

    const leftCol = el('div', {}, [
      el('h3', { className: 'card-title' }, [`Agent Detail: ${selected.name}`]),
      el('p', { className: 'card-subtitle' }, [selected.description]),
      el('div', {}, [`Domain: ${selected.domain} | Provider: ${selected.provider}`]),
      el('div', {}, [
        `Network Policy: ${selected.networkPolicy} | HITL Required: ${selected.humanApprovalRequired ? 'Yes' : 'No'}`
      ]),
      el('div', {}, [`Tools: ${selected.tools.join(', ')}`]),
      el('div', {}, [
        `Connected Systems: ${selected.connectedSystemIds
          .map((id) => systemsById.get(id)?.name || id)
          .join(', ')}`
      ])
    ]);

    const rightColChildren = [
      el('h3', { className: 'card-title' }, [`Control Gate Verdict: ${gate.decision}`]),
      el('p', { className: 'card-subtitle' }, [`Deterministic Risk Score: ${gate.riskScore}/100`]),
      el(
        'ul',
        { className: 'issue-list' },
        gate.reasons.map((r) => el('li', {}, [r]))
      ),
      actionsRow
    ];

    if (state.feedback) {
      rightColChildren.push(
        el('div', { className: `status-message ${state.feedback.ok ? 'ok' : 'err'}` }, [
          state.feedback.text
        ])
      );
    }

    cardChildren.push(el('div', { className: 'detail-panel' }, [leftCol, el('div', {}, rightColChildren)]));
  }

  return el('article', { className: 'card' }, cardChildren);
}

function renderApprovalsView() {
  const tbody = el('tbody');
  for (const req of state.doc.approvalRequests) {
    const actionCell = el('td');
    if (req.status === 'Pending') {
      const approveBtn = el('button', { type: 'button', className: 'btn-primary' }, ['Approve']);
      approveBtn.addEventListener('click', () => {
        const res = resolveApprovalRequest(
          state.doc,
          req.id,
          'Approved',
          'J. Franco (Synthetic CISO)',
          'Approved in local showcase governance committee review.'
        );
        if (res.ok) {
          state.doc = res.doc;
          state.feedback = { ok: true, text: `Approved ${req.id}. Audit ledger updated.` };
          render();
        }
      });

      const rejectBtn = el('button', { type: 'button', className: 'btn-danger' }, ['Reject']);
      rejectBtn.addEventListener('click', () => {
        const res = resolveApprovalRequest(
          state.doc,
          req.id,
          'Rejected',
          'J. Franco (Synthetic CISO)',
          'Rejected pending stricter least-privilege tool scoping.'
        );
        if (res.ok) {
          state.doc = res.doc;
          state.feedback = { ok: true, text: `Rejected ${req.id}. Audit ledger updated.` };
          render();
        }
      });

      actionCell.appendChild(el('div', { className: 'action-row' }, [approveBtn, rejectBtn]));
    } else {
      actionCell.appendChild(
        el('div', { className: 'card-subtitle' }, [`${req.reviewer || 'Reviewer'}: ${req.decisionNote || ''}`])
      );
    }

    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [el('strong', {}, [req.id]), el('div', { className: 'card-subtitle' }, [req.actionType])]),
        el('td', {}, [req.agentId]),
        el('td', {}, [el('span', { className: pillClass(req.riskTier) }, [req.riskTier])]),
        el('td', {}, [req.requestedChange]),
        el('td', {}, [el('span', { className: pillClass(req.status) }, [req.status])]),
        actionCell
      ])
    );
  }

  const children = [
    el('h2', { className: 'card-title' }, ['Human-in-the-Loop Escalation Queue']),
    el('p', { className: 'card-subtitle' }, [
      'Approving a LIFECYCLE_PROMOTION request promotes the target agent to Authorized and appends an audit record.'
    ])
  ];

  if (state.feedback) {
    children.push(
      el('div', { className: `status-message ${state.feedback.ok ? 'ok' : 'err'}` }, [state.feedback.text])
    );
  }

  children.push(
    el('div', { className: 'table-wrap' }, [
      el('table', {}, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', {}, ['Request']),
            el('th', {}, ['Agent ID']),
            el('th', {}, ['Risk']),
            el('th', {}, ['Requested Change']),
            el('th', {}, ['Status']),
            el('th', {}, ['Review Decision'])
          ])
        ]),
        tbody
      ])
    ])
  );

  return el('article', { className: 'card' }, children);
}

function runValidatorOnText(rawText) {
  if (hasRawForbiddenKeys(rawText)) {
    state.validatorReport = {
      valid: false,
      errors: [
        {
          path: '$',
          code: 'FORBIDDEN_KEY',
          message: 'Prototype-pollution keys (__proto__, constructor, prototype) are forbidden.'
        }
      ],
      warnings: [],
      summary: { systemsCount: 0, agentsCount: 0, approvalsCount: 0, auditEntriesCount: 0, blockedAgentsCount: 0 }
    };
    return;
  }
  try {
    const parsed = JSON.parse(rawText);
    state.validatorReport = validateRegistryDocument(parsed);
  } catch (err) {
    state.validatorReport = {
      valid: false,
      errors: [
        {
          path: '$',
          code: 'JSON_SYNTAX_ERROR',
          message: err instanceof Error ? err.message : String(err)
        }
      ],
      warnings: [],
      summary: { systemsCount: 0, agentsCount: 0, approvalsCount: 0, auditEntriesCount: 0, blockedAgentsCount: 0 }
    };
  }
}

function renderValidatorView() {
  if (!state.validatorText) {
    state.validatorText = JSON.stringify(state.doc, null, 2);
    runValidatorOnText(state.validatorText);
  }

  const textarea = el('textarea', {
    className: 'validator-textarea',
    'aria-label': 'Governance Registry JSON Document'
  });
  textarea.value = state.validatorText;
  textarea.addEventListener('input', (e) => {
    state.validatorText = e.target.value;
  });

  const validateBtn = el('button', { type: 'button', className: 'btn-primary' }, ['Run Policy Validation']);
  validateBtn.addEventListener('click', () => {
    runValidatorOnText(state.validatorText);
    render();
  });

  const cleanPresetBtn = el('button', { type: 'button', className: 'btn-secondary' }, [
    'Load Current Clean Registry'
  ]);
  cleanPresetBtn.addEventListener('click', () => {
    state.validatorText = JSON.stringify(state.doc, null, 2);
    runValidatorOnText(state.validatorText);
    render();
  });

  const violationPresetBtn = el('button', { type: 'button', className: 'btn-danger' }, [
    'Inject Boundary Violation Demo'
  ]);
  violationPresetBtn.addEventListener('click', () => {
    const broken = structuredClone(state.doc);
    broken.agents[1].humanApprovalRequired = false;
    broken.agents[1].networkPolicy = 'UnrestrictedExternal';
    broken.agents[1].connectedSystemIds.push('sys-unknown-shadow');
    state.validatorText = JSON.stringify(broken, null, 2);
    runValidatorOnText(state.validatorText);
    render();
  });

  const report = state.validatorReport;
  const resultNodes = [];
  if (report) {
    resultNodes.push(
      el('div', { className: `status-message ${report.valid ? 'ok' : 'err'}` }, [
        report.valid
          ? `PASS — Schema & boundary policies verified (${report.summary.systemsCount} systems, ${report.summary.agentsCount} agents, 0 errors, ${report.warnings.length} warnings).`
          : `FAIL — ${report.errors.length} policy/schema error(s) detected.`
      ])
    );
    if (report.errors.length > 0) {
      resultNodes.push(
        el(
          'ul',
          { className: 'issue-list' },
          report.errors.map((e) => el('li', {}, [`[ERROR] ${e.code} (${e.path}): ${e.message}`]))
        )
      );
    }
    if (report.warnings.length > 0) {
      resultNodes.push(
        el(
          'ul',
          { className: 'issue-list' },
          report.warnings.map((w) => el('li', {}, [`[WARN] ${w.code} (${w.path}): ${w.message}`]))
        )
      );
    }
  }

  return el('article', { className: 'card' }, [
    el('h2', { className: 'card-title' }, ['Interactive Governance Registry Schema Validator']),
    el('p', { className: 'card-subtitle' }, [
      'Uses the same zero-dependency policy engine as the CLI (npm run validate) and /api/validate.'
    ]),
    el('div', { className: 'action-row', style: 'margin-bottom:12px' }, [
      validateBtn,
      cleanPresetBtn,
      violationPresetBtn
    ]),
    textarea,
    ...resultNodes
  ]);
}

function renderAuditView() {
  const tbody = el('tbody');
  for (const entry of state.doc.auditLog) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [entry.timestamp]),
        el('td', {}, [el('strong', {}, [entry.action])]),
        el('td', {}, [entry.targetId]),
        el('td', {}, [entry.actor]),
        el('td', {}, [el('span', { className: pillClass(entry.severity) }, [entry.severity])]),
        el('td', {}, [entry.summary])
      ])
    );
  }

  return el('article', { className: 'card' }, [
    el('h2', { className: 'card-title' }, [`Governance Audit Trail (${state.doc.auditLog.length} events)`]),
    el('p', { className: 'card-subtitle' }, [
      'Structured synthetic escalation and lifecycle ledger for executive and committee review.'
    ]),
    el('div', { className: 'table-wrap' }, [
      el('table', {}, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', {}, ['Timestamp']),
            el('th', {}, ['Action']),
            el('th', {}, ['Target']),
            el('th', {}, ['Actor']),
            el('th', {}, ['Severity']),
            el('th', {}, ['Summary'])
          ])
        ]),
        tbody
      ])
    ])
  ]);
}

function render() {
  if (!state.doc) return;
  const metrics = computeRegistryMetrics(state.doc);
  renderKpis(metrics);

  const meta = VIEW_META[state.activeView] || VIEW_META.systems;
  document.getElementById('view-eyebrow').textContent = meta.eyebrow;
  document.getElementById('view-title').textContent = meta.title;
  document.getElementById('view-description').textContent = meta.description;

  const breadcrumb = document.getElementById('topbar-breadcrumb');
  breadcrumb.replaceChildren(
    document.createTextNode(`${meta.eyebrow} / `),
    el('strong', {}, [meta.title])
  );

  for (const btn of document.querySelectorAll('.nav-item')) {
    btn.classList.toggle('active', btn.dataset.view === state.activeView);
  }

  const container = document.getElementById('view-container');
  let viewNode;
  if (state.activeView === 'systems') {
    viewNode = renderSystemsView(metrics);
  } else if (state.activeView === 'inventory') {
    viewNode = renderInventoryView();
  } else if (state.activeView === 'approvals') {
    viewNode = renderApprovalsView();
  } else if (state.activeView === 'validator') {
    viewNode = renderValidatorView();
  } else {
    viewNode = renderAuditView();
  }
  container.replaceChildren(viewNode);
}

async function bootstrap() {
  const navList = document.getElementById('nav-list');
  navList.addEventListener('click', (event) => {
    const btn = event.target.closest('.nav-item');
    if (!btn || !btn.dataset.view) return;
    state.activeView = btn.dataset.view;
    state.feedback = null;
    render();
  });

  const searchInput = document.getElementById('global-search');
  searchInput.addEventListener('input', (event) => {
    state.searchQuery = event.target.value;
    render();
  });

  document.getElementById('reset-demo-btn').addEventListener('click', () => {
    if (!state.seedDoc) return;
    state.doc = structuredClone(state.seedDoc);
    state.filterRisk = 'ALL';
    state.filterLifecycle = 'ALL';
    state.filterSystemId = 'ALL';
    state.searchQuery = '';
    searchInput.value = '';
    state.feedback = { ok: true, text: 'Synthetic registry state reset to deterministic baseline.' };
    state.validatorText = JSON.stringify(state.doc, null, 2);
    runValidatorOnText(state.validatorText);
    render();
  });

  try {
    const response = await fetch('/api/registry', { headers: { Accept: 'application/json' } });
    if (response.ok) {
      const payload = await response.json();
      state.seedDoc = payload.registry;
    } else {
      const fallback = await fetch('/data/registry-seed.json');
      state.seedDoc = await fallback.json();
    }
  } catch {
    const fallback = await fetch('/data/registry-seed.json');
    state.seedDoc = await fallback.json();
  }

  state.doc = structuredClone(state.seedDoc);
  render();
}

bootstrap();
