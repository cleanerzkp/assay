import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LivePageRenderOptions } from '../src/types.js';
import { ASSAY_STYLES, buildClientScript, renderLivePage } from '../src/web/index.js';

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
    expect(html).toContain('/.well-known/agent-card.json');
    expect(html).toContain('/.well-known/erc8004-registration.json');
    expect(html).toContain('/v1/preview/HBAR');
    expect(html).toContain('/mcp');

    // WebMCP feature-detected tool registration
    expect(html).toContain('document.modelContext.registerTool');
    expect(html).toContain("name: 'get_integrity'");
    expect(html).toContain("name: 'check_trade'");
    expect(html).toContain("name: 'verify_snapshot'");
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

    // Agent permissions and trust boundaries matrix + fleet EAC scope & live actions
    expect(html).toContain('id="permissions-matrix"');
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
});

describe('emil-color OKLCH & emil-design-eng CSS compliance', () => {
  const stylesSource = readFileSync(resolve(process.cwd(), 'src/web/styles.ts'), 'utf8');
  const pageSource = readFileSync(resolve(process.cwd(), 'src/web/page.ts'), 'utf8');
  const clientSource = readFileSync(resolve(process.cwd(), 'src/web/client-script.ts'), 'utf8');

  it('contains ZERO hex, rgb(), rgba(), hsl(), or hsla() color literals across ALL src/web/*.ts files', () => {
    for (const source of [stylesSource, pageSource, clientSource, ASSAY_STYLES]) {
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
});
