# Assay Live Instrument — UI Design Plan

Two-pass design specification governing `src/web/styles.ts`, `src/web/page.ts`, and `src/web/client-script.ts`, authored under `/frontend-design`, `/emil-color`, and `/emil-design-eng`.

---

## Pass 1: Subject, Visual Point of View & Token System

### Subject & Visual Point of View

**Assay** is a **Precision Bullion & Clearinghouse Calibration Instrument** — a price referee for AI agents on Hedera that signs replayable price-integrity verdicts over x402 and enforces them on-chain through a swap guard.

- **Audience:** Protocol judges inspecting cryptographic provenance from an ENS name alone, DeFi agent operators auditing oracle divergence before executing swaps, and WebMCP-capable browser agents calling bounded read-only verification tools.
- **Primary job:** Starting from an ENS name alone, prove in one glance whether HBAR/USDC prices agree across Chainlink, SaucerSwap's 30-minute TWAP, and Supra; let anyone replay the exact reads at the snapshot's block through Hedera Mirror Node; simulate the on-chain guard's `ALLOW`/`REVERT` boundary; and audit the agent's public clearinghouse books and shadow decisions.
- **Aesthetic reference:** Swiss assay hallmarks (punch-stamped fineness seals, precision balance-beam metrology), Vernier optical calibration scales, and institutional clearinghouse ledgers.
- **Deliberate rejections:**
  - Not a crypto dark-mode dashboard with neon-green accents on `#0B0B0B` black.
  - Not a warm-cream (`#F4F1EA`) editorial blog with terracotta (`#D97757`) accents.
  - Not a uniform grid of rounded SaaS cards with soft grey `rgba(0,0,0,.1)` shadows and gradient washes.

---

### Compact Token System

#### 1. Color System (Strict OKLCH — Zero Hex/RGB/HSL in Production CSS)

Every color declaration in `src/web/styles.ts` uses `oklch(L C H)` or `oklch(L C H / alpha)`. Approximate sRGB equivalents are listed below for human reference only and never appear in CSS.

**Single-Hue Mineral-Slate Neutral Ramp (`H = 225°` fixed across every step — `0°` hue drift):**

| Token | OKLCH Value | Approx. sRGB (Docs Only) | Daylight Role | Dark Mode Role (Pure L Inversion) |
| --- | --- | --- | --- | --- |
| `--stone-25` | `oklch(0.988 0.003 225)` | `#f9fbfd` | Instrument plate surface (`--bg-surface`) | — |
| `--stone-50` | `oklch(0.968 0.005 225)` | `#f1f5f7` | Daylight vellum ground (`--bg-ground`) | Primary ink (`--ink-primary`) |
| `--stone-100` | `oklch(0.942 0.007 225)` | `#e7edef` | Recessed gauge well / input track (`--bg-well`) | — |
| `--stone-150` | `oklch(0.905 0.009 225)` | `#dae1e4` | Subtle table stripe / segmented track | — |
| `--stone-200` | `oklch(0.855 0.011 225)` | `#c8d1d5` | Hairline structural border (`--border-subtle`) | Secondary ink (`--ink-secondary`) |
| `--stone-300` | `oklch(0.79 0.013 225)` | `#b3bec2` | Strong rule / ruler tick (`--border-strong`) | Muted caption ink (`--ink-muted`) |
| `--stone-500` | `oklch(0.565 0.015 225)` | `#6d787d` | Gauge zero crosshair | Gauge zero crosshair |
| `--stone-600` | `oklch(0.46 0.016 225)` | `#4f5a5f` | Muted caption ink (`--ink-muted`) | — |
| `--stone-700` | `oklch(0.39 0.016 225)` | `#3c474c` | Secondary ink (`--ink-secondary`) | Strong rule (`--border-strong`) |
| `--stone-800` | `oklch(0.305 0.015 225)` | `#273135` | — | Hairline structural border (`--border-subtle`) |
| `--stone-850` | `oklch(0.24 0.014 225)` | `#182124` | — | Subtle table stripe / segmented track |
| `--stone-900` | `oklch(0.195 0.013 225)` | `#0f1619` | — | Instrument plate surface (`--bg-surface`) |
| `--stone-950` | `oklch(0.155 0.011 225)` | `#070d10` | Primary ink (`--ink-primary`) | Dark instrument ground (`--bg-ground`) |
| `--stone-975` | `oklch(0.125 0.009 225)` | `#040709` | — | Recessed gauge well (`--bg-well`) |

**Calibrated Semantic Verdict & Instrument Hues (sRGB-clamped base + `@media (color-gamut: p3)` enhancement):**

| Semantic Role | Hue | Daylight Base (sRGB-Safe) | Dark Base (sRGB-Safe) | Display P3 Signal/Accent Override |
| --- | --- | --- | --- | --- |
| **OK Emerald** | `152°` | Ink `oklch(0.39 0.095 152)` on Tint `oklch(0.945 0.026 152)` / Signal `oklch(0.54 0.132 152)` | Ink `oklch(0.84 0.155 152)` on Tint `oklch(0.215 0.036 152)` | Signal `oklch(0.54 0.184 152)`, Dark Ink `oklch(0.84 0.225 152)` |
| **WARN Ochre** | `76°` | Ink `oklch(0.415 0.082 76)` on Tint `oklch(0.952 0.025 76)` / Signal `oklch(0.64 0.125 76)` | Ink `oklch(0.855 0.125 76)` on Tint `oklch(0.215 0.032 76)` | Signal `oklch(0.64 0.148 76)`, Dark Ink `oklch(0.855 0.155 76)` |
| **HALT Vermilion** | `24°` | Ink `oklch(0.425 0.158 24)` on Tint `oklch(0.952 0.019 24)` / Signal `oklch(0.555 0.202 24)` | Ink `oklch(0.82 0.098 24)` on Tint `oklch(0.215 0.044 24)` | Signal `oklch(0.555 0.242 24)`, Dark Ink `oklch(0.82 0.13 24)` |
| **Instrument Cobalt** | `250°` | Action `oklch(0.41 0.112 250)` / Focus `oklch(0.52 0.14 250)` | Action `oklch(0.785 0.102 250)` / Focus `oklch(0.52 0.14 250)` | Light Action `oklch(0.41 0.145 250)`, Dark Action `oklch(0.785 0.114 250)`, Focus `oklch(0.52 0.182 250)` |

**Verified Contrast Floor (Computed via exact OKLCH -> sRGB APCA & WCAG 2.1 math):**
- Daylight primary body (`stone-950` on `stone-50` / `stone-25`): `|Lc| = 99.4–103.3`, WCAG `17.8:1–18.9:1` (AAA).
- Dark primary body (`stone-50` on `stone-950` / `stone-900`): `|Lc| = 100.1–100.7`, WCAG `16.7:1–17.8:1` (AAA).
- Secondary text: Daylight `|Lc| = 89.8` (`9.2:1`), Dark `|Lc| = 76.9` (`11.8:1`).
- Muted caption text: Daylight `|Lc| = 73.2–82.2` (`6.0:1–6.9:1`), Dark `|Lc| = 64.6–65.5` (`9.3:1–10.3:1`).
- Verdict badges (OK / WARN / HALT): Daylight `|Lc| = 79.0–80.5` (`7.6:1–7.9:1`), Dark `|Lc| = 67.7–76.9` (`9.8:1–11.2:1`).
- Primary action buttons: Daylight `|Lc| = 91.6` (`8.5:1`), Dark `|Lc| = 66.3` (`10.3:1`).

#### 2. Typography

- **Primary UI & Editorial Face:** `Instrument Sans` (Google Fonts, weights `400, 500, 600, 700`), fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`. Clean Swiss neo-grotesque proportions with taut tracking (`-0.02em` on display headings) and unambiguous numeral geometry.
- **Measurement & Ledger Face:** `IBM Plex Mono` (Google Fonts, weights `400, 500, 600`), fallback `ui-monospace, "SFMono-Regular", Menlo, monospace`, always paired with `font-variant-numeric: tabular-nums`. Used **strictly** for prices, basis-point measurements, block numbers, Hedera `0.0.x` IDs, EIP-712 hashes, and EVM addresses — never for decorative prose labels.
- **Type Scale:**
  - Verdict seal headline: `clamp(1.75rem, 3vw, 2.375rem)` (`700`, line-height `1.08`, letter-spacing `-0.025em`)
  - Section headings: `1.0625rem` (`600`, line-height `1.3`, sentence case)
  - Body prose: `0.9375rem` (`400`, line-height `1.55`, max-measure `68ch`)
  - Tabular numeric readout (primary): `clamp(1.25rem, 2vw, 1.5rem)` (`600`, mono)
  - Metadata / table cells: `0.8125rem` (`400/500`, line-height `1.45`)

#### 3. Layout Concept & Wireframes

**Alignment:** Strictly left-aligned across the entire instrument bench (`max-width: 1240px`, horizontal padding `clamp(1rem, 3vw, 2rem)`). Numeric table columns right-align for vertical decimal alignment.

**Desktop Asymmetric Split (`>= 960px`, `1.15fr / 0.85fr`):**

```text
+---------------------------------------------------------------------------------+
| [Hallmark] Assay     [ assay.eth________________ ] [Resolve name]   [Day/Dark]  |
+---------------------------------------------------------------------------------+
| CALIBRATION BENCH (Full-width Hero Instrument Plate)                            |
|  +-----------------------+  +------------------------------------------------+  |
|  | Verdict Seal: OK      |  | Horizontal Vernier Divergence Ruler (0-300 bps)|  |
|  | Reason: OK            |  | |----*-----------|------|-------------|        |  |
|  | Chainlink  $0.050817  |  | 0   13 bps     100    150           250        |  |
|  | 30m TWAP   $0.050883  |  |     (Live)    Warn   Guard Cutoff   Halt       |  |
|  | Supra      $0.050840  |  | [Spot / Window / Snapshot ID / Timestamp]      |  |
|  +-----------------------+  +------------------------------------------------+  |
+---------------------------------------------------------------------------------+
| LEFT COLUMN (1.15fr — Provenance & Books) | RIGHT COLUMN (0.85fr — Live Action) |
|                                           |                                     |
| +---------------------------------------+ | +---------------------------------+ |
| | Cryptographic proof and block replay  | | | Test-a-trade guard simulator    | |
| | Snapshot ID, Block, EIP-712 digest    | | | [Sell WHBAR | Buy WHBAR]        | |
| | Signer match vs ENS + /r/<id> link    | | | Amount [ 100 ] [Simulate guard] | |
| | [Replay at block]                     | | | Spot out / Oracle floor / Max   | |
| | Signed vs Mirror-Node diff table      | | | Decision stamp: ALLOW / REVERT  | |
| +---------------------------------------+ | +---------------------------------+ |
|                                           |                                     |
| +---------------------------------------+ | +---------------------------------+ |
| | Clearinghouse books and decisions     | | | ENS identity and fleet trace    | |
| | Revenue (ext) / Costs / Net / Runway  | | | Fallback notice (if unreg)      | |
| | HCS ledger table + HashScan links     | | | Referee signer & Trader EVM     | |
| | Last 50 shadow decisions (with holds) | | | Web/MCP endpoints, HCS, ERC8004 | |
| +---------------------------------------+ | | Subnames: referee.* / trader.*  | |
|                                           | +---------------------------------+ |
+---------------------------------------------------------------------------------+
| Footer: Agent Card | ERC-8004 | Preview API | Ledger API | MCP | WebMCP status  |
+---------------------------------------------------------------------------------+
```

**Mobile Stack (`< 960px`):**
Single-column vertical reading order prioritizing: Header + ENS Resolver -> Verdict Seal & Calibration Ruler -> Test-a-Trade Simulator -> Cryptographic Proof & Replay -> ENS Identity & Fleet Trace -> Clearinghouse Books & Shadow Decisions -> Footer.

#### 4. Tactile Motion & Interaction Principles (`/emil-design-eng`)

- **Easing tokens:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` and `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`.
- **Tactile press:** All interactive buttons and segmented controls scale to `transform: scale(0.97)` on `:active` with `transition: transform 140ms var(--ease-out), background-color 140ms ease, border-color 140ms ease`. Never `transition: all`. Never animate from `scale(0)`.
- **Pointer-gated hovers:** Every `:hover` rule lives inside `@media (hover: hover) and (pointer: fine)` so touch devices never suffer sticky hover states.
- **Purposeful single reveal:** When a snapshot resolves, replays, or simulates, only the updated result plate performs a subtle GPU-only reveal (`opacity: 0 -> 1` and `transform: translateY(4px) -> translateY(0)`, `200ms var(--ease-out)`). The divergence ruler needle translates smoothly via GPU `transform: translateX(...)` (`240ms var(--ease-in-out)`). No staggered scroll animations or card hover lifts.
- **Accessibility:** Full `@media (prefers-reduced-motion: reduce)` disables all `translateY` / `scale` movement while preserving gentle `opacity` crossfade (`150ms ease`). All interactive controls expose high-contrast `2px` `:focus-visible` outlines using `--focus-ring`.

---

## Pass 2: Uniqueness Critique & Revisions Before Implementation

Reviewing Pass 1 critically against common AI-generated frontend tells:

| Generic Tell Checked | Issue Found in Draft Thinking | Concrete Revision Applied to Final Design |
| --- | --- | --- |
| Tracked-out ALL-CAPS eyebrows above every heading | Tempting to put `SECTION 01 / LIVE TELEMETRY` above each panel | Removed all uppercase eyebrows and `01/02/03` non-sequential numbering. Every panel opens directly with a clean sentence-case heading (`Cryptographic proof and block replay`, `Test-a-trade guard simulator`). |
| Middot meta strings (`A · B · C`) | Easy default for header status or footer links | Replaced middot strings with structured CSS Grid key-value pairs and spaced horizontal link lists with subtle vertical border dividers only where grouped. |
| `WORD — fragment` spaced em-dash labels | Often creeps into subtitles and badge captions | Banned in all UI copy. Headings name the instrument plainly; badges display the exact canonical status token (`OK`, `WARN`, `HALT`) and reason code (`OK`, `GAP_WARN`, `GAP_HALT`) in structured adjacent slots. |
| Appended `→` glyphs on links and CTAs | Common template habit (`Replay →`, `HashScan →`) | Removed all decorative arrows from buttons and links. Active-voice verbs carry clear action intent (`Resolve name`, `Replay at block`, `Simulate guard`, `View on HashScan`). |
| Identical rounded SaaS cards with soft grey shadows | Turning every panel into `border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,.08)` | Zero drop shadows (`box-shadow` used only for crisp inset hairline focus rings if needed). Structural plates use crisp `2px` precision corners, `1px` single-hue mineral rules (`--border-subtle`), and tonal separation (`--bg-ground` vs `--bg-surface` vs `--bg-well`). |
| Generic KPI hero (big stat + gradient wash) | Default crypto dashboard header | Spent visual boldness in one signature instrument: the **Calibration Bench Hero** combining the punch-stamped Verdict Seal and the live **Horizontal Vernier Divergence Ruler** with calibrated `100 bps` (warn), `150 bps` (on-chain guard cutoff), and `250 bps` (halt) tick marks. |
| Monospace font on small UI labels | Makes every caption read like a terminal template | Restricted `IBM Plex Mono` strictly to numeric telemetry, addresses, hashes, entity IDs, and code identifiers. All field labels remain in `Instrument Sans`. |
| Unverified dark-mode muted text contrast | Initial draft used `--stone-400` (`L=0.68`) for dark muted captions (`|Lc| = 46.1`) | Repaired L-only to `--stone-300` (`L=0.79`) for dark muted ink (`|Lc| = 65.5`, WCAG `10.3:1`) and tightened dark `warn`/`halt`/`accent` L values so every pair clears APCA `|Lc| >= 65` and WCAG AAA/AA+. |

---

## Pass 3: S-Tier Instrument Upgrades & Live Browser Audit Resolutions

### Live Browser Audit Fixes (`https://assay.assayhbar.com`)
1. **Fleet subtree wrapping at ~992px (`referee.assay.eth`):** Replaced fixed `1fr 1fr` `.fleet-grid` with `repeat(auto-fit, minmax(210px, 1fr))` and changed `.fleet-node-name` / `.fleet-node-meta` from `overflow-wrap: anywhere` to `overflow-wrap: break-word; word-break: normal` so ENSv2 names never split mid-TLD.
2. **Long monospace URLs/addresses breaking mid-token:** Introduced `.mono-copy-row` (`white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0`) paired with full `title` tooltips and compact 1-click `.icon-copy-btn` buttons featuring an animated `Copy` to `Check` SVG cross-fade (`opacity` + `scale(0.95 -> 1)`, zero `scale(0)`).
3. **Duplicate boot `GET /v1/ens/resolve` abort:** Added single-boot gating, `inFlightEnsName` deduplication, `bootSeq` sequence tokens, and shared `AbortController` orchestration running ENS resolution, preview/target snapshot fetch, and clearinghouse ledger reads in parallel via `Promise.allSettled`.
4. **Lower two-column vertical balance:** Added the `Integrate Assay (x402 & Agent Kit v4)` copy-paste snippet plate directly beneath Clearinghouse Books in `.column-primary`, alongside compact structured `.empty-state-box` readiness indicators in ledger tables.

### Interactive Instrument Upgrades
- **Zero-dependency NumberFlow Rolling Digits (`.nf-value` / `.nf-digit-slot` / `.nf-digit-reel`):** 10-row vertical digit reels inside `1.12em` overflow-clipped slots driven by `transform: translateY(calc(var(--nf-d) * -10%))` (`340ms cubic-bezier(0.22, 1, 0.36, 1)`, `16ms` per-digit stagger, `will-change: transform`), updating `--nf-d` in-place across the gauge headline, 3 reference prices, simulator outputs, and clearinghouse books with `aria-label` on the parent and `aria-hidden="true"` on visual reels.
- **Dynamic Cross-Source Divergence Gauge:** Added CSS OKLCH 10/50 bps Vernier graduation ticks (`.ruler-vernier-ticks`), GPU `scaleX` active fill track (`.ruler-active-fill`), `[10%, 90%]` clamped floating headroom pill (`.ruler-headroom-pill`), interactive 4-preset Calibration Inspector (`Live reading`, `120 bps Warn`, `180 bps Revert`, `265 bps Halt`) with non-destructive `Calibration preview` tag, live telemetry pulse badge, visibility-aware 30s soft polling, and manual refresh icon button.
- **Sliding Segmented Controls & Iconography:** Upgraded all 4 `.segmented` bars (`Sell WHBAR / Buy WHBAR`, `All cycles / Trades only`, Calibration Inspector, Integrate Assay tabs) with GPU-translated `.segmented-thumb` pills (`220ms var(--ease-out)`), bespoke `16x16` `stroke="currentColor"` inline SVGs (including `#ens-resolve-btn` and `#sim-submit` with `.btn-label` preservation and `aria-busy` wait cursor vs `not-allowed` disabled cursor), and View Transitions API theme toggling (`document.startViewTransition` + `data-theme-switching` element-transition suppression).
- **x402 Dynamic Price Pill & 3-Gate Preflight Strip:** Embedded `#x402-price-pill` (`$0.01 USDC` standard vs `$0.02 USDC surge` on `warn`/`halt`) and 3 structured gate indicators (`#gate-oracle`, `#gate-bounds`, `#gate-guard`) inside `#verdict-seal`, synchronized live with both `/v1/preview/HBAR` and Calibration Inspector presets (`120 bps`, `180 bps`, `265 bps`).
- **Guard Simulator, Replay Stepper, `/r/:id` Banner & Standalone Integration Snippet:** Added `$2 / $5 / $10 cap / $25 over-cap` USD preset chips, automatic re-simulation on swap-direction switch, a 4-bar Guard Floor Comparison meter (`Spot expected`, `minOutQuote`, `Oracle -1.3%`, `Effective max`), a 4-step live verification stepper in `#replay-result`, a dedicated pinned replay banner with `View live telemetry` navigation on `/r/:id` routes, and a standalone `Agent Kit v4 Policy` snippet initializing `createHederaX402Fetch`, `AssayPriceIntegrityPolicy`, `AssayAuditHook`, and `@hiero-ledger/sdk` `Client`.

---

## Pass 4: Motion Physics, Rendering Performance, Dark Contrast & Accessibility Hardening

### Demo-Grade Visual Polish & Contrast (P0)
- **Zero Theme FOUC:** Added a synchronous inline `<script>` in `<head>` immediately before `<style>` to apply persisted `localStorage` `'assay-theme'` (`'dark'`/`'light'`) before first paint, eliminating dark/light flashes on reload and `/r/:id` navigation.
- **Dark Mode APCA Non-Text Contrast:** Raised dark `--ok-signal` (`oklch(0.72 0.16 152)`), `--warn-signal` (`oklch(0.76 0.14 76)`), `--halt-signal` (`oklch(0.68 0.185 24)`), and `--focus-ring` (`oklch(0.74 0.118 250)`) across both `[data-theme="dark"]` and `@media (prefers-color-scheme: dark)` with Display P3 gamut overrides so every indicator and focus ring clears APCA `|Lc| >= 43` and WCAG `>= 5.8:1`.
- **4-Step Replay Stepper Cascade:** Added inline `14x14` `currentColor` state icons (`pending`, pulsing `running`, `pass`, `fail`) and in-place stepper morphing (`mountReplayView`) with `45ms` stagger (`calc(var(--step-i, 0) * 45ms)`) so steps visually certify `1 -> 2 -> 3 -> 4` without DOM teardown.
- **Synchronized Bench & Simulator Transitions:** Coordinated `180ms ease` state morphs across `#verdict-seal`, `#x402-price-pill`, `.gate-pill`, `.ruler-needle`, and `#sim-decision-stamp`; replaced `stampHead.innerHTML` teardown with a dual-SVG `.decision-icon-pair` crossfade (`scale(0.6 -> 1)`, `blur(2px -> 0)`); switched `.floor-bar-fill[data-role="effective"]` to `--halt-signal` on revert; and eliminated `font-weight` shift on `.floor-bar-row.is-binding` in favor of constant `500` weight plus a `6px` binding dot.
- **1080p Legibility & CLS=0:** Raised all desktop captions to `>= 0.75rem` (12px), added reserved async heights (`#proof-meta`, `#sim-result`, `#ens-content`) with hairline SSR skeleton placeholders, stabilized `.ruler-primary-gap` (`min-width: 7ch`) and Copy button widths (`152px`/`138px`), made `.scroll-table-wrap` headers sticky, and adopted real typographic ellipsis (`…`).

### Motion Physics & Vanilla DOM Rendering Performance (P1)
- **NumberFlow Stability & Layer Budget:** Eliminated cold-load `000000` spin (`hadPriorDigits`), diffed only changed digit slots (`dataset.nfDigit`) with compact stagger, tightened reels to `280ms var(--ease-out)` with `width: 1ch; contain: layout paint;`, and removed permanent `will-change: transform` from `.nf-digit-reel`, `.ruler-headroom-carrier`, and `.floor-bar-fill` (leaving only 3 promoted compositor layers: `.segmented-thumb`, `.ruler-active-fill`, `.ruler-needle`).
- **Direct Vernier Transforms & Fast-Start Easing:** Removed `[10, 90]` clamp and inherited `--headroom-p` CSS variable in favor of direct `transform` writes (`0..100%`) and `260ms var(--ease-out)` deceleration across all ruler tracks/needles.
- **View Transitions & Copy Micro-Interaction:** Hardened `html[data-theme-switching]` suppression with `transition: none !important`, added `::view-transition { pointer-events: none }` and `mix-blend-mode: normal` plus full wildcard reduced-motion disabling, deepened Copy->Check icon swap (`scale(0.6)` + `blur(2px)` over `240ms var(--ease-out)`), and added `document.execCommand('copy')` fallback.
- **Zero Layout Thrash & Memoized 30s Reconciliation:** Replaced forced `offsetWidth` reflows in `pulseReveal` with interruptible WAAPI `el.animate(...)`, skipped initial cold-boot reveals via `hydrated` flags, memoized `applyGaugeDisplay`, `renderProofPanel`, `#ledger-links`, `#hcs-events-body`, and `#shadow-decisions-body` (updating only `.age-cell` in place when rows match), added independent `AbortController` + monotonic sequence guards to simulation/replay/poll paths, cleared `setInterval` while hidden, paused off-screen `.live-pulse-dot` via `IntersectionObserver`, and applied CSS `contain: layout style` + `content-visibility: auto`.

### Accessibility, Keyboard UX & Responsive Finish (P2)
- **Screen Reader & Focus Ergonomics:** Added `.sr-only.nf-sr` sibling alongside `.nf-visual[aria-hidden="true"]`, added `.skip-link` -> `#main-content` and `#sr-status` polite copy announcer, scoped `aria-live="polite"` to `#verdict-summary`, added `tabindex="0"` to `#integrate-code` and scrollable table regions, and added mobile/password-manager input ergonomics (`inputmode="decimal"`, `autocapitalize="none"`, `data-lpignore="true"`).
- **Zero-Latency Keyboard Navigation:** Delegated clicks and `ArrowLeft`/`ArrowRight`/`Home`/`End` (plus `ArrowUp`/`ArrowDown` on `#calibration-segmented` 2x2) across all 4 segmented controls with roving `tabindex` on `#integrate-segmented` tabs and `data-instant="true"` snapping for keyboard navigation while pointer clicks smoothly glide.
- **375px / 992px Collision-Free Layout & >=44px Touch Targets:** Split ruler ticks into SR-preserved `.tick-full` and compact `.tick-short` under `560px`, wrapped `#integrate-segmented` labels on narrow screens, stacked `.calibration-hero` cleanly at `<= 1040px` to eliminate 992px cramping, expanded hit areas to `>= 44px` via `::after` and `@media (pointer: coarse)`, and added `font-synthesis: none`, `-moz-osx-font-smoothing: grayscale`, `text-wrap: balance/pretty`, OKLCH `::selection`, scoped scrollbars, retina `--border-hairline: 0.5px`, `env(safe-area-inset-bottom)`, and `@media (prefers-contrast: more)`.

---

## Pass 5: Swiss-Precision Apple / Linear / Stripe Visual Elevation (Anti-Slop Pass)

- **Concentric Radii & Layered Tonal Elevation:** Upgraded radii from boxy `2px/5px` to a concentric Apple/Linear scale (`--radius-plate: 16px`, `--radius-inner: 11px`, `--radius-control: 10px` with exact `7px` `.segmented-thumb`, `--radius-chip: 8px`, `--radius-pill: 999px`). Declared elevation once via layered OKLCH ambient/contact shadows (`--shadow-plate`, `--shadow-hero`) in Daylight and crisp top-edge specular rims (`inset 0 1px 0 oklch(1 0 0 / 0.06–0.08)`) in Dark — eliminating wireframe border soup and every `3px`/`4px` `border-left` accent stripe.
- **Monochrome Primary Actions & Atmospheric Ground:** Replaced Bootstrap-blue buttons with monochrome obsidian (`--stone-950`) in Daylight and warm porcelain (`--stone-50`) in Dark (`>= 18.4:1` contrast), reserving Cobalt (`H = 250°`) strictly for focus rings, links, active chip highlights, and the secondary Supra marker. Added an ultra-subtle verdict-synced radial glow (`--canvas-glow`, driven by `body[data-verdict]`) on the canvas ground.
- **Translucent Sticky Header & Unified ENS Search Capsule:** Made `.instrument-header` sticky with `backdrop-filter: blur(16px) saturate(160%)` (plus `@media (prefers-reduced-transparency: reduce)` solid fallback), de-boxed `.brand-network` to a hairline-separated inline label, rounded the brand hallmark (`rx="6"`), unified `#ens-input` + `#ens-resolve-btn` into one continuous search capsule, and refined `#theme-toggle` into a ghost pill.
- **De-Boxed Hero, Split `13 bps` Typography & Single-Line Telemetry:** Replaced the 4px stripe and 5 bordered pills inside `#verdict-seal` with an `8px` status dot next to `#verdict-word`, soft `$0.01 USDC` pill, inline mono reason text, and a hairline-separated dot-ledger `.gate-strip`. Split `#ruler-primary-gap` into rolling `#ruler-primary-gap-num` + muted sans `bps` unit (eliminating monospace space gaps), rounded `.ruler-track-inner` cleanly, de-boxed `#live-telemetry-status` and `#refresh-telemetry-btn`, and formatted `Signed time` as single-line `HH:MM:SS UTC` (`fmtShortTime`) with full ISO timestamp in `title`.
- **Unified Simulator Input, Ghost Copy Icons, Typographic Books & Hardware Code Well:** Embedded `#sim-unit-tag` inside `.sim-input-shell`, softened `.preset-chip` and pill-rounded `.floor-bar-track`, converted `.icon-copy-btn` into ghost icons with `44x44px` hit areas, de-boxed `.books-grid` and `.perm-list` into hairline-divided typographic ledgers, removed boxed `.plate-head` dividers, and styled `.code-well` as an obsidian hardware code block across both themes.

---

## Pass 6: S-Tier Accessibility & Responsive Hardening Audit

- **Live-Region Discipline & Semantic Stepper Status:** Scoped `aria-live="polite"` strictly to `#verdict-summary`, `#replay-result`, `#sim-result`, and `#sr-status` (removing noisy boot-time live regions from `.ruler-headroom-rail` and `#ens-content`), added explicit `announceStatus` feedback for manual ENS lookups and `Copied <target>` copy confirmations, and added `.sr-only.replay-step-sr` labels (`Pending`, `In progress`, `Passed`, `Failed`) inside every replay verification step.
- **Forced-Colors, Placeholder & Coarse Touch Polish:** Added `.text-input::placeholder` contrast tuning, `outline: 2px solid transparent` on `:focus` for `forced-colors` focus compatibility, square `44x44px` `.btn-icon-only` targets under `@media (pointer: coarse)`, tighter `375px` mobile header sizing so `Daylight mode` / `Dark mode` stays on row 1, inline `.fleet-meta-copy` alignment for Fleet subtree address copy buttons, safe timestamp formatting without trailing commas, and clean unavailable state propagation to `#shadow-decisions-body` when `/v1/ledger` fails.
