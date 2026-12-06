import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { LivePageRenderOptions } from '../src/types.js';
import {
  ASSAY_STYLES,
  buildAgentsClientScript,
  buildClientScript,
  renderAgentsPage,
  renderLivePage,
} from '../src/web/index.js';

const BASE_OPTS: LivePageRenderOptions = {
  ensName: 'assay.demo.eth',
  publicBaseUrl: 'https://assay.example.com',
  network: 'mainnet',
  hcsTopicId: '0.0.555123',
  guardAddress: '0x0000000000000000000000000000000000444444',
  refereeAddress: '0x2222222222222222222222222222222222222222',
  traderAccountId: '0.0.777888',
};

describe('renderLivePage', () => {
  it('renders a complete Assay live instrument HTML document with ENS, replay, simulator, ledger, and WebMCP', () => {
    const html = renderLivePage(BASE_OPTS);

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<title>Assay Price Referee (assay.demo.eth)</title>');

    // Header ENS input + theme toggle
    expect(html).toContain('id="ens-input"');
    expect(html).toContain('value="assay.demo.eth"');
    expect(html).toContain('Resolve name');
    expect(html).toContain('id="theme-toggle"');

    // Hero Calibration Verdict + Vernier Divergence Ruler thresholds
    expect(html).toContain('id="verdict-seal"');
    expect(html).toContain('100 bps');
    expect(html).toContain('150 bps');
    expect(html).toContain('250 bps');

    // Cryptographic Proof & Historical Replay controls
    expect(html).toContain('id="replay-btn"');
    expect(html).toContain('Replay at block');
    expect(html).toContain('/v1/verify/');

    // Test-a-Trade Guard Simulator
    expect(html).toContain('id="sim-form"');
    expect(html).toContain('Sell WHBAR');
    expect(html).toContain('Buy WHBAR');
    expect(html).toContain('Simulate guard');
    expect(html).toContain('/v1/check-trade');

    // Clearinghouse Books & Shadow Decisions
    expect(html).toContain('Public clearinghouse books and shadow decisions');
    expect(html).toContain('/v1/ledger');
    expect(html).toContain('Shadow decisions (last 50 cycles)');

    // Footer machine endpoints
    expect(html).toContain('/agents');
    expect(html).toContain('/llms.txt');
    expect(html).toContain('/v1/onchain');
    expect(html).toContain('/.well-known/agent-card.json');
    expect(html).toContain('/.well-known/erc8004-registration.json');
    expect(html).toContain('/v1/preview/HBAR');
    expect(html).toContain('/mcp');

    // WebMCP feature-detected tool registration (all 5 tools matching POST /mcp)
    expect(html).toContain('document.modelContext.registerTool');
    expect(html).toContain("name: 'get_integrity'");
    expect(html).toContain("name: 'check_trade'");
    expect(html).toContain("name: 'verify_snapshot'");
    expect(html).toContain("name: 'get_ledger'");
    expect(html).toContain("name: 'resolve_agent_identity'");
    expect(html).toContain('readOnlyHint: true');
  });

  it('supports shareable /r/<id> replay pages with pinned banner and safely escapes untrusted inputs', () => {
    const rootHtml = renderLivePage(BASE_OPTS);
    expect(rootHtml).not.toContain('id="shareable-replay-banner"');

    const html = renderLivePage({
      ...BASE_OPTS,
      ensName: 'bad"><script>alert(1)</script>.eth',
      initialSnapshotId: 'sn-0042',
    });

    expect(html).toContain('<title>Assay Replay sn-0042</title>');
    expect(html).toContain('"initialSnapshotId":"sn-0042"');
    expect(html).toContain('id="shareable-replay-banner"');
    expect(html).toContain('Pinned snapshot replay');
    expect(html).toContain('View live telemetry');
    // Unescaped script injection must never appear in HTML or JSON bootstrap
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('avoids banned template chrome tells (middot metadata strings and arrow CTA glyphs)', () => {
    const html = renderLivePage(BASE_OPTS);
    expect(html).not.toContain('·');
    expect(html).not.toContain('→');
  });

  it('rechecks a pinned replay when late ENS resolves a different signer and forgets the previous name', async () => {
    const fallback = '0x' + '1a'.repeat(20);
    const otherSigner = '0x' + '2b'.repeat(20);
    const bootstrap = { ...BASE_OPTS, initialSnapshotId: 'snapshot-1', refereeAddress: fallback };
    const form = new EventTarget();
    const input = { value: bootstrap.ensName };
    const replay = { innerHTML: '', style: { minHeight: '' }, querySelector: () => null };
    const elements: Record<string, unknown> = {
      'assay-bootstrap': { textContent: JSON.stringify(bootstrap) },
      'ens-form': form, 'ens-input': input, 'replay-result': replay,
    };
    const requests: string[] = [];
    let ens = Promise.withResolvers<Response>();
    const settle = () => new Promise<void>(done => setImmediate(done));
    runInNewContext(buildClientScript(), {
      AbortController,
      window: { location: { origin: bootstrap.publicBaseUrl } },
      document: {
        documentElement: { dataset: {} }, getElementById: (id: string) => elements[id] ?? null,
        querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {},
      },
      fetch: async (url: string) => {
        if (url.startsWith('/v1/ens/resolve')) return ens.promise;
        if (url.startsWith('/v1/snapshot/')) return Response.json({ id: 'snapshot-1', status: 'ok', signer: fallback });
        if (url.startsWith('/v1/verify/')) {
          const expected = new URL(url, bootstrap.publicBaseUrl).searchParams.get('expectedSigner')!;
          requests.push(expected.toLowerCase());
          const match = expected.toLowerCase() === fallback;
          return Response.json({ verified: match, signatureValid: true, signerMatchesExpected: match, recoveredSigner: fallback });
        }
        return Response.json({});
      },
    });
    await settle();
    expect(requests).toEqual([fallback]);
    expect(replay.innerHTML).toContain('Verified:');
    ens.resolve(Response.json({ name: input.value, resolved: true, signerAddress: otherSigner }));
    await settle();
    expect(requests).toEqual([fallback, otherSigner]);
    expect(replay.innerHTML).toContain('Verification failed:');

    ens = Promise.withResolvers<Response>();
    input.value = 'a-different-name.eth';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(requests).toEqual([fallback, otherSigner, fallback]);
    ens.resolve(Response.json({ name: input.value, resolved: true, signerAddress: fallback.toUpperCase() }));
    await settle();
    expect(requests).toHaveLength(3);
    expect(replay.innerHTML).toContain('Verified:');
  });

  it('holds the measured replay result height only while rechecking a settled proof', async () => {
    const bootstrap = { ...BASE_OPTS, initialSnapshotId: 'snapshot-1' };
    const btn = Object.assign(new EventTarget(), {
      dataset: {}, disabled: false, setAttribute() {}, removeAttribute() {}, querySelector: () => null,
    });
    const output = {
      innerHTML: '', style: { minHeight: '' },
      getBoundingClientRect: () => ({ height: 729 }),
      querySelector: (selector: string) => selector === '.replay-shell' && output.innerHTML.includes('replay-shell') ? {} : null,
    };
    const elements: Record<string, unknown> = {
      'assay-bootstrap': { textContent: JSON.stringify(bootstrap) },
      'replay-result': output, 'replay-btn': btn,
    };
    let verify = Promise.withResolvers<Response>();
    const settle = () => new Promise<void>(done => setImmediate(done));
    runInNewContext(buildClientScript(), {
      AbortController, window: { location: { origin: bootstrap.publicBaseUrl } },
      document: {
        documentElement: { dataset: {} }, getElementById: (id: string) => elements[id] ?? null,
        querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
      },
      fetch: async (url: string) => {
        if (url.startsWith('/v1/verify/')) return verify.promise;
        if (url.startsWith('/v1/snapshot/')) return Response.json({ id: 'snapshot-1', status: 'ok' });
        return Response.json({});
      },
    });
    await settle();
    expect(output.style.minHeight).toBe('');
    verify.resolve(Response.json({ verified: true, signatureValid: true }));
    await settle();
    expect(output.innerHTML).toContain('Verified:');

    verify = Promise.withResolvers<Response>();
    btn.dispatchEvent(new Event('click'));
    expect(output.innerHTML).toContain('Querying Hedera Mirror Node');
    expect(output.innerHTML).not.toContain('Verified:');
    expect(output.style.minHeight).toBe('729px');
    verify.reject(new Error('Fixture unavailable'));
    await settle();
    expect(output.innerHTML).toContain('Replay failed:');
    expect(output.style.minHeight).toBe('');
  });

  it('reserves the live block number and longer theme label in the initial document', () => {
    const html = renderLivePage({ ...BASE_OPTS, initialSnapshotId: 'snapshot-1' });
    expect(html).toContain('id="banner-replay-block" class="mono">--</span>');
    expect(ASSAY_STYLES).toMatch(/#banner-replay-block\s*\{[^}]*display:\s*inline-block;[^}]*min-inline-size:\s*9ch;/);
    expect(html).toContain('id="theme-toggle-label">Dark mode</span>');
    expect(ASSAY_STYLES).toMatch(/#theme-toggle-label::after\s*\{[^}]*content:\s*"Daylight mode";[^}]*visibility:\s*hidden;/);
  });

  it('separates the native input amount from its dollar value and reserves mobile simulator columns', () => {
    const narrow = ASSAY_STYLES.split('@media (max-width: 560px) {')[1] ?? '';
    expect(narrow.match(/#sim-in-human\s*\{([^}]*)\}/)?.[1]).toContain('display: block;');
    expect(narrow.match(/#sim-result td\.num\s*\{([^}]*)\}/)?.[1]).toMatch(/min-width:\s*[\d.]+ch;/);
    expect(narrow.match(/\.decision-stamp-reason\s*\{([^}]*)\}/)?.[1]).toMatch(/min-block-size:\s*2lh;/);
  });

  it('parses buildClientScript() cleanly with zero JavaScript syntax errors', () => {
    const script = buildClientScript();
    expect(() => new Function(script)).not.toThrow();
  });

  it('includes S-tier instrument controls: Calibration Inspector, presets, replay stepper, and Integrate Assay tabs', () => {
    const html = renderLivePage(BASE_OPTS);

    // Dynamic gauge + Calibration Inspector presets
    expect(html).toContain('id="ruler-active-fill"');
    expect(html).toContain('ruler-vernier-ticks');
    expect(html).toContain('id="ruler-headroom-pill"');
    expect(html).toContain('id="calibration-preview-tag"');
    expect(html).toContain('id="refresh-telemetry-btn"');
    expect(html).toContain('Live reading');
    expect(html).toContain('120 bps');
    expect(html).toContain('180 bps');
    expect(html).toContain('265 bps');
    expect(html).toContain('visibilitychange');

    // Inline currentColor SVG icons & animated Copy->Check pairs
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('theme-icon-moon');
    expect(html).toContain('theme-icon-sun');
    expect(html).toContain('copy-icon-default');
    expect(html).toContain('copy-icon-done');
    expect(html).toContain('startViewTransition');
    expect(html).toContain('data-theme-switching');

    // Simulator presets & guard floor comparison bar
    expect(html).toContain('data-usd="2"');
    expect(html).toContain('data-usd="5"');
    expect(html).toContain('$10 cap');
    expect(html).toContain('$25 over-cap');
    expect(html).toContain('floor-compare');
    expect(html).toContain('minOutQuote');
    expect(html).toContain('Oracle -1.3%');
    expect(html).toContain('Effective max');

    // 4-step historical replay verification stepper
    expect(html).toContain('1. EIP-712 digest & signer');
    expect(html).toContain('2. Mirror Node block read');
    expect(html).toContain('3. Cross-rate & TWAP recompute');
    expect(html).toContain('4. Verdict match');

    // Live x402 dynamic price pill & 3-gate decision strip
    expect(html).toContain('id="x402-price-pill"');
    expect(html).toContain('$0.01 USDC');
    expect(html).toContain('$0.02 USDC surge');
    expect(html).toContain('id="gate-oracle"');
    expect(html).toContain('id="gate-bounds"');
    expect(html).toContain('id="gate-guard"');

    // Disabled cursor semantics + aria-busy icon-label preservation
    expect(html).toContain('btn-label');
    expect(html).toContain('aria-busy');
    expect(html).toContain('cursor: not-allowed;');
    expect(html).toContain('.btn[aria-busy="true"]:disabled');

    // Integrate Assay plate & snippet tabs (standalone Agent Kit v4 Policy)
    expect(html).toContain('Integrate Assay (x402 &amp; Agent Kit v4)');
    expect(html).toContain('cURL 402');
    expect(html).toContain('x402 Buyer TS');
    expect(html).toContain('Agent Kit v4 Policy');
    expect(html).toContain("import { Client } from '@hiero-ledger/sdk';");
    expect(html).toContain("import { HederaAgentAPI, ToolDiscovery } from '@hashgraph/hedera-agent-kit';");
    expect(html).toContain("import { createHederaX402Fetch } from './src/x402/buyer.js';");
    expect(html).toContain("import { AssayAuditHook, AssayPriceIntegrityPolicy, assayPlugin } from './src/plugin/index.js';");
    expect(html).toContain('new AssayAuditHook({ policy })');
    expect(html).toContain('AssayPriceIntegrityPolicy');
    expect(html).toContain('createHederaX402Fetch');
    expect(html).toContain('https://assay.example.com/v1/integrity/HBAR');

    // Agent permissions and trust boundaries matrix + fleet EAC scope & live actions + contextual /agents link
    expect(html).toContain('id="permissions-matrix"');
    expect(html).toContain('Open interactive topology &amp; MCP playground');
    expect(html).toContain('Agent permissions and scope');
    expect(html).toContain('External x402 buyers');
    expect(html).toContain('fleet-referee-last');
    expect(html).toContain('fleet-trader-last');
    expect(html).toContain('updateFleetLiveActions');
    expect(html).toContain('Price referee - EIP-712 signer and x402 seller');
    expect(html).toContain('Treasury operator - Guarded SaucerSwap trader');
    expect(html).toContain('EAC scope:');
    expect(html).toContain('agent-status only');
    expect(html).toContain('readOnlyHint: true');
    expect(html).toContain('Zero tools');
  });

  it('includes NumberFlow rolling digits and fixes all 4 live browser audit issues', () => {
    const html = renderLivePage(BASE_OPTS);

    // NumberFlow rolling-digit engine
    expect(html).toContain('renderRollingNumber');
    expect(html).toContain('nf-value');
    expect(html).toContain('nf-digit-slot');
    expect(html).toContain('nf-digit-reel');
    expect(html).toContain("reel.setAttribute('aria-hidden', 'true')");
    expect(html).toContain("el.setAttribute('aria-label', text)");

    // Live audit fixes: fleet wrapping, mono copy ellipsis, boot dedup, structured empty states
    expect(html).toContain('mono-copy-row');
    expect(html).toContain('AbortController');
    expect(html).toContain('Promise.allSettled');
    expect(html).toContain('empty-state-box');
  });

  it('implements P0-P2 motion, DOM performance, FOUC, WAAPI reveal, and accessibility hardening', () => {
    const html = renderLivePage(BASE_OPTS);
    const script = buildClientScript();

    // P0.1: Synchronous theme FOUC guard script before <style> in <head>
    const foucIdx = html.indexOf("localStorage.getItem('assay-theme')");
    const styleIdx = html.indexOf('<style>');
    expect(foucIdx).toBeGreaterThan(-1);
    expect(styleIdx).toBeGreaterThan(foucIdx);
    const foucScriptMatch = /<script>(\(function\(\)\{[\s\S]*?\}\)\(\);)<\/script>/.exec(html);
    expect(foucScriptMatch).not.toBeNull();
    expect(() => new Function(foucScriptMatch![1])).not.toThrow();

    // P0.3: 4-step replay stepper cascade & inline currentColor status icons
    expect(html).toContain('STEP_ICON_PAIR_HTML');
    expect(html).toContain('step-ico-pending');
    expect(html).toContain('step-ico-running');
    expect(html).toContain('step-ico-pass');
    expect(html).toContain('step-ico-fail');
    expect(html).toContain('mountReplayView');
    expect(html).toContain('data-cascade');

    // P0.4: Guard simulator SVG crossfade pair & revert effective bar
    expect(html).toContain('DECISION_ICON_PAIR_HTML');
    expect(html).toContain('decision-icon-allow');
    expect(html).toContain('decision-icon-revert');
    expect(html).toContain('id="sim-floor-compare"');
    expect(script).not.toContain('stampHead.innerHTML');

    // P0.5: CLS=0 skeletons, real typographic ellipsis, sticky headers
    expect(html).toContain('skeleton-stack');
    expect(html).toContain('Loading signed snapshot metadata…');
    expect(html).toContain('Resolving ENSv2 records…');
    expect(script).toContain('Resolving…');
    expect(script).toContain('Replaying…');
    expect(script).toContain('Simulating…');

    // P1.6: NumberFlow cold-load spin guard, diff-only updates, and .nf-sr screen-reader sibling
    expect(script).toContain('hadPriorDigits');
    expect(script).toContain('dataset.nfDigit');
    expect(script).toContain('sr-only nf-sr');

    // P1.7: Direct headroom transforms (zero inherited --headroom-p CSS variable)
    expect(html).not.toContain('--headroom-p');

    // P1.8: execCommand copy fallback
    expect(script).toContain("document.execCommand('copy')");

    // P1.9: Interruptible WAAPI reveal (zero offsetWidth forced reflow) & memoized 30s reconciliation
    expect(script).not.toContain('offsetWidth');
    expect(script).toContain('el.animate(keyframes, timing)');
    expect(script).toContain('state.lastGaugeKey');
    expect(script).toContain('dataset.renderKey');
    expect(script).toContain('td.age-cell');

    // P1.10: Independent race-condition AbortControllers, visibility polling, IntersectionObserver pause
    expect(script).toContain('simController');
    expect(script).toContain('replayController');
    expect(script).toContain('pollController');
    expect(script).toContain('stopPollTimer');
    expect(script).toContain('startPollTimer');
    expect(script).toContain('IntersectionObserver');
    expect(script).toContain('dataset.offscreen');

    // P2.11: Skip link, #sr-status live announcer, scoped aria-live, scrollable tabindex, input ergonomics
    expect(html).toContain('<a class="skip-link" href="#main-content">Skip to instrument</a>');
    expect(html).toContain('<main id="main-content" class="wrap bench-main" tabindex="-1">');
    expect(html).toContain('<div id="sr-status" class="sr-only" aria-live="polite" aria-atomic="true"></div>');
    expect(html).toContain('<div id="verdict-seal" class="verdict-seal" data-status="loading">');
    expect(html).toContain('<p id="verdict-summary" class="verdict-summary" aria-live="polite" aria-atomic="true">');
    expect(html).toContain('role="tabpanel" aria-labelledby="tab-curl" tabindex="0"');
    expect(html).toContain('class="data-table-wrap scroll-table-wrap" tabindex="0" role="region"');
    expect(html).toContain('inputmode="decimal"');
    expect(html).toContain('autocapitalize="none"');
    expect(html).toContain('data-lpignore="true"');

    // P2.12: Keyboard navigation + zero-animation arrow keys + roving tabindex on segmented controls
    expect(script).toContain('wireSegmentedKeyboard');
    expect(script).toContain("container.dataset.instant = 'true'");
    expect(html).toContain('id="tab-curl" class="segmented-btn" type="button" role="tab" data-tab="curl" aria-selected="true" aria-controls="integrate-code" tabindex="0"');
    expect(html).toContain('id="tab-x402" class="segmented-btn" type="button" role="tab" data-tab="x402" aria-selected="false" aria-controls="integrate-code" tabindex="-1"');

    // P2.13: 375px ruler tick full/short split preserving canonical bps text
    expect(html).toContain('<span class="tick-full">Guard cutoff</span><span class="tick-short" aria-hidden="true">Cutoff</span>');
  });

  it('prevents $10 cap SizeLimit false reverts, 992px tab clipping, poll lockups, abort leftovers, and desktop arrow hijack', () => {
    const script = buildClientScript();

    // 1. $10 cap preset derives unit prices from Chainlink oracle answers and floors down <= $10.00
    expect(script).toContain('getOracleUnitPrices');
    expect(script).toContain('snap.oracle.hbarUsd.answer');
    expect(script).toContain('snap.oracle.usdcUsd.answer');
    expect(script).toContain('Math.floor((usd / prices.hbarUsd) * 100) / 100');

    // Execute the exact extracted preset math against pool.spot < oracle.hbarUsd and usdcUsd > 1.00
    const fnMatch = /(function getOracleUnitPrices[\s\S]*?function computePresetInputAmount[\s\S]*?\n  \})/.exec(script);
    expect(fnMatch).not.toBeNull();
    const runPresetMath = new Function(
      'snapshot',
      'usd',
      'sellHbar',
      `var state = { snapshot: snapshot };\n${fnMatch![1]}\nreturn computePresetInputAmount(usd, sellHbar);`,
    ) as (snapshot: unknown, usd: number, sellHbar: boolean) => number;

    const divergentSnap = {
      oracle: {
        hbarUsd: { answer: '5081700' }, // $0.050817
        usdcUsd: { answer: '100050000' }, // $1.0005
        priceUsdc: '0.050792',
      },
      pool: { spot: '0.050400' }, // spot below oracle — previously triggered SizeLimit on $10 cap
    };
    const sell10Hbar = runPresetMath(divergentSnap, 10, true);
    expect(sell10Hbar * 0.050817).toBeLessThanOrEqual(10);
    expect(sell10Hbar * 0.050817).toBeGreaterThan(9.99);

    const buy10Usdc = runPresetMath(divergentSnap, 10, false);
    expect(buy10Usdc * 1.0005).toBeLessThanOrEqual(10);
    expect(buy10Usdc * 1.0005).toBeGreaterThan(9.98);

    // 2. 992px #tab-plugin horizontal overflow fix
    expect(ASSAY_STYLES).toContain('flex: 1 1 380px;');
    expect(ASSAY_STYLES).toContain('.segmented-tabs .segmented-btn {\n  padding: 0 0.5rem;');

    // 3. Auto-poll cannot lock #refresh-telemetry-btn while manual refresh is in flight
    expect(script).toContain('if (!isManual && (document.hidden || bootstrap.initialSnapshotId || pollController)) return;');
    expect(script).not.toContain('if (btn && isManual) {\n          btn.disabled = false;');

    // 4. Aborting in-flight work resets busy controls + empty tables memoize on 30s polls
    expect(script).toContain("setButtonBusy($('sim-submit'), false, 'Simulate guard');");
    expect(script).toContain("setButtonBusy($('replay-btn'), false, 'Replay at block');");
    expect(script).toContain('if (eventsEl.dataset.renderKey === eventsKey) {');
    expect(script).toContain('if (body.dataset.renderKey === shadowKey) {');

    // 5. Desktop ArrowUp/ArrowDown stays unhijacked & rapid arrow presses preserve instant snap via _instantSeq
    expect(script).toContain("window.matchMedia('(max-width: 600px)').matches");
    expect(script).toContain('container._instantSeq === instantSeq');
  });

  it('enforces S-tier a11y live-region discipline, replay state labels, coarse tap squares, and missing-timestamp safety', () => {
    const html = renderLivePage(BASE_OPTS);
    const script = buildClientScript();

    // Scoped live regions: headroom rail & ENS container must not spam boot announcements; manual ENS submit announces explicitly
    expect(html).toContain('<div class="ruler-headroom-rail">');
    expect(html).toContain('<div id="ens-content">');
    expect(script).toContain("announceStatus('Resolved ENSv2 identity for ' + ensVal.name)");
    expect(script).toContain("var announceLabel = doneLabel || ('Copied ' + rawAria);");

    // Screen-reader status labels on replay stepper steps
    expect(script).toContain('STEP_STATE_LABELS');
    expect(script).toContain('replay-step-sr');

    // Placeholder & forced-colors focus fallback + 44px square coarse tap icon target + inline fleet copy rows
    expect(ASSAY_STYLES).toContain('.text-input::placeholder');
    expect(ASSAY_STYLES).toContain('outline: 2px solid transparent;');
    expect(ASSAY_STYLES).toContain('.btn-icon-only {\n    min-width: 44px;\n    width: 44px;');
    expect(ASSAY_STYLES).toContain('.fleet-meta-copy');
    expect(script).toContain('fleet-node-meta fleet-meta-copy');

    // Ledger fetch failure updates shadow decisions body too (no orphaned loading skeleton)
    expect(script).toContain("var shadowBody = $('shadow-decisions-body');");
    expect(script).toContain('if (shadowBody) shadowBody.innerHTML = unavailableRow;');
  });
});

describe('renderAgentsPage', () => {
  it('renders /agents with interactive topology SVG, float band meter, MCP playground, client snippets, and 5 WebMCP tools', () => {
    const html = renderAgentsPage({
      ...BASE_OPTS,
      erc8004AgentId: '350',
    });

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<title>Assay Agents, MCP &amp; On-Chain Explorer (assay.demo.eth)</title>');
    expect(html).not.toContain('·');
    expect(html).not.toContain('→');

    // Synchronous FOUC guard before <style> + valid JS client script
    const foucIdx = html.indexOf("localStorage.getItem('assay-theme')");
    const styleIdx = html.indexOf('<style>');
    expect(foucIdx).toBeGreaterThan(-1);
    expect(styleIdx).toBeGreaterThan(foucIdx);
    const foucMatch = /<script>(\(function\(\)\{[\s\S]*?\}\)\(\);)<\/script>/.exec(html);
    expect(foucMatch).not.toBeNull();
    expect(() => new Function(foucMatch![1])).not.toThrow();

    const script = buildAgentsClientScript();
    expect(() => new Function(script)).not.toThrow();

    // Navigation & Hero actions
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/agents" aria-current="page"');
    expect(html).toContain('href="/llms.txt"');
    expect(html).toContain('href="/v1/onchain"');
    expect(ASSAY_STYLES).toContain('text-decoration: none;');

    // Interactive scenario bar + SVG Topology nodes + fleet strip + float axis
    expect(html).toContain('id="topo-scenario-seg"');
    expect(html).toContain('id="topo-flow-callout"');
    for (const sc of ['all', 'x402', 'swap', 'revert', 'ens']) {
      expect(html).toContain(`data-scenario="${sc}"`);
    }
    for (const node of ['oracles', 'pool', 'ens', 'referee', 'trader', 'guard', 'hcs']) {
      expect(html).toContain(`data-node="${node}"`);
    }
    expect(html).toContain('id="topo-inspector"');
    expect(html).toContain('id="agents-fleet-strip"');

    // Float 20-80% band + axis + execution & HCS tables
    expect(html).toContain('id="float-bar-whbar"');
    expect(html).toContain('data-pos="min"');
    expect(html).toContain('data-pos="max"');
    expect(html).toContain('20% min');
    expect(html).toContain('80% max');
    expect(html).toContain('id="guard-executions-body"');
    expect(html).toContain('id="hcs-messages-body"');

    // Interactive MCP Playground (13 presets), Decoded/Raw view toggle, Copy cURL & AbortController
    for (const preset of [
      'tools_list',
      'resources_list',
      'prompts_list',
      'get_integrity',
      'check_trade',
      'verify_snapshot',
      'get_ledger',
      'resolve_agent_identity',
      'read_preview',
      'read_ledger',
      'read_topology',
      'prompt_audit',
      'prompt_provenance',
    ]) {
      expect(html).toContain(`data-mcp-preset="${preset}"`);
    }
    expect(html).toContain('id="mcp-view-decoded"');
    expect(html).toContain('id="mcp-view-raw"');
    expect(html).toContain('id="copy-mcp-curl-btn"');
    expect(script).toContain('mcpController');
    expect(html).toContain('id="mcp-cfg-segmented"');
    expect(html).toContain('Claude Code');
    expect(html).toContain('Cursor');
    expect(html).toContain('Codex');
    expect(html).toContain('Inspector');

    // WebMCP 5 tools
    expect(script).toContain("name: 'get_integrity'");
    expect(script).toContain("name: 'check_trade'");
    expect(script).toContain("name: 'verify_snapshot'");
    expect(script).toContain("name: 'get_ledger'");
    expect(script).toContain("name: 'resolve_agent_identity'");
    expect(script).toContain('WebMCP active (5 read-only tools registered)');
  });

  it('safely escapes untrusted ENS names and base URLs on /agents', () => {
    const html = renderAgentsPage({
      ...BASE_OPTS,
      ensName: 'evil"><script>alert(2)</script>.eth',
    });
    expect(html).not.toContain('<script>alert(2)</script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;alert(2)&lt;/script&gt;');
  });

  it('enforces SVG clip paths, clear execute() corridor, semantic float/KV classes, GPU float scaling, roving tabindex, and 390px mobile containment on /agents', () => {
    const html = renderAgentsPage(BASE_OPTS);
    const script = buildAgentsClientScript();
    const agentsPageSource = readFileSync(resolve(process.cwd(), 'src/web/agents-page.ts'), 'utf8');

    // Never import Agent Kit plugin or heavy runtime deps into browser modules
    expect(agentsPageSource).not.toContain('src/plugin');
    expect(agentsPageSource).not.toContain('@hashgraph/hedera-agent-kit');

    // SVG node clip paths, dynamic clipText bounds, descriptive node aria-labels, and unobstructed execute() label
    expect(html).toContain('id="topo-clip-col1"');
    expect(html).toContain('id="topo-clip-col2"');
    expect(html).toContain('id="topo-clip-col3"');
    expect(html).toContain('aria-label="Inspect AssayGuard.sol contract node"');
    expect(html).toContain('<text class="topo-edge-label" data-edge="trader-guard" x="658" y="119" text-anchor="middle">execute()</text>');
    expect(script).toContain('function clipText');

    // Contrast, missing CSS resolution, and GPU-composited float bar
    expect(ASSAY_STYLES).toContain('.agents-pill[data-tone="halt"]');
    expect(ASSAY_STYLES).toContain('.plate-head-split');
    expect(ASSAY_STYLES).toContain('.kv-row dt,\n.kv-key');
    expect(ASSAY_STYLES).toContain('transform: scaleX(var(--float-ratio, 0.5));');
    expect(script).toContain("--float-ratio");
    expect(html).not.toContain('class="book-label"');
    expect(html).not.toContain('class="book-value');
    expect(script).not.toContain('badge-type');

    // Keyboard roving tabindex, scoped inspector focus protection, scrollable response, and preset arrow cycling
    expect(html).toContain('id="topo-scenario-seg" class="segmented segmented-wrap" role="toolbar"');
    expect(html).toContain('id="mcp-cfg-code" class="code-well" role="tabpanel" aria-labelledby="cfg-claude" tabindex="0"');
    expect(html).toContain('id="mcp-response-pre" class="code-well mcp-pre-scroll" tabindex="0" role="region"');
    expect(html).toContain('<aside id="topo-inspector" class="topo-inspector" aria-label="Selected topology node inspector">');
    expect(script).toContain("!inspectorBox.contains(document.activeElement)");
    expect(script).toContain("codeEl.setAttribute('aria-labelledby'");

    // Touch target ergonomics, iOS zoom prevention (1rem), reduced motion tactile parity, and mobile segmented-wrap
    expect(ASSAY_STYLES).toContain('.nav-pill:active');
    expect(ASSAY_STYLES).toContain('.mcp-preset-btn:active');
    expect(ASSAY_STYLES).toContain('.topo-node:active');
    expect(ASSAY_STYLES).toContain('.segmented-wrap .segmented-thumb {\n    display: none;');
    expect(ASSAY_STYLES).toContain('.mcp-inline-field .text-input {\n  width: auto;\n  min-width: 110px;\n  min-height: 36px;\n  height: auto;\n  padding-top: 0.35rem;\n  padding-bottom: 0.35rem;\n  font-size: 1rem;');

    // Live desktop/mobile browser visual audit fixes (#55)
    expect(ASSAY_STYLES).toContain('.btn:not(.btn-primary):hover:not(:disabled):not([data-copied="true"])');
    expect(ASSAY_STYLES).toContain('.btn.btn-primary:hover:not(:disabled):not([data-copied="true"])');
    expect(ASSAY_STYLES).toContain('[data-copied="true"].btn-primary');
    expect(ASSAY_STYLES).toContain('.replay-stepper {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));');
    expect(ASSAY_STYLES).toContain('.exec-call-cell,\n.exec-err-meta {\n  white-space: nowrap;');
    expect(ASSAY_STYLES).toContain('.hcs-summary-cell {\n  min-width: 15rem;');
    expect(ASSAY_STYLES).toContain('.topo-svg-scroll {\n  width: 100%;\n  overflow-x: auto;');
    expect(ASSAY_STYLES).toContain('@media (max-width: 720px) {\n  .topo-svg {\n    min-width: 640px;\n  }\n\n  .nav-pill,\n  #theme-toggle {\n    min-height: 44px;\n    height: auto;\n  }');
    expect(html).toContain('<div class="topo-svg-scroll" tabindex="0" role="region" aria-label="Scrollable on-chain architecture diagram">');
    expect(script).toContain('class="mono exec-call-cell"');
    expect(script).toContain('class="proof-card-meta mono exec-err-meta"');
    expect(script).toContain('class="hcs-summary-cell"');
  });
});

describe('emil-color OKLCH & emil-design-eng CSS compliance', () => {
  const stylesSource = readFileSync(resolve(process.cwd(), 'src/web/styles.ts'), 'utf8');
  const pageSource = readFileSync(resolve(process.cwd(), 'src/web/page.ts'), 'utf8');
  const agentsPageSource = readFileSync(resolve(process.cwd(), 'src/web/agents-page.ts'), 'utf8');
  const clientSource = readFileSync(resolve(process.cwd(), 'src/web/client-script.ts'), 'utf8');

  it('contains ZERO hex, rgb(), rgba(), hsl(), or hsla() color literals across ALL src/web/*.ts files', () => {
    for (const source of [stylesSource, pageSource, agentsPageSource, clientSource, ASSAY_STYLES]) {
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(source).not.toMatch(/\brgba?\s*\(/i);
      expect(source).not.toMatch(/\bhsla?\s*\(/i);
      expect(source).not.toContain('·');
      expect(source).not.toContain('→');
    }

    const oklchMatches = ASSAY_STYLES.match(/oklch\(/g) ?? [];
    expect(oklchMatches.length).toBeGreaterThanOrEqual(25);
  });

  it('enforces a single-hue mineral-slate neutral ramp with zero hue drift', () => {
    const stoneLines = ASSAY_STYLES.match(/--stone-\d+:\s*oklch\([^)]+\)/g) ?? [];
    expect(stoneLines.length).toBeGreaterThanOrEqual(10);

    const hues = new Set<string>();
    for (const line of stoneLines) {
      const match = /oklch\(\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s*\)/.exec(line);
      expect(match).not.toBeNull();
      if (match?.[1]) hues.add(match[1]);
    }
    // Identical H across every neutral step = 0 deg hue drift
    expect(hues.size).toBe(1);
    expect(hues.has('225')).toBe(true);
  });

  it('includes Display P3 enhancement, dark mode inversion, reduced motion, pointer-gated hovers, and tactile polish', () => {
    expect(ASSAY_STYLES).toContain('@media (color-gamut: p3)');
    expect(ASSAY_STYLES).toContain('@media (prefers-reduced-motion: reduce)');
    expect(ASSAY_STYLES).toContain('@media (hover: hover) and (pointer: fine)');
    expect(ASSAY_STYLES).toContain('[data-theme="dark"]');
    expect(ASSAY_STYLES).toContain('@media (prefers-color-scheme: dark)');

    // Tactile easing, rolling digits, sliding tabs, and layout fixes
    expect(ASSAY_STYLES).toContain('--ease-out:    cubic-bezier(0.23, 1, 0.32, 1)');
    expect(ASSAY_STYLES).toContain('--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)');
    expect(ASSAY_STYLES).toContain('transform: scale(0.97)');
    expect(ASSAY_STYLES).toContain('translateY(calc(var(--nf-d, 0) * -10%))');
    expect(ASSAY_STYLES).toContain('transform: translateX(calc(var(--seg-index, 0) * 100%))');
    expect(ASSAY_STYLES).toContain('.nf-digit-reel {\n    transition: none;');
    expect(ASSAY_STYLES).toContain('grid-template-columns: repeat(auto-fit, minmax(210px, 1fr))');
    expect(ASSAY_STYLES).toContain('word-break: normal');
    expect(ASSAY_STYLES).toContain('text-overflow: ellipsis');
    expect(ASSAY_STYLES).not.toMatch(/transition\s*:\s*all\b/i);
    expect(ASSAY_STYLES).not.toMatch(/scale\(\s*0\s*\)/);
  });

  it('enforces dark APCA signal/focus tokens, minimal will-change budget, sticky headers, reduced-motion View Transitions, and touch/responsive ergonomics', () => {
    // Dark sRGB + P3 signal and focus-ring contrast fixes
    expect(ASSAY_STYLES).toContain('--ok-signal:     oklch(0.72 0.16 152);');
    expect(ASSAY_STYLES).toContain('--warn-signal:   oklch(0.76 0.14 76);');
    expect(ASSAY_STYLES).toContain('--halt-signal:   oklch(0.68 0.185 24);');
    expect(ASSAY_STYLES).toContain('--focus-ring:    oklch(0.74 0.118 250);');
    expect(ASSAY_STYLES).toContain('--ok-signal:    oklch(0.72 0.215 152);');
    expect(ASSAY_STYLES).toContain('--focus-ring:   oklch(0.74 0.148 250);');

    // Minimal will-change GPU layer budget (segmented-thumb, ruler-active-fill, ruler-needle only)
    const willChangeMatches = ASSAY_STYLES.match(/will-change:\s*transform;/g) ?? [];
    expect(willChangeMatches.length).toBe(3);

    // Sub-300ms NumberFlow + fast-start ruler deceleration + replay cascade
    expect(ASSAY_STYLES).toContain('transition: transform 280ms var(--ease-out);');
    expect(ASSAY_STYLES).toContain('transition: transform 260ms var(--ease-out);');
    expect(ASSAY_STYLES).toContain('width: 1ch;');
    expect(ASSAY_STYLES).toContain('contain: layout paint;');
    expect(ASSAY_STYLES).toContain('transition-delay: calc(var(--step-i, 0) * 45ms);');
    expect(ASSAY_STYLES).toContain('.floor-compare[data-decision="revert"] .floor-bar-fill[data-role="effective"]');

    // Theme switching suppression + View Transitions + reduced motion
    expect(ASSAY_STYLES).toContain('transition: none !important;');
    expect(ASSAY_STYLES).toContain('::view-transition {\n  pointer-events: none;');
    expect(ASSAY_STYLES).toContain('mix-blend-mode: normal;');
    expect(ASSAY_STYLES).toContain('::view-transition-old(*),');
    expect(ASSAY_STYLES).toContain('::view-transition-group(*),');

    // Sticky table headers, CLS=0 reservations, containment, touch targets, responsive & finish
    expect(ASSAY_STYLES).toContain('.scroll-table-wrap .data-table thead th');
    expect(ASSAY_STYLES).toContain('position: sticky;');
    expect(ASSAY_STYLES).toContain('#proof-meta {\n  min-height: 196px;');
    expect(ASSAY_STYLES).toContain('#ens-content {\n  min-height: 520px;');
    expect(ASSAY_STYLES).toContain('min-height: 360px;');
    expect(ASSAY_STYLES).toContain('contain: layout style;');
    expect(ASSAY_STYLES).toContain('content-visibility: auto;');
    expect(ASSAY_STYLES).toContain('.segmented[data-instant="true"] .segmented-thumb');
    expect(ASSAY_STYLES).toContain('@media (pointer: coarse)');
    expect(ASSAY_STYLES).toContain('@media (max-width: 1040px)');
    expect(ASSAY_STYLES).toContain('@media (prefers-contrast: more)');
    expect(ASSAY_STYLES).toContain('--border-hairline: 0.5px;');
    expect(ASSAY_STYLES).toContain('font-synthesis: none;');
    expect(ASSAY_STYLES).toContain('-moz-osx-font-smoothing: grayscale;');
    expect(ASSAY_STYLES).toContain('text-wrap: balance;');
    expect(ASSAY_STYLES).toContain('text-wrap: pretty;');
    expect(ASSAY_STYLES).toContain('::selection');
    expect(ASSAY_STYLES).toContain('env(safe-area-inset-bottom)');
    expect(ASSAY_STYLES).toContain('overflow-x: clip;');
  });

  it('enforces Swiss-precision Apple/Linear visual craft: zero thick left stripes, monochrome primary actions, translucent sticky header, concentric radii, and unified inputs', () => {
    const html = renderLivePage(BASE_OPTS);
    const script = buildClientScript();

    // Zero AI-slop thick border-left accent stripes anywhere in CSS
    expect(ASSAY_STYLES).not.toMatch(/border-left-width:\s*[2-9]px/i);

    // Concentric Apple/Linear radii scale + layered tonal elevation
    expect(ASSAY_STYLES).toContain('--radius-plate:    16px;');
    expect(ASSAY_STYLES).toContain('--radius-inner:    11px;');
    expect(ASSAY_STYLES).toContain('--radius-control:  10px;');
    expect(ASSAY_STYLES).toContain('--radius-chip:     8px;');
    expect(ASSAY_STYLES).toContain('--radius-pill:     999px;');
    expect(ASSAY_STYLES).toContain('border-radius: calc(var(--radius-control) - 3px);');
    expect(ASSAY_STYLES).toContain('--shadow-plate:');
    expect(ASSAY_STYLES).toContain('--shadow-hero:');

    // Monochrome primary buttons + atmospheric verdict glow
    expect(ASSAY_STYLES).toContain('--action-bg:     var(--stone-950);');
    expect(ASSAY_STYLES).toContain('--action-bg:     var(--stone-50);');
    expect(ASSAY_STYLES).toContain('background-color: var(--action-bg);');
    expect(ASSAY_STYLES).toContain('body[data-verdict="warn"]');
    expect(script).toContain('document.body.dataset.verdict = statusKey');

    // Translucent sticky frosted header + reduced-transparency fallback + unified ENS capsule
    expect(ASSAY_STYLES).toContain('backdrop-filter: blur(16px) saturate(160%);');
    expect(ASSAY_STYLES).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(ASSAY_STYLES).toContain('.ens-resolver-bar:focus-within');

    // Split ruler gap readout (kills wide monospace space before bps) + single-line Signed time
    expect(html).toContain('id="ruler-primary-gap-num"');
    expect(html).toContain('class="ruler-gap-unit"');
    expect(html).toContain('class="ruler-track-inner"');
    expect(script).toContain('function fmtShortTime');
    expect(script).toContain("elTs.setAttribute('title', fmtTime(snap.ts))");

    // Unified simulator amount + inline unit shell + hardware dark code well
    expect(html).toContain('class="sim-input-shell"');
    expect(ASSAY_STYLES).toContain('.sim-input-shell');
    expect(ASSAY_STYLES).toContain('--code-bg:       var(--stone-950);');
    expect(ASSAY_STYLES).toContain('--code-bg:       var(--stone-975);');

    // Final visual polish guards: baseline-aligned bps, no duplicate OK echo, nowrap age/num, exact intrinsic sizes
    expect(ASSAY_STYLES).toContain('padding-bottom: 0.16em;');
    expect(ASSAY_STYLES).toContain('.data-table td.age-cell,\n.data-table td.num {\n  white-space: nowrap;');
    expect(ASSAY_STYLES).toContain('contain-intrinsic-size: auto 480px;');
    expect(ASSAY_STYLES).toContain('contain-intrinsic-size: auto 580px;');
    expect(ASSAY_STYLES).toContain('min-height: 15.75rem;');
    expect(ASSAY_STYLES).toContain('#shareable-replay-banner ~ .instrument-grid #replay-result {\n  min-height: 410px;\n}');
    expect(script).toContain('Promise.allSettled(followUps)');
    expect(script).toContain("if (reasonCode === wordText) {\n        reason.setAttribute('hidden', '');");
  });
});
