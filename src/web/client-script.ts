/**
 * Client-side controller for the Assay Live Instrument page.
 *
 * Responsibilities:
 * - Resolves Assay ENSv2 records on Sepolia starting from the ENS name alone.
 * - Fetches the latest 5-minute preview snapshot (or a specific `/r/<id>` snapshot).
 * - Renders the Verdict Seal + Vernier Divergence Ruler (0-300 bps).
 * - Runs 1-click historical Mirror Node replay (`/v1/verify/:id`) and side-by-side diffs.
 * - Runs interactive Test-a-Trade guard simulations (`/v1/check-trade`).
 * - Loads public Clearinghouse books + last 50 Shadow Decisions (`/v1/ledger`).
 * - Registers read-only WebMCP tools via `document.modelContext.registerTool` behind feature detection.
 */
export function buildClientScript(): string {
  return `
(function () {
  'use strict';

  var bootstrapEl = document.getElementById('assay-bootstrap');
  var bootstrap = bootstrapEl ? JSON.parse(bootstrapEl.textContent || '{}') : {};

  var state = {
    ensName: bootstrap.ensName || 'assay.eth',
    ens: null,
    snapshot: null,
    replay: null,
    sellHbar: true,
    shadowTradesOnly: false,
    ledger: null,
  };

  var REASON_COPY = {
    OK: 'All active price sources agree within calibration tolerances.',
    GAP_WARN: 'Oracle and SaucerSwap 30m TWAP diverge between 100 and 250 bps.',
    TWAP_LAG: 'Oracle and slot0 spot agree, while the 30-minute TWAP is catching up.',
    THIRD_STALE: 'Optional Supra reference feed is stale; primary two-source check holds.',
    GAP_HALT: 'Cross-source divergence exceeds the 250 bps halt limit. Swaps blocked.',
    STALE_ORACLE: 'At least one Chainlink feed exceeded its 25-hour freshness window.',
    BOUND_HIT: 'A Chainlink feed reached its aggregator min or max circuit-breaker bound.',
    TWAP_UNAVAILABLE: 'SaucerSwap 30-minute TWAP observation could not be read from Mirror Node.',
  };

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

  function fmtPrice(str) {
    if (str == null || str === '') return 'Unavailable';
    var n = Number(str);
    if (!Number.isFinite(n)) return String(str);
    return '$' + n.toFixed(6);
  }

  function fmtUsd(num) {
    if (num == null || !Number.isFinite(Number(num))) return 'N/A';
    var n = Number(num);
    var sign = n < 0 ? '-' : '';
    return sign + '$' + Math.abs(n).toFixed(2);
  }

  function fmtTime(sec) {
    if (!sec) return 'N/A';
    var d = new Date(Number(sec) * 1000);
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }

  function fmtAge(sec) {
    if (!sec) return '';
    var delta = Math.max(0, Math.floor(Date.now() / 1000) - Number(sec));
    if (delta < 60) return delta + 's ago';
    if (delta < 3600) return Math.floor(delta / 60) + 'm ago';
    return (delta / 3600).toFixed(1) + 'h ago';
  }

  function pulseReveal(el) {
    if (!el) return;
    el.classList.remove('reveal-update');
    void el.offsetWidth;
    el.classList.add('reveal-update');
  }

  function getExpectedSigner() {
    if (state.ens && state.ens.signerAddress) return state.ens.signerAddress;
    if (state.ens && state.ens.fleet && state.ens.fleet.referee && state.ens.fleet.referee.ethAddress) {
      return state.ens.fleet.referee.ethAddress;
    }
    return bootstrap.refereeAddress || null;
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

  /* Theme toggle (pure L inversion via [data-theme]) */
  function initTheme() {
    var toggle = $('theme-toggle');
    var stored = null;
    try {
      stored = localStorage.getItem('assay-theme');
    } catch (_e) {}

    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var active = stored || (prefersDark ? 'dark' : 'light');

    function applyTheme(mode) {
      document.documentElement.dataset.theme = mode;
      if (toggle) {
        var isDark = mode === 'dark';
        toggle.setAttribute('aria-pressed', String(isDark));
        toggle.textContent = isDark ? 'Daylight mode' : 'Dark mode';
      }
    }

    applyTheme(active);

    if (toggle) {
      toggle.addEventListener('click', function () {
        var next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try {
          localStorage.setItem('assay-theme', next);
        } catch (_e) {}
      });
    }
  }

  /* Render Panel 1: ENS Identity & Fleet Trace */
  function renderEns(ens) {
    var container = $('ens-content');
    if (!container) return;

    var fallbackBanner = '';
    if (!ens.resolved) {
      fallbackBanner =
        '<div class="notice notice-warn">' +
        'No ENSv2 records found for <span class="mono">' + esc(ens.name) + '</span> on Sepolia yet. ' +
        'Running in local fallback mode using server-configured Referee and Trader addresses.' +
        '</div>';
    } else {
      fallbackBanner =
        '<div class="notice notice-ok">' +
        'Resolved live via ENSv2 Universal Resolver on Sepolia (<span class="mono">' +
        esc(shortHex(ens.universalResolver, 8, 6)) + '</span>).' +
        '</div>';
    }

    var effectiveSigner = ens.signerAddress || bootstrap.refereeAddress || null;
    var signerSuffix = ens.signerAddress ? '' : (effectiveSigner ? ' (local fallback)' : '');
    var effectiveTopic = ens.hcsTopic || bootstrap.hcsTopicId || null;
    var topicSuffix = ens.hcsTopic ? '' : (effectiveTopic ? ' (local fallback)' : '');
    var effectiveEndpoint = ens.endpointWeb || ((bootstrap.publicBaseUrl || '') + '/v1/integrity/HBAR');
    var endpointSuffix = ens.endpointWeb ? '' : ' (local fallback)';

    var rows = [
      ['ENS name', '<span class="mono">' + esc(ens.name) + '</span> (Sepolia ENSv2)'],
      ['Referee signer (coin 60)', effectiveSigner ? '<span class="mono" title="' + esc(effectiveSigner) + '">' + esc(shortHex(effectiveSigner, 12, 8)) + '</span>' + esc(signerSuffix) : 'Unconfigured'],
      ['Trader Hedera EVM', ens.hederaAccountEvm ? '<span class="mono" title="' + esc(ens.hederaAccountEvm) + '">' + esc(shortHex(ens.hederaAccountEvm, 12, 8)) + '</span>' : (bootstrap.traderAccountId ? '<span class="mono">' + esc(bootstrap.traderAccountId) + '</span> (local fallback)' : 'Not set')],
      ['Paid x402 endpoint', '<span class="mono">' + esc(effectiveEndpoint) + '</span>' + esc(endpointSuffix)],
      ['MCP endpoint', ens.endpointMcp ? '<span class="mono">' + esc(ens.endpointMcp) + '</span>' : '<span class="mono">' + esc((bootstrap.publicBaseUrl || '') + '/mcp') + '</span> (local fallback)'],
      ['HCS ledger topic', effectiveTopic ? '<span class="mono">' + esc(effectiveTopic) + '</span>' + esc(topicSuffix) : 'Not set'],
      ['ERC-8004 link', ens.agentRegistration ? '<span class="mono">' + esc(ens.agentRegistration) + '</span>' : 'Pending testnet registration'],
      ['Payment preference', ens.paymentPreference ? esc(ens.paymentPreference) : 'USDC 0.0.456858 on Hedera mainnet'],
      ['Live agent status', ens.agentStatus ? '<span class="badge">' + esc(ens.agentStatus) + '</span>' : 'Not written yet'],
      ['Agent context', ens.agentContext ? esc(ens.agentContext) : 'Price referee for AI agents on Hedera'],
    ];

    var dlHtml = '<dl class="kv-list">' + rows.map(function (r) {
      return '<div class="kv-row"><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>';
    }).join('') + '</dl>';

    var ref = (ens.fleet && ens.fleet.referee) || { name: 'referee.' + ens.name };
    var trd = (ens.fleet && ens.fleet.trader) || { name: 'trader.' + ens.name };

    var fleetHtml =
      '<div class="sub-heading-row"><h3 class="sub-heading">Fleet subtree</h3></div>' +
      '<div class="fleet-grid">' +
        '<div class="fleet-node">' +
          '<div class="fleet-node-name mono">' + esc(ref.name) + '</div>' +
          '<div class="fleet-node-meta">Signer: <span class="mono">' + esc(ref.ethAddress ? shortHex(ref.ethAddress, 10, 6) : 'Unregistered') + '</span></div>' +
          '<div class="fleet-node-meta">Status: <span class="mono">' + esc(ref.status || 'Not set') + '</span></div>' +
        '</div>' +
        '<div class="fleet-node">' +
          '<div class="fleet-node-name mono">' + esc(trd.name) + '</div>' +
          '<div class="fleet-node-meta">Hedera EVM: <span class="mono">' + esc(trd.hederaAddress ? shortHex(trd.hederaAddress, 10, 6) : 'Unregistered') + '</span></div>' +
          '<div class="fleet-node-meta">Status: <span class="mono">' + esc(trd.status || 'Not set') + '</span></div>' +
        '</div>' +
      '</div>';

    var errHtml = '';
    if (ens.errors && ens.errors.length > 0) {
      errHtml = '<p class="plate-note" style="margin-top:0.75rem;">Resolver diagnostics: ' + esc(ens.errors.slice(0, 2).join('; ')) + '</p>';
    }

    container.innerHTML = fallbackBanner + dlHtml + fleetHtml + errHtml;
    pulseReveal(container);
  }

  /* Render Hero: Verdict Seal + Vernier Divergence Ruler */
  function renderHeroSnapshot(snap) {
    var seal = $('verdict-seal');
    var word = $('verdict-word');
    var reason = $('verdict-reason');
    var summary = $('verdict-summary');

    var statusKey = snap.status || 'halt';
    if (seal) seal.dataset.status = statusKey;
    if (word) word.textContent = statusKey.toUpperCase();
    if (reason) reason.textContent = snap.reason || 'UNKNOWN';
    if (summary) summary.textContent = REASON_COPY[snap.reason] || 'Calibration reading loaded from signed snapshot.';

    // Source price matrix
    var clPrice = $('price-chainlink');
    var clMeta = $('meta-chainlink');
    var poolPrice = $('price-twap');
    var poolMeta = $('meta-twap');
    var thirdPrice = $('price-third');
    var thirdMeta = $('meta-third');

    if (clPrice) clPrice.textContent = fmtPrice(snap.oracle && snap.oracle.priceUsdc);
    if (clMeta && snap.oracle && snap.oracle.hbarUsd) {
      clMeta.textContent = 'HBAR/USD updated ' + fmtAge(snap.oracle.hbarUsd.updatedAt) + ', USDC/USD ' + fmtAge(snap.oracle.usdcUsd && snap.oracle.usdcUsd.updatedAt);
    }

    if (poolPrice) poolPrice.textContent = fmtPrice(snap.pool && snap.pool.twap);
    if (poolMeta && snap.pool) {
      poolMeta.textContent = 'Pool ' + snap.pool.id + ', slot0 spot ' + fmtPrice(snap.pool.spot);
    }

    if (snap.third && snap.third.price) {
      if (thirdPrice) thirdPrice.textContent = fmtPrice(snap.third.price);
      if (thirdMeta) thirdMeta.textContent = snap.third.source + ' pair ' + snap.third.pairId + ', ' + fmtAge(snap.third.time);
    } else {
      if (thirdPrice) thirdPrice.textContent = 'Inactive';
      if (thirdMeta) thirdMeta.textContent = 'Running in verified 2-source mode';
    }

    // Divergence ruler (0 - 300 bps clamped scale)
    var gapOraclePool = snap.gapBps ? Number(snap.gapBps.oraclePool) : 0;
    var gapOracleThird = snap.gapBps && snap.gapBps.oracleThird != null ? Number(snap.gapBps.oracleThird) : null;
    var primaryGapEl = $('ruler-primary-gap');
    if (primaryGapEl) primaryGapEl.textContent = gapOraclePool + ' bps';

    var pctPrimary = Math.max(0, Math.min(100, (gapOraclePool / 300) * 100));
    var primaryNeedle = $('ruler-needle-primary');
    if (primaryNeedle) {
      primaryNeedle.dataset.status = statusKey;
      primaryNeedle.style.transform = 'translateX(' + pctPrimary.toFixed(2) + '%)';
    }

    var secondaryNeedle = $('ruler-needle-secondary');
    var secondaryLegend = $('legend-third-gap');
    if (secondaryNeedle) {
      if (gapOracleThird != null && Number.isFinite(gapOracleThird)) {
        var pctThird = Math.max(0, Math.min(100, (gapOracleThird / 300) * 100));
        secondaryNeedle.style.transform = 'translateX(' + pctThird.toFixed(2) + '%)';
        secondaryNeedle.classList.add('visible');
        if (secondaryLegend) secondaryLegend.textContent = 'Chainlink vs Supra: ' + gapOracleThird + ' bps';
      } else {
        secondaryNeedle.classList.remove('visible');
        if (secondaryLegend) secondaryLegend.textContent = 'Supra reference inactive';
      }
    }

    var primaryLegend = $('legend-primary-gap');
    if (primaryLegend) primaryLegend.textContent = 'Chainlink vs 30m TWAP: ' + gapOraclePool + ' bps';

    // Telemetry strip
    var elId = $('meta-snapshot-id');
    var elBlock = $('meta-block');
    var elWindow = $('meta-window');
    var elTs = $('meta-ts');
    if (elId) elId.textContent = snap.id || 'N/A';
    if (elBlock) elBlock.textContent = snap.pool ? String(snap.pool.block) : 'N/A';
    if (elWindow) elWindow.textContent = snap.pool ? (snap.pool.windowSec + 's TWAP') : '1800s TWAP';
    if (elTs) elTs.textContent = fmtTime(snap.ts);

    pulseReveal(seal);
    renderProofPanel(snap);
  }

  /* Render Panel 2: Cryptographic Proof & Shareable Replay */
  function renderProofPanel(snap) {
    var proofMeta = $('proof-meta');
    var replayBtn = $('replay-btn');
    var shareLink = $('share-replay-link');
    var copyBtn = $('copy-replay-btn');

    if (!proofMeta) return;

    var expectedSigner = getExpectedSigner();
    var signerMatchHtml = '<span class="badge">Unverified (no ENS signer)</span>';
    if (expectedSigner && snap.signer) {
      var matches = expectedSigner.toLowerCase() === snap.signer.toLowerCase();
      var fromEns = Boolean(state.ens && state.ens.signerAddress);
      if (matches) {
        signerMatchHtml = '<span class="badge badge-ok">' + (fromEns ? 'Matches ENS signer' : 'Matches local fallback signer') + '</span>';
      } else {
        signerMatchHtml = '<span class="badge badge-halt">Mismatch vs ' + esc(shortHex(expectedSigner, 8, 6)) + '</span>';
      }
    }

    var replayPath = '/r/' + encodeURIComponent(snap.id);
    if (shareLink) {
      shareLink.setAttribute('href', replayPath);
      shareLink.textContent = replayPath;
    }
    if (copyBtn) {
      copyBtn.dataset.url = window.location.origin + replayPath;
      copyBtn.disabled = false;
    }
    if (replayBtn) {
      replayBtn.disabled = false;
      replayBtn.dataset.snapshotId = snap.id;
    }

    proofMeta.innerHTML =
      '<dl class="kv-list">' +
        '<div class="kv-row"><dt>Snapshot ID</dt><dd class="mono">' + esc(snap.id) + (snap.historical ? ' (5-minute preview)' : '') + '</dd></div>' +
        '<div class="kv-row"><dt>Mirror Node block</dt><dd class="mono">' + esc(snap.pool ? snap.pool.block : 'N/A') + '</dd></div>' +
        '<div class="kv-row"><dt>EIP-712 digest</dt><dd class="mono" title="' + esc(snap.digest) + '">' + esc(shortHex(snap.digest, 16, 12)) + '</dd></div>' +
        '<div class="kv-row"><dt>Snapshot signer</dt><dd class="mono" title="' + esc(snap.signer) + '">' + esc(shortHex(snap.signer, 12, 8)) + '</dd></div>' +
        '<div class="kv-row"><dt>Signer check</dt><dd>' + signerMatchHtml + '</dd></div>' +
      '</dl>';
  }

  /* Execute 1-click historical replay at snapshot block */
  async function runReplay(snapshotId) {
    var out = $('replay-result');
    var btn = $('replay-btn');
    if (!snapshotId) return null;

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Replaying...';
    }
    if (out) {
      out.innerHTML = '<div class="notice">Querying Hedera Mirror Node historical state at snapshot block...</div>';
    }

    try {
      var expected = getExpectedSigner();
      var url = '/v1/verify/' + encodeURIComponent(snapshotId) +
        (expected ? ('?expectedSigner=' + encodeURIComponent(expected)) : '');
      var result = await fetchJson(url);
      state.replay = result;
      renderReplayResult(result, state.snapshot);
      return result;
    } catch (err) {
      if (out) {
        out.innerHTML = '<div class="notice notice-halt">Replay failed: ' + esc(err.message) + '</div>';
      }
      return null;
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Replay at block';
      }
    }
  }

  function renderReplayResult(res, snap) {
    var out = $('replay-result');
    if (!out) return;

    var bannerClass = res.verified ? 'notice-ok' : 'notice-halt';
    var bannerText = res.verified
      ? 'Verified: EIP-712 signature recovered and Mirror Node block replay matches signed verdict.'
      : 'Verification failed: ' + ((res.errors && res.errors.join('; ')) || 'Replay values diverged or signature invalid.');

    var signedOracle = snap && snap.oracle ? snap.oracle.priceUsdc : 'N/A';
    var signedTwap = snap && snap.pool ? snap.pool.twap : 'N/A';

    var html =
      '<div class="notice ' + bannerClass + '">' + esc(bannerText) + '</div>' +
      '<div class="data-table-wrap">' +
        '<table class="data-table">' +
          '<thead><tr><th>Metric</th><th class="num">Signed snapshot</th><th class="num">Mirror Node replay</th></tr></thead>' +
          '<tbody>' +
            '<tr><td>Chainlink HBAR/USDC</td><td class="num mono">' + esc(fmtPrice(signedOracle)) + '</td><td class="num mono">' + esc(fmtPrice(res.replayedOraclePriceUsdc)) + '</td></tr>' +
            '<tr><td>SaucerSwap 30m TWAP</td><td class="num mono">' + esc(fmtPrice(signedTwap)) + '</td><td class="num mono">' + esc(fmtPrice(res.replayedTwapPriceUsdc)) + '</td></tr>' +
            '<tr><td>Oracle vs Pool gap</td><td class="num mono">' + esc(res.signedGapOraclePoolBps) + ' bps</td><td class="num mono">' + esc(res.replayedGapOraclePoolBps != null ? (res.replayedGapOraclePoolBps + ' bps') : 'Unavailable') + '</td></tr>' +
            '<tr><td>Replay gap delta</td><td class="num mono">0 bps target</td><td class="num mono">' + esc(res.gapDeltaBps != null ? (res.gapDeltaBps + ' bps') : 'N/A') + '</td></tr>' +
            '<tr><td>EIP-712 signature</td><td class="num mono">' + esc(shortHex(res.recoveredSigner, 10, 6)) + '</td><td class="num">' + (res.signatureValid ? '<span class="badge badge-ok">Valid</span>' : '<span class="badge badge-halt">Invalid</span>') + '</td></tr>' +
          '</tbody>' +
        '</table>' +
      '</div>';

    out.innerHTML = html;
    pulseReveal(out);
  }

  /* Execute Test-a-Trade Guard Simulator */
  async function runTradeSimulation(sellHbar, amountIn) {
    var out = $('sim-result');
    var btn = $('sim-submit');
    var amt = Number(amountIn);
    if (!Number.isFinite(amt) || amt <= 0) {
      if (out) out.innerHTML = '<div class="notice notice-warn">Enter a positive trade amount to simulate the guard.</div>';
      return null;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Simulating...';
    }

    try {
      var url = '/v1/check-trade?sellHbar=' + (sellHbar ? 'true' : 'false') + '&amountIn=' + encodeURIComponent(String(amt));
      var result = await fetchJson(url);
      renderSimulationResult(result);
      return result;
    } catch (err) {
      if (out) {
        out.innerHTML = '<div class="notice notice-halt">Simulation unavailable: ' + esc(err.message) + '</div>';
      }
      return null;
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Simulate guard';
      }
    }
  }

  function renderSimulationResult(r) {
    var out = $('sim-result');
    if (!out) return;

    var inUnit = r.sellHbar ? 'WHBAR' : 'USDC';
    var outUnit = r.sellHbar ? 'USDC' : 'WHBAR';
    var dec = r.sellHbar ? 6 : 8;

    function fmtRaw(raw) {
      if (raw == null) return 'N/A';
      var n = Number(raw) / Math.pow(10, dec);
      if (!Number.isFinite(n)) return String(raw);
      return n.toFixed(r.sellHbar ? 6 : 4) + ' ' + outUnit;
    }

    var decisionKey = r.wouldGuardPass ? 'allow' : 'revert';
    var decisionWord = r.wouldGuardPass ? 'ALLOW' : 'REVERT';
    var reasonText = r.wouldGuardPass
      ? 'Within ' + r.maxGapBps + ' bps guard band and $' + r.maxTradeUsd + ' trade cap.'
      : (r.blockReason || ('Blocked by guard policy (' + r.reason + ')'));

    out.innerHTML =
      '<div class="decision-stamp" data-decision="' + decisionKey + '">' +
        '<span class="decision-stamp-label">' + decisionWord + '</span>' +
        '<span class="decision-stamp-reason">' + esc(reasonText) + '</span>' +
      '</div>' +
      '<div class="data-table-wrap">' +
        '<table class="data-table">' +
          '<tbody>' +
            '<tr><td>Input trade</td><td class="num mono">' + esc(r.amountInHuman) + ' ' + inUnit + ' (' + esc(fmtUsd(r.tradeValueUsd)) + ')</td></tr>' +
            '<tr><td>Gap vs guard limit</td><td class="num mono">' + esc(r.gapBps) + ' / ' + esc(r.maxGapBps) + ' bps</td></tr>' +
            '<tr><td>Spot expected output</td><td class="num mono">' + esc(r.expectedOutHuman) + ' ' + outUnit + '</td></tr>' +
            '<tr><td>Spot slippage floor (minOutQuote)</td><td class="num mono">' + esc(fmtRaw(r.minOutQuoteRaw)) + '</td></tr>' +
            '<tr><td>Oracle floor (Chainlink -1.3%)</td><td class="num mono">' + esc(fmtRaw(r.oracleFloorRaw)) + '</td></tr>' +
            '<tr class="highlight-row"><td>Effective floor max(quote, oracle)</td><td class="num mono">' + esc(r.effectiveMinOutHuman) + ' ' + outUnit + '</td></tr>' +
          '</tbody>' +
        '</table>' +
      '</div>';

    pulseReveal(out);
  }

  /* Render Panel 4: Clearinghouse Books & Shadow Decisions */
  function renderLedger(ledger) {
    state.ledger = ledger;
    var booksEl = $('books-summary');
    var linksEl = $('ledger-links');
    var eventsEl = $('hcs-events-body');

    if (booksEl) {
      booksEl.innerHTML =
        '<div class="book-stat">' +
          '<span class="cell-label">Revenue</span>' +
          '<span class="book-stat-value mono">' + esc(fmtUsd(ledger.revenueUsd)) + '</span>' +
          '<span class="book-stat-sub">External: <span class="mono">' + esc(fmtUsd(ledger.externalRevenueUsd)) + '</span> (' + esc(ledger.externalPaymentCount) + ' paid)</span>' +
        '</div>' +
        '<div class="book-stat">' +
          '<span class="cell-label">Costs</span>' +
          '<span class="book-stat-value mono">' + esc(fmtUsd(ledger.costUsd)) + '</span>' +
          '<span class="book-stat-sub">Bought inputs and fees</span>' +
        '</div>' +
        '<div class="book-stat">' +
          '<span class="cell-label">Net</span>' +
          '<span class="book-stat-value mono">' + esc(fmtUsd(ledger.netUsd)) + '</span>' +
          '<span class="book-stat-sub">Total sales: ' + esc(ledger.totalPaymentCount) + '</span>' +
        '</div>' +
        '<div class="book-stat">' +
          '<span class="cell-label">Runway</span>' +
          '<span class="book-stat-value mono">' + esc(ledger.runwayDays != null ? (Number(ledger.runwayDays).toFixed(1) + ' d') : 'Tracking') + '</span>' +
          '<span class="book-stat-sub">Operating balance horizon</span>' +
        '</div>';
    }

    if (linksEl) {
      var parts = [];
      if (ledger.hcsTopicUrl && ledger.hcsTopicId) {
        parts.push('<a href="' + esc(ledger.hcsTopicUrl) + '" target="_blank" rel="noopener noreferrer">HCS topic <span class="mono">' + esc(ledger.hcsTopicId) + '</span></a>');
      }
      if (ledger.guardHashScanUrl && ledger.guardAddress) {
        parts.push('<a href="' + esc(ledger.guardHashScanUrl) + '" target="_blank" rel="noopener noreferrer">Guard contract <span class="mono">' + esc(shortHex(ledger.guardAddress, 8, 6)) + '</span></a>');
      }
      if (ledger.traderAccountId) {
        parts.push('<span class="plate-note">Trader account <span class="mono">' + esc(ledger.traderAccountId) + '</span></span>');
      }
      linksEl.innerHTML = parts.length > 0 ? parts.join(' &nbsp; ') : '<span class="plate-note">HCS topic and guard links appear once configured.</span>';
    }

    if (eventsEl) {
      var events = ledger.recentEvents || [];
      if (events.length === 0) {
        eventsEl.innerHTML = '<tr><td colspan="5" class="plate-note">No HCS ledger entries yet. Sales, costs, trades, and hourly heartbeats appear here automatically.</td></tr>';
      } else {
        eventsEl.innerHTML = events.slice(0, 20).map(function (ev) {
          var badgeClass = ev.type === 'rev' ? 'badge-ok' : (ev.type === 'cost' ? 'badge-warn' : '');
          var summary = '';
          if (ev.payload) {
            if (ev.payload.payer) summary = 'Payer ' + shortHex(String(ev.payload.payer), 8, 5);
            else if (ev.payload.action) summary = String(ev.payload.action) + (ev.payload.reason ? ': ' + String(ev.payload.reason) : '');
            else if (ev.payload.payee) summary = 'Payee ' + String(ev.payload.payee);
            else if (ev.payload.priceUsdc) summary = 'HBAR ' + fmtPrice(ev.payload.priceUsdc);
            else summary = JSON.stringify(ev.payload).slice(0, 64);
          }
          var linkCell = ev.hashScanUrl
            ? '<a href="' + esc(ev.hashScanUrl) + '" target="_blank" rel="noopener noreferrer">HashScan</a>'
            : '<span class="plate-note">' + esc(ev.status) + '</span>';
          return (
            '<tr>' +
              '<td><span class="badge ' + badgeClass + ' mono">' + esc(ev.type) + '</span></td>' +
              '<td class="mono">' + esc(fmtAge(ev.ts)) + '</td>' +
              '<td>' + esc(summary) + '</td>' +
              '<td class="num mono">' + esc(ev.hcsSequence != null ? ('#' + ev.hcsSequence) : '-') + '</td>' +
              '<td class="num">' + linkCell + '</td>' +
            '</tr>'
          );
        }).join('');
      }
    }

    renderShadowDecisions();
  }

  function renderShadowDecisions() {
    var body = $('shadow-decisions-body');
    if (!body || !state.ledger) return;

    var all = (state.ledger.shadowDecisions || []).slice(0, 50);
    var list = state.shadowTradesOnly
      ? all.filter(function (d) { return d.finalAction !== 'hold'; })
      : all;

    if (list.length === 0) {
      body.innerHTML = '<tr><td colspan="5" class="plate-note">No shadow decisions recorded yet. Each 5-minute cycle logs proposed and clamped actions, holds included.</td></tr>';
      return;
    }

    body.innerHTML = list.map(function (d) {
      var statusCls = d.snapshotStatus === 'ok' ? 'badge-ok' : (d.snapshotStatus === 'warn' ? 'badge-warn' : 'badge-halt');
      var actionLabel = d.finalAction === 'hold'
        ? 'hold'
        : (d.finalAction + ' (' + (d.sellHbar ? 'sell' : 'buy') + ' ' + fmtUsd(d.amountUsd) + ')');
      var clampNote = d.clampReasons && d.clampReasons.length > 0 ? ' [' + d.clampReasons.join(', ') + ']' : '';
      return (
        '<tr>' +
          '<td class="mono">' + esc(fmtAge(d.ts)) + '</td>' +
          '<td><span class="badge ' + statusCls + ' mono">' + esc(d.snapshotStatus.toUpperCase()) + '</span></td>' +
          '<td class="mono">' + esc(actionLabel) + '</td>' +
          '<td>' + esc((d.reason || '') + clampNote) + '</td>' +
          '<td class="num mono">' + esc(d.executedTxId ? shortHex(d.executedTxId, 10, 6) : 'No swap') + '</td>' +
        '</tr>'
      );
    }).join('');
  }

  /* Orchestration: start from ENS name -> preview/target snapshot -> ledger -> default sim */
  async function loadFromEnsName(name) {
    var cleanName = (name || '').trim() || 'assay.eth';
    state.ensName = cleanName;
    var resolveBtn = $('ens-resolve-btn');
    if (resolveBtn) {
      resolveBtn.disabled = true;
      resolveBtn.textContent = 'Resolving...';
    }

    try {
      var ens = await fetchJson('/v1/ens/resolve?name=' + encodeURIComponent(cleanName));
      state.ens = ens;
      renderEns(ens);
    } catch (err) {
      var c = $('ens-content');
      if (c) c.innerHTML = '<div class="notice notice-halt">ENS resolution error: ' + esc(err.message) + '</div>';
    } finally {
      if (resolveBtn) {
        resolveBtn.disabled = false;
        resolveBtn.textContent = 'Resolve name';
      }
    }

    // Load target snapshot (from /r/<id> if deep-linked, else latest 5-min preview)
    try {
      var snapUrl = bootstrap.initialSnapshotId
        ? ('/v1/snapshot/' + encodeURIComponent(bootstrap.initialSnapshotId))
        : '/v1/preview/HBAR';
      var snap = await fetchJson(snapUrl);
      state.snapshot = snap;
      renderHeroSnapshot(snap);

      if (bootstrap.initialSnapshotId) {
        await runReplay(snap.id);
      }
      await runTradeSimulation(state.sellHbar, $('sim-amount') ? $('sim-amount').value : 100);
    } catch (err) {
      var seal = $('verdict-seal');
      var word = $('verdict-word');
      var summary = $('verdict-summary');
      if (seal) seal.dataset.status = 'warn';
      if (word) word.textContent = 'AWAITING';
      if (summary) summary.textContent = 'No signed snapshot available yet (' + err.message + ').';
    }

    // Load clearinghouse ledger
    try {
      var ledger = await fetchJson('/v1/ledger');
      renderLedger(ledger);
    } catch (_err) {
      var evBody = $('hcs-events-body');
      if (evBody) evBody.innerHTML = '<tr><td colspan="5" class="plate-note">Ledger endpoint unavailable.</td></tr>';
    }
  }

  /* WebMCP read-only tool registration (document.modelContext.registerTool) */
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
              paidEndpoint: window.location.origin + '/v1/integrity/HBAR',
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
            state.sellHbar = sell;
            updateDirectionUi(sell);
            var input = $('sim-amount');
            if (input) input.value = String(amount);
            return await runTradeSimulation(sell, amount);
          },
        });

        document.modelContext.registerTool({
          name: 'verify_snapshot',
          description: 'Verifies an Assay snapshot EIP-712 signature against the ENS signer and replays Chainlink + SaucerSwap pool reads at the snapshot block via Hedera Mirror Node.',
          inputSchema: {
            type: 'object',
            properties: {
              snapshotId: { type: 'string', description: 'Stored Assay snapshot ID (e.g. sn-0001).' },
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
                  expectedSigner: args.expectedSigner || getExpectedSigner() || undefined,
                }),
              });
            }
            var id = (args && args.snapshotId) || (state.snapshot && state.snapshot.id);
            if (!id) throw new Error('No snapshotId provided or loaded.');
            return await runReplay(id);
          },
        });

        if (pill) pill.dataset.active = 'true';
        if (label) label.textContent = 'WebMCP active (3 read-only tools registered)';
      } catch (_err) {
        if (label) label.textContent = 'WebMCP registration skipped';
      }
    } else if (label) {
      label.textContent = 'WebMCP standby (enable browser modelContext)';
    }
  }

  function updateDirectionUi(sellHbar) {
    var sellBtn = $('dir-sell');
    var buyBtn = $('dir-buy');
    var unitTag = $('sim-unit-tag');
    if (sellBtn) sellBtn.setAttribute('aria-pressed', String(sellHbar));
    if (buyBtn) buyBtn.setAttribute('aria-pressed', String(!sellHbar));
    if (unitTag) unitTag.textContent = sellHbar ? 'HBAR' : 'USDC';
  }

  function wireEvents() {
    var ensForm = $('ens-form');
    if (ensForm) {
      ensForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = $('ens-input');
        loadFromEnsName(input ? input.value : state.ensName);
      });
    }

    var replayBtn = $('replay-btn');
    if (replayBtn) {
      replayBtn.addEventListener('click', function () {
        var id = replayBtn.dataset.snapshotId || (state.snapshot && state.snapshot.id);
        runReplay(id);
      });
    }

    var copyBtn = $('copy-replay-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var url = copyBtn.dataset.url;
        if (!url || !navigator.clipboard) return;
        navigator.clipboard.writeText(url).then(function () {
          copyBtn.textContent = 'Copied link';
          setTimeout(function () {
            copyBtn.textContent = 'Copy replay link';
          }, 1800);
        }).catch(function () {});
      });
    }

    var sellBtn = $('dir-sell');
    var buyBtn = $('dir-buy');
    if (sellBtn) {
      sellBtn.addEventListener('click', function () {
        state.sellHbar = true;
        updateDirectionUi(true);
      });
    }
    if (buyBtn) {
      buyBtn.addEventListener('click', function () {
        state.sellHbar = false;
        updateDirectionUi(false);
      });
    }

    var simForm = $('sim-form');
    if (simForm) {
      simForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = $('sim-amount');
        runTradeSimulation(state.sellHbar, input ? input.value : 100);
      });
    }

    var filterAll = $('shadow-filter-all');
    var filterTrades = $('shadow-filter-trades');
    if (filterAll && filterTrades) {
      filterAll.addEventListener('click', function () {
        state.shadowTradesOnly = false;
        filterAll.setAttribute('aria-pressed', 'true');
        filterTrades.setAttribute('aria-pressed', 'false');
        renderShadowDecisions();
      });
      filterTrades.addEventListener('click', function () {
        state.shadowTradesOnly = true;
        filterAll.setAttribute('aria-pressed', 'false');
        filterTrades.setAttribute('aria-pressed', 'true');
        renderShadowDecisions();
      });
    }
  }

  initTheme();
  wireEvents();
  registerWebMcpTools();
  loadFromEnsName(state.ensName);
})();
`;
}
