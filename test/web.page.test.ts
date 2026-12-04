import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LivePageRenderOptions } from '../src/types.js';
import { ASSAY_STYLES, renderLivePage } from '../src/web/index.js';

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

  it('supports shareable /r/<id> replay pages and safely escapes untrusted inputs', () => {
    const html = renderLivePage({
      ...BASE_OPTS,
      ensName: 'bad"><script>alert(1)</script>.eth',
      initialSnapshotId: 'sn-0042',
    });

    expect(html).toContain('<title>Assay Replay sn-0042</title>');
    expect(html).toContain('"initialSnapshotId":"sn-0042"');
    // Unescaped script injection must never appear in HTML or JSON bootstrap
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('avoids banned template chrome tells (middot metadata strings and arrow CTA glyphs)', () => {
    const html = renderLivePage(BASE_OPTS);
    expect(html).not.toContain('·');
    expect(html).not.toContain('→');
  });
});

describe('emil-color OKLCH & emil-design-eng CSS compliance', () => {
  const stylesSource = readFileSync(resolve(process.cwd(), 'src/web/styles.ts'), 'utf8');

  it('contains ZERO hex, rgb(), rgba(), hsl(), or hsla() color literals in src/web/styles.ts', () => {
    expect(stylesSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(stylesSource).not.toMatch(/\brgba?\s*\(/i);
    expect(stylesSource).not.toMatch(/\bhsla?\s*\(/i);
    expect(ASSAY_STYLES).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ASSAY_STYLES).not.toMatch(/\brgba?\s*\(/i);
    expect(ASSAY_STYLES).not.toMatch(/\bhsla?\s*\(/i);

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

    // Tactile easing & press rules
    expect(ASSAY_STYLES).toContain('--ease-out:    cubic-bezier(0.23, 1, 0.32, 1)');
    expect(ASSAY_STYLES).toContain('--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)');
    expect(ASSAY_STYLES).toContain('transform: scale(0.97)');
    expect(ASSAY_STYLES).not.toMatch(/transition\s*:\s*all\b/i);
    expect(ASSAY_STYLES).not.toMatch(/scale\(\s*0\s*\)/);
  });
});
