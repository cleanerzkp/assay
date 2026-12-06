import type { LivePageRenderOptions } from '../types.js';
import { ASSAY_STYLES } from './styles.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(payload: unknown): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

const COPY_ICON_PAIR_HTML = `<span class="copy-icon-pair" aria-hidden="true">
  <svg class="btn-svg copy-icon-default" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 5.5V3.75A1.25 1.25 0 0 0 9.25 2.5H3.75A1.25 1.25 0 0 0 2.5 3.75v5.5A1.25 1.25 0 0 0 3.75 10.5H5.5" />
  </svg>
  <svg class="btn-svg copy-icon-done" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
  </svg>
</span>`;

/**
 * Builds the standalone client controller for GET /agents:
 * - Fetches /v1/onchain, /v1/preview/HBAR, /v1/ens/resolve, and /v1/ledger in parallel.
 * - Drives interactive SVG topology node selection, scenario flow highlighting, and Inspector card.
 * - Renders Guard float WHBAR/USDC split bar, live Agent Fleet strip, verified proofs, decoded executions, and HCS feed.
 * - Runs live POST /mcp JSON-RPC 2.0 playground queries (all 5 tools, 3 resources, 2 prompts) with Decoded/Raw view + Copy cURL.
 * - Renders copy-paste MCP client configuration snippets and registers 5 WebMCP tools.
 */
export function buildAgentsClientScript(): string {
  return `
(function () {
  'use strict';

  var bootstrapEl = document.getElementById('agents-bootstrap');
  var bootstrap = bootstrapEl ? JSON.parse(bootstrapEl.textContent || '{}') : {};
  var originBase = (typeof window !== 'undefined' && window.location && window.location.origin)
    ? window.location.origin
    : (bootstrap.publicBaseUrl || 'https://assay.assayhbar.com');
  var publicBase = (bootstrap.publicBaseUrl || originBase || 'https://assay.assayhbar.com').replace(/\\/+$/, '');

  var SCENARIOS = {
    all: {
      idx: 0,
      tone: 'accent',
      badge: 'End-to-end architecture',
      text: 'Full Assay loop: Chainlink + SaucerSwap TWAP + Sepolia ENSv2 feed Referee x402 and MCP, Trader clamps and dry-runs swaps, AssayGuard settles on pool and HCS logs every step.',
      nodes: ['oracles', 'pool', 'ens', 'referee', 'trader', 'guard', 'hcs'],
      edges: ['oracles-referee', 'pool-referee', 'ens-referee', 'oracles-guard', 'referee-trader', 'trader-guard', 'trader-hcs', 'guard-pool'],
      haltNodes: [],
      haltEdges: [],
      focusNode: 'guard',
    },
    x402: {
      idx: 1,
      tone: 'ok',
      badge: 'x402 verdict flow',
      text: 'Paid Verdict Flow: External buyer calls GET /v1/integrity/HBAR (402 Payment Required), settles $0.01 USDC ($0.02 surge under warn/halt) via Blocky402, and gets a block-pinned EIP-712 verdict.',
      nodes: ['oracles', 'pool', 'ens', 'referee'],
      edges: ['oracles-referee', 'pool-referee', 'ens-referee'],
      haltNodes: [],
      haltEdges: [],
      focusNode: 'referee',
    },
    swap: {
      idx: 2,
      tone: 'ok',
      badge: 'Guarded swap pass',
      text: 'Guarded Swap Flow: Zero-tool AI proposes JSON, deterministic code clamps & Mirror Node dry-run pass, AssayGuard re-reads Chainlink & 30m TWAP on-chain (<= 150 bps) and swaps via SaucerSwap.',
      nodes: ['oracles', 'pool', 'referee', 'trader', 'guard', 'hcs'],
      edges: ['oracles-referee', 'pool-referee', 'referee-trader', 'trader-guard', 'oracles-guard', 'guard-pool', 'trader-hcs'],
      haltNodes: [],
      haltEdges: [],
      focusNode: 'guard',
    },
    revert: {
      idx: 3,
      tone: 'halt',
      badge: 'GapTooWide fail-closed',
      text: 'On-Chain Guard Revert: Even if a compromised caller tries to swap during divergence > 150 bps (e.g. 295 bps on testnet 0.0.11747803), AssayGuard reverts atomically before touching pool funds.',
      nodes: ['oracles', 'pool', 'trader', 'guard'],
      edges: ['oracles-guard', 'trader-guard', 'guard-pool'],
      haltNodes: ['guard'],
      haltEdges: ['trader-guard'],
      focusNode: 'guard',
    },
    ens: {
      idx: 4,
      tone: 'accent',
      badge: 'ENSv2 delegated fleet',
      text: 'Zero-Hardcode Discovery: Browser UI & MCP clients start from one Sepolia ENSv2 name to discover Referee signer, Trader EVM, endpoints, ERC-8004 Agent 350, and scoped EAC subnames.',
      nodes: ['ens', 'referee', 'trader', 'hcs'],
      edges: ['ens-referee', 'referee-trader', 'trader-hcs'],
      haltNodes: [],
      haltEdges: [],
      focusNode: 'ens',
    },
  };

  var state = {
    onchain: null,
    preview: null,
    ens: null,
    ledger: null,
    selectedNode: 'guard',
    activeScenario: 'all',
    activePreset: 'tools_list',
    configTab: 'claude',
    mcpViewMode: 'decoded',
    lastMcpRequest: '',
    lastRawRpcText: '',
    lastHttpStatus: null,
    lastElapsedMs: null,
  };

  var COPY_PAIR_HTML =
    '<span class="copy-icon-pair" aria-hidden="true">' +
      '<svg class="btn-svg copy-icon-default" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />' +
        '<path d="M10.5 5.5V3.75A1.25 1.25 0 0 0 9.25 2.5H3.75A1.25 1.25 0 0 0 2.5 3.75v5.5A1.25 1.25 0 0 0 3.75 10.5H5.5" />' +
      '</svg>' +
      '<svg class="btn-svg copy-icon-done" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M3.5 8.5 6.5 11.5 12.5 4.5" />' +
      '</svg>' +
    '</span>';

  var loadSeq = 0;
  var loadController = null;
  var mcpSeq = 0;
  var mcpController = null;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shortHex(hex, head, tail) {
    if (!hex || typeof hex !== 'string') return 'Not set';
    var h = head || 10;
    var t = tail || 8;
    if (hex.length <= h + t + 3) return hex;
    return hex.slice(0, h) + '...' + hex.slice(-t);
  }

  function clipText(val, maxChars) {
    var s = String(val == null ? '' : val);
    var limit = maxChars || 30;
    if (s.length <= limit) return s;
    return s.slice(0, Math.max(1, limit - 3)) + '...';
  }

  function fmtUsd(num) {
    if (num == null || !Number.isFinite(Number(num))) return 'N/A';
    var n = Number(num);
    return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);
  }

  function fmtTime(sec) {
    if (!sec) return 'N/A';
    var d = new Date(Number(sec) * 1000);
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }

  function fmtMirrorTs(ts) {
    if (!ts || typeof ts !== 'string') return 'N/A';
    var sec = Number(ts.split('.')[0]);
    if (!Number.isFinite(sec) || sec <= 0) return ts;
    return new Date(sec * 1000).toISOString().slice(11, 19);
  }

  function announceStatus(message) {
    var sr = $('sr-status');
    if (!sr || !message) return;
    sr.textContent = '';
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        sr.textContent = String(message);
      });
    } else {
      sr.textContent = String(message);
    }
  }

  function fallbackCopyText(text) {
    var prevFocus = document.activeElement;
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    var ok = false;
    try {
      ta.select();
      ok = Boolean(document.execCommand && document.execCommand('copy'));
    } catch (_e) {
      ok = false;
    } finally {
      document.body.removeChild(ta);
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try {
          prevFocus.focus({ preventScroll: true });
        } catch (_fe) {}
      }
    }
    return ok;
  }

  function copyTextWithFeedback(btn, text, idleLabel, doneLabel) {
    if (!btn || !text) return;
    function markCopied() {
      btn.dataset.copied = 'true';
      var lbl = btn.querySelector('.btn-label');
      if (lbl && doneLabel) lbl.textContent = doneLabel;
      var rawAria = (btn.getAttribute('aria-label') || 'value').replace(/^Copy\\s+/i, '');
      announceStatus(doneLabel || ('Copied ' + rawAria));
      if (btn._copyTimer) clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(function () {
        btn.dataset.copied = 'false';
        if (lbl && idleLabel) lbl.textContent = idleLabel;
      }, 1800);
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(markCopied).catch(function () {
        if (fallbackCopyText(text)) markCopied();
      });
    } else if (fallbackCopyText(text)) {
      markCopied();
    }
  }

  function renderMonoCopyRow(displayText, fullText, copyAriaLabel, suffixTag) {
    var safeFull = esc(fullText);
    var safeDisp = esc(displayText);
    var tagHtml = suffixTag ? '<span class="mono-copy-tag">' + esc(suffixTag) + '</span>' : '';
    return (
      '<div class="mono-copy-row">' +
        '<span class="mono mono-copy-val" title="' + safeFull + '">' + safeDisp + '</span>' +
        tagHtml +
        '<button type="button" class="icon-copy-btn" data-copy-value="' + safeFull + '" data-copied="false" aria-label="' + esc(copyAriaLabel) + '" title="Copy full value">' +
          COPY_PAIR_HTML +
        '</button>' +
      '</div>'
    );
  }

  async function fetchJson(url, opts) {
    var res = await fetch(url, opts);
    var text = await res.text();
    var body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch (_err) {
      body = { raw: text };
    }
    if (!res.ok) {
      var msg = (body && (body.error || body.message)) || ('HTTP ' + res.status);
      var error = new Error(msg);
      error.status = res.status;
      error.body = body;
      throw error;
    }
    return body;
  }

  function initTheme() {
    var toggle = $('theme-toggle');
    var label = $('theme-toggle-label');
    var stored = null;
    try {
      stored = localStorage.getItem('assay-theme');
    } catch (_e) {}
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var active = (stored === 'dark' || stored === 'light') ? stored : (prefersDark ? 'dark' : 'light');

    function applyTheme(mode) {
      document.documentElement.dataset.theme = mode;
      if (toggle) {
        var isDark = mode === 'dark';
        toggle.setAttribute('aria-pressed', String(isDark));
        if (label) label.textContent = isDark ? 'Daylight mode' : 'Dark mode';
      }
    }

    applyTheme(active);

    if (toggle) {
      toggle.addEventListener('click', function () {
        var next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        var root = document.documentElement;
        root.setAttribute('data-theme-switching', 'true');

        function commit() {
          applyTheme(next);
          try {
            localStorage.setItem('assay-theme', next);
          } catch (_e) {}
        }

        function releaseGuard() {
          if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(function () {
              window.requestAnimationFrame(function () {
                root.removeAttribute('data-theme-switching');
              });
            });
          } else {
            root.removeAttribute('data-theme-switching');
          }
        }

        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (typeof document.startViewTransition === 'function' && !reduced) {
          var transition = document.startViewTransition(commit);
          if (transition && transition.finished && typeof transition.finished.finally === 'function') {
            transition.finished.finally(releaseGuard);
          } else {
            releaseGuard();
          }
        } else {
          commit();
          releaseGuard();
        }
      });
    }
  }

  function setSegmentedIndex(container, idx, activeAttr, opts) {
    if (!container) return;
    var attr = activeAttr || 'aria-selected';
    var buttons = container.querySelectorAll('.segmented-btn');
    var count = Number(container.style.getPropertyValue('--seg-count')) || buttons.length || 2;
    var clamped = Math.max(0, Math.min(count - 1, idx));
    var instant = Boolean(opts && opts.instant);
    var instantSeq = (container._instantSeq || 0) + 1;
    container._instantSeq = instantSeq;
    if (instant) {
      container.dataset.instant = 'true';
    } else {
      delete container.dataset.instant;
    }
    container.style.setProperty('--seg-index', String(clamped));
    var useRoving = attr === 'aria-selected' || container.getAttribute('role') === 'toolbar';
    for (var i = 0; i < buttons.length; i++) {
      var isActive = i === clamped;
      buttons[i].setAttribute(attr, String(isActive));
      if (useRoving) {
        buttons[i].setAttribute('tabindex', isActive ? '0' : '-1');
      }
    }
    if (instant) {
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(function () {
            if (container._instantSeq === instantSeq) {
              delete container.dataset.instant;
            }
          });
        });
      } else {
        delete container.dataset.instant;
      }
    }
  }

  function wireSegmentedKeyboard(container, onSelect) {
    if (!container) return;
    container.addEventListener('keydown', function (e) {
      var key = e.key;
      var isWrapped = container.classList && container.classList.contains('segmented-wrap') &&
        Boolean(window.matchMedia && window.matchMedia('(max-width: 720px)').matches);
      var isHoriz = key === 'ArrowRight' || key === 'ArrowLeft';
      var isVert = isWrapped && (key === 'ArrowDown' || key === 'ArrowUp');
      var isEdge = key === 'Home' || key === 'End';
      if (!isHoriz && !isVert && !isEdge) return;
      var buttons = Array.prototype.slice.call(container.querySelectorAll('.segmented-btn'));
      if (buttons.length === 0) return;
      var focusedBtn = e.target && e.target.closest ? e.target.closest('.segmented-btn') : null;
      var cur = focusedBtn ? buttons.indexOf(focusedBtn) : -1;
      if (cur < 0) cur = Number(container.style.getPropertyValue('--seg-index')) || 0;
      var next = cur;
      if (key === 'Home') next = 0;
      else if (key === 'End') next = buttons.length - 1;
      else if (key === 'ArrowRight') next = (cur + 1) % buttons.length;
      else if (key === 'ArrowLeft') next = (cur - 1 + buttons.length) % buttons.length;
      else if (key === 'ArrowDown') next = cur + 2 < buttons.length ? cur + 2 : buttons.length - 1;
      else if (key === 'ArrowUp') next = cur - 2 >= 0 ? cur - 2 : 0;
      e.preventDefault();
      onSelect(next, { instant: true });
      if (buttons[next]) buttons[next].focus();
    });
  }

  function setHeroPill(id, text, tone) {
    var el = $(id);
    if (!el) return;
    el.textContent = text;
    if (tone) el.dataset.tone = tone;
    else el.removeAttribute('data-tone');
  }

  function applyTopologyVisualState() {
    var sc = SCENARIOS[state.activeScenario] || SCENARIOS.all;
    var activeNodes = sc.nodes || [];
    var activeEdges = sc.edges || [];
    var haltNodes = sc.haltNodes || [];
    var haltEdges = sc.haltEdges || [];
    var selected = state.selectedNode;

    var nodes = document.querySelectorAll('.topo-node[data-node]');
    for (var i = 0; i < nodes.length; i++) {
      var nodeId = nodes[i].getAttribute('data-node') || '';
      var isSelected = nodeId === selected;
      var inScenario = activeNodes.indexOf(nodeId) !== -1;
      var isHalt = haltNodes.indexOf(nodeId) !== -1;
      nodes[i].setAttribute('data-active', isSelected ? 'true' : 'false');
      nodes[i].setAttribute('aria-pressed', String(isSelected));
      nodes[i].setAttribute('data-dim', inScenario ? 'false' : 'true');
      if (isHalt) nodes[i].setAttribute('data-tone', 'halt');
      else nodes[i].removeAttribute('data-tone');
    }

    var edges = document.querySelectorAll('.topo-edge[data-edge], .topo-edge-flow[data-edge], .topo-edge-label[data-edge]');
    for (var j = 0; j < edges.length; j++) {
      var edgeId = edges[j].getAttribute('data-edge') || '';
      var fromId = edges[j].getAttribute('data-from') || '';
      var toId = edges[j].getAttribute('data-to') || '';
      var edgeInScenario = activeEdges.indexOf(edgeId) !== -1;
      var isLinked = Boolean(selected && (fromId === selected || toId === selected));
      var edgeHalt = haltEdges.indexOf(edgeId) !== -1;
      edges[j].setAttribute('data-dim', edgeInScenario ? 'false' : 'true');
      if (edges[j].classList && edges[j].classList.contains('topo-edge')) {
        edges[j].setAttribute('data-linked', isLinked ? 'true' : 'false');
      }
      if (edges[j].classList && edges[j].classList.contains('topo-edge-flow')) {
        if (edgeHalt) edges[j].setAttribute('data-tone', 'halt');
        else if (edges[j].dataset.defaultTone) edges[j].setAttribute('data-tone', edges[j].dataset.defaultTone);
        else edges[j].removeAttribute('data-tone');
      }
    }

    var callout = $('topo-flow-callout');
    var calloutText = $('topo-flow-text');
    var calloutBadge = $('topo-flow-badge');
    if (callout) callout.dataset.tone = sc.tone;
    if (calloutText) calloutText.textContent = sc.text;
    if (calloutBadge) {
      calloutBadge.textContent = sc.badge;
      calloutBadge.dataset.tone = sc.tone;
    }
  }

  function applyScenario(scenarioKey, opts) {
    var sc = SCENARIOS[scenarioKey] || SCENARIOS.all;
    state.activeScenario = SCENARIOS[scenarioKey] ? scenarioKey : 'all';
    setSegmentedIndex($('topo-scenario-seg'), sc.idx, 'aria-pressed', opts);
    if (sc.focusNode) {
      state.selectedNode = sc.focusNode;
    }
    applyTopologyVisualState();
    renderInspector(state.selectedNode);
  }

  function buildNodeInfo(nodeId) {
    var oc = state.onchain;
    var snap = state.preview;
    var ens = state.ens;
    var ledger = state.ledger;
    var proofs = (oc && oc.verifiedProofs) || {};
    var proto = (oc && oc.protocol) || {};
    var guard = (oc && oc.guard) || {};
    var trader = (oc && oc.trader) || {};
    var hcs = (oc && oc.hcs) || {};
    var hashBase = (oc && oc.hashScanBaseUrl) || (bootstrap.network === 'testnet' ? 'https://hashscan.io/testnet' : 'https://hashscan.io/mainnet');

    if (nodeId === 'oracles') {
      return {
        title: 'Chainlink + Supra Oracles',
        badge: snap ? (snap.status || 'ok').toUpperCase() : '2-3 sources',
        tone: snap && snap.status === 'halt' ? 'warn' : 'ok',
        role: 'Dual Chainlink proxies (HBAR/USD and USDC/USD) with 25h freshness and aggregator min/max circuit breakers, plus optional Supra Push Oracle V2.',
        rows: [
          { label: 'Chainlink HBAR/USD', copy: proto.chainlinkHbarUsd || '0xAF685FB45C12b92b5054ccb9313e135525F9b5d5', val: shortHex(proto.chainlinkHbarUsd || '0xAF685FB45C12b92b5054ccb9313e135525F9b5d5', 10, 8) },
          { label: 'Chainlink USDC/USD', copy: proto.chainlinkUsdcUsd || '0x2b358642c7C37b6e400911e4FE41770424a7349F', val: shortHex(proto.chainlinkUsdcUsd || '0x2b358642c7C37b6e400911e4FE41770424a7349F', 10, 8) },
          { label: 'Oracle cross-rate', val: snap && snap.oracle ? ('$' + Number(snap.oracle.priceUsdc).toFixed(6)) : 'Awaiting snapshot' },
          { label: 'Supra Pair 75', copy: proto.supraPushOracle || '', val: proto.supraPushOracle ? shortHex(proto.supraPushOracle, 10, 8) : 'Not configured' },
        ],
        links: proto.chainlinkHbarUsd ? [{ label: 'HashScan HBAR/USD proxy', href: hashBase + '/contract/' + proto.chainlinkHbarUsd }] : [],
      };
    }

    if (nodeId === 'pool') {
      return {
        title: 'SaucerSwap V2 WHBAR/USDC',
        badge: snap && snap.pool ? (snap.pool.windowSec + 's TWAP') : 'Pool 0.0.3964804',
        tone: 'ok',
        role: 'Reads arithmetic mean tick over 1,800 seconds via observe([1800, 0]) on the CREATE2 pool EVM address; swaps execute via immutable SwapRouter path.',
        rows: [
          { label: 'Pool entity / EVM', copy: proto.poolEvm || proto.poolEntityId || '0.0.3964804', val: (proto.poolEntityId || '0.0.3964804') + (proto.poolEvm ? (' (' + shortHex(proto.poolEvm, 8, 6) + ')') : '') },
          { label: 'SwapRouter', copy: proto.swapRouterEvm || '', val: (proto.swapRouterEntityId || '0.0.3949434') + ' (fee 1500)' },
          { label: '30m TWAP', val: snap && snap.pool ? ('$' + Number(snap.pool.twap).toFixed(6)) : 'Awaiting snapshot' },
          { label: 'Slot0 spot', val: snap && snap.pool ? ('$' + Number(snap.pool.spot).toFixed(6)) : 'Awaiting snapshot' },
        ],
        links: proto.poolEntityId ? [{ label: 'Pool on HashScan', href: hashBase + '/contract/' + proto.poolEntityId }] : [],
      };
    }

    if (nodeId === 'ens') {
      var refereeSub = ens && ens.fleet && ens.fleet.referee ? ens.fleet.referee : null;
      var traderSub = ens && ens.fleet && ens.fleet.trader ? ens.fleet.trader : null;
      return {
        title: 'Sepolia ENSv2 + ERC-8004',
        badge: ens && ens.resolved ? 'Resolved' : 'Sepolia 11155111',
        tone: ens && ens.resolved ? 'ok' : 'accent',
        role: 'Zero-hardcode agent discovery starting from the root ENS name. Subnames referee.* and trader.* have scoped EAC roles to update only agent-status.',
        rows: [
          { label: 'ENS root', copy: (ens && ens.name) || bootstrap.ensName, val: (ens && ens.name) || bootstrap.ensName },
          { label: 'Referee subname', copy: (refereeSub && refereeSub.name) || ('referee.' + bootstrap.ensName), val: (refereeSub && refereeSub.name) || ('referee.' + bootstrap.ensName) },
          { label: 'Trader subname', copy: (traderSub && traderSub.name) || ('trader.' + bootstrap.ensName), val: (traderSub && traderSub.name) || ('trader.' + bootstrap.ensName) },
          { label: 'ERC-8004 identity', val: 'Agent ' + ((oc && oc.identity && oc.identity.erc8004AgentId) || bootstrap.erc8004AgentId || proofs.testnetErc8004AgentId || '350') + ' (Hedera testnet)' },
        ],
        links: proofs.testnetErc8004Url ? [{ label: 'ERC-8004 tx on HashScan', href: proofs.testnetErc8004Url }] : [],
      };
    }

    if (nodeId === 'referee') {
      var priceStr = snap && snap.status !== 'ok' ? '$0.02 USDC surge' : '$0.01 USDC';
      var signerAddr = (oc && oc.identity && oc.identity.refereeSigner) || bootstrap.refereeAddress || '';
      return {
        title: 'Referee + x402 + MCP',
        badge: 'Zero custody',
        tone: 'accent',
        role: 'Builds block-pinned snapshots, signs EIP-712 digests, sells fresh (<120s) verdicts over Blocky402 x402, and serves stateless read-only MCP tools/resources.',
        rows: [
          { label: 'Referee signer', copy: signerAddr, val: shortHex(signerAddr, 10, 8) },
          { label: 'x402 tariff', val: priceStr + ' on ' + bootstrap.network },
          { label: 'MCP endpoint', copy: publicBase + '/mcp', val: publicBase + '/mcp' },
          { label: 'Latest gap', val: snap && snap.gapBps ? (snap.gapBps.oraclePool + ' bps (' + (snap.status || 'ok') + ')') : 'Awaiting snapshot' },
        ],
        links: [
          { label: 'llms.txt', href: '/llms.txt' },
          { label: 'Agent Card', href: '/.well-known/agent-card.json' },
        ],
      };
    }

    if (nodeId === 'trader') {
      var acctId = (trader && trader.accountId) || bootstrap.traderAccountId || 'Not configured';
      return {
        title: 'Trader + Bounded AI Loop',
        badge: trader && trader.hbarHuman != null ? (trader.hbarHuman.toFixed(2) + ' HBAR') : 'Zero-tool AI',
        tone: 'ok',
        role: 'AI model only outputs structured hold/rebalance/reduce JSON with zero tools. Deterministic clamps enforce 20-80% HBAR band, cooldown, runway >= 7d, and dry-run.',
        rows: [
          { label: 'Hedera trader ID', copy: acctId, val: acctId },
          { label: 'Trader native HBAR', val: trader && trader.hbarHuman != null ? (trader.hbarHuman.toFixed(4) + ' HBAR') : 'Unavailable' },
          { label: 'Trader USDC', val: trader && trader.usdcHuman != null ? (trader.usdcHuman.toFixed(4) + ' USDC') : 'Unavailable' },
          { label: 'Cleared revenue', val: ledger ? (fmtUsd(ledger.revenueUsd) + ' (' + ledger.externalPaymentCount + ' external)') : 'N/A' },
        ],
        links: trader && trader.hashScanUrl ? [{ label: 'Trader on HashScan', href: trader.hashScanUrl }] : [],
      };
    }

    if (nodeId === 'hcs') {
      var topicId = (hcs && hcs.topicId) || bootstrap.hcsTopicId || 'Not configured';
      return {
        title: 'HCS Public Audit Ledger',
        badge: hcs && hcs.latestSequence != null ? ('Seq ' + hcs.latestSequence) : 'HCS immutable',
        tone: 'ok',
        role: 'Trader submitKey writes immutable <= 1024-byte rev, cost, decision, and hourly beat envelopes backed by a strict FIFO SQLite outbox.',
        rows: [
          { label: 'HCS Topic ID', copy: topicId, val: topicId },
          { label: 'Latest sequence', val: hcs && hcs.latestSequence != null ? String(hcs.latestSequence) : 'Pending read' },
          { label: 'Operating burn', val: ledger ? fmtUsd(ledger.costUsd) : 'N/A' },
          { label: 'Estimated runway', val: ledger && ledger.runwayDays != null ? (ledger.runwayDays.toFixed(1) + ' days') : 'Standby / uncomputed' },
        ],
        links: hcs && hcs.hashScanUrl ? [{ label: 'HCS Topic on HashScan', href: hcs.hashScanUrl }] : [],
      };
    }

    // Default: guard
    var guardBal = (guard && guard.balances) || {};
    var guardLimits = (guard && guard.limits) || {};
    var gAddr = (guard && guard.address) || bootstrap.guardAddress || (proofs.mainnetGuardAddress || '');
    return {
      title: 'AssayGuard.sol Contract',
      badge: state.activeScenario === 'revert'
        ? 'REVERT GapTooWide'
        : (guard && guard.verificationStatus === 'exact_match' ? 'Sourcify exact_match' : (guard && guard.entityId ? guard.entityId : 'On-chain guard')),
      tone: state.activeScenario === 'revert' ? 'warn' : 'ok',
      role: 'Self-verifying EVM swap guard on Hedera (HTS 0x167 + prague). Re-reads Chainlink & SaucerSwap 30m TWAP on-chain, enforces 150 bps gap cutoff, $10/tx, $30/24h, and oracle floor.',
      rows: [
        { label: 'Guard contract', copy: gAddr, val: (guard && guard.entityId ? guard.entityId + ' ' : '') + shortHex(gAddr, 8, 6) },
        { label: 'WHBAR + USDC float', val: (guardBal.whbarHuman != null ? guardBal.whbarHuman.toFixed(2) : '0.00') + ' WHBAR + ' + (guardBal.usdcHuman != null ? guardBal.usdcHuman.toFixed(2) : '0.00') + ' USDC' },
        { label: 'Hard caps', val: '$' + (guardLimits.maxTradeUsd || 10) + '/tx, $' + (guardLimits.maxDailyUsd || 30) + '/24h, <= ' + (guardLimits.maxGapBps || 150) + ' bps' },
        { label: 'Oracle floor', val: '-' + ((guardLimits.floorBps || 130) / 100).toFixed(2) + '% max(minOutQuote, floor)' },
      ],
      links: [
        guard && guard.hashScanUrl ? { label: 'Guard on HashScan', href: guard.hashScanUrl } : null,
        guard && guard.sourcifyUrl ? { label: 'Sourcify exact_match', href: guard.sourcifyUrl } : null,
      ].filter(Boolean),
    };
  }

  function renderInspector(nodeId, opts) {
    state.selectedNode = nodeId;
    applyTopologyVisualState();

    var info = buildNodeInfo(nodeId);
    var box = $('topo-inspector');
    if (!box) return;

    var rowsHtml = info.rows
      .map(function (row) {
        var valueHtml = row.copy
          ? renderMonoCopyRow(row.val || row.copy, row.copy, 'Copy ' + row.label)
          : '<span class="mono">' + esc(row.val) + '</span>';
        return '<div class="kv-row"><dt class="kv-key">' + esc(row.label) + '</dt><dd class="kv-val">' + valueHtml + '</dd></div>';
      })
      .join('');

    var linksHtml = info.links.length
      ? '<div class="topo-inspector-links">' +
        info.links
          .map(function (l) {
            return '<a href="' + esc(l.href) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + '</a>';
          })
          .join('') +
        '</div>'
      : '';

    box.innerHTML =
      '<div class="topo-inspector-head">' +
        '<h3 class="topo-inspector-title">' + esc(info.title) + '</h3>' +
        '<span class="agents-pill" data-tone="' + esc(info.tone) + '">' + esc(info.badge) + '</span>' +
      '</div>' +
      '<p class="topo-inspector-role">' + esc(info.role) + '</p>' +
      '<dl class="kv-list">' + rowsHtml + '</dl>' +
      linksHtml;

    if (opts && opts.announce) {
      announceStatus('Inspecting ' + info.title);
    }
  }

  function renderFleetStrip() {
    var container = $('agents-fleet-strip');
    if (!container) return;
    var oc = state.onchain;
    var ens = state.ens;
    var snap = state.preview;
    var signer = (oc && oc.identity && oc.identity.refereeSigner) || bootstrap.refereeAddress || '';
    var traderId = (oc && oc.trader && oc.trader.accountId) || bootstrap.traderAccountId || 'Unconfigured';
    var traderHbar = oc && oc.trader && oc.trader.hbarHuman != null ? (oc.trader.hbarHuman.toFixed(2) + ' HBAR') : 'Standby';
    var agentId = (oc && oc.identity && oc.identity.erc8004AgentId) || bootstrap.erc8004AgentId || '350';
    var refSub = (ens && ens.fleet && ens.fleet.referee && ens.fleet.referee.name) || ('referee.' + bootstrap.ensName);
    var trSub = (ens && ens.fleet && ens.fleet.trader && ens.fleet.trader.name) || ('trader.' + bootstrap.ensName);

    container.innerHTML =
      '<article class="fleet-strip-card">' +
        '<div class="fleet-strip-head"><span class="fleet-strip-name">Owner Wallet</span><span class="agents-pill">Off-server</span></div>' +
        '<p class="fleet-strip-desc">AssayGuard admin (setLimits, withdraw, unpause) and Sepolia ENSv2 root EAC.</p>' +
        '<span class="mono proof-card-meta">Hardware / Keystore</span>' +
      '</article>' +
      '<article class="fleet-strip-card">' +
        '<div class="fleet-strip-head"><span class="fleet-strip-name">Referee Agent</span><span class="agents-pill" data-tone="ok">Zero custody</span></div>' +
        '<p class="fleet-strip-desc">' + esc(refSub) + ' signs EIP-712 verdicts and serves x402 ($' + (snap && snap.status !== 'ok' ? '0.02' : '0.01') + '). EAC: agent-status only.</p>' +
        (signer ? renderMonoCopyRow(shortHex(signer, 8, 6), signer, 'Copy Referee signer') : '<span class="mono proof-card-meta">Unset</span>') +
      '</article>' +
      '<article class="fleet-strip-card">' +
        '<div class="fleet-strip-head"><span class="fleet-strip-name">Trader Agent</span><span class="agents-pill" data-tone="ok">' + esc(traderHbar) + '</span></div>' +
        '<p class="fleet-strip-desc">' + esc(trSub) + ' executes AssayGuard ($10/tx, $30/24h) and posts HCS audit records.</p>' +
        renderMonoCopyRow(traderId, traderId, 'Copy Trader account') +
      '</article>' +
      '<article class="fleet-strip-card">' +
        '<div class="fleet-strip-head"><span class="fleet-strip-name">AI Decider</span><span class="agents-pill" data-tone="accent">Zero tools</span></div>' +
        '<p class="fleet-strip-desc">Proposes hold, rebalance, or reduce JSON only; clamped deterministically before dry-run.</p>' +
        '<span class="mono proof-card-meta">ERC-8004 Agent ' + esc(agentId) + '</span>' +
      '</article>' +
      '<article class="fleet-strip-card">' +
        '<div class="fleet-strip-head"><span class="fleet-strip-name">MCP &amp; WebMCP</span><span class="agents-pill" data-tone="ok">Read-only</span></div>' +
        '<p class="fleet-strip-desc">5 readOnlyHint tools, 3 assay:// resources, 2 prompts over POST /mcp &amp; browser modelContext.</p>' +
        renderMonoCopyRow('/mcp', publicBase + '/mcp', 'Copy MCP URL') +
      '</article>';
  }

  function renderTopologyAndOnChain() {
    var oc = state.onchain;
    var snap = state.preview;
    var ens = state.ens;
    if (!oc) return;

    // Update hero pills
    setHeroPill(
      'hero-pill-mirror',
      oc.degraded ? ('Mirror partial (' + oc.errors.length + ' warn)') : ('Mirror live ' + oc.network + ' (' + oc.chainId + ')'),
      oc.degraded ? 'warn' : 'ok',
    );
    setHeroPill(
      'hero-pill-guard',
      oc.guard.configured
        ? ((oc.guard.entityId || shortHex(oc.guard.address, 6, 4)) + ' (' + oc.guard.verificationStatus + ')')
        : 'Guard unconfigured',
      oc.guard.verificationStatus === 'exact_match' ? 'ok' : 'accent',
    );
    setHeroPill(
      'hero-pill-hcs',
      oc.hcs.configured
        ? ('HCS ' + oc.hcs.topicId + (oc.hcs.latestSequence != null ? (' seq ' + oc.hcs.latestSequence) : ''))
        : 'HCS unset',
      oc.hcs.configured ? 'ok' : 'warn',
    );

    // Update SVG dynamic node readouts + status dot
    var dotOracle = $('topo-dot-oracles');
    if (dotOracle && snap) dotOracle.dataset.tone = snap.status === 'halt' ? 'halt' : (snap.status === 'warn' ? 'warn' : 'ok');

    var elSubOracles = $('topo-sub-oracles');
    if (elSubOracles && snap && snap.oracle) {
      elSubOracles.textContent = clipText('$' + Number(snap.oracle.priceUsdc).toFixed(5) + ' (' + snap.status.toUpperCase() + ')', 29);
    }
    var elSubPool = $('topo-sub-pool');
    if (elSubPool) {
      elSubPool.textContent = clipText((oc.protocol.poolEntityId || '0.0.3964804') + (snap && snap.pool ? (' TWAP $' + Number(snap.pool.twap).toFixed(4)) : ''), 29);
    }
    var elSubEns = $('topo-sub-ens');
    if (elSubEns) {
      elSubEns.textContent = clipText((ens && ens.resolved ? 'Resolved ' : '') + ((ens && ens.name) || oc.identity.ensName), 29);
    }
    var elSubReferee = $('topo-sub-referee');
    if (elSubReferee) {
      elSubReferee.textContent = clipText(shortHex(oc.identity.refereeSigner, 8, 6) + ' (x402 + MCP)', 34);
    }
    var elSubTrader = $('topo-sub-trader');
    if (elSubTrader) {
      var tBal = oc.trader.hbarHuman != null ? (oc.trader.hbarHuman.toFixed(2) + ' HBAR') : 'balance standby';
      elSubTrader.textContent = clipText((oc.trader.accountId || 'Unset') + ' (' + tBal + ')', 34);
    }
    var elSubGuard = $('topo-sub-guard');
    if (elSubGuard) {
      elSubGuard.textContent = clipText(
        oc.guard.balances.whbarHuman.toFixed(1) + ' WHBAR / ' +
        oc.guard.balances.usdcHuman.toFixed(2) + ' USDC',
        29,
      );
    }
    var elSubHcs = $('topo-sub-hcs');
    if (elSubHcs) {
      elSubHcs.textContent = clipText((oc.hcs.topicId || 'Unset') + (oc.hcs.latestSequence != null ? (' seq ' + oc.hcs.latestSequence) : ''), 29);
    }

    // Float Allocation Card
    var guardMetaEl = $('guard-card-meta');
    if (guardMetaEl) {
      guardMetaEl.innerHTML =
        '<dl class="kv-list">' +
          '<div class="kv-row"><dt class="kv-key">Contract entity</dt><dd class="kv-val mono">' +
            esc(oc.guard.entityId || 'Not resolved') + ' (' + esc(oc.guard.verificationStatus) + ')' +
          '</dd></div>' +
          '<div class="kv-row"><dt class="kv-key">Contract EVM</dt><dd class="kv-val">' +
            (oc.guard.address ? renderMonoCopyRow(shortHex(oc.guard.address, 10, 8), oc.guard.address, 'Copy Guard EVM address') : '<span class="mono">Unconfigured</span>') +
          '</dd></div>' +
        '</dl>';
    }

    var floatFill = $('float-bar-whbar');
    var bandPill = $('float-band-pill');
    var whbarPct = oc.guard.balances.whbarSharePct;
    var inBand = whbarPct == null || (whbarPct >= 20 && whbarPct <= 80);
    if (floatFill) {
      var ratio = whbarPct != null ? Math.max(0, Math.min(1, whbarPct / 100)) : 0;
      floatFill.style.setProperty('--float-ratio', ratio.toFixed(4));
      floatFill.dataset.band = inBand ? 'ok' : 'warn';
    }
    if (bandPill) {
      if (whbarPct == null) {
        bandPill.textContent = 'Awaiting HBAR price';
        bandPill.dataset.tone = 'accent';
      } else if (whbarPct >= 20 && whbarPct <= 80) {
        bandPill.textContent = 'In 20% to 80% target band (' + whbarPct.toFixed(1) + '% WHBAR)';
        bandPill.dataset.tone = 'ok';
      } else {
        bandPill.textContent = 'Outside 20% to 80% target (' + whbarPct.toFixed(1) + '% WHBAR)';
        bandPill.dataset.tone = 'warn';
      }
    }
    if ($('guard-whbar-val')) $('guard-whbar-val').textContent = oc.guard.balances.whbarHuman.toFixed(2) + ' WHBAR';
    if ($('guard-usdc-val')) $('guard-usdc-val').textContent = oc.guard.balances.usdcHuman.toFixed(2) + ' USDC';
    if ($('guard-usd-val')) {
      $('guard-usd-val').textContent =
        oc.guard.balances.totalUsdEstimate != null
          ? (fmtUsd(oc.guard.balances.totalUsdEstimate) + ' (' + (whbarPct != null ? whbarPct.toFixed(1) + '% WHBAR' : 'no share') + ')')
          : 'Awaiting price';
    }

    var guardLinksEl = $('guard-card-links');
    if (guardLinksEl) {
      var links = [];
      if (oc.guard.hashScanUrl) links.push('<a href="' + esc(oc.guard.hashScanUrl) + '" target="_blank" rel="noopener noreferrer">HashScan Contract</a>');
      if (oc.guard.sourcifyUrl) links.push('<a href="' + esc(oc.guard.sourcifyUrl) + '" target="_blank" rel="noopener noreferrer">Sourcify Verify (' + esc(oc.guard.verificationStatus) + ')</a>');
      guardLinksEl.innerHTML = links.join('');
    }

    // Trader Card
    var traderMetaEl = $('trader-card-meta');
    if (traderMetaEl) {
      traderMetaEl.innerHTML =
        '<dl class="kv-list">' +
          '<div class="kv-row"><dt class="kv-key">Account ID</dt><dd class="kv-val">' +
            (oc.trader.accountId ? renderMonoCopyRow(oc.trader.accountId, oc.trader.accountId, 'Copy Trader account ID') : '<span class="mono">Unconfigured</span>') +
          '</dd></div>' +
          '<div class="kv-row"><dt class="kv-key">Trader EVM</dt><dd class="kv-val">' +
            (oc.trader.evmAddress ? renderMonoCopyRow(shortHex(oc.trader.evmAddress, 10, 8), oc.trader.evmAddress, 'Copy Trader EVM address') : '<span class="mono">Unconfigured</span>') +
          '</dd></div>' +
          '<div class="kv-row"><dt class="kv-key">Native HBAR</dt><dd class="kv-val mono">' +
            (oc.trader.hbarHuman != null ? (oc.trader.hbarHuman.toFixed(4) + ' HBAR') : 'Unavailable') +
          '</dd></div>' +
          '<div class="kv-row"><dt class="kv-key">USDC / WHBAR</dt><dd class="kv-val mono">' +
            (oc.trader.usdcHuman != null ? oc.trader.usdcHuman.toFixed(4) : '0.00') + ' USDC / ' +
            (oc.trader.whbarHuman != null ? oc.trader.whbarHuman.toFixed(2) : '0.00') + ' WHBAR' +
          '</dd></div>' +
          (oc.trader.hashScanUrl
            ? '<div class="kv-row"><dt class="kv-key">Explorer</dt><dd class="kv-val"><a href="' + esc(oc.trader.hashScanUrl) + '" target="_blank" rel="noopener noreferrer">Trader on HashScan</a></dd></div>'
            : '') +
        '</dl>';
    }

    // Verified Proof Cards
    var p = oc.verifiedProofs;
    var proofGrid = $('proof-grid');
    if (proofGrid && p) {
      proofGrid.innerHTML =
        '<div class="proof-card">' +
          '<span class="proof-card-title">Mainnet AssayGuard (' + esc(p.mainnetGuardEntityId) + ')</span>' +
          '<span class="proof-card-meta mono">' + esc(shortHex(p.mainnetGuardAddress, 10, 8)) + '</span>' +
          '<div class="topo-inspector-links"><a href="' + esc(p.mainnetGuardHashScanUrl) + '" target="_blank" rel="noopener noreferrer">HashScan</a><a href="' + esc(p.mainnetGuardSourcifyUrl) + '" target="_blank" rel="noopener noreferrer">Sourcify exact_match</a></div>' +
        '</div>' +
        '<div class="proof-card">' +
          '<span class="proof-card-title">Testnet Allowed Swap (' + esc(p.testnetGuardEntityId) + ')</span>' +
          '<span class="proof-card-meta mono">' + esc(shortHex(p.testnetAllowedSwapTx, 10, 8)) + '</span>' +
          '<div class="topo-inspector-links"><a href="' + esc(p.testnetAllowedSwapUrl) + '" target="_blank" rel="noopener noreferrer">HashScan Tx</a></div>' +
        '</div>' +
        '<div class="proof-card">' +
          '<span class="proof-card-title">Testnet GapTooWide(295) Revert</span>' +
          '<span class="proof-card-meta mono">' + esc(shortHex(p.testnetRevertTx, 10, 8)) + '</span>' +
          '<div class="topo-inspector-links"><a href="' + esc(p.testnetRevertUrl) + '" target="_blank" rel="noopener noreferrer">HashScan Revert</a></div>' +
        '</div>' +
        '<div class="proof-card">' +
          '<span class="proof-card-title">ERC-8004 Identity (Agent ' + esc(p.testnetErc8004AgentId) + ')</span>' +
          '<span class="proof-card-meta mono">' + esc(shortHex(p.testnetErc8004Tx, 10, 8)) + '</span>' +
          '<div class="topo-inspector-links"><a href="' + esc(p.testnetErc8004Url) + '" target="_blank" rel="noopener noreferrer">HashScan Mint</a></div>' +
        '</div>';
    }

    // Recent Guard Executions table (decoded methodName + decodedError)
    var execBody = $('guard-executions-body');
    if (execBody) {
      var execs = oc.guard.recentExecutions || [];
      if (!execs.length) {
        execBody.innerHTML = '<tr><td colspan="4"><div class="empty-state-box">No Mirror Node contract calls found for configured guard yet.</div></td></tr>';
      } else {
        execBody.innerHTML = execs
          .map(function (ex) {
            var ok = ex.result === 'SUCCESS';
            var pill = ok ? '<span class="agents-pill" data-tone="ok">SUCCESS</span>' : '<span class="agents-pill" data-tone="halt">' + esc(ex.result) + '</span>';
            var callLabel = ex.methodName || ex.selector || 'call';
            var errHtml = !ok && ex.decodedError ? ('<div class="proof-card-meta mono exec-err-meta">' + esc(ex.decodedError) + '</div>') : '';
            var gas = ex.gasUsed != null ? String(ex.gasUsed) : 'N/A';
            var timeNote = fmtMirrorTs(ex.timestamp);
            return (
              '<tr>' +
                '<td class="mono">' + pill + '</td>' +
                '<td class="mono exec-call-cell">' + esc(callLabel) + errHtml + '</td>' +
                '<td class="num mono">' + esc(gas) + '</td>' +
                '<td><a href="' + esc(ex.hashScanUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(shortHex(ex.hash, 8, 6)) + '</a><div class="proof-card-meta mono">' + esc(timeNote) + '</div></td>' +
              '</tr>'
            );
          })
          .join('');
      }
    }

    // Recent HCS Messages table (single escape)
    var hcsBody = $('hcs-messages-body');
    if (hcsBody) {
      var msgs = oc.hcs.recentMessages || [];
      if (!msgs.length) {
        hcsBody.innerHTML = '<tr><td colspan="4"><div class="empty-state-box">No HCS messages fetched from Mirror Node yet.</div></td></tr>';
      } else {
        hcsBody.innerHTML = msgs
          .map(function (m) {
            var tsText = m.ts ? fmtTime(m.ts).slice(11, 19) : (m.consensusTimestamp || 'N/A');
            var badgeClass = m.type === 'rev' ? 'badge-ok' : (m.type === 'cost' ? 'badge-warn' : '');
            return (
              '<tr>' +
                '<td class="num mono"><a href="' + esc(m.hashScanUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(m.sequenceNumber) + '</a></td>' +
                '<td><span class="badge ' + badgeClass + ' mono">' + esc(m.type) + '</span></td>' +
                '<td class="hcs-summary-cell">' + esc(m.summary) + '</td>' +
                '<td class="age-cell mono">' + esc(tsText) + '</td>' +
              '</tr>'
            );
          })
          .join('');
      }
    }

    renderFleetStrip();
    var inspectorBox = $('topo-inspector');
    if (!inspectorBox || !inspectorBox.contains(document.activeElement)) {
      renderInspector(state.selectedNode);
    }
  }

  function buildMcpPayload(presetKey) {
    var sellSelect = $('mcp-sell-hbar');
    var amountInput = $('mcp-amount-in');
    var ensInput = $('mcp-ens-name');
    var sellHbar = sellSelect ? sellSelect.value !== 'false' : true;
    var parsedAmount = Number(amountInput ? amountInput.value : 100);
    var amountIn = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 100;
    var ensName = (ensInput && ensInput.value.trim()) || bootstrap.ensName || 'assay.eth';
    var snapId = (state.preview && state.preview.id) || 'assay-000001';

    if (presetKey === 'tools_list') return { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
    if (presetKey === 'resources_list') return { jsonrpc: '2.0', id: 2, method: 'resources/list', params: {} };
    if (presetKey === 'prompts_list') return { jsonrpc: '2.0', id: 3, method: 'prompts/list', params: {} };
    if (presetKey === 'get_integrity') return { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_integrity', arguments: { asset: 'HBAR' } } };
    if (presetKey === 'check_trade') return { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'check_trade', arguments: { sellHbar: sellHbar, amountIn: amountIn } } };
    if (presetKey === 'verify_snapshot') return { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'verify_snapshot', arguments: { snapshotId: snapId, ensName: ensName } } };
    if (presetKey === 'get_ledger') return { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_ledger', arguments: { limit: 10 } } };
    if (presetKey === 'resolve_agent_identity') return { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'resolve_agent_identity', arguments: { ensName: ensName } } };
    if (presetKey === 'read_preview') return { jsonrpc: '2.0', id: 9, method: 'resources/read', params: { uri: 'assay://integrity/hbar/preview' } };
    if (presetKey === 'read_ledger') return { jsonrpc: '2.0', id: 10, method: 'resources/read', params: { uri: 'assay://ledger/summary' } };
    if (presetKey === 'read_topology') return { jsonrpc: '2.0', id: 11, method: 'resources/read', params: { uri: 'assay://onchain/topology' } };
    if (presetKey === 'prompt_provenance') {
      return {
        jsonrpc: '2.0',
        id: 12,
        method: 'prompts/get',
        params: { name: 'verify_assay_provenance', arguments: { ensName: ensName } },
      };
    }
    return {
      jsonrpc: '2.0',
      id: 13,
      method: 'prompts/get',
      params: {
        name: 'pre_trade_safety_audit',
        arguments: { sellHbar: String(sellHbar), amountIn: String(amountIn) },
      },
    };
  }

  function renderMcpResponseDisplay() {
    var resPre = $('mcp-response-pre');
    if (!resPre) return;
    var rawText = state.lastRawRpcText;
    if (!rawText) return;

    if (state.mcpViewMode === 'raw') {
      try {
        resPre.textContent = JSON.stringify(JSON.parse(rawText), null, 2);
      } catch (_e) {
        resPre.textContent = rawText;
      }
      return;
    }

    // Decoded mode: unwrap tool content[0].text or resource contents[0].text JSON cleanly
    try {
      var parsed = JSON.parse(rawText);
      var result = parsed && parsed.result ? parsed.result : parsed;
      var innerText = null;
      if (result && Array.isArray(result.content) && result.content[0] && typeof result.content[0].text === 'string') {
        innerText = result.content[0].text;
      } else if (result && Array.isArray(result.contents) && result.contents[0] && typeof result.contents[0].text === 'string') {
        innerText = result.contents[0].text;
      }
      if (innerText !== null) {
        try {
          resPre.textContent = JSON.stringify(JSON.parse(innerText), null, 2);
        } catch (_ie) {
          resPre.textContent = innerText;
        }
        return;
      }
      resPre.textContent = JSON.stringify(result, null, 2);
    } catch (_err) {
      resPre.textContent = rawText;
    }
  }

  function setMcpViewMode(mode) {
    state.mcpViewMode = mode === 'raw' ? 'raw' : 'decoded';
    var decBtn = $('mcp-view-decoded');
    var rawBtn = $('mcp-view-raw');
    if (decBtn) decBtn.setAttribute('aria-pressed', String(state.mcpViewMode === 'decoded'));
    if (rawBtn) rawBtn.setAttribute('aria-pressed', String(state.mcpViewMode === 'raw'));
    renderMcpResponseDisplay();
  }

  function buildMcpCurlCommand() {
    var compact = '{}';
    try {
      compact = JSON.stringify(JSON.parse(state.lastMcpRequest || '{}'));
    } catch (_e) {
      compact = state.lastMcpRequest || '{}';
    }
    var safeBody = compact.replace(/'/g, "'\\\\''");
    return [
      'curl -s -X POST ' + publicBase + '/mcp',
      '  -H "Content-Type: application/json"',
      '  -H "Accept: application/json, text/event-stream"',
      "  -d '" + safeBody + "'",
    ].join(' \\\\\\n');
  }

  function updateMcpPresetUi(presetKey) {
    state.activePreset = presetKey;
    var btns = document.querySelectorAll('.mcp-preset-btn[data-mcp-preset]');
    for (var i = 0; i < btns.length; i++) {
      var active = btns[i].getAttribute('data-mcp-preset') === presetKey;
      btns[i].setAttribute('aria-pressed', String(active));
    }
    var payload = buildMcpPayload(presetKey);
    var pretty = JSON.stringify(payload, null, 2);
    state.lastMcpRequest = pretty;
    var reqPre = $('mcp-request-pre');
    if (reqPre) reqPre.textContent = pretty;
  }

  async function runMcpPlayground(presetKey) {
    updateMcpPresetUi(presetKey);
    var seq = ++mcpSeq;
    if (mcpController) mcpController.abort();
    mcpController = typeof AbortController === 'function' ? new AbortController() : null;
    var runBtn = $('mcp-run-btn');
    var statusPill = $('mcp-response-status');
    var resPre = $('mcp-response-pre');
    if (runBtn) runBtn.disabled = true;
    if (statusPill) {
      statusPill.textContent = 'Running POST /mcp...';
      statusPill.dataset.tone = 'accent';
    }
    var started = Date.now();
    try {
      var fetchOpts = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: state.lastMcpRequest,
      };
      if (mcpController) fetchOpts.signal = mcpController.signal;
      var res = await fetch('/mcp', fetchOpts);
      if (seq !== mcpSeq) return;
      var elapsed = Date.now() - started;
      var text = await res.text();
      if (seq !== mcpSeq) return;
      state.lastRawRpcText = text;
      state.lastHttpStatus = res.status;
      state.lastElapsedMs = elapsed;
      renderMcpResponseDisplay();
      if (statusPill) {
        statusPill.textContent = 'HTTP ' + res.status + ' (' + elapsed + ' ms)';
        statusPill.dataset.tone = res.ok ? 'ok' : 'warn';
      }
      announceStatus('MCP call finished with HTTP ' + res.status);
    } catch (err) {
      if (seq !== mcpSeq || (err && err.name === 'AbortError')) return;
      var errJson = JSON.stringify({ error: err && err.message ? err.message : String(err) }, null, 2);
      state.lastRawRpcText = errJson;
      if (resPre) resPre.textContent = errJson;
      if (statusPill) {
        statusPill.textContent = 'Request failed';
        statusPill.dataset.tone = 'warn';
      }
    } finally {
      if (runBtn && seq === mcpSeq) runBtn.disabled = false;
    }
  }

  function renderConfigSnippet(tabKey, opts) {
    state.configTab = tabKey;
    var seg = $('mcp-cfg-segmented');
    var order = ['claude', 'cursor', 'codex', 'inspector', 'rest'];
    var idx = order.indexOf(tabKey);
    setSegmentedIndex(seg, idx >= 0 ? idx : 0, 'aria-selected', opts);

    var mcpUrl = publicBase + '/mcp';
    var snippet = '';
    if (tabKey === 'claude') {
      snippet = JSON.stringify(
        {
          mcpServers: {
            assay: {
              type: 'http',
              url: mcpUrl,
            },
          },
        },
        null,
        2,
      );
    } else if (tabKey === 'cursor') {
      snippet = JSON.stringify(
        {
          mcpServers: {
            assay: {
              url: mcpUrl,
            },
          },
        },
        null,
        2,
      );
    } else if (tabKey === 'codex') {
      snippet = [
        '[mcp_servers.assay]',
        'url = "' + mcpUrl + '"',
        '',
        '# Stateless Streamable HTTP: 5 read-only tools, 3 resources, 2 prompts',
      ].join('\\n');
    } else if (tabKey === 'inspector') {
      snippet = [
        'npx @modelcontextprotocol/inspector',
        '# Transport: Streamable HTTP',
        '# URL: ' + mcpUrl,
        '',
        '# Or direct JSON-RPC probe:',
        'curl -s -X POST ' + mcpUrl + ' \\\\',
        '  -H "Content-Type: application/json" \\\\',
        '  -H "Accept: application/json, text/event-stream" \\\\',
        '  -d \\'{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\\' | jq .',
      ].join('\\n');
    } else {
      snippet = [
        '# Plain-text machine index for AI agents & scrapers',
        'curl -s ' + publicBase + '/llms.txt',
        '',
        '# Cached Hedera Mirror Node topology + balances + HCS feed',
        'curl -s ' + publicBase + '/v1/onchain | jq "{network, guard: .guard.entityId, whbar: .guard.balances.whbarHuman, usdc: .guard.balances.usdcHuman}"',
        '',
        '# Free preview vs paid x402 integrity snapshot ($0.01 USDC)',
        'curl -s ' + publicBase + '/v1/preview/HBAR | jq "{id, status, gapBps}"',
        'curl -i ' + publicBase + '/v1/integrity/HBAR',
      ].join('\\n');
    }

    var codeEl = $('mcp-cfg-code');
    if (codeEl) {
      codeEl.textContent = snippet;
      codeEl.setAttribute('aria-labelledby', 'cfg-' + (idx >= 0 ? order[idx] : 'claude'));
    }
  }

  function registerWebMcpTools() {
    var pill = $('webmcp-status');
    var label = $('webmcp-status-text');

    if (
      typeof document !== 'undefined' &&
      document.modelContext &&
      typeof document.modelContext.registerTool === 'function'
    ) {
      try {
        document.modelContext.registerTool({
          name: 'get_integrity',
          description: 'Returns the latest 5-minute preview HBAR/USDC price-integrity verdict from Assay and the paid x402 URL for a fresh verdict.',
          inputSchema: {
            type: 'object',
            properties: {
              asset: { type: 'string', enum: ['HBAR'], default: 'HBAR' },
            },
          },
          annotations: { readOnlyHint: true },
          execute: async function () {
            var preview = await fetchJson('/v1/preview/HBAR');
            var priceUsd = preview && preview.status !== 'ok' ? 0.02 : 0.01;
            var usdcAsset = bootstrap.network === 'testnet' ? 'USDC (0.0.429274)' : 'USDC (0.0.456858)';
            return {
              verdict: preview,
              paidEndpoint: originBase + '/v1/integrity/HBAR',
              priceUsd: priceUsd,
              asset: usdcAsset,
            };
          },
        });

        document.modelContext.registerTool({
          name: 'check_trade',
          description: 'Simulates AssayGuard on preview data to determine whether a proposed HBAR/USDC trade would pass or revert, returning spot output and oracle floor.',
          inputSchema: {
            type: 'object',
            properties: {
              sellHbar: { type: 'boolean', description: 'True to sell WHBAR for USDC, false to buy WHBAR with USDC.' },
              amountIn: { type: 'number', description: 'Trade input size in human units (HBAR when sellHbar=true, USDC otherwise).' },
              amountHbar: { type: 'number', description: 'Alias for amountIn when selling HBAR.' },
            },
            required: ['sellHbar'],
          },
          annotations: { readOnlyHint: true },
          execute: async function (args) {
            var sell = Boolean(args && args.sellHbar);
            var amount = Number((args && (args.amountIn != null ? args.amountIn : args.amountHbar)) || 100);
            return await fetchJson('/v1/check-trade?sellHbar=' + String(sell) + '&amountIn=' + encodeURIComponent(String(amount)));
          },
        });

        document.modelContext.registerTool({
          name: 'verify_snapshot',
          description: 'Verifies an Assay snapshot EIP-712 signature against the ENS signer and replays Chainlink + SaucerSwap pool reads at the snapshot block via Hedera Mirror Node.',
          inputSchema: {
            type: 'object',
            properties: {
              snapshotId: { type: 'string', description: 'Stored Assay snapshot ID.' },
              snapshot: { type: 'object', description: 'Optional full SignedSnapshot payload to verify via POST /v1/verify.' },
              expectedSigner: { type: 'string', description: 'Optional expected EVM signer address.' },
            },
          },
          annotations: { readOnlyHint: true },
          execute: async function (args) {
            if (args && args.snapshot) {
              return await fetchJson('/v1/verify', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  snapshot: args.snapshot,
                  expectedSigner: args.expectedSigner || (state.ens && state.ens.signerAddress) || bootstrap.refereeAddress || undefined,
                }),
              });
            }
            var id = (args && args.snapshotId) || (state.preview && state.preview.id);
            if (!id) throw new Error('No snapshotId provided or loaded.');
            return await fetchJson('/v1/verify/' + encodeURIComponent(id));
          },
        });

        document.modelContext.registerTool({
          name: 'get_ledger',
          description: 'Returns Assay public clearinghouse books (revenue, costs, net USD, runway days), recent HCS events, and shadow decisions.',
          inputSchema: {
            type: 'object',
            properties: {
              limit: { type: 'number', default: 10 },
            },
          },
          annotations: { readOnlyHint: true },
          execute: async function () {
            return await fetchJson('/v1/ledger');
          },
        });

        document.modelContext.registerTool({
          name: 'resolve_agent_identity',
          description: 'Resolves an ENSv2 Assay identity on Ethereum Sepolia including referee.* and trader.* fleet subnames and endpoints.',
          inputSchema: {
            type: 'object',
            properties: {
              ensName: { type: 'string', description: 'ENSv2 name to resolve.' },
            },
          },
          annotations: { readOnlyHint: true },
          execute: async function (args) {
            var target = (args && args.ensName) || bootstrap.ensName || 'assay.eth';
            return await fetchJson('/v1/ens/resolve?name=' + encodeURIComponent(target));
          },
        });

        if (pill) pill.dataset.active = 'true';
        if (label) label.textContent = 'WebMCP active (5 read-only tools registered)';
      } catch (_err) {
        if (label) label.textContent = 'WebMCP registration skipped';
      }
    } else if (label) {
      label.textContent = 'WebMCP standby (enable browser modelContext)';
    }
  }

  async function refreshAll() {
    var seq = ++loadSeq;
    if (loadController) loadController.abort();
    loadController = typeof AbortController === 'function' ? new AbortController() : null;
    var signal = loadController ? loadController.signal : undefined;
    var ensTarget = encodeURIComponent(bootstrap.ensName || 'assay.eth');
    var refreshBtn = $('refresh-onchain-btn');
    if (refreshBtn) refreshBtn.disabled = true;

    try {
      var settled = await Promise.allSettled([
        fetchJson('/v1/onchain', signal ? { signal: signal } : undefined),
        fetchJson('/v1/preview/HBAR', signal ? { signal: signal } : undefined),
        fetchJson('/v1/ens/resolve?name=' + ensTarget, signal ? { signal: signal } : undefined),
        fetchJson('/v1/ledger', signal ? { signal: signal } : undefined),
      ]);
      if (seq !== loadSeq) return;
      if (settled[0].status === 'fulfilled') state.onchain = settled[0].value;
      if (settled[1].status === 'fulfilled') state.preview = settled[1].value;
      if (settled[2].status === 'fulfilled') state.ens = settled[2].value;
      if (settled[3].status === 'fulfilled') state.ledger = settled[3].value;
      renderTopologyAndOnChain();
      updateMcpPresetUi(state.activePreset);
    } catch (_err) {
      // Ignore aborts
    } finally {
      if (refreshBtn && seq === loadSeq) refreshBtn.disabled = false;
    }
  }

  function wireEvents() {
    var scSeg = $('topo-scenario-seg');
    if (scSeg) {
      var scOrder = ['all', 'x402', 'swap', 'revert', 'ens'];
      scSeg.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.segmented-btn[data-scenario]') : null;
        if (!btn) return;
        applyScenario(btn.getAttribute('data-scenario') || 'all', { instant: false });
      });
      wireSegmentedKeyboard(scSeg, function (idx, navOpts) {
        applyScenario(scOrder[idx] || 'all', navOpts);
      });
    }

    var nodes = document.querySelectorAll('.topo-node[data-node]');
    for (var i = 0; i < nodes.length; i++) {
      (function (node) {
        node.addEventListener('click', function () {
          renderInspector(node.getAttribute('data-node') || 'guard', { announce: true });
        });
        node.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            renderInspector(node.getAttribute('data-node') || 'guard', { announce: true });
          }
        });
      })(nodes[i]);
    }

    var presetList = document.querySelector('.mcp-preset-list');
    var presetBtns = document.querySelectorAll('.mcp-preset-btn[data-mcp-preset]');
    if (presetList && presetBtns.length) {
      presetList.addEventListener('keydown', function (e) {
        var key = e.key;
        if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
        var list = Array.prototype.slice.call(presetBtns);
        var focused = e.target && e.target.closest ? e.target.closest('.mcp-preset-btn') : null;
        var cur = focused ? list.indexOf(focused) : -1;
        if (cur < 0) cur = 0;
        var next = cur;
        if (key === 'Home') next = 0;
        else if (key === 'End') next = list.length - 1;
        else if (key === 'ArrowDown') next = (cur + 1) % list.length;
        else if (key === 'ArrowUp') next = (cur - 1 + list.length) % list.length;
        e.preventDefault();
        if (list[next]) list[next].focus();
      });
    }
    for (var j = 0; j < presetBtns.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          runMcpPlayground(btn.getAttribute('data-mcp-preset') || 'tools_list');
        });
      })(presetBtns[j]);
    }

    var runBtn = $('mcp-run-btn');
    if (runBtn) {
      runBtn.addEventListener('click', function () {
        runMcpPlayground(state.activePreset);
      });
    }

    var decBtn = $('mcp-view-decoded');
    var rawBtn = $('mcp-view-raw');
    if (decBtn) decBtn.addEventListener('click', function () { setMcpViewMode('decoded'); });
    if (rawBtn) rawBtn.addEventListener('click', function () { setMcpViewMode('raw'); });

    var copyCurlBtn = $('copy-mcp-curl-btn');
    if (copyCurlBtn) {
      copyCurlBtn.addEventListener('click', function () {
        copyTextWithFeedback(copyCurlBtn, buildMcpCurlCommand(), 'Copy cURL', 'Copied cURL');
      });
    }

    var sellSel = $('mcp-sell-hbar');
    var amtIn = $('mcp-amount-in');
    var ensIn = $('mcp-ens-name');
    [sellSel, amtIn, ensIn].forEach(function (el) {
      if (!el) return;
      el.addEventListener('change', function () {
        updateMcpPresetUi(state.activePreset);
      });
      el.addEventListener('input', function () {
        updateMcpPresetUi(state.activePreset);
      });
    });

    var refreshBtn = $('refresh-onchain-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        refreshAll();
      });
    }

    var copyEndpointBtn = $('copy-mcp-endpoint-btn');
    if (copyEndpointBtn) {
      copyEndpointBtn.addEventListener('click', function () {
        copyTextWithFeedback(copyEndpointBtn, publicBase + '/mcp', 'Copy MCP URL', 'Copied MCP URL');
      });
    }

    var copyRespBtn = $('copy-mcp-resp-btn');
    if (copyRespBtn) {
      copyRespBtn.addEventListener('click', function () {
        var pre = $('mcp-response-pre');
        copyTextWithFeedback(copyRespBtn, pre ? pre.textContent : '', 'Copy response', 'Copied JSON');
      });
    }

    var cfgSeg = $('mcp-cfg-segmented');
    if (cfgSeg) {
      var order = ['claude', 'cursor', 'codex', 'inspector', 'rest'];
      cfgSeg.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.segmented-btn[data-cfg]') : null;
        if (!btn) return;
        renderConfigSnippet(btn.getAttribute('data-cfg') || 'claude', { instant: false });
      });
      wireSegmentedKeyboard(cfgSeg, function (idx, navOpts) {
        renderConfigSnippet(order[idx] || 'claude', navOpts);
      });
    }

    var copyCfgBtn = $('copy-mcp-cfg-btn');
    if (copyCfgBtn) {
      copyCfgBtn.addEventListener('click', function () {
        var pre = $('mcp-cfg-code');
        copyTextWithFeedback(copyCfgBtn, pre ? pre.textContent : '', 'Copy config', 'Copied config');
      });
    }

    document.addEventListener('click', function (e) {
      var target = e.target && e.target.closest ? e.target.closest('.icon-copy-btn[data-copy-value]') : null;
      if (!target) return;
      copyTextWithFeedback(target, target.getAttribute('data-copy-value'), '', '');
    });

    var topoSvg = $('topo-svg');
    if (topoSvg && typeof IntersectionObserver === 'function') {
      var svgObserver = new IntersectionObserver(function (entries) {
        if (!entries || !entries.length) return;
        topoSvg.dataset.paused = entries[0].isIntersecting && !document.hidden ? 'false' : 'true';
      });
      svgObserver.observe(topoSvg);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) topoSvg.dataset.paused = 'true';
      });
    }
  }

  initTheme();
  wireEvents();
  registerWebMcpTools();
  renderFleetStrip();
  applyScenario('all', { instant: true });
  renderConfigSnippet('claude', { instant: true });
  updateMcpPresetUi('tools_list');
  refreshAll();
  runMcpPlayground('tools_list');
})();
`;
}

/**
 * Renders the self-contained Assay Agents, MCP Docs & On-Chain Explorer page (GET /agents).
 */
export function renderAgentsPage(opts: LivePageRenderOptions): string {
  const safeEnsName = escapeHtml(opts.ensName || 'assay.eth');
  const networkLabel = opts.network === 'testnet' ? 'Hedera testnet' : 'Hedera mainnet';
  const baseUrl = (opts.publicBaseUrl || 'https://assay.assayhbar.com').replace(/\/+$/, '');
  const chainId = opts.network === 'testnet' ? 296 : 295;
  const expectedSigner = opts.refereeAddress ?? '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd';

  const bootstrapJson = safeJsonForScript({
    ensName: opts.ensName || 'assay.eth',
    publicBaseUrl: baseUrl,
    network: opts.network,
    chainId,
    hcsTopicId: opts.hcsTopicId,
    guardAddress: opts.guardAddress,
    refereeAddress: expectedSigner,
    traderAccountId: opts.traderAccountId,
    erc8004AgentId: opts.erc8004AgentId ?? null,
  });

  const clientScript = buildAgentsClientScript();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Assay Agents, MCP &amp; On-Chain Explorer (${safeEnsName})</title>
  <meta name="description" content="Interactive Hedera on-chain topology, live AssayGuard float explorer, stateless POST /mcp playground, and AI agent integration docs." />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Instrument+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <script>(function(){try{var t=localStorage.getItem('assay-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t;}}catch(_e){}})();</script>
  <style>${ASSAY_STYLES}</style>
</head>
<body>
  <a class="skip-link" href="#agents-main">Skip to agents explorer</a>
  <header class="instrument-header">
    <div class="wrap header-inner">
      <a class="brand-mark" href="/">
        <svg class="brand-hallmark" viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <rect x="1.5" y="1.5" width="25" height="25" rx="6" stroke="currentColor" stroke-width="1.5" />
          <line x1="14" y1="6" x2="14" y2="22" stroke="currentColor" stroke-width="1.5" />
          <line x1="6.5" y1="10.5" x2="21.5" y2="10.5" stroke="currentColor" stroke-width="1.5" />
          <polygon points="14,7.5 16.2,10.5 14,13.5 11.8,10.5" fill="currentColor" />
          <path d="M6.5 10.5 L4.8 16.5 H8.2 Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" />
          <path d="M21.5 10.5 L19.8 16.5 H23.2 Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" />
          <line x1="10" y1="22" x2="18" y2="22" stroke="currentColor" stroke-width="1.5" />
        </svg>
        <span class="brand-wordmark">Assay</span>
        <span class="brand-network">${escapeHtml(networkLabel)}</span>
      </a>

      <div class="header-controls">
        <nav class="header-nav" aria-label="Primary views">
          <a class="nav-pill" href="/">Instrument</a>
          <a class="nav-pill" href="/agents" aria-current="page">Agents &amp; MCP</a>
        </nav>
        <button id="theme-toggle" class="btn btn-secondary" type="button" aria-pressed="false">
          <span class="theme-icon-wrap" aria-hidden="true">
            <svg class="btn-svg theme-icon-moon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M13.5 9.8A5.5 5.5 0 0 1 6.2 2.5 5.5 5.5 0 1 0 13.5 9.8Z" />
            </svg>
            <svg class="btn-svg theme-icon-sun" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="8" cy="8" r="3" />
              <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
            </svg>
          </span>
          <span id="theme-toggle-label">Dark mode</span>
        </button>
      </div>
    </div>
  </header>

  <main id="agents-main" class="wrap bench-main" tabindex="-1">
    <section id="panel-agents-hero" class="agents-hero" aria-labelledby="agents-hero-heading">
      <div class="agents-hero-top">
        <div>
          <h1 id="agents-hero-heading" class="agents-hero-title">Agents, MCP &amp; On-Chain Architecture</h1>
          <p class="agents-hero-sub">
            Live Hedera Mirror Node telemetry for <span class="mono">${safeEnsName}</span>, interactive scenario flow explorer, stateless Streamable HTTP MCP playground (<span class="mono">POST /mcp</span>), and ready-to-paste AI client configurations.
          </p>
        </div>
        <div class="agents-hero-actions">
          <button id="refresh-onchain-btn" class="btn btn-secondary" type="button">
            <span class="btn-label">Refresh on-chain</span>
          </button>
          <button id="copy-mcp-endpoint-btn" class="btn btn-primary" type="button" data-copied="false">
            ${COPY_ICON_PAIR_HTML}
            <span class="btn-label">Copy MCP URL</span>
          </button>
          <a class="btn btn-secondary" href="/llms.txt">llms.txt</a>
          <a class="btn btn-secondary" href="/v1/onchain">/v1/onchain</a>
        </div>
      </div>
      <div class="agents-meta-strip">
        <div class="telemetry-cell">
          <span class="cell-label">Mirror Node status</span>
          <span id="hero-pill-mirror" class="agents-pill">Syncing...</span>
        </div>
        <div class="telemetry-cell">
          <span class="cell-label">Execution guard</span>
          <span id="hero-pill-guard" class="agents-pill" data-tone="accent">Checking...</span>
        </div>
        <div class="telemetry-cell">
          <span class="cell-label">Public ledger topic</span>
          <span id="hero-pill-hcs" class="agents-pill">Checking...</span>
        </div>
        <div class="telemetry-cell">
          <span class="cell-label">MCP capabilities</span>
          <span id="hero-pill-mcp" class="agents-pill" data-tone="ok">5 tools / 3 resources / 2 prompts</span>
        </div>
      </div>
    </section>

    <div class="agents-stack">
      <section id="panel-topology" class="plate" aria-labelledby="heading-topology">
        <div class="plate-head">
          <h2 id="heading-topology" class="plate-title">Interactive on-chain topology and scenario flows</h2>
          <p class="plate-note">Switch live execution paths or select any node to inspect addresses, Mirror Node state, and trust boundaries</p>
        </div>
        <div class="plate-body">
          <div class="topo-toolbar">
            <div id="topo-scenario-seg" class="segmented segmented-wrap" role="toolbar" aria-label="Topology scenario flows" style="--seg-count: 5; --seg-index: 0;">
              <span class="segmented-thumb" aria-hidden="true"></span>
              <button class="segmented-btn" type="button" data-scenario="all" aria-pressed="true" tabindex="0">Full system</button>
              <button class="segmented-btn" type="button" data-scenario="x402" aria-pressed="false" tabindex="-1">x402 Verdict</button>
              <button class="segmented-btn" type="button" data-scenario="swap" aria-pressed="false" tabindex="-1">Guarded Swap</button>
              <button class="segmented-btn" type="button" data-scenario="revert" aria-pressed="false" tabindex="-1">GapTooWide Revert</button>
              <button class="segmented-btn" type="button" data-scenario="ens" aria-pressed="false" tabindex="-1">ENSv2 Discovery</button>
            </div>
            <div id="topo-flow-callout" class="topo-flow-callout" data-tone="accent" aria-live="polite">
              <span id="topo-flow-text">Inspecting full system architecture across Hedera Mirror Node and Ethereum Sepolia ENSv2.</span>
              <span id="topo-flow-badge" class="agents-pill" data-tone="accent">End-to-end architecture</span>
            </div>
          </div>

          <div class="topo-layout">
            <div class="topo-canvas-wrap">
              <div class="topo-svg-scroll" tabindex="0" role="region" aria-label="Scrollable on-chain architecture diagram">
              <svg id="topo-svg" class="topo-svg" viewBox="0 0 960 390" role="img" aria-label="Assay on-chain and off-chain agent architecture graph">
                <defs>
                  <marker id="topo-arrow-marker" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 1 2 L 8 5 L 1 8 z" fill="currentColor" />
                  </marker>
                  <clipPath id="topo-clip-col1"><rect x="28" y="48" width="212" height="310" /></clipPath>
                  <clipPath id="topo-clip-col2"><rect x="352" y="48" width="246" height="300" /></clipPath>
                  <clipPath id="topo-clip-col3"><rect x="716" y="48" width="212" height="300" /></clipPath>
                </defs>

                <!-- Zero-crossing architectural connection channels -->
                <path class="topo-edge" data-edge="oracles-referee" data-from="oracles" data-to="referee" marker-end="url(#topo-arrow-marker)" d="M 252 91 L 342 96" />
                <path class="topo-edge" data-edge="pool-referee" data-from="pool" data-to="referee" marker-end="url(#topo-arrow-marker)" d="M 252 196 C 300 196, 300 126, 342 126" />
                <path class="topo-edge" data-edge="ens-referee" data-from="ens" data-to="referee" marker-end="url(#topo-arrow-marker)" d="M 252 311 C 314 311, 314 154, 342 154" />
                <path class="topo-edge" data-edge="oracles-guard" data-from="oracles" data-to="guard" marker-end="url(#topo-arrow-marker)" d="M 135 48 L 135 24 Q 135 16 143 16 L 815 16 Q 823 16 823 24 L 823 58" />
                <path class="topo-edge" data-edge="referee-trader" data-from="referee" data-to="trader" marker-end="url(#topo-arrow-marker)" d="M 476 174 L 476 216" />
                <path class="topo-edge" data-edge="trader-guard" data-from="trader" data-to="guard" marker-end="url(#topo-arrow-marker)" d="M 610 234 L 648 234 Q 656 234 656 226 L 656 136 Q 656 128 664 128 L 706 128" />
                <path class="topo-edge" data-edge="trader-hcs" data-from="trader" data-to="hcs" marker-end="url(#topo-arrow-marker)" d="M 610 282 L 706 282" />
                <path class="topo-edge" data-edge="guard-pool" data-from="guard" data-to="pool" marker-end="url(#topo-arrow-marker)" d="M 940 118 L 944 118 Q 950 118 950 124 L 950 366 Q 950 374 942 374 L 284 374 Q 276 374 276 366 L 276 226 Q 276 218 268 218 L 252 218" />

                <!-- Animated flow overlays -->
                <path class="topo-edge-flow" data-edge="oracles-referee" data-from="oracles" data-to="referee" d="M 252 91 L 342 96" />
                <path class="topo-edge-flow" data-edge="pool-referee" data-from="pool" data-to="referee" d="M 252 196 C 300 196, 300 126, 342 126" />
                <path class="topo-edge-flow" data-edge="ens-referee" data-from="ens" data-to="referee" d="M 252 311 C 314 311, 314 154, 342 154" />
                <path class="topo-edge-flow" data-edge="oracles-guard" data-from="oracles" data-to="guard" d="M 135 48 L 135 24 Q 135 16 143 16 L 815 16 Q 823 16 823 24 L 823 58" />
                <path class="topo-edge-flow" data-edge="referee-trader" data-from="referee" data-to="trader" data-tone="ok" data-default-tone="ok" d="M 476 174 L 476 216" />
                <path class="topo-edge-flow" data-edge="trader-guard" data-from="trader" data-to="guard" data-tone="ok" data-default-tone="ok" d="M 610 234 L 648 234 Q 656 234 656 226 L 656 136 Q 656 128 664 128 L 706 128" />
                <path class="topo-edge-flow" data-edge="trader-hcs" data-from="trader" data-to="hcs" data-tone="ok" data-default-tone="ok" d="M 610 282 L 706 282" />
                <path class="topo-edge-flow" data-edge="guard-pool" data-from="guard" data-to="pool" data-tone="ok" data-default-tone="ok" d="M 940 118 L 944 118 Q 950 118 950 124 L 950 366 Q 950 374 942 374 L 284 374 Q 276 374 276 366 L 276 226 Q 276 218 268 218 L 252 218" />

                <!-- Edge labels in clean corridors -->
                <text class="topo-edge-label" data-edge="oracles-guard" x="480" y="12" text-anchor="middle">on-chain Chainlink verify</text>
                <text class="topo-edge-label" data-edge="oracles-referee" x="297" y="83" text-anchor="middle">feeds</text>
                <text class="topo-edge-label" data-edge="referee-trader" x="484" y="198">EIP-712 verdict</text>
                <text class="topo-edge-label" data-edge="trader-guard" x="658" y="119" text-anchor="middle">execute()</text>
                <text class="topo-edge-label" data-edge="trader-hcs" x="658" y="273" text-anchor="middle">HCS audit</text>
                <text class="topo-edge-label" data-edge="guard-pool" x="615" y="365" text-anchor="middle">exactInput + observe(1800s)</text>

                <!-- Column 1: Sources & Identity -->
                <g class="topo-node" data-node="oracles" role="button" tabindex="0" aria-pressed="false" aria-label="Inspect Chainlink and Supra Oracles node">
                  <rect class="topo-node-box" x="18" y="48" width="234" height="86" rx="11" />
                  <circle id="topo-dot-oracles" class="topo-status-dot" cx="236" cy="62" r="4" data-tone="ok" />
                  <g clip-path="url(#topo-clip-col1)">
                    <text class="topo-node-title" x="32" y="75">Chainlink + Supra Oracles</text>
                    <text id="topo-sub-oracles" class="topo-node-sub" x="32" y="96">HBAR/USD, USDC/USD, Pair 75</text>
                    <text class="topo-node-badge" x="32" y="118">25h freshness + bounds</text>
                  </g>
                </g>

                <g class="topo-node" data-node="pool" role="button" tabindex="0" aria-pressed="false" aria-label="Inspect SaucerSwap V2 Pool node">
                  <rect class="topo-node-box" x="18" y="158" width="234" height="86" rx="11" />
                  <circle class="topo-status-dot" cx="236" cy="172" r="4" data-tone="ok" />
                  <g clip-path="url(#topo-clip-col1)">
                    <text class="topo-node-title" x="32" y="185">SaucerSwap V2 Pool</text>
                    <text id="topo-sub-pool" class="topo-node-sub" x="32" y="206">0.0.3964804 (30m TWAP)</text>
                    <text class="topo-node-badge" x="32" y="228">CREATE2 EVM verified</text>
                  </g>
                </g>

                <g class="topo-node" data-node="ens" role="button" tabindex="0" aria-pressed="false" aria-label="Inspect ENSv2 and ERC-8004 identity node">
                  <rect class="topo-node-box" x="18" y="268" width="234" height="86" rx="11" />
                  <circle class="topo-status-dot" cx="236" cy="282" r="4" data-tone="accent" />
                  <g clip-path="url(#topo-clip-col1)">
                    <text class="topo-node-title" x="32" y="295">ENSv2 + ERC-8004</text>
                    <text id="topo-sub-ens" class="topo-node-sub" x="32" y="316">${safeEnsName}</text>
                    <text class="topo-node-badge" x="32" y="338">Delegated EAC fleet</text>
                  </g>
                </g>

                <!-- Column 2: Off-chain Agents -->
                <g class="topo-node" data-node="referee" role="button" tabindex="0" aria-pressed="false" aria-label="Inspect Referee x402 and MCP node">
                  <rect class="topo-node-box" x="342" y="58" width="268" height="116" rx="11" />
                  <circle class="topo-status-dot" cx="594" cy="72" r="4" data-tone="accent" />
                  <g clip-path="url(#topo-clip-col2)">
                    <text class="topo-node-title" x="358" y="85">Referee + x402 + MCP</text>
                    <text id="topo-sub-referee" class="topo-node-sub" x="358" y="107">EIP-712 signer + /mcp</text>
                    <text class="topo-node-badge" x="358" y="130">$0.01 USDC / call (Blocky402)</text>
                    <text class="topo-node-sub" x="358" y="152">Zero custody / 5 read-only tools</text>
                  </g>
                </g>

                <g class="topo-node" data-node="trader" role="button" tabindex="0" aria-pressed="false" aria-label="Inspect Trader and zero-tool AI node">
                  <rect class="topo-node-box" x="342" y="216" width="268" height="116" rx="11" />
                  <circle class="topo-status-dot" cx="594" cy="230" r="4" data-tone="ok" />
                  <g clip-path="url(#topo-clip-col2)">
                    <text class="topo-node-title" x="358" y="243">Trader + Zero-Tool AI</text>
                    <text id="topo-sub-trader" class="topo-node-sub" x="358" y="265">${escapeHtml(opts.traderAccountId || '0.0.10976821')}</text>
                    <text class="topo-node-badge" x="358" y="288">Code-clamped + Mirror dry-run</text>
                    <text class="topo-node-sub" x="358" y="310">Receives x402 / pays HCS + swaps</text>
                  </g>
                </g>

                <!-- Column 3: On-chain Contracts & Audit -->
                <g class="topo-node" data-node="guard" data-active="true" role="button" tabindex="0" aria-pressed="true" aria-label="Inspect AssayGuard.sol contract node">
                  <rect class="topo-node-box" x="706" y="58" width="234" height="120" rx="11" />
                  <circle class="topo-status-dot" cx="924" cy="72" r="4" data-tone="ok" />
                  <g clip-path="url(#topo-clip-col3)">
                    <text class="topo-node-title" x="720" y="85">AssayGuard.sol</text>
                    <text id="topo-sub-guard" class="topo-node-sub" x="720" y="107">Float: -- WHBAR / -- USDC</text>
                    <text class="topo-node-badge" x="720" y="130">150 bps / $10 tx / $30 24h</text>
                    <text class="topo-node-sub" x="720" y="154">Prague EVM + HTS 0x167</text>
                  </g>
                </g>

                <g class="topo-node" data-node="hcs" role="button" tabindex="0" aria-pressed="false" aria-label="Inspect HCS Audit Ledger node">
                  <rect class="topo-node-box" x="706" y="222" width="234" height="110" rx="11" />
                  <circle class="topo-status-dot" cx="924" cy="236" r="4" data-tone="ok" />
                  <g clip-path="url(#topo-clip-col3)">
                    <text class="topo-node-title" x="720" y="249">HCS Audit Ledger</text>
                    <text id="topo-sub-hcs" class="topo-node-sub" x="720" y="271">${escapeHtml(opts.hcsTopicId || '0.0.10976874')}</text>
                    <text class="topo-node-badge" x="720" y="294">rev / cost / decision / beat</text>
                    <text class="topo-node-sub" x="720" y="315">FIFO SQLite outbox</text>
                  </g>
                </g>
              </svg>
              </div>
              <div class="topo-legend-row">
                <span>Blue dashes: off-chain oracle, TWAP, and ENSv2 reads</span>
                <span>Green dashes: guarded swap, settlement, and HCS audit writes</span>
              </div>
            </div>

            <aside id="topo-inspector" class="topo-inspector" aria-label="Selected topology node inspector">
              <div class="topo-inspector-head">
                <h3 class="topo-inspector-title">AssayGuard.sol Contract</h3>
                <span class="agents-pill" data-tone="ok">Loading...</span>
              </div>
              <p class="topo-inspector-role">Loading Mirror Node topology...</p>
            </aside>
          </div>
        </div>
      </section>

      <section id="panel-onchain" class="plate" aria-labelledby="heading-onchain">
        <div class="plate-head">
          <h2 id="heading-onchain" class="plate-title">Live on-chain float, actor fleet, proofs, and Mirror Node feed</h2>
          <p class="plate-note">Read directly from Hedera Mirror Node REST endpoints with 30s bounded cache via GET /v1/onchain</p>
        </div>
        <div class="plate-body">
          <div class="onchain-top-grid">
            <div class="onchain-card">
              <div class="onchain-card-head">
                <h3 class="onchain-card-title">AssayGuard float and 20% to 80% WHBAR target band</h3>
                <span id="float-band-pill" class="agents-pill" data-tone="accent">Calculating band...</span>
              </div>
              <div id="guard-card-meta" class="kv-list"></div>
              <div class="float-bar-track" role="img" aria-label="AssayGuard WHBAR versus USDC float percentage within 20 to 80 percent band">
                <div id="float-bar-whbar" class="float-bar-whbar" data-band="ok" style="--float-ratio: 0.5;"></div>
                <span class="float-band-marker" data-pos="min" title="20% lower clamp band"></span>
                <span class="float-band-marker" data-pos="max" title="80% upper clamp band"></span>
              </div>
              <div class="float-band-axis mono" aria-hidden="true">
                <span class="float-band-tick" data-tick="0">0%</span>
                <span class="float-band-tick" data-tick="20">20% min</span>
                <span class="float-band-tick" data-tick="80">80% max</span>
                <span class="float-band-tick" data-tick="100">100%</span>
              </div>
              <div class="float-stats-row">
                <div class="float-stat">
                  <span class="cell-label">Guard WHBAR</span>
                  <span id="guard-whbar-val" class="float-stat-val mono">--</span>
                </div>
                <div class="float-stat">
                  <span class="cell-label">Guard USDC</span>
                  <span id="guard-usdc-val" class="float-stat-val mono">--</span>
                </div>
                <div class="float-stat">
                  <span class="cell-label">Estimated USD / band</span>
                  <span id="guard-usd-val" class="float-stat-val mono">--</span>
                </div>
              </div>
              <div id="guard-card-links" class="topo-inspector-links"></div>
            </div>

            <div class="onchain-card">
              <div class="onchain-card-head">
                <h3 class="onchain-card-title">Trader reserve and x402 settlement wallet</h3>
                <span class="agents-pill">ECDSA + HCS submitKey</span>
              </div>
              <div id="trader-card-meta" class="kv-list"></div>
            </div>
          </div>

          <div class="sub-heading-row"><h3 class="sub-heading">Agent fleet and custody boundaries</h3></div>
          <div id="agents-fleet-strip" class="fleet-strip"></div>

          <div class="sub-heading-row"><h3 class="sub-heading">Verified on-chain proof artifacts</h3></div>
          <div id="proof-grid" class="proof-grid"></div>

          <div class="onchain-tables-grid">
            <div>
              <div class="sub-heading-row"><h3 class="sub-heading">Recent AssayGuard contract executions</h3></div>
              <div class="data-table-wrap scroll-table-wrap" tabindex="0" role="region" aria-label="Recent AssayGuard contract executions">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Result</th>
                      <th>Method / Revert</th>
                      <th class="num">Gas</th>
                      <th>Transaction</th>
                    </tr>
                  </thead>
                  <tbody id="guard-executions-body">
                    <tr><td colspan="4"><div class="empty-state-box">Fetching Mirror Node contract results...</div></td></tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <div class="sub-heading-row"><h3 class="sub-heading">Recent HCS audit messages</h3></div>
              <div class="data-table-wrap scroll-table-wrap" tabindex="0" role="region" aria-label="Recent HCS audit messages">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th class="num">Seq</th>
                      <th>Type</th>
                      <th>Summary</th>
                      <th>Time UTC</th>
                    </tr>
                  </thead>
                  <tbody id="hcs-messages-body">
                    <tr><td colspan="4"><div class="empty-state-box">Fetching Mirror Node HCS messages...</div></td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="panel-mcp-playground" class="plate" aria-labelledby="heading-mcp-play">
        <div class="plate-head">
          <h2 id="heading-mcp-play" class="plate-title">Interactive MCP JSON-RPC 2.0 playground</h2>
          <p class="plate-note">Executes live stateless Streamable HTTP requests directly against POST /mcp</p>
        </div>
        <div class="plate-body">
          <div class="mcp-play-grid">
            <div class="mcp-preset-list" role="group" aria-label="MCP JSON-RPC presets">
              <div class="mcp-group-label">Discovery</div>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="tools_list" aria-pressed="true">
                <span class="mcp-preset-name">tools/list</span>
                <span class="mcp-preset-desc">Inspect all 5 read-only tool schemas</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="resources_list" aria-pressed="false">
                <span class="mcp-preset-name">resources/list</span>
                <span class="mcp-preset-desc">Discover 3 native assay:// resources</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="prompts_list" aria-pressed="false">
                <span class="mcp-preset-name">prompts/list</span>
                <span class="mcp-preset-desc">Inspect 2 guided safety audit prompts</span>
              </button>

              <div class="mcp-group-label">Tools</div>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="get_integrity" aria-pressed="false">
                <span class="mcp-preset-name">get_integrity</span>
                <span class="mcp-preset-desc">5m preview verdict + x402 payment details</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="check_trade" aria-pressed="false">
                <span class="mcp-preset-name">check_trade</span>
                <span class="mcp-preset-desc">Dry-run AssayGuard bounds &amp; oracle floor</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="verify_snapshot" aria-pressed="false">
                <span class="mcp-preset-name">verify_snapshot</span>
                <span class="mcp-preset-desc">Verify EIP-712 signer vs ENS + Mirror replay</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="get_ledger" aria-pressed="false">
                <span class="mcp-preset-name">get_ledger</span>
                <span class="mcp-preset-desc">Clearinghouse revenue, costs, HCS &amp; shadow log</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="resolve_agent_identity" aria-pressed="false">
                <span class="mcp-preset-name">resolve_agent_identity</span>
                <span class="mcp-preset-desc">Sepolia ENSv2 fleet, endpoints &amp; trust scopes</span>
              </button>

              <div class="mcp-group-label">Resources</div>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="read_preview" aria-pressed="false">
                <span class="mcp-preset-name">assay://integrity/hbar/preview</span>
                <span class="mcp-preset-desc">Read delayed preview &amp; x402 tariff resource</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="read_ledger" aria-pressed="false">
                <span class="mcp-preset-name">assay://ledger/summary</span>
                <span class="mcp-preset-desc">Read public clearinghouse books resource</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="read_topology" aria-pressed="false">
                <span class="mcp-preset-name">assay://onchain/topology</span>
                <span class="mcp-preset-desc">Read live cached Mirror Node topology resource</span>
              </button>

              <div class="mcp-group-label">Prompts</div>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="prompt_audit" aria-pressed="false">
                <span class="mcp-preset-name">pre_trade_safety_audit</span>
                <span class="mcp-preset-desc">Render step-by-step pre-trade audit prompt</span>
              </button>
              <button class="mcp-preset-btn" type="button" data-mcp-preset="prompt_provenance" aria-pressed="false">
                <span class="mcp-preset-name">verify_assay_provenance</span>
                <span class="mcp-preset-desc">Render end-to-end provenance verification prompt</span>
              </button>
            </div>

            <div class="mcp-stage">
              <div class="mcp-controls-row">
                <label class="mcp-inline-field">
                  <span>Direction</span>
                  <select id="mcp-sell-hbar" class="text-input">
                    <option value="true" selected>Sell WHBAR</option>
                    <option value="false">Buy WHBAR</option>
                  </select>
                </label>
                <label class="mcp-inline-field">
                  <span>Amount</span>
                  <input id="mcp-amount-in" class="text-input" type="number" step="any" min="0.01" value="100" />
                </label>
                <label class="mcp-inline-field">
                  <span>ENS name</span>
                  <input id="mcp-ens-name" class="text-input" type="text" value="${safeEnsName}" autocomplete="off" spellcheck="false" />
                </label>
                <button id="mcp-run-btn" class="btn btn-primary" type="button">Run JSON-RPC</button>
                <button id="copy-mcp-curl-btn" class="btn btn-secondary btn-compact" type="button" data-copied="false">
                  ${COPY_ICON_PAIR_HTML}
                  <span class="btn-label">Copy cURL</span>
                </button>
              </div>

              <div class="mcp-output-meta">
                <span class="cell-label">JSON-RPC request payload</span>
                <span id="mcp-response-status" class="agents-pill">Ready</span>
              </div>
              <pre id="mcp-request-pre" class="code-well"></pre>

              <div class="mcp-output-meta">
                <span class="cell-label">Live POST /mcp response</span>
                <div class="mcp-view-bar">
                  <button id="mcp-view-decoded" class="preset-chip" type="button" aria-pressed="true">Decoded result</button>
                  <button id="mcp-view-raw" class="preset-chip" type="button" aria-pressed="false">Raw JSON-RPC</button>
                  <button id="copy-mcp-resp-btn" class="btn btn-secondary btn-compact" type="button" data-copied="false">
                    ${COPY_ICON_PAIR_HTML}
                    <span class="btn-label">Copy response</span>
                  </button>
                </div>
              </div>
              <pre id="mcp-response-pre" class="code-well mcp-pre-scroll" tabindex="0" role="region" aria-label="Live POST /mcp JSON-RPC response">Click any preset or Run JSON-RPC to query POST /mcp...</pre>
            </div>
          </div>
        </div>
      </section>

      <section id="panel-mcp-docs" class="plate" aria-labelledby="heading-mcp-docs">
        <div class="plate-head">
          <div class="plate-head-split">
            <div>
              <h2 id="heading-mcp-docs" class="plate-title">Connect any AI agent or MCP client</h2>
              <p class="plate-note">Stateless Streamable HTTP transport (GET /mcp returns 405; POST /mcp requires zero sessions)</p>
            </div>
            <button id="copy-mcp-cfg-btn" class="btn btn-secondary btn-compact" type="button" data-copied="false">
              ${COPY_ICON_PAIR_HTML}
              <span class="btn-label">Copy config</span>
            </button>
          </div>
        </div>
        <div class="plate-body">
          <div id="mcp-cfg-segmented" class="segmented segmented-tabs segmented-wrap" role="tablist" aria-label="MCP client config formats" style="--seg-count: 5; --seg-index: 0;">
            <span class="segmented-thumb" aria-hidden="true"></span>
            <button id="cfg-claude" class="segmented-btn" type="button" role="tab" data-cfg="claude" aria-selected="true" aria-controls="mcp-cfg-code" tabindex="0">Claude Code</button>
            <button id="cfg-cursor" class="segmented-btn" type="button" role="tab" data-cfg="cursor" aria-selected="false" aria-controls="mcp-cfg-code" tabindex="-1">Cursor</button>
            <button id="cfg-codex" class="segmented-btn" type="button" role="tab" data-cfg="codex" aria-selected="false" aria-controls="mcp-cfg-code" tabindex="-1">Codex</button>
            <button id="cfg-inspector" class="segmented-btn" type="button" role="tab" data-cfg="inspector" aria-selected="false" aria-controls="mcp-cfg-code" tabindex="-1">Inspector</button>
            <button id="cfg-rest" class="segmented-btn" type="button" role="tab" data-cfg="rest" aria-selected="false" aria-controls="mcp-cfg-code" tabindex="-1">REST &amp; llms.txt</button>
          </div>
          <pre id="mcp-cfg-code" class="code-well" role="tabpanel" aria-labelledby="cfg-claude" tabindex="0"></pre>

          <div class="cap-table-wrap">
            <div class="sub-heading-row"><h3 class="sub-heading">Full MCP, WebMCP &amp; REST surface</h3></div>
            <div class="data-table-wrap scroll-table-wrap" tabindex="0" role="region" aria-label="Full Assay MCP and REST surface">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>Name / Route</th>
                    <th>Access</th>
                    <th>Purpose</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><td class="mono">MCP Tool</td><td class="mono">get_integrity</td><td>readOnlyHint: true</td><td>Latest 5m delayed preview snapshot and x402 payment target</td></tr>
                  <tr><td class="mono">MCP Tool</td><td class="mono">check_trade</td><td>readOnlyHint: true</td><td>Simulate AssayGuard bounds, spot output, and oracle floor</td></tr>
                  <tr><td class="mono">MCP Tool</td><td class="mono">verify_snapshot</td><td>readOnlyHint: true</td><td>Verify EIP-712 signature against ENS signer and Mirror Node block replay</td></tr>
                  <tr><td class="mono">MCP Tool</td><td class="mono">get_ledger</td><td>readOnlyHint: true</td><td>Reconcile x402 revenue, costs, HCS events, and shadow decisions</td></tr>
                  <tr><td class="mono">MCP Tool</td><td class="mono">resolve_agent_identity</td><td>readOnlyHint: true</td><td>Resolve ENSv2 fleet, ERC-8004 ID, endpoints, and actor trust matrix</td></tr>
                  <tr><td class="mono">Resource</td><td class="mono">assay://integrity/hbar/preview</td><td>JSON</td><td>Delayed HBAR/USDC price-integrity preview and x402 tariff</td></tr>
                  <tr><td class="mono">Resource</td><td class="mono">assay://ledger/summary</td><td>JSON</td><td>Live public clearinghouse books and bounded audit history</td></tr>
                  <tr><td class="mono">Resource</td><td class="mono">assay://onchain/topology</td><td>JSON</td><td>Cached Mirror Node balances, executions, HCS messages, and proofs</td></tr>
                  <tr><td class="mono">Prompt</td><td class="mono">pre_trade_safety_audit</td><td>Read-only guide</td><td>Step-by-step pre-swap verification and x402 fresh upgrade flow</td></tr>
                  <tr><td class="mono">Prompt</td><td class="mono">verify_assay_provenance</td><td>Read-only guide</td><td>End-to-end ENSv2, on-chain topology, ledger, and block replay audit</td></tr>
                  <tr><td class="mono">REST</td><td class="mono">GET /v1/integrity/HBAR</td><td>x402 $0.01 USDC</td><td>Fresh (&lt;=120s) signed verdict ($0.02 USDC surge under warn or halt)</td></tr>
                  <tr><td class="mono">REST</td><td class="mono">GET /v1/onchain</td><td>Free cached 30s</td><td>Aggregated Hedera Mirror Node balances, executions, HCS &amp; verified proofs</td></tr>
                  <tr><td class="mono">Index</td><td class="mono">GET /llms.txt</td><td>text/plain</td><td>Machine-readable agent integration guide and verified contract directory</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  </main>

  <footer class="instrument-footer">
    <div class="wrap footer-inner">
      <nav class="footer-links" aria-label="Machine-readable endpoints">
        <a href="/">Instrument</a>
        <a href="/agents">Agents &amp; MCP</a>
        <a href="/llms.txt">llms.txt</a>
        <a href="/v1/onchain">On-chain JSON</a>
        <a href="/.well-known/agent-card.json">Agent card</a>
        <a href="/.well-known/erc8004-registration.json">ERC-8004 registration</a>
        <a href="/mcp">MCP endpoint (POST /mcp)</a>
      </nav>
      <div id="webmcp-status" class="webmcp-pill" data-active="false">
        <span class="webmcp-dot" aria-hidden="true"></span>
        <span id="webmcp-status-text">WebMCP standby</span>
      </div>
    </div>
  </footer>

  <div id="sr-status" class="sr-only" aria-live="polite" aria-atomic="true"></div>
  <script id="agents-bootstrap" type="application/json">${bootstrapJson}</script>
  <script>${clientScript}</script>
</body>
</html>`;
}
