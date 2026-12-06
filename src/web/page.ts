import type { LivePageRenderOptions } from '../types.js';
import { buildClientScript } from './client-script.js';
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
  return JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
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
 * Renders the self-contained Assay Live Instrument HTML page.
 * Starts verification from the ENSv2 name alone and pairs live divergence telemetry,
 * NumberFlow rolling digits, interactive Calibration Inspector, historical Mirror Node block replay,
 * an interactive guard simulator, copy-paste x402 & Agent Kit v4 snippets, public clearinghouse books,
 * and read-only WebMCP tool registration.
 */
export function renderLivePage(opts: LivePageRenderOptions): string {
  const safeEnsName = escapeHtml(opts.ensName || 'assay.eth');
  const networkLabel = opts.network === 'testnet' ? 'Hedera testnet' : 'Hedera mainnet';
  const baseUrl = (opts.publicBaseUrl || 'https://assay.assayhbar.com').replace(/\/+$/, '');
  const chainId = opts.network === 'testnet' ? 296 : 295;
  const expectedSigner = opts.refereeAddress ?? '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd';
  const pageTitle = opts.initialSnapshotId
    ? `Assay Replay ${escapeHtml(opts.initialSnapshotId)}`
    : `Assay Price Referee (${safeEnsName})`;

  const initialCurlSnippet = [
    `curl -i ${baseUrl}/v1/integrity/HBAR`,
    ``,
    `curl -s ${baseUrl}/v1/preview/HBAR | jq '{id, status, reason, gapBps}'`,
    ``,
    `curl -s "${baseUrl}/v1/check-trade?sellHbar=true&amountIn=100" | jq '{wouldGuardPass, effectiveMinOutHuman}'`,
  ].join('\n');

  const bootstrapJson = safeJsonForScript({
    ensName: opts.ensName || 'assay.eth',
    publicBaseUrl: baseUrl,
    network: opts.network,
    chainId,
    hcsTopicId: opts.hcsTopicId,
    guardAddress: opts.guardAddress,
    refereeAddress: expectedSigner,
    traderAccountId: opts.traderAccountId,
    initialSnapshotId: opts.initialSnapshotId ?? null,
  });

  const clientScript = buildClientScript();

  const replayBannerHtml = opts.initialSnapshotId
    ? `
    <section id="shareable-replay-banner" class="replay-banner" aria-label="Pinned snapshot replay">
      <div class="replay-banner-copy">
        <strong>Pinned snapshot replay: <span class="mono">${escapeHtml(opts.initialSnapshotId)}</span></strong>
        <span class="replay-banner-sub">Inspecting signed snapshot at Mirror Node block <span id="banner-replay-block" class="mono">--</span></span>
      </div>
      <a class="btn btn-secondary btn-compact" href="/">View live telemetry</a>
    </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${pageTitle}</title>
  <meta name="description" content="Price referee for AI agents on Hedera: signed, replayable HBAR/USDC integrity verdicts and on-chain swap guard." />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Instrument+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <script>(function(){try{var t=localStorage.getItem('assay-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t;}}catch(_e){}})();</script>
  <style>${ASSAY_STYLES}</style>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to instrument</a>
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

      <form id="ens-form" class="ens-resolver-bar" role="search" aria-label="Resolve ENSv2 agent identity">
        <label class="sr-only" for="ens-input">ENSv2 name</label>
        <input
          id="ens-input"
          class="text-input"
          type="text"
          name="ensName"
          value="${safeEnsName}"
          placeholder="assay.eth"
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          data-lpignore="true"
        />
        <button id="ens-resolve-btn" class="btn btn-primary" type="submit">
          <svg class="btn-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="m10.5 10.5 3 3" />
          </svg>
          <span class="btn-label">Resolve name</span>
        </button>
      </form>

      <div class="header-controls">
        <nav class="header-nav" aria-label="Primary views">
          <a class="nav-pill" href="/" aria-current="page">Instrument</a>
          <a class="nav-pill" href="/agents">Agents &amp; MCP</a>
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

  <main id="main-content" class="wrap bench-main" tabindex="-1">${replayBannerHtml}
    <section class="calibration-hero" aria-labelledby="hero-heading">
      <div class="verdict-column">
        <div id="verdict-seal" class="verdict-seal" data-status="loading">
          <div class="verdict-row">
            <span id="verdict-word" class="verdict-word">CHECKING</span>
            <div class="verdict-badges">
              <span id="x402-price-pill" class="x402-price-pill mono" data-tier="standard">$0.01 USDC</span>
              <span id="calibration-preview-tag" class="calibration-preview-tag" hidden>Calibration preview</span>
              <span id="verdict-reason" class="verdict-reason mono">LOADING</span>
            </div>
          </div>
          <p id="verdict-summary" class="verdict-summary" aria-live="polite" aria-atomic="true">
            Resolving ENSv2 identity and reading the latest signed HBAR/USDC verdict.
          </p>
          <div class="gate-strip" role="group" aria-label="Guard preflight gates">
            <span id="gate-oracle" class="gate-pill" data-state="pending">Oracle Fresh</span>
            <span id="gate-bounds" class="gate-pill" data-state="pending">Bounds Clear</span>
            <span id="gate-guard" class="gate-pill" data-state="pending">Guard &lt;= 150 bps</span>
          </div>
        </div>

        <div class="price-matrix" aria-label="Reference price sources">
          <div class="price-row">
            <div>
              <span class="price-source">Chainlink HBAR/USDC</span>
              <span id="meta-chainlink" class="price-sub">HBAR/USD divided by USDC/USD</span>
            </div>
            <span id="price-chainlink" class="price-val mono">--</span>
          </div>
          <div class="price-row">
            <div>
              <span class="price-source">SaucerSwap 30m TWAP</span>
              <span id="meta-twap" class="price-sub">Pool 0.0.3964804</span>
            </div>
            <span id="price-twap" class="price-val mono">--</span>
          </div>
          <div class="price-row">
            <div>
              <span class="price-source">Supra HBAR/USDT</span>
              <span id="meta-third" class="price-sub">Optional push feed</span>
            </div>
            <span id="price-third" class="price-val mono">--</span>
          </div>
        </div>
      </div>

      <div class="ruler-column">
        <div class="ruler-head">
          <div class="ruler-heading-group">
            <h1 id="hero-heading" class="ruler-heading">Cross-source divergence gauge</h1>
            <span id="live-telemetry-status" class="live-telemetry-status" data-mode="${opts.initialSnapshotId ? 'replay' : 'live'}">
              <span class="live-pulse-dot" aria-hidden="true"></span>
              <span id="live-telemetry-label">${opts.initialSnapshotId ? 'Historical replay' : 'Live 30s poll'}</span>
            </span>
          </div>
          <div class="ruler-head-right">
            <span id="ruler-primary-gap" class="ruler-primary-gap mono" aria-label="Awaiting divergence reading"><span id="ruler-primary-gap-num" class="ruler-gap-num">--</span><span class="ruler-gap-unit">bps</span></span>
            <button id="refresh-telemetry-btn" class="btn btn-secondary btn-icon-only" type="button" aria-label="Refresh telemetry" title="Refresh live telemetry">
              <svg class="btn-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M13.5 8a5.5 5.5 0 1 1-1.35-3.6" />
                <path d="M13.5 2.5v2.75H10.75" />
              </svg>
            </button>
          </div>
        </div>

        <div class="ruler-stage" aria-label="Precision divergence ruler from 0 to 300 basis points">
          <div class="ruler-headroom-rail">
            <div id="ruler-headroom-carrier" class="ruler-headroom-carrier">
              <span id="ruler-headroom-pill" class="ruler-headroom-pill mono" data-status="ok">Awaiting reading</span>
            </div>
          </div>

          <div class="ruler-track">
            <div class="ruler-track-inner">
              <div class="ruler-zone-ok"></div>
              <div class="ruler-zone-warn"></div>
              <div class="ruler-zone-cutoff"></div>
              <div class="ruler-zone-halt"></div>
              <div id="ruler-active-fill" class="ruler-active-fill" data-status="ok" aria-hidden="true"></div>
              <div class="ruler-vernier-ticks" aria-hidden="true"></div>
            </div>

            <div class="ruler-threshold" data-kind="warn" aria-hidden="true"></div>
            <div class="ruler-threshold" data-kind="cutoff" aria-hidden="true"></div>
            <div class="ruler-threshold" data-kind="halt" aria-hidden="true"></div>

            <div class="ruler-needle-wrap">
              <div id="ruler-needle-primary" class="ruler-needle" data-status="ok">
                <span class="ruler-needle-pin"></span>
                <span class="ruler-needle-stem"></span>
              </div>
              <div id="ruler-needle-secondary" class="ruler-needle-secondary">
                <span class="ruler-needle-diamond"></span>
              </div>
            </div>
          </div>

          <div class="ruler-ticks mono">
            <span class="ruler-tick edge-left"><strong>0</strong>Agree</span>
            <span class="ruler-tick" style="left: 33.333%;"><strong><span class="tick-full">100 bps</span><span class="tick-short" aria-hidden="true">100</span></strong>Warn</span>
            <span class="ruler-tick tick-cutoff" style="left: 50%;"><strong><span class="tick-full">150 bps</span><span class="tick-short" aria-hidden="true">150</span></strong><span class="tick-full">Guard cutoff</span><span class="tick-short" aria-hidden="true">Cutoff</span></span>
            <span class="ruler-tick" style="left: 83.333%;"><strong><span class="tick-full">250 bps</span><span class="tick-short" aria-hidden="true">250</span></strong>Halt</span>
            <span class="ruler-tick edge-right"><strong>300+</strong></span>
          </div>
        </div>

        <div class="calibration-bar-wrap">
          <div class="calibration-bar-head">
            <span class="cell-label">Calibration inspector</span>
            <span class="plate-note">Simulate needle zones without altering signed proof</span>
          </div>
          <div id="calibration-segmented" class="segmented segmented-cal" role="group" aria-label="Calibration inspector presets" style="--seg-count: 4; --seg-index: 0; --seg-col2: 0; --seg-row2: 0;">
            <span class="segmented-thumb" aria-hidden="true"></span>
            <button id="cal-live" class="segmented-btn" type="button" data-cal="live" aria-pressed="true">Live reading</button>
            <button id="cal-120" class="segmented-btn" type="button" data-cal="120" aria-pressed="false">120 bps Warn</button>
            <button id="cal-180" class="segmented-btn" type="button" data-cal="180" aria-pressed="false">180 bps Revert</button>
            <button id="cal-265" class="segmented-btn" type="button" data-cal="265" aria-pressed="false">265 bps Halt</button>
          </div>
        </div>

        <div class="ruler-legend">
          <span class="legend-item">
            <span class="legend-swatch" aria-hidden="true"></span>
            <span id="legend-primary-gap">Chainlink vs 30m TWAP: awaiting reading</span>
          </span>
          <span class="legend-item">
            <span class="legend-swatch legend-swatch-secondary" aria-hidden="true"></span>
            <span id="legend-third-gap">Supra reference inactive</span>
          </span>
        </div>

        <div class="telemetry-strip">
          <div class="telemetry-cell">
            <span class="cell-label">Snapshot ID</span>
            <span id="meta-snapshot-id" class="cell-value mono">--</span>
          </div>
          <div class="telemetry-cell">
            <span class="cell-label">Mirror block</span>
            <span id="meta-block" class="cell-value mono">--</span>
          </div>
          <div class="telemetry-cell">
            <span class="cell-label">Observation window</span>
            <span id="meta-window" class="cell-value mono">1800s TWAP</span>
          </div>
          <div class="telemetry-cell">
            <span class="cell-label">Signed time</span>
            <span id="meta-ts" class="cell-value mono">--</span>
          </div>
        </div>
      </div>
    </section>

    <div class="instrument-grid">
      <div class="column-primary">
        <section id="panel-replay" class="plate" aria-labelledby="heading-replay">
          <div class="plate-head">
            <h2 id="heading-replay" class="plate-title">Cryptographic proof and block replay</h2>
            <p class="plate-note">Re-reads Chainlink and SaucerSwap at the exact Mirror Node block</p>
          </div>
          <div class="plate-body">
            <div id="proof-meta">
              <div class="skeleton-stack" aria-hidden="true">
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-md"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-sm"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-lg"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-lg"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-sm"></span></div>
              </div>
              <p class="sr-only">Loading signed snapshot metadata…</p>
            </div>

            <div class="action-bar">
              <button id="replay-btn" class="btn btn-primary" type="button" disabled>
                <svg class="btn-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2.5 8a5.5 5.5 0 1 0 1.35-3.6" />
                  <path d="M2.5 2.5v2.75h2.75" />
                </svg>
                <span class="btn-label">Replay at block</span>
              </button>
              <button id="copy-replay-btn" class="btn btn-secondary" type="button" data-copied="false" disabled>
                ${COPY_ICON_PAIR_HTML}
                <span class="btn-label">Copy replay link</span>
              </button>
              <a id="share-replay-link" class="mono" href="/">/r/pending</a>
            </div>

            <div id="replay-result" aria-live="polite">
              <p class="plate-note">Click Replay at block to recompute prices directly from Hedera Mirror Node history.</p>
            </div>
          </div>
        </section>

        <section id="panel-ledger" class="plate" aria-labelledby="heading-ledger">
          <div class="plate-head">
            <h2 id="heading-ledger" class="plate-title">Public clearinghouse books and shadow decisions</h2>
            <div id="ledger-links"></div>
          </div>
          <div class="plate-body">
            <div id="books-summary" class="books-grid">
              <div class="book-stat">
                <span class="cell-label">Revenue</span>
                <span id="book-rev-val" class="book-stat-value mono">--</span>
                <span id="book-rev-sub" class="book-stat-sub">External x402 receipts</span>
              </div>
              <div class="book-stat">
                <span class="cell-label">Costs</span>
                <span id="book-cost-val" class="book-stat-value mono">--</span>
                <span id="book-cost-sub" class="book-stat-sub">Bought inputs and fees</span>
              </div>
              <div class="book-stat">
                <span class="cell-label">Net</span>
                <span id="book-net-val" class="book-stat-value mono">--</span>
                <span id="book-net-sub" class="book-stat-sub">Total sales tracked</span>
              </div>
              <div class="book-stat">
                <span class="cell-label">Runway</span>
                <span id="book-runway-val" class="book-stat-value mono">--</span>
                <span id="book-runway-sub" class="book-stat-sub">Operating balance horizon</span>
              </div>
            </div>

            <div class="sub-heading-row">
              <h3 class="sub-heading">Recent HCS ledger entries</h3>
              <span class="plate-note">Anchored to Hedera Consensus Service</span>
            </div>
            <div class="data-table-wrap scroll-table-wrap" tabindex="0" role="region" aria-label="Recent HCS ledger entries">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Age</th>
                    <th>Summary</th>
                    <th class="num">Seq</th>
                    <th class="num">Proof</th>
                  </tr>
                </thead>
                <tbody id="hcs-events-body">
                  <tr>
                    <td colspan="5">
                      <div class="empty-state-box">
                        <span class="empty-state-dot" aria-hidden="true"></span>
                        <div>
                          <span class="empty-state-title">Loading HCS ledger</span>
                          <span class="empty-state-sub">Reading anchored rev, cost, decision, and beat events.</span>
                        </div>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="sub-heading-row">
              <h3 class="sub-heading">Shadow decisions (last 50 cycles)</h3>
              <div id="shadow-segmented" class="segmented" role="group" aria-label="Filter shadow decisions" style="--seg-count: 2; --seg-index: 0;">
                <span class="segmented-thumb" aria-hidden="true"></span>
                <button id="shadow-filter-all" class="segmented-btn" type="button" aria-pressed="true">All cycles</button>
                <button id="shadow-filter-trades" class="segmented-btn" type="button" aria-pressed="false">Trades only</button>
              </div>
            </div>
            <div class="data-table-wrap scroll-table-wrap" tabindex="0" role="region" aria-label="Shadow decisions">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Age</th>
                    <th>Verdict</th>
                    <th>Final action</th>
                    <th>Reasoning and clamps</th>
                    <th class="num">Execution</th>
                  </tr>
                </thead>
                <tbody id="shadow-decisions-body">
                  <tr>
                    <td colspan="5">
                      <div class="empty-state-box">
                        <span class="empty-state-dot" aria-hidden="true"></span>
                        <div>
                          <span class="empty-state-title">Loading shadow decisions</span>
                          <span class="empty-state-sub">Reading 5-minute cycle policy outputs and clamps.</span>
                        </div>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section id="panel-integrate" class="plate" aria-labelledby="heading-integrate">
          <div class="plate-head">
            <h2 id="heading-integrate" class="plate-title">Integrate Assay (x402 &amp; Agent Kit v4)</h2>
            <p class="plate-note">Copy-paste client verification and swap-gating policy snippets</p>
          </div>
          <div class="plate-body">
            <div class="integrate-toolbar">
              <div class="integrate-tabs-wrap">
                <div id="integrate-segmented" class="segmented segmented-tabs" role="tablist" aria-label="Integration snippet format" style="--seg-count: 3; --seg-index: 0;">
                  <span class="segmented-thumb" aria-hidden="true"></span>
                  <button id="tab-curl" class="segmented-btn" type="button" role="tab" data-tab="curl" aria-selected="true" aria-controls="integrate-code" tabindex="0">cURL 402</button>
                  <button id="tab-x402" class="segmented-btn" type="button" role="tab" data-tab="x402" aria-selected="false" aria-controls="integrate-code" tabindex="-1">x402 Buyer TS</button>
                  <button id="tab-plugin" class="segmented-btn" type="button" role="tab" data-tab="plugin" aria-selected="false" aria-controls="integrate-code" tabindex="-1">Agent Kit v4 Policy</button>
                </div>
              </div>
              <button id="copy-integrate-btn" class="btn btn-secondary btn-compact" type="button" data-copied="false">
                ${COPY_ICON_PAIR_HTML}
                <span class="btn-label">Copy snippet</span>
              </button>
            </div>
            <pre id="integrate-code" class="code-well" role="tabpanel" aria-labelledby="tab-curl" tabindex="0">${escapeHtml(initialCurlSnippet)}</pre>
          </div>
        </section>
      </div>

      <div class="column-secondary">
        <section id="panel-simulator" class="plate" aria-labelledby="heading-simulator">
          <div class="plate-head">
            <h2 id="heading-simulator" class="plate-title">Test-a-trade guard simulator</h2>
            <p class="plate-note">Checks 150 bps cutoff and effective floor on preview data</p>
          </div>
          <div class="plate-body">
            <form id="sim-form" class="sim-form">
              <div class="sim-field-row">
                <span class="cell-label">Swap direction</span>
                <div id="dir-segmented" class="segmented" role="group" aria-label="Swap direction" style="--seg-count: 2; --seg-index: 0;">
                  <span class="segmented-thumb" aria-hidden="true"></span>
                  <button id="dir-sell" class="segmented-btn" type="button" aria-pressed="true">
                    <svg class="btn-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M4.5 11.5 11.5 4.5" />
                      <path d="M6 4.5h5.5V10" />
                    </svg>
                    <span>Sell WHBAR</span>
                  </button>
                  <button id="dir-buy" class="segmented-btn" type="button" aria-pressed="false">
                    <svg class="btn-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M11.5 4.5 4.5 11.5" />
                      <path d="M10 11.5H4.5V6" />
                    </svg>
                    <span>Buy WHBAR</span>
                  </button>
                </div>
              </div>

              <div>
                <label class="cell-label" for="sim-amount">Trade input size</label>
                <div class="sim-amount-group">
                  <div class="sim-input-shell">
                    <input
                      id="sim-amount"
                      class="text-input"
                      type="number"
                      inputmode="decimal"
                      min="0.01"
                      step="any"
                      value="100"
                      autocomplete="off"
                      spellcheck="false"
                      data-lpignore="true"
                      required
                    />
                    <span id="sim-unit-tag" class="unit-tag mono">HBAR</span>
                  </div>
                  <button id="sim-submit" class="btn btn-primary" type="submit">
                    <svg class="btn-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M8 1.75 13 3.75v4c0 3.1-2.1 5.45-5 6.5-2.9-1.05-5-3.4-5-6.5v-4L8 1.75Z" />
                      <path d="M5.75 8.15 7.25 9.65 10.5 6.4" />
                    </svg>
                    <span class="btn-label">Simulate guard</span>
                  </button>
                </div>
                <div class="preset-chips" role="group" aria-label="Trade USD presets">
                  <button class="preset-chip" type="button" data-usd="2" aria-pressed="false">$2</button>
                  <button class="preset-chip" type="button" data-usd="5" aria-pressed="false">$5</button>
                  <button class="preset-chip" type="button" data-usd="10" aria-pressed="false">$10 cap</button>
                  <button class="preset-chip" type="button" data-usd="25" aria-pressed="false">$25 over-cap</button>
                </div>
              </div>
            </form>

            <div id="sim-result" class="sim-result" aria-live="polite">
              <div class="skeleton-stack" aria-hidden="true">
                <div class="skeleton-block sk-stamp"></div>
                <div class="skeleton-block sk-floor"></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-md"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-sm"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-md"></span></div>
              </div>
              <p class="sr-only">Enter an amount and simulate to compute the guard's effective minimum output.</p>
            </div>
          </div>
        </section>

        <section id="panel-ens" class="plate" aria-labelledby="heading-ens">
          <div class="plate-head">
            <h2 id="heading-ens" class="plate-title">ENS identity and fleet trace</h2>
            <p class="plate-note">Sepolia ENSv2 records and delegated subnames</p>
          </div>
          <div class="plate-body">
            <div id="ens-content">
              <div class="skeleton-stack" aria-hidden="true">
                <div class="skeleton-block sk-banner"></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-md"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-lg"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-lg"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-md"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-md"></span></div>
                <div class="skeleton-row"><span class="skeleton-bar sk-key"></span><span class="skeleton-bar sk-val-sm"></span></div>
                <div class="skeleton-fleet">
                  <div class="skeleton-block sk-node"></div>
                  <div class="skeleton-block sk-node"></div>
                </div>
              </div>
              <p class="sr-only">Resolving ENSv2 records…</p>
            </div>

            <div id="permissions-matrix" class="perm-section">
              <div class="sub-heading-row">
                <h3 class="sub-heading">Agent permissions and scope</h3>
                <a href="/agents">Open interactive topology &amp; MCP playground</a>
              </div>
              <div class="perm-list">
                <div class="perm-row">
                  <div class="perm-head">
                    <span class="perm-actor">Owner wallet</span>
                    <span class="perm-badge">Off-server</span>
                  </div>
                  <p class="perm-scope">AssayGuard admin (setLimits, unpause, withdraw), Sepolia ENSv2 root and grantSetterRoles. Never touches server.</p>
                </div>
                <div class="perm-row">
                  <div class="perm-head">
                    <span class="perm-actor">Referee agent</span>
                    <span class="perm-badge mono">referee.*</span>
                  </div>
                  <p class="perm-scope">EIP-712 signing, x402 /v1/integrity/HBAR, ENSv2 EAC agent-status only. Zero funds.</p>
                </div>
                <div class="perm-row">
                  <div class="perm-head">
                    <span class="perm-actor">Trader agent</span>
                    <span class="perm-badge mono">trader.*</span>
                  </div>
                  <p class="perm-scope">AssayGuard.execute() capped at $10/trade, $30/24h, &lt;= 150 bps gap; HCS submitKey; ENSv2 EAC agent-status only.</p>
                </div>
                <div class="perm-row">
                  <div class="perm-head">
                    <span class="perm-actor">AI decider</span>
                    <span class="perm-badge">Zero tools</span>
                  </div>
                  <p class="perm-scope">Structured JSON proposal only (hold, rebalance, reduce); clamped in code before dry-run.</p>
                </div>
                <div class="perm-row">
                  <div class="perm-head">
                    <span class="perm-actor">MCP and WebMCP</span>
                    <span class="perm-badge">Read-only</span>
                  </div>
                  <p class="perm-scope">POST /mcp and document.modelContext expose get_integrity, check_trade, verify_snapshot, get_ledger, resolve_agent_identity with readOnlyHint: true, plus 3 resources and 2 prompts. Zero custody.</p>
                </div>
                <div class="perm-row">
                  <div class="perm-head">
                    <span class="perm-actor">External x402 buyers</span>
                    <span class="perm-badge">Pay-per-call</span>
                  </div>
                  <p class="perm-scope">Pay $0.01 USDC ($0.02 surge) over Hedera x402 for a fresh EIP-712 verdict. Zero custody or admin access.</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </main>

  <footer class="instrument-footer">
    <div class="wrap footer-inner">
      <nav class="footer-links" aria-label="Machine-readable endpoints">
        <a href="/agents">Agents &amp; MCP</a>
        <a href="/llms.txt">llms.txt</a>
        <a href="/v1/onchain">On-chain JSON</a>
        <a href="/.well-known/agent-card.json">Agent card</a>
        <a href="/.well-known/erc8004-registration.json">ERC-8004 registration</a>
        <a href="/v1/preview/HBAR">Preview JSON</a>
        <a href="/v1/ledger">Ledger JSON</a>
        <a href="/mcp">MCP endpoint (POST /mcp)</a>
      </nav>
      <div id="webmcp-status" class="webmcp-pill" data-active="false">
        <span class="webmcp-dot" aria-hidden="true"></span>
        <span id="webmcp-status-text">WebMCP standby</span>
      </div>
    </div>
  </footer>

  <div id="sr-status" class="sr-only" aria-live="polite" aria-atomic="true"></div>
  <script id="assay-bootstrap" type="application/json">${bootstrapJson}</script>
  <script>${clientScript}</script>
</body>
</html>`;
}
