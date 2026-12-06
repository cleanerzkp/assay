/**
 * Assay Live Instrument stylesheet.
 *
 * Strict OKLCH color architecture:
 * - Zero hex, rgb, rgba, hsl, or hsla literals anywhere in this module.
 * - Single-hue mineral-slate neutral ramp (H = 225 across all steps, zero hue drift).
 * - Daylight-first assay-vellum ground; dark mode derived strictly by inverting L assignments.
 * - Calibrated semantic hues (OK emerald 152, WARN ochre 76, HALT vermilion 24, cobalt 250)
 *   clamped to sRGB in base tokens and progressively enhanced in Display P3.
 * - Tactile interaction polish: custom easing curves, scale(0.97) press feedback,
 *   pointer-gated hovers, GPU-only single reveals, NumberFlow digit reels,
 *   sliding segmented thumbs, View Transitions theme swap guard, and prefers-reduced-motion support.
 */
export const ASSAY_STYLES = `
:root {
  color-scheme: light dark;

  /* Single-hue mineral-slate neutral ramp (H = 225 fixed, zero hue drift) */
  --stone-25:  oklch(0.988 0.003 225);
  --stone-50:  oklch(0.968 0.005 225);
  --stone-100: oklch(0.942 0.007 225);
  --stone-150: oklch(0.905 0.009 225);
  --stone-200: oklch(0.855 0.011 225);
  --stone-300: oklch(0.79 0.013 225);
  --stone-400: oklch(0.68 0.014 225);
  --stone-500: oklch(0.565 0.015 225);
  --stone-600: oklch(0.46 0.016 225);
  --stone-700: oklch(0.39 0.016 225);
  --stone-800: oklch(0.305 0.015 225);
  --stone-850: oklch(0.24 0.014 225);
  --stone-900: oklch(0.195 0.013 225);
  --stone-950: oklch(0.155 0.011 225);
  --stone-975: oklch(0.125 0.009 225);

  /* Daylight surface & ink assignments */
  --bg-ground:     oklch(0.972 0.004 225);
  --bg-surface:    oklch(0.996 0.001 225);
  --bg-well:       oklch(0.955 0.006 225);
  --bg-stripe:     oklch(0.922 0.008 225);
  --border-subtle: oklch(0.155 0.011 225 / 0.08);
  --border-strong: oklch(0.155 0.011 225 / 0.14);
  --ink-primary:   var(--stone-950);
  --ink-secondary: var(--stone-700);
  --ink-muted:     var(--stone-600);
  --ink-on-accent: var(--stone-25);

  /* Monochrome primary action tokens (obsidian in Daylight, porcelain in Dark) */
  --action-bg:     var(--stone-950);
  --action-hover:  var(--stone-850);
  --action-ink:    var(--stone-25);
  --header-bg:     oklch(0.972 0.004 225 / 0.82);
  --pill-surface:  oklch(0.155 0.011 225 / 0.06);
  --canvas-glow:   oklch(0.62 0.11 152 / 0.055);
  --code-bg:       var(--stone-950);
  --code-ink:      var(--stone-50);
  --code-border:   oklch(0.968 0.005 225 / 0.1);
  --code-scroll:   oklch(0.968 0.005 225 / 0.24);

  /* Layered ambient/contact elevation (declared once via shadow; never double border + shadow) */
  --shadow-plate:
    0 0 0 1px oklch(0.155 0.011 225 / 0.06),
    0 1px 2px oklch(0.155 0.011 225 / 0.04),
    0 8px 24px -12px oklch(0.155 0.011 225 / 0.07);
  --shadow-hero:
    0 0 0 1px oklch(0.155 0.011 225 / 0.07),
    0 2px 6px oklch(0.155 0.011 225 / 0.04),
    0 16px 36px -16px oklch(0.155 0.011 225 / 0.09);
  --shadow-thumb:
    0 1px 2px oklch(0.155 0.011 225 / 0.09),
    0 0 0 1px oklch(0.155 0.011 225 / 0.05);
  --shadow-input:
    0 0 0 1px oklch(0.155 0.011 225 / 0.12),
    0 1px 2px oklch(0.155 0.011 225 / 0.04);
  --shadow-action:
    inset 0 1px 0 oklch(1 0 0 / 0.14),
    0 1px 2px oklch(0.155 0.011 225 / 0.14);
  --shadow-btn-secondary:
    0 1px 2px oklch(0.155 0.011 225 / 0.04);

  /* Calibrated semantic verdict tokens (sRGB-clamped base) */
  --ok-tint:      oklch(0.958 0.022 152);
  --ok-border:    oklch(0.54 0.132 152 / 0.22);
  --ok-signal:    oklch(0.54 0.132 152);
  --ok-ink:       oklch(0.39 0.095 152);

  --warn-tint:    oklch(0.96 0.022 76);
  --warn-border:  oklch(0.64 0.125 76 / 0.28);
  --warn-signal:  oklch(0.64 0.125 76);
  --warn-ink:     oklch(0.415 0.082 76);

  --halt-tint:    oklch(0.96 0.017 24);
  --halt-border:  oklch(0.555 0.202 24 / 0.24);
  --halt-signal:  oklch(0.555 0.202 24);
  --halt-ink:     oklch(0.425 0.158 24);

  /* Instrument cobalt accent & focus tokens (links, focus rings, active chips, Supra marker) */
  --accent:       oklch(0.41 0.112 250);
  --accent-hover: oklch(0.355 0.098 250);
  --accent-tint:  oklch(0.945 0.018 250);
  --focus-ring:   oklch(0.52 0.14 250);

  /* Divergence ruler calibration zone washes & Vernier scale */
  --zone-ok:      oklch(0.54 0.132 152 / 0.14);
  --zone-warn:    oklch(0.64 0.125 76 / 0.16);
  --zone-cutoff:  oklch(0.555 0.202 24 / 0.12);
  --zone-halt:    oklch(0.555 0.202 24 / 0.21);
  --vernier-minor: oklch(0.155 0.011 225 / 0.2);
  --vernier-major: oklch(0.155 0.011 225 / 0.42);
  --scrim-hairline: oklch(0.155 0.011 225 / 0.045);

  /* Typography */
  --font-sans: "Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

  /* Geometry: concentric Apple/Linear radii scale */
  --radius-plate:    16px;
  --radius-inner:    11px;
  --radius-control:  10px;
  --radius-chip:     8px;
  --radius-pill:     999px;
  --border-hairline: 1px;

  /* Fixed z-index scale */
  --z-sticky: 10;
  --z-header: 40;
  --z-skip:   500;

  /* Tactile motion curves */
  --ease-out:    cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
}

body[data-verdict="warn"] {
  --canvas-glow: oklch(0.68 0.11 76 / 0.065);
}

body[data-verdict="halt"] {
  --canvas-glow: oklch(0.6 0.16 24 / 0.065);
}

@media only screen and (-webkit-min-device-pixel-ratio: 2),
  only screen and (min-resolution: 192dpi) {
  :root {
    --border-hairline: 0.5px;
  }
}

/* Dark instrument mode: pure lightness inversion on the same mineral-slate scale */
[data-theme="dark"] {
  color-scheme: dark;
  --bg-ground:     var(--stone-950);
  --bg-surface:    var(--stone-900);
  --bg-well:       var(--stone-975);
  --bg-stripe:     var(--stone-850);
  --border-subtle: oklch(0.968 0.005 225 / 0.08);
  --border-strong: oklch(0.968 0.005 225 / 0.14);
  --ink-primary:   var(--stone-50);
  --ink-secondary: var(--stone-200);
  --ink-muted:     var(--stone-300);
  --ink-on-accent: var(--stone-975);

  --action-bg:     var(--stone-50);
  --action-hover:  var(--stone-200);
  --action-ink:    var(--stone-975);
  --header-bg:     oklch(0.155 0.011 225 / 0.8);
  --pill-surface:  oklch(1 0 0 / 0.08);
  --canvas-glow:   oklch(0.72 0.16 152 / 0.07);
  --code-bg:       var(--stone-975);
  --code-ink:      var(--stone-50);
  --code-border:   oklch(0.968 0.005 225 / 0.12);
  --code-scroll:   oklch(0.968 0.005 225 / 0.22);

  --shadow-plate:
    inset 0 1px 0 oklch(1 0 0 / 0.06),
    0 0 0 1px oklch(1 0 0 / 0.07);
  --shadow-hero:
    inset 0 1px 0 oklch(1 0 0 / 0.08),
    0 0 0 1px oklch(1 0 0 / 0.09),
    0 18px 40px -20px oklch(0 0 0 / 0.55);
  --shadow-thumb:
    inset 0 1px 0 oklch(1 0 0 / 0.09),
    0 1px 3px oklch(0 0 0 / 0.35),
    0 0 0 1px oklch(1 0 0 / 0.08);
  --shadow-input:
    inset 0 1px 0 oklch(1 0 0 / 0.04),
    0 0 0 1px oklch(1 0 0 / 0.12);
  --shadow-action:
    inset 0 1px 0 oklch(1 0 0 / 0.25),
    0 1px 2px oklch(0 0 0 / 0.32);
  --shadow-btn-secondary:
    inset 0 1px 0 oklch(1 0 0 / 0.05);

  --ok-tint:       oklch(0.215 0.036 152);
  --ok-border:     oklch(0.72 0.16 152 / 0.28);
  --ok-signal:     oklch(0.72 0.16 152);
  --ok-ink:        oklch(0.84 0.155 152);

  --warn-tint:     oklch(0.215 0.032 76);
  --warn-border:   oklch(0.76 0.14 76 / 0.3);
  --warn-signal:   oklch(0.76 0.14 76);
  --warn-ink:      oklch(0.855 0.125 76);

  --halt-tint:     oklch(0.215 0.044 24);
  --halt-border:   oklch(0.68 0.185 24 / 0.3);
  --halt-signal:   oklch(0.68 0.185 24);
  --halt-ink:      oklch(0.82 0.098 24);

  --accent:        oklch(0.785 0.102 250);
  --accent-hover:  oklch(0.835 0.08 250);
  --accent-tint:   oklch(0.22 0.032 250);
  --focus-ring:    oklch(0.74 0.118 250);

  --zone-ok:       oklch(0.84 0.155 152 / 0.16);
  --zone-warn:     oklch(0.855 0.125 76 / 0.18);
  --zone-cutoff:   oklch(0.82 0.098 24 / 0.16);
  --zone-halt:     oklch(0.82 0.098 24 / 0.26);
  --vernier-minor: oklch(0.968 0.005 225 / 0.2);
  --vernier-major: oklch(0.968 0.005 225 / 0.44);
  --scrim-hairline: oklch(0.968 0.005 225 / 0.06);
}

[data-theme="dark"] body[data-verdict="warn"] {
  --canvas-glow: oklch(0.76 0.14 76 / 0.075);
}

[data-theme="dark"] body[data-verdict="halt"] {
  --canvas-glow: oklch(0.68 0.185 24 / 0.08);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg-ground:     var(--stone-950);
    --bg-surface:    var(--stone-900);
    --bg-well:       var(--stone-975);
    --bg-stripe:     var(--stone-850);
    --border-subtle: oklch(0.968 0.005 225 / 0.08);
    --border-strong: oklch(0.968 0.005 225 / 0.14);
    --ink-primary:   var(--stone-50);
    --ink-secondary: var(--stone-200);
    --ink-muted:     var(--stone-300);
    --ink-on-accent: var(--stone-975);

    --action-bg:     var(--stone-50);
    --action-hover:  var(--stone-200);
    --action-ink:    var(--stone-975);
    --header-bg:     oklch(0.155 0.011 225 / 0.8);
    --pill-surface:  oklch(1 0 0 / 0.08);
    --canvas-glow:   oklch(0.72 0.16 152 / 0.07);
    --code-bg:       var(--stone-975);
    --code-ink:      var(--stone-50);
    --code-border:   oklch(0.968 0.005 225 / 0.12);
    --code-scroll:   oklch(0.968 0.005 225 / 0.22);

    --shadow-plate:
      inset 0 1px 0 oklch(1 0 0 / 0.06),
      0 0 0 1px oklch(1 0 0 / 0.07);
    --shadow-hero:
      inset 0 1px 0 oklch(1 0 0 / 0.08),
      0 0 0 1px oklch(1 0 0 / 0.09),
      0 18px 40px -20px oklch(0 0 0 / 0.55);
    --shadow-thumb:
      inset 0 1px 0 oklch(1 0 0 / 0.09),
      0 1px 3px oklch(0 0 0 / 0.35),
      0 0 0 1px oklch(1 0 0 / 0.08);
    --shadow-input:
      inset 0 1px 0 oklch(1 0 0 / 0.04),
      0 0 0 1px oklch(1 0 0 / 0.12);
    --shadow-action:
      inset 0 1px 0 oklch(1 0 0 / 0.25),
      0 1px 2px oklch(0 0 0 / 0.32);
    --shadow-btn-secondary:
      inset 0 1px 0 oklch(1 0 0 / 0.05);

    --ok-tint:       oklch(0.215 0.036 152);
    --ok-border:     oklch(0.72 0.16 152 / 0.28);
    --ok-signal:     oklch(0.72 0.16 152);
    --ok-ink:        oklch(0.84 0.155 152);

    --warn-tint:     oklch(0.215 0.032 76);
    --warn-border:   oklch(0.76 0.14 76 / 0.3);
    --warn-signal:   oklch(0.76 0.14 76);
    --warn-ink:      oklch(0.855 0.125 76);

    --halt-tint:     oklch(0.215 0.044 24);
    --halt-border:   oklch(0.68 0.185 24 / 0.3);
    --halt-signal:   oklch(0.68 0.185 24);
    --halt-ink:      oklch(0.82 0.098 24);

    --accent:        oklch(0.785 0.102 250);
    --accent-hover:  oklch(0.835 0.08 250);
    --accent-tint:   oklch(0.22 0.032 250);
    --focus-ring:    oklch(0.74 0.118 250);

    --zone-ok:       oklch(0.84 0.155 152 / 0.16);
    --zone-warn:     oklch(0.855 0.125 76 / 0.18);
    --zone-cutoff:   oklch(0.82 0.098 24 / 0.16);
    --zone-halt:     oklch(0.82 0.098 24 / 0.26);
    --vernier-minor: oklch(0.968 0.005 225 / 0.2);
    --vernier-major: oklch(0.968 0.005 225 / 0.44);
    --scrim-hairline: oklch(0.968 0.005 225 / 0.06);
  }

  :root:not([data-theme="light"]) body[data-verdict="warn"] {
    --canvas-glow: oklch(0.76 0.14 76 / 0.075);
  }

  :root:not([data-theme="light"]) body[data-verdict="halt"] {
    --canvas-glow: oklch(0.68 0.185 24 / 0.08);
  }
}

/* Display P3 wide-gamut progressive enhancement */
@media (color-gamut: p3) {
  :root {
    --ok-signal:    oklch(0.54 0.184 152);
    --warn-signal:  oklch(0.64 0.148 76);
    --halt-signal:  oklch(0.555 0.242 24);
    --accent:       oklch(0.41 0.145 250);
    --focus-ring:   oklch(0.52 0.182 250);
  }

  [data-theme="dark"] {
    --ok-signal:    oklch(0.72 0.215 152);
    --warn-signal:  oklch(0.76 0.165 76);
    --halt-signal:  oklch(0.68 0.225 24);
    --ok-ink:       oklch(0.84 0.225 152);
    --warn-ink:     oklch(0.855 0.155 76);
    --halt-ink:     oklch(0.82 0.13 24);
    --accent:       oklch(0.785 0.114 250);
    --focus-ring:   oklch(0.74 0.148 250);
  }

  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --ok-signal:   oklch(0.72 0.215 152);
      --warn-signal: oklch(0.76 0.165 76);
      --halt-signal: oklch(0.68 0.225 24);
      --ok-ink:      oklch(0.84 0.225 152);
      --warn-ink:    oklch(0.855 0.155 76);
      --halt-ink:    oklch(0.82 0.13 24);
      --accent:      oklch(0.785 0.114 250);
      --focus-ring:  oklch(0.74 0.148 250);
    }
  }
}

/* High-contrast structural rule reinforcement */
@media (prefers-contrast: more) {
  :root {
    --border-subtle: var(--stone-500);
    --border-strong: var(--stone-800);
    --shadow-plate: 0 0 0 1px var(--stone-800);
    --shadow-hero: 0 0 0 1.5px var(--stone-800);
  }

  [data-theme="dark"] {
    --border-subtle: var(--stone-500);
    --border-strong: var(--stone-200);
    --shadow-plate: 0 0 0 1px var(--stone-200);
    --shadow-hero: 0 0 0 1.5px var(--stone-200);
  }

  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --border-subtle: var(--stone-500);
      --border-strong: var(--stone-200);
      --shadow-plate: 0 0 0 1px var(--stone-200);
      --shadow-hero: 0 0 0 1.5px var(--stone-200);
    }
  }
}

/* Suppress element transitions during theme switch + smooth View Transitions cross-fade */
html[data-theme-switching] *,
html[data-theme-switching] *::before,
html[data-theme-switching] *::after {
  transition: none !important;
}

::view-transition {
  pointer-events: none;
}

::view-transition-old(root),
::view-transition-new(root) {
  animation-duration: 220ms;
  animation-timing-function: var(--ease-out);
  mix-blend-mode: normal;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html {
  background-color: var(--bg-ground);
  color: var(--ink-primary);
  font-family: var(--font-sans);
  font-size: 16px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
}

body {
  margin: 0;
  min-height: 100dvh;
  background-color: var(--bg-ground);
  background-image: radial-gradient(ellipse 75% 42% at 24% -6%, var(--canvas-glow), transparent 72%);
  background-repeat: no-repeat;
  color: var(--ink-primary);
  overflow-x: clip;
}

[id] {
  scroll-margin-top: 5rem;
}

::selection {
  background-color: var(--accent-tint);
  color: var(--ink-primary);
}

h1,
h2,
h3,
.plate-title,
.ruler-heading,
.sub-heading {
  text-wrap: balance;
}

.verdict-summary,
.plate-note,
.notice,
.perm-scope {
  text-wrap: pretty;
}

a {
  color: var(--accent);
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  touch-action: manipulation;
  transition: color 140ms ease;
}

input {
  touch-action: manipulation;
}

:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.skip-link {
  position: fixed;
  top: -100px;
  left: 0.75rem;
  z-index: var(--z-skip);
  padding: 0.55rem 0.9rem;
  border: 1px solid var(--action-bg);
  border-radius: var(--radius-control);
  background-color: var(--action-bg);
  color: var(--action-ink);
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
}

.skip-link:focus,
.skip-link:focus-visible {
  top: 0.75rem;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.wrap {
  max-width: 1240px;
  margin: 0 auto;
  padding: 0 clamp(1rem, 2.8vw, 2rem);
}

/* Header Calibration Bar: calm translucent sticky glass + unified search capsule */
.instrument-header {
  position: sticky;
  top: 0;
  z-index: var(--z-header);
  border-bottom: var(--border-hairline) solid var(--border-subtle);
  background-color: var(--header-bg);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
}

@media (prefers-reduced-transparency: reduce) {
  .instrument-header {
    background-color: var(--bg-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

.header-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem 1.25rem;
  padding-top: 0.65rem;
  padding-bottom: 0.65rem;
}

.brand-mark {
  display: inline-flex;
  align-items: center;
  gap: 0.625rem;
  text-decoration: none;
  color: var(--ink-primary);
}

.brand-hallmark {
  width: 28px;
  height: 28px;
  display: block;
  flex-shrink: 0;
  color: var(--ink-primary);
}

.brand-wordmark {
  font-size: 1.125rem;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1;
}

.brand-network {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0;
  border: 0;
  background-color: transparent;
  color: var(--ink-muted);
  font-size: 0.8125rem;
  font-weight: 500;
}

.brand-network::before {
  content: "";
  width: 1px;
  height: 14px;
  background-color: var(--border-strong);
  flex: 0 0 auto;
}

.ens-resolver-bar {
  display: flex;
  flex: 1 1 320px;
  max-width: 500px;
  align-items: center;
  gap: 0.25rem;
  padding: 3px 3px 3px 0.85rem;
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  box-shadow: var(--shadow-input);
  transition: box-shadow 160ms var(--ease-out), background-color 140ms ease;
}

.ens-resolver-bar:focus-within {
  box-shadow: 0 0 0 2px var(--focus-ring);
}

.text-input {
  width: 100%;
  min-width: 0;
  height: 38px;
  padding: 0 0.75rem;
  border: 0;
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  box-shadow: var(--shadow-input);
  color: var(--ink-primary);
  font-family: var(--font-mono);
  font-size: 1rem;
  transition: box-shadow 160ms var(--ease-out), background-color 140ms ease;
}

.text-input::placeholder {
  color: var(--ink-muted);
  opacity: 0.78;
}

.text-input:focus {
  box-shadow: 0 0 0 2px var(--focus-ring);
  background-color: var(--bg-surface);
  outline: 2px solid transparent;
}

.ens-resolver-bar .text-input {
  border: 0;
  border-radius: 0;
  background-color: transparent;
  box-shadow: none;
  height: 34px;
  padding: 0 0.5rem 0 0;
  outline: none;
}

.ens-resolver-bar .text-input:focus,
.ens-resolver-bar .text-input:focus-visible {
  background-color: transparent;
  box-shadow: none;
  outline: none;
}

.ens-resolver-bar .btn {
  height: 34px;
  padding: 0 0.85rem;
  border-radius: calc(var(--radius-control) - 3px);
  flex-shrink: 0;
}

.header-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.header-nav {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 2px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
}

.nav-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 0.78rem;
  border-radius: var(--radius-pill);
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--ink-secondary);
  text-decoration: none;
  white-space: nowrap;
  user-select: none;
  touch-action: manipulation;
  transition: transform 140ms var(--ease-out), color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}

.nav-pill:active {
  transform: scale(0.97);
}

.nav-pill[aria-current="page"] {
  background-color: var(--bg-surface);
  color: var(--ink-primary);
  font-weight: 600;
  box-shadow: var(--shadow-thumb);
}

#theme-toggle {
  border-radius: var(--radius-pill);
  background-color: transparent;
  border: 1px solid var(--border-subtle);
  box-shadow: none;
  height: 36px;
  padding: 0 0.85rem;
  color: var(--ink-secondary);
}

/* Tactile Buttons, Inline SVG Icons, & Copy->Check Swaps */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  height: 38px;
  padding: 0 0.95rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
  background-color: var(--bg-surface);
  color: var(--ink-primary);
  font-family: var(--font-sans);
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  transition: transform 140ms var(--ease-out), background-color 140ms ease, border-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.btn:active:not(:disabled) {
  transform: scale(0.97);
}

.btn:disabled {
  opacity: 0.58;
  cursor: not-allowed;
}

.btn[aria-busy="true"]:disabled {
  cursor: wait;
  opacity: 0.78;
}

.btn-primary {
  border-color: transparent;
  background-color: var(--action-bg);
  color: var(--action-ink);
  box-shadow: var(--shadow-action);
}

.btn-secondary {
  background-color: var(--bg-surface);
  border-color: var(--border-strong);
  color: var(--ink-primary);
  box-shadow: var(--shadow-btn-secondary);
}

#theme-toggle-label {
  display: inline-grid;
}

#theme-toggle-label::after {
  /* Match the longer theme label before JavaScript restores the current theme. */
  content: "Daylight mode";
  block-size: 0;
  visibility: hidden;
  overflow: hidden;
}

.btn-compact {
  position: relative;
  height: 32px;
  padding: 0 0.75rem;
  font-size: 0.8125rem;
}

.btn-compact::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: max(100%, 44px);
  transform: translateY(-50%);
}

#copy-replay-btn {
  min-width: 152px;
}

#copy-integrate-btn {
  min-width: 138px;
}

.btn-icon-only {
  position: relative;
  width: 32px;
  height: 32px;
  padding: 0;
}

#refresh-telemetry-btn {
  border-color: transparent;
  background-color: transparent;
  border-radius: var(--radius-pill);
  box-shadow: none;
  color: var(--ink-muted);
}

.btn-icon-only::after {
  content: "";
  position: absolute;
  width: max(100%, 44px);
  height: max(100%, 44px);
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}

.btn-svg {
  width: 16px;
  height: 16px;
  display: block;
  flex: 0 0 auto;
}

.theme-icon-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
}

.theme-icon-moon,
.theme-icon-sun {
  transition: opacity 180ms var(--ease-out), transform 180ms var(--ease-out);
}

.theme-icon-sun {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: scale(0.95);
}

#theme-toggle[aria-pressed="true"] .theme-icon-moon {
  opacity: 0;
  transform: scale(0.95);
}

#theme-toggle[aria-pressed="true"] .theme-icon-sun {
  opacity: 1;
  transform: scale(1);
}

.copy-icon-pair {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
}

.copy-icon-default {
  opacity: 1;
  transform: scale(1);
  filter: blur(0);
  transition: opacity 240ms var(--ease-out), transform 240ms var(--ease-out), filter 240ms var(--ease-out);
}

.copy-icon-done {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: scale(0.6);
  filter: blur(2px);
  color: var(--ok-ink);
  transition: opacity 240ms var(--ease-out), transform 240ms var(--ease-out), filter 240ms var(--ease-out);
}

[data-copied="true"] .copy-icon-default {
  opacity: 0;
  transform: scale(0.6);
  filter: blur(2px);
}

[data-copied="true"] .copy-icon-done {
  opacity: 1;
  transform: scale(1);
  filter: blur(0);
}

[data-copied="true"].icon-copy-btn,
[data-copied="true"].btn-secondary,
[data-copied="true"].btn-primary {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
  color: var(--ok-ink);
}

/* Sliding Segmented Controls (GPU translateX pill, exact concentric radius) */
.segmented {
  position: relative;
  display: inline-grid;
  grid-template-columns: repeat(var(--seg-count, 2), minmax(0, 1fr));
  padding: 3px;
  border: 0;
  border-radius: var(--radius-control);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  background-color: var(--bg-well);
  gap: 0;
}

.segmented-thumb {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc((100% - 6px) / var(--seg-count, 2));
  border: 0;
  border-radius: calc(var(--radius-control) - 3px);
  background-color: var(--bg-surface);
  box-shadow: var(--shadow-thumb);
  pointer-events: none;
  transform: translateX(calc(var(--seg-index, 0) * 100%));
  transition: transform 220ms var(--ease-out);
  will-change: transform;
}

.segmented[data-instant="true"] .segmented-thumb {
  transition: none;
}

.segmented-btn {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  min-height: 32px;
  padding: 0 0.72rem;
  border: 0;
  border-radius: calc(var(--radius-control) - 3px);
  background-color: transparent;
  color: var(--ink-secondary);
  font-family: var(--font-sans);
  font-size: 0.8125rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  transition: transform 140ms var(--ease-out), color 140ms ease;
}

.segmented-btn:active {
  transform: scale(0.97);
}

.segmented-btn[aria-pressed="true"],
.segmented-btn[aria-selected="true"] {
  color: var(--ink-primary);
}

.segmented-cal,
.segmented-tabs {
  width: 100%;
}

.segmented-cal .segmented-btn {
  padding: 0 0.45rem;
}

.segmented-tabs .segmented-btn {
  padding: 0 0.5rem;
}

/* Zero-dependency NumberFlow Rolling Digit Engine */
.nf-value {
  display: inline-flex;
  align-items: center;
  font-variant-numeric: tabular-nums;
  line-height: 1.12;
}

.nf-visual {
  display: inline-flex;
  align-items: center;
}

.nf-digit-slot {
  display: inline-block;
  position: relative;
  width: 1ch;
  height: 1.12em;
  overflow: hidden;
  contain: layout paint;
  line-height: 1.12;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.nf-digit-reel {
  display: flex;
  flex-direction: column;
  transform: translateY(calc(var(--nf-d, 0) * -10%));
  transition: transform 280ms var(--ease-out);
  transition-delay: calc(var(--nf-i, 0) * 16ms);
}

.nf-digit-cell {
  display: block;
  height: 1.12em;
  line-height: 1.12;
}

.nf-static {
  display: inline-block;
  line-height: 1.12;
  white-space: pre;
}

/* Main Bench Layout */
.bench-main {
  padding-top: 1.75rem;
  padding-bottom: 3rem;
  display: flex;
  flex-direction: column;
  gap: 1.75rem;
}

/* Shareable /r/:id Replay Banner */
.replay-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem 1rem;
  padding: 0.85rem 1.15rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-inner);
  background-color: var(--accent-tint);
  color: var(--ink-primary);
}

.replay-banner-copy {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  font-size: 0.875rem;
}

#banner-replay-block {
  display: inline-block;
  min-inline-size: 9ch;
}

.replay-banner-sub {
  font-size: 0.8125rem;
  color: var(--ink-secondary);
}

/* Instrument Plates (layered tonal elevation, zero double borders) */
.plate {
  border: 0;
  border-radius: var(--radius-plate);
  background-color: var(--bg-surface);
  box-shadow: var(--shadow-plate);
  contain: layout style;
}

#panel-integrate {
  content-visibility: auto;
  contain-intrinsic-size: auto 480px;
}

#permissions-matrix {
  content-visibility: auto;
  contain-intrinsic-size: auto 580px;
}

#proof-meta {
  min-height: 196px;
}

#ens-content {
  min-height: 520px;
}

#shareable-replay-banner ~ .instrument-grid #replay-result {
  min-height: 410px;
}

.replay-shell {
  min-height: 360px;
}

/* Hairline CLS=0 Skeleton Placeholders */
.skeleton-stack {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.skeleton-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 36px;
  padding: 0.35rem 0;
  border-bottom: var(--border-hairline) solid var(--border-subtle);
}

.skeleton-row:last-child {
  border-bottom: 0;
}

.skeleton-bar,
.skeleton-block {
  display: block;
  border-radius: var(--radius-chip);
  background-color: var(--bg-stripe);
  animation: assaySkeleton 1.8s var(--ease-in-out) infinite;
}

.skeleton-bar {
  height: 12px;
}

.sk-key {
  width: 28%;
  max-width: 140px;
}

.sk-val-sm {
  width: 30%;
  max-width: 160px;
}

.sk-val-md {
  width: 48%;
  max-width: 240px;
}

.sk-val-lg {
  width: 62%;
  max-width: 320px;
}

.skeleton-block {
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-well);
}

.sk-banner {
  height: 46px;
}

.sk-stamp {
  height: 52px;
}

.sk-floor {
  height: 126px;
}

.skeleton-fleet {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 0.75rem;
  margin-top: 0.35rem;
}

.sk-node {
  height: 132px;
}

@keyframes assaySkeleton {
  0%, 100% {
    opacity: 0.82;
  }
  50% {
    opacity: 0.42;
  }
}

.plate-head {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 1.35rem 1.5rem 0.5rem;
}

#panel-ledger .plate-head {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.4rem 1rem;
}

.plate-head-split {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.65rem 1rem;
}

.plate-title {
  margin: 0;
  font-size: 1.0625rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--ink-primary);
}

.plate-note {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--ink-muted);
}

.plate-body {
  padding: 0.75rem 1.5rem 1.5rem;
}

/* Hero — Calibration Verdict Instrument */
.calibration-hero {
  display: grid;
  grid-template-columns: minmax(280px, 0.9fr) minmax(0, 1.35fr);
  border: 0;
  border-radius: var(--radius-plate);
  background-color: var(--bg-surface);
  box-shadow: var(--shadow-hero);
  contain: layout style;
}

.verdict-column {
  padding: 1.5rem 1.65rem;
  border-right: var(--border-hairline) solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.verdict-seal {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  min-height: 15.75rem;
  padding: 1.1rem 1.2rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  transition: background-color 180ms ease, border-color 180ms ease;
}

.verdict-seal[data-status="ok"] {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
}

.verdict-seal[data-status="warn"] {
  border-color: var(--warn-border);
  background-color: var(--warn-tint);
}

.verdict-seal[data-status="halt"] {
  border-color: var(--halt-border);
  background-color: var(--halt-tint);
}

.verdict-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.verdict-badges {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.verdict-word {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  font-size: clamp(1.75rem, 3vw, 2.375rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.05;
  color: var(--ink-primary);
  transition: color 180ms ease;
}

.verdict-word::before {
  content: "";
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--stone-500);
  flex: 0 0 auto;
  transition: background-color 180ms ease;
}

.verdict-seal[data-status="ok"] .verdict-word {
  color: var(--ok-ink);
}

.verdict-seal[data-status="ok"] .verdict-word::before {
  background-color: var(--ok-signal);
}

.verdict-seal[data-status="warn"] .verdict-word {
  color: var(--warn-ink);
}

.verdict-seal[data-status="warn"] .verdict-word::before {
  background-color: var(--warn-signal);
}

.verdict-seal[data-status="halt"] .verdict-word {
  color: var(--halt-ink);
}

.verdict-seal[data-status="halt"] .verdict-word::before {
  background-color: var(--halt-signal);
}

.verdict-reason {
  padding: 0 0.15rem;
  border: 0;
  background-color: transparent;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--ink-muted);
}

.verdict-reason[hidden] {
  display: none;
}

.x402-price-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.22rem 0.65rem;
  border: 0;
  border-radius: var(--radius-pill);
  background-color: var(--pill-surface);
  color: var(--ok-ink);
  font-size: 0.75rem;
  font-weight: 600;
  transition: background-color 180ms ease, color 180ms ease;
}

.x402-price-pill[data-tier="surge"] {
  color: var(--warn-ink);
}

.calibration-preview-tag {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.6rem;
  border: 1px solid var(--warn-border);
  border-radius: var(--radius-pill);
  background-color: var(--warn-tint);
  color: var(--warn-ink);
  font-size: 0.75rem;
  font-weight: 600;
}

.calibration-preview-tag[hidden] {
  display: none;
}

.verdict-summary {
  margin: 0;
  min-height: 2.7rem;
  font-size: 0.9rem;
  line-height: 1.48;
  color: var(--ink-secondary);
  max-width: 48ch;
}

.gate-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  align-content: flex-start;
  min-height: 2.85rem;
  gap: 0.45rem 1rem;
  margin-top: auto;
  padding-top: 0.55rem;
  border-top: var(--border-hairline) solid var(--border-subtle);
}

.gate-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0;
  border: 0;
  border-radius: 0;
  background-color: transparent;
  color: var(--ink-secondary);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.3;
  transition: color 180ms ease;
}

.gate-pill::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: var(--stone-500);
  flex: 0 0 auto;
  transition: background-color 180ms ease;
}

.gate-pill[data-state="pass"] {
  color: var(--ok-ink);
}

.gate-pill[data-state="pass"]::before {
  background-color: var(--ok-signal);
}

.gate-pill[data-state="warn"] {
  color: var(--warn-ink);
}

.gate-pill[data-state="warn"]::before {
  background-color: var(--warn-signal);
}

.gate-pill[data-state="fail"] {
  color: var(--halt-ink);
}

.gate-pill[data-state="fail"]::before {
  background-color: var(--halt-signal);
}

.price-matrix {
  display: flex;
  flex-direction: column;
  border-top: var(--border-hairline) solid var(--border-subtle);
}

.price-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 0.25rem 0.75rem;
  padding: 0.6rem 0;
  border-bottom: var(--border-hairline) solid var(--border-subtle);
}

.price-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.price-source {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--ink-primary);
}

.price-row > div {
  min-width: 0;
}

.price-sub {
  display: block;
  font-size: 0.78rem;
  font-weight: 400;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.price-val {
  font-size: 1.0625rem;
  font-weight: 600;
  text-align: right;
  color: var(--ink-primary);
}

/* Precision Horizontal Vernier Divergence Ruler */
.ruler-column {
  padding: 1.5rem 1.65rem;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1.25rem;
}

.ruler-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}

.ruler-heading-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.55rem 0.85rem;
}

.ruler-heading {
  margin: 0;
  font-size: 1.0625rem;
  font-weight: 600;
  letter-spacing: -0.015em;
}

.ruler-head-right {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}

.live-telemetry-status {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0;
  border: 0;
  border-radius: var(--radius-pill);
  background-color: transparent;
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--ink-muted);
}

.live-pulse-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background-color: var(--ok-signal);
  animation: assayPulse 2.4s var(--ease-in-out) infinite;
}

.live-telemetry-status[data-offscreen="true"] .live-pulse-dot {
  animation-play-state: paused;
}

.live-telemetry-status[data-mode="paused"] .live-pulse-dot,
.live-telemetry-status[data-mode="replay"] .live-pulse-dot {
  animation: none;
  background-color: var(--accent);
}

@keyframes assayPulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.85);
  }
}

.is-spinning svg {
  animation: assaySpin 700ms linear infinite;
}

@keyframes assaySpin {
  to {
    transform: rotate(360deg);
  }
}

.ruler-primary-gap {
  display: inline-flex;
  align-items: flex-end;
  gap: 0.3rem;
  min-width: 7ch;
  justify-content: flex-end;
  color: var(--ink-primary);
}

.ruler-gap-num {
  font-size: clamp(1.55rem, 2.4vw, 1.95rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1;
}

.ruler-gap-unit {
  font-family: var(--font-sans);
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--ink-muted);
  line-height: 1;
  padding-bottom: 0.16em;
}

.ruler-stage {
  position: relative;
  padding: 1rem 0.95rem 0.9rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  overflow-x: clip;
  user-select: none;
}

.ruler-headroom-rail {
  position: relative;
  height: 26px;
  margin-bottom: 0.55rem;
}

.ruler-headroom-carrier {
  position: relative;
  width: 100%;
  height: 26px;
  transform: translateX(0%);
  transition: transform 260ms var(--ease-out);
}

.ruler-headroom-pill {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.65rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background-color: var(--bg-surface);
  color: var(--ink-primary);
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
  transform: translateX(0%);
  transition: transform 260ms var(--ease-out), border-color 180ms ease, background-color 180ms ease, color 180ms ease;
}

.ruler-headroom-pill[data-status="ok"] {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
  color: var(--ok-ink);
}

.ruler-headroom-pill[data-status="warn"] {
  border-color: var(--warn-border);
  background-color: var(--warn-tint);
  color: var(--warn-ink);
}

.ruler-headroom-pill[data-status="halt"] {
  border-color: var(--halt-border);
  background-color: var(--halt-tint);
  color: var(--halt-ink);
}

.ruler-track {
  position: relative;
  height: 28px;
  border: 1px solid var(--border-subtle);
  border-radius: 7px;
  overflow: visible;
}

.ruler-track-inner {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: 33.333% 16.667% 33.333% 16.667%;
  border-radius: 6px;
  overflow: hidden;
}

.ruler-zone-ok     { background-color: var(--zone-ok); }
.ruler-zone-warn   { background-color: var(--zone-warn); }
.ruler-zone-cutoff { background-color: var(--zone-cutoff); }
.ruler-zone-halt   { background-color: var(--zone-halt); }

.ruler-active-fill {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  transform: scaleX(0);
  background-color: var(--ok-signal);
  opacity: 0.24;
  pointer-events: none;
  transition: transform 260ms var(--ease-out), background-color 180ms ease;
  will-change: transform;
}

.ruler-active-fill[data-status="warn"] {
  background-color: var(--warn-signal);
  opacity: 0.26;
}

.ruler-active-fill[data-status="halt"] {
  background-color: var(--halt-signal);
  opacity: 0.26;
}

.ruler-vernier-ticks {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 12px;
  pointer-events: none;
  background-image:
    repeating-linear-gradient(to right, var(--vernier-minor) 0 1px, transparent 1px 100%),
    repeating-linear-gradient(to right, var(--vernier-major) 0 1px, transparent 1px 100%);
  background-size: 3.33333% 6px, 16.66667% 12px;
  background-position: left bottom, left bottom;
  background-repeat: repeat-x;
}

.ruler-threshold {
  position: absolute;
  top: -7px;
  bottom: -7px;
  width: 2px;
  background-color: var(--ink-secondary);
  pointer-events: none;
}

.ruler-threshold[data-kind="warn"]   { left: 33.333%; background-color: var(--warn-signal); }
.ruler-threshold[data-kind="cutoff"] { left: 50%;     background-color: var(--ink-primary); }
.ruler-threshold[data-kind="halt"]   { left: 83.333%; background-color: var(--halt-signal); }

.ruler-needle-wrap {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.ruler-needle {
  position: absolute;
  top: -11px;
  left: 0;
  width: 100%;
  height: calc(100% + 22px);
  transform: translateX(0%);
  transition: transform 260ms var(--ease-out);
  will-change: transform;
}

.ruler-needle-pin {
  position: absolute;
  left: -5px;
  top: 0;
  width: 10px;
  height: 10px;
  border: 2px solid var(--bg-surface);
  border-radius: 50%;
  background-color: var(--ink-primary);
  transition: background-color 180ms ease, border-color 180ms ease;
}

.ruler-needle-stem {
  position: absolute;
  left: -1px;
  top: 9px;
  bottom: 0;
  width: 2px;
  background-color: var(--ink-primary);
  transition: background-color 180ms ease;
}

.ruler-needle[data-status="ok"] .ruler-needle-pin,
.ruler-needle[data-status="ok"] .ruler-needle-stem {
  background-color: var(--ok-signal);
}

.ruler-needle[data-status="warn"] .ruler-needle-pin,
.ruler-needle[data-status="warn"] .ruler-needle-stem {
  background-color: var(--warn-signal);
}

.ruler-needle[data-status="halt"] .ruler-needle-pin,
.ruler-needle[data-status="halt"] .ruler-needle-stem {
  background-color: var(--halt-signal);
}

.ruler-needle-secondary {
  position: absolute;
  top: 4px;
  left: 0;
  width: 100%;
  height: 20px;
  opacity: 0;
  transform: translateX(0%);
  transition: transform 260ms var(--ease-out), opacity 180ms ease;
}

.ruler-needle-secondary.visible {
  opacity: 1;
}

.ruler-needle-diamond {
  position: absolute;
  left: -4px;
  top: 6px;
  width: 8px;
  height: 8px;
  background-color: var(--accent);
  transform: rotate(45deg);
}

.ruler-ticks {
  position: relative;
  height: 36px;
  margin-top: 0.55rem;
  font-size: 0.75rem;
  color: var(--ink-muted);
}

.ruler-tick {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  text-align: center;
  line-height: 1.25;
  white-space: nowrap;
}

.ruler-tick.edge-left {
  left: 0;
  transform: none;
  text-align: left;
}

.ruler-tick.edge-right {
  right: 0;
  transform: none;
  text-align: right;
}

.ruler-tick strong {
  display: block;
  color: var(--ink-secondary);
  font-weight: 500;
}

.ruler-tick.tick-cutoff strong {
  color: var(--ink-primary);
  font-weight: 600;
}

.tick-short {
  display: none;
}

.calibration-bar-wrap {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.calibration-bar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.ruler-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.25rem;
  font-size: 0.8125rem;
  color: var(--ink-secondary);
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}

.legend-swatch {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--ink-primary);
}

.legend-swatch-secondary {
  border-radius: 0;
  transform: rotate(45deg);
  background-color: var(--accent);
}

.telemetry-strip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: var(--border-hairline) solid var(--border-subtle);
  padding-top: 0.9rem;
  gap: 0.75rem;
}

.telemetry-cell {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
}

.telemetry-cell .cell-value {
  white-space: nowrap;
}

.cell-label {
  font-size: 0.78rem;
  color: var(--ink-muted);
}

.cell-value {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--ink-primary);
  overflow-wrap: break-word;
  word-break: normal;
}

/* Asymmetric 2-Column Instrument Grid */
.instrument-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 1.75rem;
  align-items: start;
}

.column-primary,
.column-secondary {
  display: flex;
  flex-direction: column;
  gap: 1.75rem;
  min-width: 0;
}

/* Key-Value Definition Rows & Monospace Ellipsis-Copy Rows */
.kv-list {
  margin: 0;
  display: flex;
  flex-direction: column;
}

.kv-row {
  display: grid;
  grid-template-columns: minmax(120px, 165px) minmax(0, 1fr);
  gap: 0.35rem 1rem;
  min-height: 44px;
  padding: 0.5rem 0;
  border-bottom: var(--border-hairline) solid var(--border-subtle);
  align-items: center;
}

.kv-row:last-child {
  border-bottom: 0;
}

.kv-row dt,
.kv-key {
  font-size: 0.8125rem;
  color: var(--ink-muted);
}

.kv-row dd,
.kv-val {
  margin: 0;
  min-width: 0;
  font-size: 0.84rem;
  color: var(--ink-primary);
  overflow-wrap: break-word;
  word-break: normal;
}

.mono-copy-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
}

.mono-copy-val {
  min-width: 0;
  flex: 1 1 auto;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mono-copy-tag {
  flex: 0 0 auto;
  font-size: 0.75rem;
  color: var(--ink-muted);
  white-space: nowrap;
}

.icon-copy-btn {
  position: relative;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-chip);
  background-color: transparent;
  color: var(--ink-muted);
  cursor: pointer;
  touch-action: manipulation;
  transition: transform 140ms var(--ease-out), border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}

.icon-copy-btn:active {
  transform: scale(0.97);
}

.icon-copy-btn::after {
  content: "";
  position: absolute;
  width: max(100%, 44px);
  height: max(100%, 44px);
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}

/* Status Badges */
.badge {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.6rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  color: var(--ink-primary);
  font-size: 0.78rem;
  font-weight: 600;
  line-height: 1.3;
}

.badge-ok {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
  color: var(--ok-ink);
}

.badge-warn {
  border-color: var(--warn-border);
  background-color: var(--warn-tint);
  color: var(--warn-ink);
}

.badge-halt {
  border-color: var(--halt-border);
  background-color: var(--halt-tint);
  color: var(--halt-ink);
}

/* Callout Banner (Fallback / Error / Info) */
.notice {
  padding: 0.8rem 1rem;
  margin-bottom: 0.95rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  font-size: 0.84rem;
  color: var(--ink-secondary);
}

.notice-warn {
  border-color: var(--warn-border);
  background-color: var(--warn-tint);
  color: var(--warn-ink);
}

.notice-ok {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
  color: var(--ok-ink);
}

.notice-halt {
  border-color: var(--halt-border);
  background-color: var(--halt-tint);
  color: var(--halt-ink);
}

/* Replay Actions, 4-Step Verification Stepper & Comparison Table */
.action-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem;
  margin-top: 1.1rem;
  margin-bottom: 1.1rem;
}

#share-replay-link {
  min-width: 0;
  overflow-wrap: anywhere;
}

.replay-stepper {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.55rem;
  margin-bottom: 0.95rem;
}

.replay-step {
  padding: 0.6rem 0.7rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-chip);
  background-color: var(--bg-well);
  display: flex;
  flex-direction: column;
  gap: 0.22rem;
  min-width: 0;
  transition: background-color 220ms var(--ease-out), border-color 220ms var(--ease-out), color 220ms var(--ease-out);
}

.replay-stepper[data-cascade="true"] .replay-step {
  transition-delay: calc(var(--step-i, 0) * 45ms);
}

.replay-step[data-state="pass"] {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
}

.replay-step[data-state="fail"] {
  border-color: var(--halt-border);
  background-color: var(--halt-tint);
}

.replay-step[data-state="running"] {
  border-color: var(--accent);
  background-color: var(--accent-tint);
}

.replay-step-head {
  display: flex;
  align-items: flex-start;
  gap: 0.35rem;
  min-width: 0;
}

.replay-step-icon {
  position: relative;
  width: 14px;
  height: 14px;
  margin-top: 0.12rem;
  flex: 0 0 auto;
  color: var(--ink-muted);
  transition: color 220ms var(--ease-out);
}

.replay-step[data-state="running"] .replay-step-icon {
  color: var(--accent);
}

.replay-step[data-state="pass"] .replay-step-icon {
  color: var(--ok-signal);
}

.replay-step[data-state="fail"] .replay-step-icon {
  color: var(--halt-signal);
}

.replay-step-icon > svg {
  position: absolute;
  inset: 0;
  width: 14px;
  height: 14px;
  display: block;
  opacity: 0;
  transform: scale(0.6);
  filter: blur(2px);
  transition: opacity 220ms var(--ease-out), transform 220ms var(--ease-out), filter 220ms var(--ease-out);
}

.replay-stepper[data-cascade="true"] .replay-step-icon,
.replay-stepper[data-cascade="true"] .replay-step-icon > svg {
  transition-delay: calc(var(--step-i, 0) * 45ms);
}

.replay-step[data-state="pending"] .step-ico-pending,
.replay-step[data-state="running"] .step-ico-running,
.replay-step[data-state="pass"] .step-ico-pass,
.replay-step[data-state="fail"] .step-ico-fail {
  opacity: 1;
  transform: scale(1);
  filter: blur(0);
}

.replay-step[data-state="running"] .step-ico-running {
  animation: assayPulse 1.4s var(--ease-in-out) infinite;
}

.replay-step-title {
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ink-primary);
}

.replay-step-meta {
  font-size: 0.75rem;
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.data-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-inner);
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8125rem;
}

.data-table th,
.data-table td {
  padding: 0.6rem 0.75rem;
  border-bottom: var(--border-hairline) solid var(--border-subtle);
  text-align: left;
  vertical-align: top;
}

.data-table td {
  overflow-wrap: break-word;
}

.data-table thead th {
  background-color: var(--bg-surface);
  color: var(--ink-muted);
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
}

.scroll-table-wrap .data-table thead th {
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
  box-shadow: inset 0 -1px 0 var(--border-subtle);
}

.data-table tbody tr:last-child td {
  border-bottom: 0;
}

.data-table td.age-cell,
.data-table td.num {
  white-space: nowrap;
}

.exec-call-cell,
.exec-err-meta {
  white-space: nowrap;
}

.hcs-summary-cell {
  min-width: 15rem;
}

.data-table .num {
  text-align: right;
  white-space: nowrap;
}

.scroll-table-wrap {
  max-height: 310px;
  overflow-y: auto;
}

.code-well,
.scroll-table-wrap {
  scrollbar-width: thin;
  scrollbar-color: var(--border-strong) transparent;
}

.code-well::-webkit-scrollbar,
.scroll-table-wrap::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.code-well::-webkit-scrollbar-track,
.scroll-table-wrap::-webkit-scrollbar-track {
  background: transparent;
}

.code-well::-webkit-scrollbar-thumb,
.scroll-table-wrap::-webkit-scrollbar-thumb {
  background-color: var(--border-strong);
  border-radius: 4px;
}

/* Structured Empty States */
.empty-state-box {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  padding: 0.25rem 0.05rem;
}

.empty-state-dot {
  width: 7px;
  height: 7px;
  margin-top: 0.38rem;
  border-radius: 50%;
  flex: 0 0 auto;
  background-color: var(--accent);
}

.empty-state-title {
  display: block;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--ink-primary);
}

.empty-state-sub {
  display: block;
  font-size: 0.76rem;
  color: var(--ink-muted);
}

/* Test-a-Trade Simulator */
.sim-form {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.sim-field-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
}

.sim-amount-group {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.55rem;
  align-items: center;
  margin-top: 0.35rem;
}

.sim-input-shell {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
}

.sim-input-shell .text-input {
  padding-right: 3.75rem;
}

.preset-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.6rem;
}

.preset-chip {
  position: relative;
  min-height: 32px;
  padding: 0 0.7rem;
  border: 1px solid transparent;
  border-radius: var(--radius-chip);
  background-color: var(--bg-well);
  color: var(--ink-secondary);
  font-family: var(--font-mono);
  font-size: 0.76rem;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  transition: transform 140ms var(--ease-out), border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}

.preset-chip::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: max(100%, 44px);
  transform: translateY(-50%);
}

.preset-chip:active {
  transform: scale(0.97);
}

.preset-chip[aria-pressed="true"] {
  border-color: var(--border-strong);
  background-color: var(--accent-tint);
  color: var(--accent);
}

.unit-tag {
  position: absolute;
  right: 0.75rem;
  display: inline-flex;
  align-items: center;
  padding: 0;
  border: 0;
  background-color: transparent;
  color: var(--ink-muted);
  font-size: 0.78rem;
  font-weight: 600;
  pointer-events: none;
  user-select: none;
}

.sim-result {
  min-height: 360px;
  margin-top: 1.1rem;
  padding-top: 1.1rem;
  border-top: var(--border-hairline) solid var(--border-subtle);
}

.decision-stamp {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  min-height: 5.3125rem;
  gap: 0.5rem 0.75rem;
  padding: 0.85rem 1.05rem;
  margin-bottom: 0.95rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  transition: background-color 180ms ease, border-color 180ms ease, color 180ms ease;
}

.decision-stamp[data-decision="allow"] {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
  color: var(--ok-ink);
}

.decision-stamp[data-decision="revert"] {
  border-color: var(--halt-border);
  background-color: var(--halt-tint);
  color: var(--halt-ink);
}

.decision-stamp-head {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
}

.decision-icon-pair {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
}

.decision-icon-allow,
.decision-icon-revert {
  position: absolute;
  inset: 0;
  width: 18px;
  height: 18px;
  opacity: 0;
  transform: scale(0.6);
  filter: blur(2px);
  transition: opacity 220ms var(--ease-out), transform 220ms var(--ease-out), filter 220ms var(--ease-out);
}

.decision-stamp[data-decision="allow"] .decision-icon-allow,
.decision-stamp[data-decision="revert"] .decision-icon-revert {
  opacity: 1;
  transform: scale(1);
  filter: blur(0);
}

.decision-stamp-label {
  font-size: 1.15rem;
  font-weight: 700;
  letter-spacing: -0.015em;
}

.decision-stamp-reason {
  font-size: 0.84rem;
}

.floor-compare {
  margin-bottom: 0.95rem;
  padding: 0.85rem 0.95rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.floor-compare-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
  font-size: 0.78rem;
  color: var(--ink-secondary);
}

.floor-bar-row {
  display: grid;
  grid-template-columns: minmax(112px, 134px) minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.76rem;
}

.floor-bar-label {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-weight: 500;
  color: var(--ink-secondary);
  white-space: nowrap;
  transition: color 180ms ease;
}

.floor-bar-label::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
  background-color: var(--border-strong);
  opacity: 0.28;
  transition: opacity 180ms ease, background-color 180ms ease;
}

.floor-bar-track {
  position: relative;
  height: 7px;
  border-radius: var(--radius-pill);
  background-color: var(--bg-stripe);
  overflow: hidden;
}

.floor-bar-fill {
  position: absolute;
  inset: 0;
  border-radius: var(--radius-pill);
  transform-origin: left center;
  background-color: var(--stone-500);
  transition: transform 240ms var(--ease-out), background-color 180ms ease;
}

.floor-bar-fill[data-role="spot"] {
  background-color: var(--stone-500);
}

.floor-bar-fill[data-role="quote"] {
  background-color: var(--accent);
}

.floor-bar-fill[data-role="oracle"] {
  background-color: var(--warn-signal);
}

.floor-bar-fill[data-role="effective"] {
  background-color: var(--ok-signal);
}

.floor-compare[data-decision="revert"] .floor-bar-fill[data-role="effective"] {
  background-color: var(--halt-signal);
}

.floor-bar-row.is-binding .floor-bar-label {
  color: var(--ink-primary);
}

.floor-bar-row.is-binding .floor-bar-label::before {
  opacity: 1;
  background-color: var(--accent);
}

.floor-bar-row.is-effective.is-binding .floor-bar-label::before {
  background-color: var(--ok-signal);
}

.floor-compare[data-decision="revert"] .floor-bar-row.is-effective.is-binding .floor-bar-label::before {
  background-color: var(--halt-signal);
}

.floor-bar-pct {
  color: var(--ink-muted);
  font-size: 0.75rem;
}

.highlight-row {
  background-color: var(--bg-well);
  font-weight: 600;
}

/* Clearinghouse Books Summary Strip */
#ledger-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.85rem;
  font-size: 0.8125rem;
}

.books-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border: 0;
  border-top: var(--border-hairline) solid var(--border-subtle);
  border-bottom: var(--border-hairline) solid var(--border-subtle);
  border-radius: 0;
  background-color: transparent;
  margin-bottom: 1.25rem;
}

.book-stat {
  padding: 0.9rem 1rem;
  border-right: var(--border-hairline) solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.book-stat:first-child {
  padding-left: 0;
}

.book-stat:last-child {
  border-right: 0;
  padding-right: 0;
}

.book-stat-value {
  font-size: 1.375rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
}

.book-stat-sub {
  font-size: 0.75rem;
  color: var(--ink-muted);
}

.sub-heading-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin: 1.1rem 0 0.55rem;
}

.sub-heading {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 600;
  color: var(--ink-primary);
}

/* Integrate Assay Plate */
.integrate-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  flex-wrap: wrap;
  margin-bottom: 0.75rem;
}

.integrate-tabs-wrap {
  flex: 1 1 380px;
  min-width: 0;
}

.code-well {
  margin: 0;
  padding: 1.05rem 1.2rem;
  border: 1px solid var(--code-border);
  border-radius: var(--radius-inner);
  background-color: var(--code-bg);
  color: var(--code-ink);
  font-family: var(--font-mono);
  font-size: 0.8rem;
  line-height: 1.55;
  overflow-x: auto;
  white-space: pre;
  scrollbar-color: var(--code-scroll) transparent;
}

.code-well::-webkit-scrollbar-thumb {
  background-color: var(--code-scroll);
}

/* Fleet Subtree Cards */
.fleet-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 0.75rem;
  margin-top: 0.9rem;
}

.fleet-node {
  min-width: 0;
  padding: 0.9rem 1rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.fleet-node-name {
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--ink-primary);
  overflow-wrap: break-word;
  word-break: normal;
}

.fleet-node-role {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--ink-secondary);
}

.fleet-node-meta {
  font-size: 0.76rem;
  color: var(--ink-muted);
  overflow-wrap: break-word;
  word-break: normal;
}

.fleet-meta-copy {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
}

.fleet-meta-label {
  flex: 0 0 auto;
  white-space: nowrap;
}

.fleet-meta-copy .mono-copy-row {
  flex: 1 1 auto;
  min-width: 0;
}

/* Agent Permissions & Trust Boundaries Matrix (de-boxed hairline ledger) */
.perm-section {
  margin-top: 1.1rem;
  padding-top: 0.35rem;
  border-top: var(--border-hairline) solid var(--border-subtle);
}

.perm-list {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.perm-row {
  padding: 0.7rem 0;
  border: 0;
  border-bottom: var(--border-hairline) solid var(--border-subtle);
  border-radius: 0;
  background-color: transparent;
  display: flex;
  flex-direction: column;
  gap: 0.26rem;
}

.perm-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.perm-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
}

.perm-actor {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--ink-primary);
}

.perm-badge {
  display: inline-flex;
  align-items: center;
  padding: 0.16rem 0.55rem;
  border-radius: var(--radius-pill);
  border: 0;
  background-color: var(--ok-tint);
  color: var(--ok-ink);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.25;
}

.perm-scope {
  margin: 0;
  font-size: 0.77rem;
  line-height: 1.45;
  color: var(--ink-muted);
}

/* Footer */
.instrument-footer {
  border-top: var(--border-hairline) solid var(--border-subtle);
  background-color: transparent;
  padding: 1.25rem 0 calc(1.75rem + env(safe-area-inset-bottom));
}

.footer-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
  font-size: 0.8125rem;
  color: var(--ink-secondary);
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem 1.1rem;
}

.webmcp-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.24rem 0.7rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-pill);
  background-color: var(--bg-well);
  font-size: 0.78rem;
  color: var(--ink-secondary);
}

.webmcp-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background-color: var(--stone-500);
}

.webmcp-pill[data-active="true"] {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
  color: var(--ok-ink);
}

.webmcp-pill[data-active="true"] .webmcp-dot {
  background-color: var(--ok-signal);
}

/* Agents, MCP Docs & On-Chain Explorer (/agents) */
.agents-hero {
  background-color: var(--bg-surface);
  border: 0;
  border-radius: var(--radius-plate);
  box-shadow: var(--shadow-hero);
  padding: 1.5rem 1.75rem;
  margin-bottom: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.agents-hero-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem 1.5rem;
}

.agents-hero-title {
  margin: 0 0 0.35rem;
  font-size: clamp(1.35rem, 2.2vw, 1.7rem);
  font-weight: 700;
  letter-spacing: -0.028em;
  line-height: 1.15;
  color: var(--ink-primary);
}

.agents-hero-sub {
  margin: 0;
  max-width: 72ch;
  font-size: 0.9125rem;
  line-height: 1.5;
  color: var(--ink-secondary);
}

.agents-hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.agents-meta-strip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem 1rem;
  padding-top: 0.9rem;
  border-top: var(--border-hairline) solid var(--border-subtle);
}

.agents-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.22rem 0.62rem;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-strong);
  background-color: var(--bg-surface);
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--ink-secondary);
}

.agents-pill[data-tone="ok"] {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
  color: var(--ok-ink);
}

.agents-pill[data-tone="warn"] {
  border-color: var(--warn-border);
  background-color: var(--warn-tint);
  color: var(--warn-ink);
}

.agents-pill[data-tone="halt"] {
  border-color: var(--halt-border);
  background-color: var(--halt-tint);
  color: var(--halt-ink);
}

.agents-pill[data-tone="accent"] {
  border-color: oklch(0.55 0.1 250 / 0.32);
  background-color: var(--accent-tint);
  color: var(--accent);
}

.topo-flow-callout .agents-pill[data-tone="halt"],
.topo-flow-callout .agents-pill[data-tone="ok"],
.topo-flow-callout .agents-pill[data-tone="accent"] {
  background-color: var(--bg-surface);
}

.agents-stack {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.topo-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(300px, 1fr);
  gap: 1.1rem;
  align-items: stretch;
}

.topo-toolbar {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  margin-bottom: 1rem;
}

.topo-flow-callout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.45rem 1rem;
  padding: 0.65rem 0.9rem;
  border-radius: var(--radius-control);
  border: var(--border-hairline) solid var(--border-subtle);
  background-color: var(--bg-well);
  font-size: 0.8125rem;
  color: var(--ink-secondary);
  line-height: 1.45;
  min-width: 0;
}

#topo-flow-text {
  min-width: 0;
  flex: 1 1 260px;
}

.topo-flow-callout[data-tone="halt"] {
  border-color: var(--halt-border);
  background-color: var(--halt-tint);
  color: var(--halt-ink);
}

.topo-flow-callout[data-tone="ok"] {
  border-color: var(--ok-border);
  background-color: var(--ok-tint);
  color: var(--ok-ink);
}

.topo-canvas-wrap {
  border: var(--border-hairline) solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 0.55rem;
  overflow: hidden;
  min-width: 0;
}

.topo-svg-scroll {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.topo-svg {
  width: 100%;
  height: auto;
  display: block;
  color: var(--border-strong);
}

.topo-svg[data-paused="true"] .topo-edge-flow {
  animation-play-state: paused;
}

.topo-edge {
  fill: none;
  stroke: var(--border-strong);
  stroke-width: 1.6;
  transition: opacity 160ms ease, stroke 160ms ease, stroke-width 160ms ease;
}

.topo-edge[data-dim="true"],
.topo-edge-flow[data-dim="true"],
.topo-edge-label[data-dim="true"] {
  opacity: 0.24;
}

.topo-edge[data-linked="true"] {
  stroke: var(--accent);
  stroke-width: 2;
}

@keyframes topoDash {
  from {
    stroke-dashoffset: 24;
  }
  to {
    stroke-dashoffset: 0;
  }
}

.topo-edge-flow {
  fill: none;
  stroke: var(--accent);
  stroke-width: 1.85;
  stroke-dasharray: 5 7;
  animation: topoDash 2.2s linear infinite;
  opacity: 0.72;
  transition: opacity 160ms ease, stroke 160ms ease;
}

.topo-edge-flow[data-tone="ok"] {
  stroke: var(--ok-signal);
}

.topo-edge-flow[data-tone="halt"] {
  stroke: var(--halt-signal);
  opacity: 0.92;
}

.topo-edge-label {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  fill: var(--ink-secondary);
  transition: opacity 160ms ease;
}

.topo-node {
  cursor: pointer;
  outline: none;
  transform-box: fill-box;
  transform-origin: center;
  transition: opacity 160ms ease, transform 140ms var(--ease-out);
}

.topo-node:active {
  transform: scale(0.985);
}

.topo-node:focus-visible {
  outline: none;
}

.topo-node[data-dim="true"] {
  opacity: 0.48;
}

.topo-node-box {
  fill: var(--bg-surface);
  stroke: var(--border-strong);
  stroke-width: 1.25;
  transition: stroke 160ms var(--ease-out), fill 160ms var(--ease-out);
}

.topo-node[data-active="true"] .topo-node-box {
  stroke: var(--accent);
  stroke-width: 2;
  fill: var(--accent-tint);
}

.topo-node[data-tone="halt"] .topo-node-box {
  stroke: var(--halt-signal);
  stroke-width: 2;
  fill: var(--halt-tint);
}

.topo-node:focus-visible .topo-node-box {
  stroke: var(--focus-ring);
  stroke-width: 2.25;
}

.topo-status-dot {
  fill: var(--ok-signal);
}

.topo-status-dot[data-tone="warn"] {
  fill: var(--warn-signal);
}

.topo-status-dot[data-tone="halt"] {
  fill: var(--halt-signal);
}

.topo-status-dot[data-tone="accent"] {
  fill: var(--accent);
}

.topo-node-title {
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: 700;
  fill: var(--ink-primary);
}

.topo-node-sub {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 500;
  fill: var(--ink-muted);
}

.topo-node-badge {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  fill: var(--ok-ink);
}

.topo-legend-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  font-size: 0.76rem;
  color: var(--ink-muted);
}

.topo-inspector {
  border: var(--border-hairline) solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  padding: 1rem 1.1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
}

.topo-inspector-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem 0.65rem;
}

.topo-inspector-title {
  margin: 0;
  font-size: 1.02rem;
  font-weight: 700;
  color: var(--ink-primary);
}

.topo-inspector-role {
  margin: 0;
  font-size: 0.84rem;
  line-height: 1.48;
  color: var(--ink-secondary);
}

.topo-inspector-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem 1rem;
  padding-top: 0.55rem;
  border-top: var(--border-hairline) solid var(--border-subtle);
  font-size: 0.8125rem;
}

.onchain-top-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  margin-bottom: 1rem;
}

.onchain-card {
  border: var(--border-hairline) solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  padding: 1rem 1.1rem;
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  min-width: 0;
}

.onchain-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.45rem;
}

.onchain-card-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 700;
  color: var(--ink-primary);
}

.float-bar-track {
  position: relative;
  height: 26px;
  border-radius: var(--radius-chip);
  background-color: var(--bg-surface);
  border: 1px solid var(--border-strong);
  overflow: hidden;
}

.float-bar-whbar {
  width: 100%;
  height: 100%;
  background-color: var(--ok-signal);
  transform-origin: left center;
  transform: scaleX(var(--float-ratio, 0.5));
  transition: transform 260ms var(--ease-out), background-color 180ms ease;
}

.float-bar-whbar[data-band="warn"] {
  background-color: var(--warn-signal);
}

.float-band-marker {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background-color: var(--ink-primary);
  box-shadow: 0 0 0 1px var(--bg-surface);
  opacity: 0.78;
}

.float-band-marker[data-pos="min"] {
  left: 20%;
}

.float-band-marker[data-pos="max"] {
  left: 80%;
}

.float-band-axis {
  position: relative;
  height: 1.25em;
  font-size: 0.72rem;
  color: var(--ink-muted);
}

.float-band-tick {
  position: absolute;
  top: 0;
  white-space: nowrap;
}

.float-band-tick[data-tick="0"] {
  left: 0;
}

.float-band-tick[data-tick="20"] {
  left: 20%;
  transform: translateX(-50%);
}

.float-band-tick[data-tick="80"] {
  left: 80%;
  transform: translateX(-50%);
}

.float-band-tick[data-tick="100"] {
  right: 0;
}

.float-stats-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.75rem;
}

.float-stat {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 0.65rem 0.75rem;
  border-radius: var(--radius-chip);
  border: var(--border-hairline) solid var(--border-subtle);
  background-color: var(--bg-surface);
  min-width: 0;
}

.float-stat-val {
  font-size: 0.92rem;
  font-weight: 600;
  color: var(--ink-primary);
  overflow-wrap: break-word;
  word-break: normal;
}

.fleet-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.75rem;
  margin-bottom: 1.05rem;
}

.fleet-strip-card {
  border: var(--border-hairline) solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  padding: 0.85rem 0.95rem;
  display: flex;
  flex-direction: column;
  gap: 0.42rem;
  min-width: 0;
}

.fleet-strip-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
}

.fleet-strip-name {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--ink-primary);
}

.fleet-strip-desc {
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.42;
  color: var(--ink-muted);
  overflow-wrap: break-word;
  word-break: normal;
}

.mcp-group-label {
  margin: 0.4rem 0 0.1rem;
  font-size: 0.6875rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-muted);
}

.mcp-group-label:first-child {
  margin-top: 0;
}

.mcp-view-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
}

.proof-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 0.75rem;
  margin-bottom: 1.05rem;
}

.proof-card {
  border: var(--border-hairline) solid var(--border-subtle);
  border-radius: var(--radius-inner);
  background-color: var(--bg-well);
  padding: 0.8rem 0.95rem;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  min-width: 0;
}

.proof-card-title {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--ink-primary);
}

.proof-card-meta {
  font-size: 0.76rem;
  color: var(--ink-muted);
  overflow-wrap: anywhere;
}

.onchain-tables-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}

.onchain-tables-grid > * {
  min-width: 0;
}

.mcp-play-grid {
  display: grid;
  grid-template-columns: minmax(240px, 290px) minmax(0, 1fr);
  gap: 1rem;
  align-items: start;
}

.mcp-preset-list {
  display: flex;
  flex-direction: column;
  gap: 0.42rem;
  min-width: 0;
}

.mcp-preset-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.16rem;
  width: 100%;
  padding: 0.58rem 0.78rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-control);
  background-color: var(--bg-well);
  color: var(--ink-primary);
  font-family: var(--font-sans);
  text-align: left;
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  transition: transform 140ms var(--ease-out), border-color 140ms ease, background-color 140ms ease;
}

.mcp-preset-btn:active {
  transform: scale(0.97);
}

.mcp-preset-btn[aria-pressed="true"] {
  border-color: var(--accent);
  background-color: var(--accent-tint);
}

.mcp-preset-name {
  font-family: var(--font-mono);
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--ink-primary);
  overflow-wrap: anywhere;
}

.mcp-preset-desc {
  font-size: 0.74rem;
  color: var(--ink-muted);
  line-height: 1.35;
}

.mcp-stage {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
}

.mcp-controls-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.55rem 0.75rem;
}

.mcp-inline-field {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.78rem;
  color: var(--ink-secondary);
}

.mcp-inline-field .text-input {
  width: auto;
  min-width: 110px;
  min-height: 36px;
  height: auto;
  padding-top: 0.35rem;
  padding-bottom: 0.35rem;
  font-size: 1rem;
}

.mcp-output-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.mcp-pre-scroll {
  max-height: 360px;
  overflow: auto;
}

.cap-table-wrap {
  margin-top: 1rem;
}

/* Single purposeful GPU-only reveal when verdict/replay/simulation updates */
@keyframes assayReveal {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.reveal-update {
  animation: assayReveal 200ms var(--ease-out);
}

/* Strictly pointer-gated hover states (never sticky on touch) */
@media (hover: hover) and (pointer: fine) {
  a:hover {
    color: var(--accent-hover);
  }

  .btn:not(.btn-primary):hover:not(:disabled):not([data-copied="true"]) {
    border-color: var(--border-strong);
    background-color: var(--bg-well);
  }

  .btn-secondary:hover:not(:disabled):not([data-copied="true"]) {
    border-color: var(--border-strong);
    background-color: var(--bg-well);
  }

  #theme-toggle:hover:not(:disabled),
  #refresh-telemetry-btn:hover:not(:disabled),
  .icon-copy-btn:hover:not([data-copied="true"]) {
    border-color: transparent;
    background-color: var(--bg-well);
    color: var(--ink-primary);
  }

  #theme-toggle:hover:not(:disabled) {
    border-color: var(--border-strong);
  }

  .preset-chip:hover:not([aria-pressed="true"]) {
    border-color: var(--border-strong);
    background-color: var(--bg-stripe);
    color: var(--ink-primary);
  }

  .btn.btn-primary:hover:not(:disabled):not([data-copied="true"]) {
    border-color: transparent;
    background-color: var(--action-hover);
    color: var(--action-ink);
  }

  .nav-pill:hover:not([aria-current="page"]) {
    color: var(--ink-primary);
  }

  .mcp-preset-btn:hover:not([aria-pressed="true"]) {
    border-color: var(--border-strong);
    background-color: var(--bg-surface);
  }

  .topo-node:hover .topo-node-box {
    stroke: var(--accent);
  }

  .segmented-btn:hover:not([aria-pressed="true"]):not([aria-selected="true"]) {
    color: var(--ink-primary);
  }

  .data-table tbody tr:hover td {
    background-color: var(--scrim-hairline);
  }
}

/* Reduced motion: remove positional translation & scale; preserve subtle opacity fade */
@media (prefers-reduced-motion: reduce) {
  .btn:active:not(:disabled),
  .segmented-btn:active,
  .icon-copy-btn:active,
  .preset-chip:active,
  .nav-pill:active,
  .mcp-preset-btn:active,
  .topo-node:active {
    transform: none;
  }

  .nf-digit-reel {
    transition: none;
  }

  .segmented-thumb,
  .ruler-active-fill,
  .ruler-headroom-carrier,
  .ruler-headroom-pill,
  .floor-bar-fill {
    transition: none;
  }

  .ruler-needle,
  .ruler-needle-secondary {
    transition: opacity 150ms ease;
  }

  .replay-stepper[data-cascade="true"] .replay-step,
  .replay-stepper[data-cascade="true"] .replay-step-icon,
  .replay-stepper[data-cascade="true"] .replay-step-icon > svg {
    transition-delay: 0ms;
  }

  .replay-step-icon > svg,
  .replay-step[data-state="pending"] .step-ico-pending,
  .replay-step[data-state="running"] .step-ico-running,
  .replay-step[data-state="pass"] .step-ico-pass,
  .replay-step[data-state="fail"] .step-ico-fail,
  .copy-icon-default,
  .copy-icon-done,
  [data-copied="true"] .copy-icon-default,
  [data-copied="true"] .copy-icon-done,
  .theme-icon-moon,
  .theme-icon-sun,
  #theme-toggle[aria-pressed="true"] .theme-icon-moon,
  #theme-toggle[aria-pressed="true"] .theme-icon-sun,
  .decision-icon-allow,
  .decision-icon-revert,
  .decision-stamp[data-decision="allow"] .decision-icon-allow,
  .decision-stamp[data-decision="revert"] .decision-icon-revert {
    transition: opacity 150ms ease;
    transform: none;
    filter: none;
  }

  .live-pulse-dot,
  .is-spinning svg,
  .skeleton-bar,
  .skeleton-block,
  .replay-step[data-state="running"] .step-ico-running,
  .topo-edge-flow {
    animation: none;
  }

  .float-bar-whbar {
    transition: none;
  }

  ::view-transition-old(*),
  ::view-transition-new(*),
  ::view-transition-group(*),
  ::view-transition-old(root),
  ::view-transition-new(root) {
    animation: none;
  }

  @keyframes assayReveal {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .reveal-update {
    animation: assayReveal 150ms ease;
  }
}

/* Touch device minimum 44px target ergonomics */
@media (pointer: coarse) {
  .btn,
  .text-input,
  .segmented-btn,
  .preset-chip,
  .nav-pill,
  .mcp-preset-btn,
  .footer-links a {
    min-height: 44px;
  }

  .btn-icon-only {
    min-width: 44px;
    width: 44px;
    min-height: 44px;
    height: 44px;
  }

  .ens-resolver-bar .text-input,
  .ens-resolver-bar .btn,
  .mcp-inline-field .text-input {
    height: auto;
    min-height: 44px;
  }

  .topo-inspector-links a,
  .footer-links a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
}

/* Responsive breakdown */
@media (max-width: 1040px) {
  .calibration-hero {
    grid-template-columns: 1fr;
  }

  .verdict-column {
    border-right: 0;
    border-bottom: var(--border-hairline) solid var(--border-subtle);
  }
}

@media (max-width: 1120px) {
  .fleet-strip {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 960px) {
  .instrument-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .instrument-col {
    min-width: 0;
  }

  .books-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .book-stat:nth-child(odd) {
    padding-left: 0;
  }

  .book-stat:nth-child(even) {
    border-right: 0;
    padding-right: 0;
  }

  .book-stat:nth-child(1),
  .book-stat:nth-child(2) {
    border-bottom: var(--border-hairline) solid var(--border-subtle);
  }

  .telemetry-strip,
  .agents-meta-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .onchain-top-grid,
  .onchain-tables-grid,
  .topo-layout,
  .mcp-play-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .fleet-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .float-stats-row {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 720px) {
  .topo-svg {
    min-width: 640px;
  }

  .nav-pill,
  #theme-toggle {
    min-height: 44px;
    height: auto;
  }

  .segmented-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    width: 100%;
  }

  .segmented-wrap .segmented-thumb {
    display: none;
  }

  .segmented-wrap .segmented-btn {
    flex: 1 1 calc(50% - 3px);
    min-height: 44px;
    white-space: normal;
    text-align: center;
    line-height: 1.2;
    padding: 0.35rem 0.55rem;
  }

  .segmented-wrap .segmented-btn[aria-pressed="true"],
  .segmented-wrap .segmented-btn[aria-selected="true"] {
    background-color: var(--bg-surface);
    box-shadow: var(--shadow-thumb);
  }
}

@media (max-width: 600px) {
  .segmented-cal {
    grid-template-columns: 1fr 1fr;
  }

  .segmented-cal .segmented-thumb {
    width: calc((100% - 6px) / 2);
    height: calc((100% - 6px) / 2);
    bottom: auto;
    transform: translate3d(calc(var(--seg-col2, 0) * 100%), calc(var(--seg-row2, 0) * 100%), 0);
  }

  .segmented-tabs .segmented-btn {
    font-size: 0.75rem;
    padding: 0 0.45rem;
  }
}

@media (max-width: 560px) {
  .decision-stamp-reason {
    flex-basis: 100%;
    min-block-size: 2lh;
  }

  #sim-result td {
    padding-inline: 0.4rem;
  }

  #sim-result td.num {
    /* Fit a quoted amount and unit without resizing the neighboring metric labels. */
    min-width: 20ch;
  }

  #sim-result td:first-child {
    overflow-wrap: anywhere;
  }

  #sim-in-human {
    display: block;
  }

  .verdict-seal {
    /* Narrower columns wrap the preview badges, verdict summary and gate labels. */
    min-height: max(16.625rem, calc(41rem - 90vw));
  }

  .header-inner {
    gap: 0.5rem 0.5rem;
  }

  .header-nav .nav-pill {
    padding-inline: 0.45rem;
  }

  .brand-mark {
    gap: 0.42rem;
  }

  .brand-hallmark {
    width: 24px;
    height: 24px;
  }

  .brand-wordmark {
    font-size: 1rem;
  }

  .brand-network {
    font-size: 0.75rem;
    gap: 0.35rem;
  }

  #theme-toggle {
    min-height: 44px;
    height: auto;
    padding: 0 0.65rem;
    font-size: 0.78rem;
    gap: 0.3rem;
  }

  .replay-stepper {
    grid-template-columns: 1fr;
  }

  .ens-resolver-bar {
    order: 3;
    flex: 1 1 100%;
    max-width: none;
  }

  .verdict-column,
  .ruler-column {
    padding: 1.15rem;
  }

  .plate-head {
    padding: 1.15rem 1.15rem 0.45rem;
  }

  .plate-body {
    padding: 0.65rem 1.15rem 1.15rem;
  }

  .ruler-stage {
    padding: 0.75rem 0.55rem;
  }

  .ruler-ticks {
    font-size: 0.6875rem;
  }

  .tick-full {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .tick-short {
    display: inline;
  }

  .segmented-tabs .segmented-btn {
    white-space: normal;
    line-height: 1.2;
    text-align: center;
    padding: 0.35rem 0.35rem;
  }

  .agents-hero {
    padding: 1.15rem;
  }

  .agents-meta-strip {
    grid-template-columns: minmax(0, 1fr);
  }

  .mcp-inline-field {
    flex: 1 1 100%;
    justify-content: space-between;
  }

  .mcp-inline-field .text-input {
    flex: 1 1 auto;
    min-width: 0;
    max-width: 210px;
  }

  .fleet-grid,
  .fleet-strip {
    grid-template-columns: minmax(0, 1fr);
  }

  .perm-head {
    align-items: flex-start;
  }

  .kv-row {
    grid-template-columns: 1fr;
    gap: 0.15rem;
  }

  .sim-amount-group {
    grid-template-columns: 1fr;
  }

  .floor-bar-row {
    grid-template-columns: minmax(96px, 118px) minmax(0, 1fr) auto;
  }
}
`;
