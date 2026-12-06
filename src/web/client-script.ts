/**
 * Client-side controller for the Assay Live Instrument page.
 *
 * Responsibilities:
 * - Resolves Assay ENSv2 records on Sepolia starting from the ENS name alone, deduplicating boot calls.
 * - Fetches the latest 5-minute preview snapshot (or a specific `/r/<id>` snapshot) and ledger in parallel.
 * - Renders the Verdict Seal + Vernier Divergence Ruler (0-300 bps) with GPU active fill, headroom pill,
 *   zero-dependency NumberFlow rolling digits, interactive Calibration Inspector, and 30s live polling.
 * - Runs 1-click historical Mirror Node replay (`/v1/verify/:id`) with a 4-step live verification stepper.
 * - Runs interactive Test-a-Trade guard simulations (`/v1/check-trade`) with USD presets and floor comparison.
 * - Drives `Integrate Assay` snippet tabs (`cURL 402`, `x402 Buyer TS`, `Agent Kit v4 Policy`) & animated Copy->Check icons.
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
    activePresetUsd: null,
    shadowTradesOnly: false,
    ledger: null,
    calibrationPreset: 'live',
    integrateTab: 'curl',
    lastGaugeKey: '',
  };

  var hydrated = {
    ens: false,
    sim: false,
  };

  var bootSeq = 0;
  var activeController = null;
  var inFlightEnsName = null;
  var simSeq = 0;
  var simController = null;
  var replaySeq = 0;
  var replayController = null;
  var pollSeq = 0;
  var pollController = null;
  var lastTelemetryAtMs = 0;
  var pollTimer = null;
  var booted = false;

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

  var CALIBRATION_PRESETS = {
    120: {
      gapBps: 120,
      status: 'warn',
      word: 'WARN',
      reason: 'GAP_WARN',
      summary: 'Previewing 120 bps divergence: exceeds the 100 bps warn threshold while remaining under the 150 bps guard cutoff.',
    },
    180: {
      gapBps: 180,
      status: 'halt',
      word: 'REVERT',
      reason: 'GUARD_CUTOFF',
      summary: 'Previewing 180 bps divergence: inside the 100 to 250 bps warn band, yet past the 150 bps AssayGuard cutoff so swaps revert.',
    },
    265: {
      gapBps: 265,
      status: 'halt',
      word: 'HALT',
      reason: 'GAP_HALT',
      summary: 'Previewing 265 bps divergence: exceeds the 250 bps halt limit. Both trading decisions and AssayGuard block swaps.',
    },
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

  var DECISION_ICON_PAIR_HTML =
    '<span class="decision-icon-pair" aria-hidden="true">' +
      '<svg class="btn-svg decision-icon-allow" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M8 1.75 13 3.75v4c0 3.1-2.1 5.45-5 6.5-2.9-1.05-5-3.4-5-6.5v-4L8 1.75Z" />' +
        '<path d="M5.75 8.15 7.25 9.65 10.5 6.4" />' +
      '</svg>' +
      '<svg class="btn-svg decision-icon-revert" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M8 1.75 13 3.75v4c0 3.1-2.1 5.45-5 6.5-2.9-1.05-5-3.4-5-6.5v-4L8 1.75Z" />' +
        '<path d="M8 5.4v3.2" />' +
        '<path d="M8 10.9h.01" />' +
      '</svg>' +
    '</span>';

  var STEP_ICON_PAIR_HTML =
    '<span class="replay-step-icon" aria-hidden="true">' +
      '<svg class="step-ico-pending" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
        '<circle cx="7" cy="7" r="2.75" fill="currentColor" opacity="0.55" />' +
      '</svg>' +
      '<svg class="step-ico-running" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
        '<circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.6" stroke-dasharray="16 8" />' +
      '</svg>' +
      '<svg class="step-ico-pass" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
        '<path d="M3 7.4 5.7 10.1 11.2 4.3" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" />' +
      '</svg>' +
      '<svg class="step-ico-fail" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
        '<path d="M4.2 4.2 9.8 9.8M9.8 4.2 4.2 9.8" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" />' +
      '</svg>' +
    '</span>';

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

  function fmtShortTime(sec) {
    if (!sec) return 'N/A';
    var d = new Date(Number(sec) * 1000);
    return d.toISOString().slice(11, 19) + ' UTC';
  }

  function fmtAge(sec) {
    if (!sec) return '';
    var delta = Math.max(0, Math.floor(Date.now() / 1000) - Number(sec));
    if (delta < 60) return delta + 's ago';
    if (delta < 3600) return Math.floor(delta / 60) + 'm ago';
    return (delta / 3600).toFixed(1) + 'h ago';
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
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

  function pulseReveal(el) {
    if (!el) return;
    if (el._revealAnim && typeof el._revealAnim.cancel === 'function') {
      el._revealAnim.cancel();
    }
    if (typeof el.animate === 'function') {
      var reduced = prefersReducedMotion();
      var keyframes = reduced
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: 'translateY(4px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ];
      var timing = reduced
        ? { duration: 150, easing: 'ease' }
        : { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' };
      el._revealAnim = el.animate(keyframes, timing);
    }
  }

  function setButtonBusy(btn, busy, labelText) {
    if (!btn) return;
    btn.disabled = Boolean(busy);
    if (busy) {
      btn.setAttribute('aria-busy', 'true');
    } else {
      btn.removeAttribute('aria-busy');
    }
    if (labelText != null) {
      var lbl = btn.querySelector('.btn-label');
      if (lbl) {
        lbl.textContent = labelText;
      } else {
        btn.textContent = labelText;
      }
    }
  }

  /* Sliding Segmented Control Helper */
  function setSegmentedIndex(container, idx, activeAttr, opts) {
    if (!container) return;
    var attr = activeAttr || 'aria-pressed';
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
    container.style.setProperty('--seg-col2', String(clamped % 2));
    container.style.setProperty('--seg-row2', String(Math.floor(clamped / 2)));
    for (var i = 0; i < buttons.length; i++) {
      var isActive = i === clamped;
      buttons[i].setAttribute(attr, String(isActive));
      if (attr === 'aria-selected') {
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

  /* Zero-dependency NumberFlow-style Vertical Rolling Digit Engine */
  function createDigitSlotElement(initialDigit) {
    var dStr = String(initialDigit || '0');
    var slot = document.createElement('span');
    slot.className = 'nf-digit-slot';
    slot.dataset.nfDigit = dStr;
    slot.style.setProperty('--nf-d', dStr);
    slot.style.setProperty('--nf-i', '0');

    var reel = document.createElement('span');
    reel.className = 'nf-digit-reel';
    reel.setAttribute('aria-hidden', 'true');

    for (var d = 0; d <= 9; d++) {
      var cell = document.createElement('span');
      cell.className = 'nf-digit-cell';
      cell.textContent = String(d);
      reel.appendChild(cell);
    }

    slot.appendChild(reel);
    return slot;
  }

  function renderRollingNumber(el, formattedText) {
    if (!el) return;
    var text = formattedText == null ? '' : String(formattedText);
    if (el.dataset.nfText === text) return;

    el.dataset.nfText = text;
    el.setAttribute('aria-label', text);

    if (!/\\d/.test(text)) {
      el.classList.remove('nf-value');
      el.removeAttribute('data-nf-pattern');
      el.textContent = text;
      return;
    }

    var patternParts = [];
    var digits = [];
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch >= '0' && ch <= '9') {
        patternParts.push('D');
        digits.push(ch);
      } else {
        patternParts.push('S' + ch);
      }
    }
    var pattern = patternParts.join('');
    var existingSlots = el.querySelectorAll('.nf-digit-slot');

    if (el.dataset.nfPattern === pattern && existingSlots.length === digits.length) {
      var srExisting = el.querySelector('.nf-sr');
      if (srExisting) srExisting.textContent = text;
      var changedOrder = 0;
      for (var j = 0; j < existingSlots.length; j++) {
        if (existingSlots[j].dataset.nfDigit !== digits[j]) {
          existingSlots[j].dataset.nfDigit = digits[j];
          existingSlots[j].style.setProperty('--nf-i', String(changedOrder));
          existingSlots[j].style.setProperty('--nf-d', digits[j]);
          changedOrder++;
        }
      }
      return;
    }

    var oldDigits = [];
    for (var m = 0; m < existingSlots.length; m++) {
      oldDigits.push(existingSlots[m].dataset.nfDigit || existingSlots[m].style.getPropertyValue('--nf-d') || '0');
    }
    var hadPriorDigits = oldDigits.length > 0;

    var srSpan = document.createElement('span');
    srSpan.className = 'sr-only nf-sr';
    srSpan.textContent = text;

    var visual = document.createElement('span');
    visual.className = 'nf-visual';
    visual.setAttribute('aria-hidden', 'true');

    var staticBuf = '';
    var digitCursor = 0;
    var reduced = prefersReducedMotion();

    function flushStatic() {
      if (!staticBuf) return;
      var s = document.createElement('span');
      s.className = 'nf-static';
      s.textContent = staticBuf;
      visual.appendChild(s);
      staticBuf = '';
    }

    for (var p = 0; p < text.length; p++) {
      var c = text.charAt(p);
      if (c >= '0' && c <= '9') {
        flushStatic();
        var startDigit = c;
        if (hadPriorDigits && !reduced) {
          var rightIdx = oldDigits.length - (digits.length - digitCursor);
          startDigit = rightIdx >= 0 && rightIdx < oldDigits.length ? oldDigits[rightIdx] : '0';
        }
        var slotEl = createDigitSlotElement(startDigit);
        slotEl.style.setProperty('--nf-i', '0');
        visual.appendChild(slotEl);
        digitCursor++;
      } else {
        staticBuf += c;
      }
    }
    flushStatic();

    el.classList.add('nf-value');
    el.dataset.nfPattern = pattern;
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
    el.appendChild(srSpan);
    el.appendChild(visual);

    if (hadPriorDigits && !reduced && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          if (el.dataset.nfText !== text) return;
          var slots = el.querySelectorAll('.nf-digit-slot');
          var order = 0;
          for (var k = 0; k < slots.length; k++) {
            if (slots[k].dataset.nfDigit !== digits[k]) {
              slots[k].dataset.nfDigit = digits[k];
              slots[k].style.setProperty('--nf-i', String(order));
              slots[k].style.setProperty('--nf-d', digits[k]);
              order++;
            }
          }
        });
      });
    }
  }

  /* Clipboard + animated Copy -> Check feedback with execCommand fallback */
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
      var announceLabel = doneLabel || ('Copied ' + rawAria);
      announceStatus(announceLabel);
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

  /* Theme toggle with transition-suppression guard & View Transitions API */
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
        if (label) {
          label.textContent = isDark ? 'Daylight mode' : 'Dark mode';
        }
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

        if (!prefersReducedMotion() && typeof document.startViewTransition === 'function') {
          try {
            var vt = document.startViewTransition(commit);
            if (vt && vt.finished && typeof vt.finished.finally === 'function') {
              vt.finished.finally(releaseGuard);
              return;
            }
          } catch (_vtErr) {
            commit();
            releaseGuard();
            return;
          }
        }

        commit();
        releaseGuard();
      });
    }
  }

  /* Render Panel: ENS Identity & Fleet Trace */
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
    var signerSuffix = ens.signerAddress ? '' : (effectiveSigner ? '(local fallback)' : '');
    var effectiveTopic = ens.hcsTopic || bootstrap.hcsTopicId || null;
    var topicSuffix = ens.hcsTopic ? '' : (effectiveTopic ? '(local fallback)' : '');
    var effectiveEndpoint = ens.endpointWeb || ((bootstrap.publicBaseUrl || '') + '/v1/integrity/HBAR');
    var endpointSuffix = ens.endpointWeb ? '' : '(local fallback)';
    var effectiveMcp = ens.endpointMcp || ((bootstrap.publicBaseUrl || '') + '/mcp');
    var mcpSuffix = ens.endpointMcp ? '' : '(local fallback)';

    var rows = [
      ['ENS name', '<span class="mono">' + esc(ens.name) + '</span> (Sepolia ENSv2)'],
      [
        'Referee signer (coin 60)',
        effectiveSigner
          ? renderMonoCopyRow(effectiveSigner, effectiveSigner, 'Copy referee signer address', signerSuffix)
          : 'Unconfigured',
      ],
      [
        'Trader Hedera EVM',
        ens.hederaAccountEvm
          ? renderMonoCopyRow(ens.hederaAccountEvm, ens.hederaAccountEvm, 'Copy trader EVM address', '')
          : (bootstrap.traderAccountId
            ? renderMonoCopyRow(bootstrap.traderAccountId, bootstrap.traderAccountId, 'Copy trader account ID', '(local fallback)')
            : 'Not set'),
      ],
      ['Paid x402 endpoint', renderMonoCopyRow(effectiveEndpoint, effectiveEndpoint, 'Copy x402 endpoint URL', endpointSuffix)],
      ['MCP endpoint', renderMonoCopyRow(effectiveMcp, effectiveMcp, 'Copy MCP endpoint URL', mcpSuffix)],
      [
        'HCS ledger topic',
        effectiveTopic
          ? renderMonoCopyRow(effectiveTopic, effectiveTopic, 'Copy HCS topic ID', topicSuffix)
          : 'Not set',
      ],
      [
        'ERC-8004 link',
        ens.agentRegistration
          ? renderMonoCopyRow(ens.agentRegistration, ens.agentRegistration, 'Copy ERC-8004 registration link', '')
          : 'Pending testnet registration',
      ],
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
          '<div class="fleet-node-name mono" title="' + esc(ref.name) + '">' + esc(ref.name) + '</div>' +
          '<div class="fleet-node-role">Price referee - EIP-712 signer and x402 seller</div>' +
          '<div class="fleet-node-meta fleet-meta-copy"><span class="fleet-meta-label">Signer:</span>' +
            (ref.ethAddress ? renderMonoCopyRow(shortHex(ref.ethAddress, 10, 6), ref.ethAddress, 'Copy referee subname signer', '') : '<span class="mono">Unregistered</span>') +
          '</div>' +
          '<div class="fleet-node-meta">Status: <span class="mono">' + esc(ref.status || 'Not set') + '</span></div>' +
          '<div class="fleet-node-meta">EAC scope: <span class="mono">agent-status only</span></div>' +
          '<div class="fleet-node-meta">ERC-8004: <a href="/.well-known/erc8004-registration.json" target="_blank" rel="noopener noreferrer"><span class="mono">' +
            esc(ens.agentRegistration ? shortHex(ens.agentRegistration, 12, 8) : 'Metadata JSON') +
          '</span></a></div>' +
          '<div class="fleet-node-meta">Last action: <span id="fleet-referee-last" class="mono">Awaiting telemetry</span></div>' +
        '</div>' +
        '<div class="fleet-node">' +
          '<div class="fleet-node-name mono" title="' + esc(trd.name) + '">' + esc(trd.name) + '</div>' +
          '<div class="fleet-node-role">Treasury operator - Guarded SaucerSwap trader</div>' +
          '<div class="fleet-node-meta fleet-meta-copy"><span class="fleet-meta-label">Hedera EVM:</span>' +
            (trd.hederaAddress ? renderMonoCopyRow(shortHex(trd.hederaAddress, 10, 6), trd.hederaAddress, 'Copy trader subname EVM address', '') : '<span class="mono">Unregistered</span>') +
          '</div>' +
          '<div class="fleet-node-meta">Status: <span class="mono">' + esc(trd.status || 'Not set') + '</span></div>' +
          '<div class="fleet-node-meta">EAC scope: <span class="mono">agent-status only</span></div>' +
          '<div class="fleet-node-meta">Guard cap: <span class="mono">$10/trade, $30/24h, &lt;= 150 bps</span></div>' +
          '<div class="fleet-node-meta">Last action: <span id="fleet-trader-last" class="mono">Awaiting telemetry</span></div>' +
        '</div>' +
      '</div>';

    var errHtml = '';
    if (ens.errors && ens.errors.length > 0) {
      errHtml = '<p class="plate-note" style="margin-top:0.75rem;">Resolver diagnostics: ' + esc(ens.errors.slice(0, 2).join('; ')) + '</p>';
    }

    container.innerHTML = fallbackBanner + dlHtml + fleetHtml + errHtml;
    updateFleetLiveActions();
    if (hydrated.ens) {
      pulseReveal(container);
    } else {
      hydrated.ens = true;
    }
  }

  function updateFleetLiveActions() {
    var refLast = $('fleet-referee-last');
    var trdLast = $('fleet-trader-last');
    var events = state.ledger && Array.isArray(state.ledger.recentEvents) ? state.ledger.recentEvents : [];
    var decisions = state.ledger && Array.isArray(state.ledger.shadowDecisions) ? state.ledger.shadowDecisions : [];

    if (refLast) {
      var revEv = events.find(function (ev) { return ev && ev.type === 'rev'; });
      if (revEv) {
        var amt = revEv.payload && revEv.payload.amountUsd != null ? fmtUsd(revEv.payload.amountUsd) : '$0.01';
        var revAge = fmtAge(revEv.ts);
        refLast.textContent = 'Sold verdict (' + amt + (revAge ? (', ' + revAge) : '') + ')';
      } else if (state.snapshot) {
        var snapAge = fmtAge(state.snapshot.ts);
        refLast.textContent = 'Signed ' + String(state.snapshot.id) + ' (' + String(state.snapshot.status || 'ok').toUpperCase() + (snapAge ? (', ' + snapAge) : '') + ')';
      } else {
        refLast.textContent = 'Awaiting snapshot';
      }
    }

    if (trdLast) {
      var latestDec = decisions[0];
      if (latestDec) {
        var act = String(latestDec.finalAction || latestDec.proposedAction || 'hold').toUpperCase();
        var why = (latestDec.clampReasons && latestDec.clampReasons[0]) || latestDec.snapshotReason || 'OK';
        var decAge = fmtAge(latestDec.ts);
        trdLast.textContent = act + ' (' + String(why) + (decAge ? (', ' + decAge) : '') + ')';
      } else {
        var trdEv = events.find(function (ev) { return ev && (ev.type === 'decision' || ev.type === 'beat'); });
        if (trdEv) {
          var trdEvAge = fmtAge(trdEv.ts);
          trdLast.textContent = String(trdEv.type).toUpperCase() + (trdEvAge ? (' (' + trdEvAge + ')') : '');
        } else {
          trdLast.textContent = 'Idle (shadow loop)';
        }
      }
    }
  }

  /* Update Gauge, Verdict, x402 Price Pill, and 3-Gate Strip */
  function applyGaugeDisplay(opts) {
    var statusKey = opts.statusKey || 'halt';
    var reasonCode = opts.reason || 'UNKNOWN';
    var gapPrimary = Number(opts.gapOraclePool || 0);
    var needleStatus = opts.needleStatus || statusKey;
    var wordText = opts.word || statusKey.toUpperCase();
    var summaryText = opts.summary || 'Calibration reading loaded from signed snapshot.';
    var gaugeKey = [
      statusKey,
      needleStatus,
      wordText,
      reasonCode,
      summaryText,
      String(gapPrimary),
      opts.isPreview ? '1' : '0',
    ].join('|');

    if (state.lastGaugeKey === gaugeKey) return;
    state.lastGaugeKey = gaugeKey;

    var seal = $('verdict-seal');
    var word = $('verdict-word');
    var reason = $('verdict-reason');
    var summary = $('verdict-summary');
    var previewTag = $('calibration-preview-tag');
    var pricePill = $('x402-price-pill');
    var gateOracle = $('gate-oracle');
    var gateBounds = $('gate-bounds');
    var gateGuard = $('gate-guard');

    if (seal) seal.dataset.status = statusKey;
    if (document.body) document.body.dataset.verdict = statusKey;
    if (word) word.textContent = wordText;
    if (reason) {
      reason.textContent = reasonCode;
      if (reasonCode === wordText) {
        reason.setAttribute('hidden', '');
      } else {
        reason.removeAttribute('hidden');
      }
    }
    if (summary) summary.textContent = summaryText;
    if (previewTag) {
      if (opts.isPreview) {
        previewTag.removeAttribute('hidden');
      } else {
        previewTag.setAttribute('hidden', '');
      }
    }

    var isSurge = statusKey !== 'ok';
    if (pricePill) {
      pricePill.dataset.tier = isSurge ? 'surge' : 'standard';
      pricePill.textContent = isSurge ? '$0.02 USDC surge' : '$0.01 USDC';
    }

    if (gateOracle) {
      if (reasonCode === 'STALE_ORACLE') {
        gateOracle.dataset.state = 'fail';
        gateOracle.textContent = 'Oracle Stale';
      } else if (reasonCode === 'THIRD_STALE') {
        gateOracle.dataset.state = 'warn';
        gateOracle.textContent = 'Oracle Fresh (Supra stale)';
      } else {
        gateOracle.dataset.state = 'pass';
        gateOracle.textContent = 'Oracle Fresh';
      }
    }

    if (gateBounds) {
      if (reasonCode === 'BOUND_HIT') {
        gateBounds.dataset.state = 'fail';
        gateBounds.textContent = 'Bounds Hit';
      } else {
        gateBounds.dataset.state = 'pass';
        gateBounds.textContent = 'Bounds Clear';
      }
    }

    if (gateGuard) {
      var guardBreached = gapPrimary > 150;
      if (guardBreached && (gapPrimary >= 250 || reasonCode === 'GAP_HALT')) {
        gateGuard.dataset.state = 'fail';
        gateGuard.textContent = 'Guard <= 150 bps: HALT';
      } else if (guardBreached) {
        gateGuard.dataset.state = 'fail';
        gateGuard.textContent = 'Guard <= 150 bps: REVERT GapTooWide';
      } else if (statusKey === 'halt') {
        gateGuard.dataset.state = 'fail';
        gateGuard.textContent = 'Guard <= 150 bps: HALT';
      } else if (statusKey === 'warn') {
        gateGuard.dataset.state = 'warn';
        gateGuard.textContent = 'Guard <= 150 bps: ALLOW';
      } else {
        gateGuard.dataset.state = 'pass';
        gateGuard.textContent = 'Guard <= 150 bps: ALLOW';
      }
    }

    var primaryGapEl = $('ruler-primary-gap');
    var primaryGapNumEl = $('ruler-primary-gap-num');
    if (primaryGapNumEl) {
      renderRollingNumber(primaryGapNumEl, String(gapPrimary));
      if (primaryGapEl) primaryGapEl.setAttribute('aria-label', gapPrimary + ' bps');
    } else {
      renderRollingNumber(primaryGapEl, gapPrimary + ' bps');
    }

    var pctPrimary = Math.max(0, Math.min(100, (gapPrimary / 300) * 100));

    var primaryNeedle = $('ruler-needle-primary');
    if (primaryNeedle) {
      primaryNeedle.dataset.status = needleStatus;
      primaryNeedle.style.transform = 'translateX(' + pctPrimary.toFixed(2) + '%)';
    }

    var activeFill = $('ruler-active-fill');
    if (activeFill) {
      activeFill.dataset.status = needleStatus;
      activeFill.style.transform = 'scaleX(' + (pctPrimary / 100).toFixed(4) + ')';
    }

    var carrier = $('ruler-headroom-carrier');
    var pill = $('ruler-headroom-pill');
    if (carrier) {
      carrier.style.transform = 'translateX(' + pctPrimary.toFixed(2) + '%)';
    }
    if (pill) {
      pill.dataset.status = needleStatus;
      pill.style.transform = 'translateX(-' + pctPrimary.toFixed(2) + '%)';
      if (gapPrimary <= 150) {
        pill.textContent = (150 - gapPrimary) + ' bps under guard cutoff';
      } else {
        pill.textContent = (gapPrimary - 150) + ' bps over guard cutoff';
      }
    }

    var primaryLegend = $('legend-primary-gap');
    if (primaryLegend) {
      primaryLegend.textContent = (opts.isPreview ? 'Calibration preview gap: ' : 'Chainlink vs 30m TWAP: ') + gapPrimary + ' bps';
    }
  }

  function applyCalibrationPreset(presetKey, opts) {
    state.calibrationPreset = presetKey;
    var seg = $('calibration-segmented');
    var idx = presetKey === 'live' ? 0 : (presetKey === '120' ? 1 : (presetKey === '180' ? 2 : 3));
    setSegmentedIndex(seg, idx, 'aria-pressed', opts);

    if (presetKey === 'live') {
      if (state.snapshot) {
        var snap = state.snapshot;
        var gapOraclePool = snap.gapBps ? Number(snap.gapBps.oraclePool) : 0;
        var liveStatus = snap.status || 'halt';
        applyGaugeDisplay({
          statusKey: liveStatus,
          needleStatus: gapOraclePool > 150 ? 'halt' : liveStatus,
          word: liveStatus.toUpperCase(),
          reason: snap.reason || 'UNKNOWN',
          summary: REASON_COPY[snap.reason] || 'Calibration reading loaded from signed snapshot.',
          gapOraclePool: gapOraclePool,
          isPreview: false,
        });
      }
      return;
    }

    var preset = CALIBRATION_PRESETS[presetKey];
    if (!preset) return;
    applyGaugeDisplay({
      statusKey: preset.status,
      needleStatus: preset.gapBps > 150 ? 'halt' : preset.status,
      word: preset.word,
      reason: preset.reason,
      summary: preset.summary,
      gapOraclePool: preset.gapBps,
      isPreview: true,
    });
  }

  /* Render Hero: Verdict Seal + Vernier Divergence Ruler */
  function renderHeroSnapshot(snap) {
    var statusKey = snap.status || 'halt';
    var gapOraclePool = snap.gapBps ? Number(snap.gapBps.oraclePool) : 0;
    var gapOracleThird = snap.gapBps && snap.gapBps.oracleThird != null ? Number(snap.gapBps.oracleThird) : null;

    if (state.calibrationPreset === 'live') {
      applyGaugeDisplay({
        statusKey: statusKey,
        needleStatus: gapOraclePool > 150 ? 'halt' : statusKey,
        word: statusKey.toUpperCase(),
        reason: snap.reason || 'UNKNOWN',
        summary: REASON_COPY[snap.reason] || 'Calibration reading loaded from signed snapshot.',
        gapOraclePool: gapOraclePool,
        isPreview: false,
      });
    }

    // Source price matrix with NumberFlow rolling digits
    var clPrice = $('price-chainlink');
    var clMeta = $('meta-chainlink');
    var poolPrice = $('price-twap');
    var poolMeta = $('meta-twap');
    var thirdPrice = $('price-third');
    var thirdMeta = $('meta-third');

    renderRollingNumber(clPrice, fmtPrice(snap.oracle && snap.oracle.priceUsdc));
    if (clMeta && snap.oracle && snap.oracle.hbarUsd) {
      var hbarAge = fmtAge(snap.oracle.hbarUsd.updatedAt);
      var usdcAge = fmtAge(snap.oracle.usdcUsd && snap.oracle.usdcUsd.updatedAt);
      clMeta.textContent =
        'HBAR/USD ' + (hbarAge ? ('updated ' + hbarAge) : 'timestamp pending') +
        ', USDC/USD ' + (usdcAge || 'timestamp pending');
    }

    renderRollingNumber(poolPrice, fmtPrice(snap.pool && snap.pool.twap));
    if (poolMeta && snap.pool) {
      poolMeta.textContent = 'Pool ' + snap.pool.id + ', slot0 spot ' + fmtPrice(snap.pool.spot);
    }

    if (snap.third && snap.third.price) {
      renderRollingNumber(thirdPrice, fmtPrice(snap.third.price));
      if (thirdMeta) thirdMeta.textContent = snap.third.source + ' pair ' + snap.third.pairId + ', ' + fmtAge(snap.third.time);
    } else {
      renderRollingNumber(thirdPrice, 'Inactive');
      if (thirdMeta) thirdMeta.textContent = 'Running in verified 2-source mode';
    }

    // Secondary Supra needle on ruler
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

    // Telemetry strip & /r/:id banner block
    var elId = $('meta-snapshot-id');
    var elBlock = $('meta-block');
    var elWindow = $('meta-window');
    var elTs = $('meta-ts');
    var bannerBlock = $('banner-replay-block');
    if (elId) elId.textContent = snap.id || 'N/A';
    if (elBlock) elBlock.textContent = snap.pool ? String(snap.pool.block) : 'N/A';
    if (bannerBlock) bannerBlock.textContent = snap.pool ? String(snap.pool.block) : 'N/A';
    if (elWindow) elWindow.textContent = snap.pool ? (snap.pool.windowSec + 's TWAP') : '1800s TWAP';
    if (elTs) {
      elTs.textContent = fmtShortTime(snap.ts);
      elTs.setAttribute('title', fmtTime(snap.ts));
    }

    renderProofPanel(snap);
  }

  /* Render Panel: Cryptographic Proof & Shareable Replay */
  function renderProofPanel(snap) {
    var proofMeta = $('proof-meta');
    var replayBtn = $('replay-btn');
    var shareLink = $('share-replay-link');
    var copyBtn = $('copy-replay-btn');

    if (!proofMeta) return;

    var expectedSigner = getExpectedSigner();
    var fromEns = Boolean(state.ens && state.ens.signerAddress);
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

    var proofKey = [
      snap.id || '',
      snap.historical ? '1' : '0',
      snap.pool ? String(snap.pool.block) : '',
      snap.digest || '',
      snap.signer || '',
      expectedSigner || '',
      fromEns ? '1' : '0',
    ].join('|');

    if (proofMeta.dataset.renderKey === proofKey) return;
    proofMeta.dataset.renderKey = proofKey;

    var signerMatchHtml = '<span class="badge">Unverified (no ENS signer)</span>';
    if (expectedSigner && snap.signer) {
      var matches = expectedSigner.toLowerCase() === snap.signer.toLowerCase();
      if (matches) {
        signerMatchHtml = '<span class="badge badge-ok">' + (fromEns ? 'Matches ENS signer' : 'Matches local fallback signer') + '</span>';
      } else {
        signerMatchHtml = '<span class="badge badge-halt">Mismatch vs ' + esc(shortHex(expectedSigner, 8, 6)) + '</span>';
      }
    }

    proofMeta.innerHTML =
      '<dl class="kv-list">' +
        '<div class="kv-row"><dt>Snapshot ID</dt><dd class="mono">' + esc(snap.id) + (snap.historical ? ' (5-minute preview)' : '') + '</dd></div>' +
        '<div class="kv-row"><dt>Mirror Node block</dt><dd class="mono">' + esc(snap.pool ? snap.pool.block : 'N/A') + '</dd></div>' +
        '<div class="kv-row"><dt>EIP-712 digest</dt><dd>' + renderMonoCopyRow(shortHex(snap.digest, 16, 12), snap.digest, 'Copy EIP-712 digest', '') + '</dd></div>' +
        '<div class="kv-row"><dt>Snapshot signer</dt><dd>' + renderMonoCopyRow(shortHex(snap.signer, 12, 8), snap.signer, 'Copy snapshot signer address', '') + '</dd></div>' +
        '<div class="kv-row"><dt>Signer check</dt><dd>' + signerMatchHtml + '</dd></div>' +
      '</dl>';
  }

  var STEP_STATE_LABELS = {
    pending: 'Pending',
    running: 'In progress',
    pass: 'Passed',
    fail: 'Failed',
  };

  /* 4-Step Live Verification Stepper Builder & In-Place Cascade Morpher */
  function buildReplayStepperHtml(steps, cascade) {
    return (
      '<div class="replay-stepper" role="list" aria-label="Historical replay verification steps" data-cascade="' + (cascade ? 'true' : 'false') + '">' +
        steps.map(function (st, idx) {
          var srLabel = STEP_STATE_LABELS[st.state] || st.state;
          return (
            '<div class="replay-step" role="listitem" data-step-index="' + idx + '" data-state="' + esc(st.state) + '" style="--step-i: ' + idx + ';">' +
              '<div class="replay-step-head">' +
                STEP_ICON_PAIR_HTML +
                '<span class="replay-step-title">' + esc(st.title) + '</span>' +
                '<span class="sr-only replay-step-sr"> (' + esc(srLabel) + ')</span>' +
              '</div>' +
              '<span class="replay-step-meta mono" title="' + esc(st.meta) + '">' + esc(st.meta) + '</span>' +
            '</div>'
          );
        }).join('') +
      '</div>'
    );
  }

  function mountReplayView(out, steps, detailsHtml, cascade, animateDetails) {
    if (!out) return;
    var stepper = out.querySelector('.replay-stepper');
    var details = out.querySelector('.replay-details');
    var nodes = stepper ? stepper.querySelectorAll('.replay-step') : null;

    if (stepper && details && nodes && nodes.length === steps.length) {
      stepper.dataset.cascade = cascade ? 'true' : 'false';
      for (var i = 0; i < steps.length; i++) {
        nodes[i].dataset.state = steps[i].state;
        var srEl = nodes[i].querySelector('.replay-step-sr');
        if (srEl) {
          srEl.textContent = ' (' + (STEP_STATE_LABELS[steps[i].state] || steps[i].state) + ')';
        }
        var metaEl = nodes[i].querySelector('.replay-step-meta');
        if (metaEl) {
          metaEl.textContent = steps[i].meta;
          metaEl.setAttribute('title', steps[i].meta);
        }
      }
      details.innerHTML = detailsHtml;
      if (animateDetails) pulseReveal(details);
      return;
    }

    out.innerHTML =
      '<div class="replay-shell">' +
        buildReplayStepperHtml(steps, cascade) +
        '<div class="replay-details">' + detailsHtml + '</div>' +
      '</div>';
    if (animateDetails) {
      pulseReveal(out.querySelector('.replay-details'));
    }
  }

  /* Execute 1-click historical replay at snapshot block */
  async function runReplay(snapshotId) {
    var out = $('replay-result');
    var btn = $('replay-btn');
    if (!snapshotId) return null;

    if (replayController) {
      replayController.abort();
    }
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    replayController = controller;
    replaySeq += 1;
    var mySeq = replaySeq;

    setButtonBusy(btn, true);
    if (out) {
      if (out.querySelector('.replay-shell')) {
        out.style.minHeight = out.getBoundingClientRect().height + 'px';
      }
      mountReplayView(
        out,
        [
          { title: '1. EIP-712 digest & signer', state: 'running', meta: 'Recovering signer' },
          { title: '2. Mirror Node block read', state: 'running', meta: 'Reading block state' },
          { title: '3. Cross-rate & TWAP recompute', state: 'pending', meta: 'Awaiting block reads' },
          { title: '4. Verdict match', state: 'pending', meta: 'Awaiting recompute' },
        ],
        '<div class="notice">Replaying… Querying Hedera Mirror Node historical state at snapshot block.</div>',
        false,
        false,
      );
    }

    try {
      var expected = getExpectedSigner();
      var url = '/v1/verify/' + encodeURIComponent(snapshotId) +
        (expected ? ('?expectedSigner=' + encodeURIComponent(expected)) : '');
      var result = await fetchJson(url, controller ? { signal: controller.signal } : undefined);
      if (mySeq !== replaySeq) return null;
      state.replay = result;
      renderReplayResult(result, state.snapshot);
      return result;
    } catch (err) {
      if (mySeq !== replaySeq || (err && err.name === 'AbortError')) return null;
      if (out) {
        mountReplayView(
          out,
          [
            { title: '1. EIP-712 digest & signer', state: 'fail', meta: 'Aborted' },
            { title: '2. Mirror Node block read', state: 'fail', meta: err.message },
            { title: '3. Cross-rate & TWAP recompute', state: 'fail', meta: 'Skipped' },
            { title: '4. Verdict match', state: 'fail', meta: 'Failed' },
          ],
          '<div class="notice notice-halt">Replay failed: ' + esc(err.message) + '</div>',
          true,
          true,
        );
      }
      return null;
    } finally {
      if (mySeq === replaySeq) {
        replayController = null;
        if (out) out.style.minHeight = '';
        setButtonBusy(btn, false, 'Replay at block');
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

    var sigStepPass = Boolean(res.signatureValid) && (res.signerMatchesExpected !== false);
    var blockStepPass = res.replayedOraclePriceUsdc != null;
    var recomputeStepPass = res.replayedOraclePriceUsdc != null && res.replayedTwapPriceUsdc != null && res.replayedGapOraclePoolBps != null;
    var matchStepPass = Boolean(res.verified);

    var steps = [
      {
        title: '1. EIP-712 digest & signer',
        state: sigStepPass ? 'pass' : 'fail',
        meta: sigStepPass ? shortHex(res.recoveredSigner, 8, 6) : 'Signer mismatch',
      },
      {
        title: '2. Mirror Node block read',
        state: blockStepPass ? 'pass' : 'fail',
        meta: 'Block ' + String(res.block || 'N/A'),
      },
      {
        title: '3. Cross-rate & TWAP recompute',
        state: recomputeStepPass ? 'pass' : 'fail',
        meta: recomputeStepPass ? (res.replayedGapOraclePoolBps + ' bps recomputed') : 'Read unavailable',
      },
      {
        title: '4. Verdict match',
        state: matchStepPass ? 'pass' : 'fail',
        meta: matchStepPass ? ('Delta ' + (res.gapDeltaBps != null ? res.gapDeltaBps : 0) + ' bps') : 'Diverged',
      },
    ];

    var detailsHtml =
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

    mountReplayView(out, steps, detailsHtml, true, true);
  }

  /* Execute Test-a-Trade Guard Simulator */
  function getOracleUnitPrices() {
    var snap = state.snapshot;
    var hbarUsd = 0;
    if (snap && snap.oracle && snap.oracle.hbarUsd && snap.oracle.hbarUsd.answer != null) {
      var rawHbar = Number(snap.oracle.hbarUsd.answer) / 1e8;
      if (Number.isFinite(rawHbar) && rawHbar > 0) hbarUsd = rawHbar;
    }
    if (!hbarUsd && snap && snap.oracle && snap.oracle.priceUsdc) {
      var oracleUsdc = Number(snap.oracle.priceUsdc);
      if (Number.isFinite(oracleUsdc) && oracleUsdc > 0) hbarUsd = oracleUsdc;
    }
    if (!hbarUsd && snap && snap.pool && snap.pool.spot) {
      var spot = Number(snap.pool.spot);
      if (Number.isFinite(spot) && spot > 0) hbarUsd = spot;
    }
    if (!hbarUsd) hbarUsd = 0.05;

    var usdcUsd = 1;
    if (snap && snap.oracle && snap.oracle.usdcUsd && snap.oracle.usdcUsd.answer != null) {
      var rawUsdc = Number(snap.oracle.usdcUsd.answer) / 1e8;
      if (Number.isFinite(rawUsdc) && rawUsdc > 0) usdcUsd = rawUsdc;
    }

    return { hbarUsd: hbarUsd, usdcUsd: usdcUsd };
  }

  function computePresetInputAmount(usd, sellHbar) {
    var prices = getOracleUnitPrices();
    if (!sellHbar) {
      if (prices.usdcUsd <= 1) return usd;
      var usdcAmt = Math.max(0.01, Math.floor((usd / prices.usdcUsd) * 100) / 100);
      if (usdcAmt * prices.usdcUsd > usd && usdcAmt > 0.01) {
        usdcAmt = Math.max(0.01, Math.round((usdcAmt - 0.01) * 100) / 100);
      }
      return usdcAmt;
    }
    var hbarAmt = Math.max(0.01, Math.floor((usd / prices.hbarUsd) * 100) / 100);
    if (hbarAmt * prices.hbarUsd > usd && hbarAmt > 0.01) {
      hbarAmt = Math.max(0.01, Math.round((hbarAmt - 0.01) * 100) / 100);
    }
    return hbarAmt;
  }

  function syncPresetChipsUi() {
    var chips = document.querySelectorAll('.preset-chip[data-usd]');
    for (var i = 0; i < chips.length; i++) {
      var chipUsd = Number(chips[i].getAttribute('data-usd'));
      chips[i].setAttribute('aria-pressed', String(state.activePresetUsd === chipUsd));
    }
  }

  async function runTradeSimulation(sellHbar, amountIn) {
    var out = $('sim-result');
    var btn = $('sim-submit');
    var amt = Number(amountIn);
    if (!Number.isFinite(amt) || amt <= 0) {
      if (out) out.innerHTML = '<div class="notice notice-warn">Enter a positive trade amount to simulate the guard.</div>';
      return null;
    }

    if (simController) {
      simController.abort();
    }
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    simController = controller;
    simSeq += 1;
    var mySeq = simSeq;

    setButtonBusy(btn, true, 'Simulating…');

    try {
      var url = '/v1/check-trade?sellHbar=' + (sellHbar ? 'true' : 'false') + '&amountIn=' + encodeURIComponent(String(amt));
      var result = await fetchJson(url, controller ? { signal: controller.signal } : undefined);
      if (mySeq !== simSeq) return null;
      renderSimulationResult(result);
      return result;
    } catch (err) {
      if (mySeq !== simSeq || (err && err.name === 'AbortError')) return null;
      if (out) {
        out.innerHTML = '<div class="notice notice-halt">Simulation unavailable: ' + esc(err.message) + '</div>';
      }
      return null;
    } finally {
      if (mySeq === simSeq) {
        simController = null;
        setButtonBusy(btn, false, 'Simulate guard');
      }
    }
  }

  function computeRatio(rawStr, expStr) {
    try {
      var num = BigInt(rawStr || '0');
      var den = BigInt(expStr || '0');
      if (den <= 0n || num <= 0n) return 0;
      var scaled = Number((num * 10000n) / den) / 10000;
      return Math.max(0.02, Math.min(1.0, scaled));
    } catch (_e) {
      var nf = Number(rawStr || 0);
      var df = Number(expStr || 0);
      if (!Number.isFinite(nf) || !Number.isFinite(df) || df <= 0) return 0;
      return Math.max(0.02, Math.min(1.0, nf / df));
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

    var qRatio = computeRatio(r.minOutQuoteRaw, r.expectedOutRaw);
    var oRatio = computeRatio(r.oracleFloorRaw, r.expectedOutRaw);
    var eRatio = computeRatio(r.effectiveMinOutRaw, r.expectedOutRaw);
    var oracleBinds = false;
    try {
      oracleBinds = BigInt(r.oracleFloorRaw || '0') > BigInt(r.minOutQuoteRaw || '0');
    } catch (_e) {}

    var expectedText = r.expectedOutHuman + ' ' + outUnit;
    var effectiveText = r.effectiveMinOutHuman + ' ' + outUnit;
    var tradeUsdText = fmtUsd(r.tradeValueUsd);
    var gapText = r.gapBps + ' / ' + r.maxGapBps + ' bps';

    if (!out.querySelector('.sim-live-shell')) {
      out.innerHTML =
        '<div class="sim-live-shell">' +
          '<div id="sim-decision-stamp" class="decision-stamp" data-decision="' + decisionKey + '">' +
            '<span class="decision-stamp-head">' + DECISION_ICON_PAIR_HTML + '<span id="sim-decision-label" class="decision-stamp-label">' + decisionWord + '</span></span>' +
            '<span id="sim-decision-reason" class="decision-stamp-reason">' + esc(reasonText) + '</span>' +
          '</div>' +
          '<div id="sim-floor-compare" class="floor-compare" data-decision="' + decisionKey + '" aria-label="Guard floor comparison">' +
            '<div class="floor-compare-head">' +
              '<span>Guard floor comparison</span>' +
              '<span id="floor-binding-badge" class="badge">' + (oracleBinds ? 'Oracle floor binds' : 'Quote floor binds') + '</span>' +
            '</div>' +
            '<div class="floor-bar-row">' +
              '<span class="floor-bar-label">Spot expected</span>' +
              '<div class="floor-bar-track"><div id="bar-spot" class="floor-bar-fill" data-role="spot" style="transform: scaleX(1);"></div></div>' +
              '<span class="floor-bar-pct mono">100.0%</span>' +
            '</div>' +
            '<div class="floor-bar-row' + (oracleBinds ? '' : ' is-binding') + '" id="bar-row-quote">' +
              '<span class="floor-bar-label">minOutQuote</span>' +
              '<div class="floor-bar-track"><div id="bar-quote" class="floor-bar-fill" data-role="quote" style="transform: scaleX(' + qRatio.toFixed(4) + ');"></div></div>' +
              '<span id="bar-pct-quote" class="floor-bar-pct mono">' + (qRatio * 100).toFixed(1) + '%</span>' +
            '</div>' +
            '<div class="floor-bar-row' + (oracleBinds ? ' is-binding' : '') + '" id="bar-row-oracle">' +
              '<span class="floor-bar-label">Oracle -1.3%</span>' +
              '<div class="floor-bar-track"><div id="bar-oracle" class="floor-bar-fill" data-role="oracle" style="transform: scaleX(' + oRatio.toFixed(4) + ');"></div></div>' +
              '<span id="bar-pct-oracle" class="floor-bar-pct mono">' + (oRatio * 100).toFixed(1) + '%</span>' +
            '</div>' +
            '<div class="floor-bar-row is-binding is-effective">' +
              '<span class="floor-bar-label">Effective max</span>' +
              '<div class="floor-bar-track"><div id="bar-effective" class="floor-bar-fill" data-role="effective" style="transform: scaleX(' + eRatio.toFixed(4) + ');"></div></div>' +
              '<span id="bar-pct-effective" class="floor-bar-pct mono">' + (eRatio * 100).toFixed(1) + '%</span>' +
            '</div>' +
          '</div>' +
          '<div class="data-table-wrap">' +
            '<table class="data-table">' +
              '<tbody>' +
                '<tr><td>Input trade</td><td class="num mono"><span id="sim-in-human">' + esc(r.amountInHuman + ' ' + inUnit) + '</span> (<span id="sim-trade-usd">' + esc(tradeUsdText) + '</span>)</td></tr>' +
                '<tr><td>Gap vs guard limit</td><td id="sim-gap-val" class="num mono">' + esc(gapText) + '</td></tr>' +
                '<tr><td>Spot expected output</td><td id="sim-expected-out" class="num mono">' + esc(expectedText) + '</td></tr>' +
                '<tr><td>Spot slippage floor (minOutQuote)</td><td id="sim-quote-floor" class="num mono">' + esc(fmtRaw(r.minOutQuoteRaw)) + '</td></tr>' +
                '<tr><td>Oracle floor (Chainlink -1.3%)</td><td id="sim-oracle-floor" class="num mono">' + esc(fmtRaw(r.oracleFloorRaw)) + '</td></tr>' +
                '<tr class="highlight-row"><td>Effective floor max(quote, oracle)</td><td id="sim-effective-floor" class="num mono">' + esc(effectiveText) + '</td></tr>' +
              '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>';
    } else {
      var stamp = $('sim-decision-stamp');
      var stampLabel = $('sim-decision-label');
      var stampReason = $('sim-decision-reason');
      if (stamp) stamp.dataset.decision = decisionKey;
      if (stampLabel) stampLabel.textContent = decisionWord;
      if (stampReason) stampReason.textContent = reasonText;

      var floorCompare = $('sim-floor-compare');
      if (floorCompare) floorCompare.dataset.decision = decisionKey;

      var bindBadge = $('floor-binding-badge');
      if (bindBadge) bindBadge.textContent = oracleBinds ? 'Oracle floor binds' : 'Quote floor binds';

      var rowQ = $('bar-row-quote');
      var rowO = $('bar-row-oracle');
      if (rowQ) rowQ.classList.toggle('is-binding', !oracleBinds);
      if (rowO) rowO.classList.toggle('is-binding', oracleBinds);

      var barQ = $('bar-quote');
      var barO = $('bar-oracle');
      var barE = $('bar-effective');
      if (barQ) barQ.style.transform = 'scaleX(' + qRatio.toFixed(4) + ')';
      if (barO) barO.style.transform = 'scaleX(' + oRatio.toFixed(4) + ')';
      if (barE) barE.style.transform = 'scaleX(' + eRatio.toFixed(4) + ')';

      var pctQ = $('bar-pct-quote');
      var pctO = $('bar-pct-oracle');
      var pctE = $('bar-pct-effective');
      if (pctQ) pctQ.textContent = (qRatio * 100).toFixed(1) + '%';
      if (pctO) pctO.textContent = (oRatio * 100).toFixed(1) + '%';
      if (pctE) pctE.textContent = (eRatio * 100).toFixed(1) + '%';

      var inHumanEl = $('sim-in-human');
      var quoteFloorEl = $('sim-quote-floor');
      var oracleFloorEl = $('sim-oracle-floor');
      if (inHumanEl) inHumanEl.textContent = r.amountInHuman + ' ' + inUnit;
      if (quoteFloorEl) quoteFloorEl.textContent = fmtRaw(r.minOutQuoteRaw);
      if (oracleFloorEl) oracleFloorEl.textContent = fmtRaw(r.oracleFloorRaw);
    }

    renderRollingNumber($('sim-trade-usd'), tradeUsdText);
    renderRollingNumber($('sim-gap-val'), gapText);
    renderRollingNumber($('sim-expected-out'), expectedText);
    renderRollingNumber($('sim-effective-floor'), effectiveText);

    if (hydrated.sim) {
      pulseReveal($('sim-decision-stamp'));
    } else {
      hydrated.sim = true;
    }
  }

  /* Render Panel: Clearinghouse Books & Shadow Decisions */
  function renderLedger(ledger) {
    state.ledger = ledger;
    var linksEl = $('ledger-links');
    var eventsEl = $('hcs-events-body');

    renderRollingNumber($('book-rev-val'), fmtUsd(ledger.revenueUsd));
    var revSub = $('book-rev-sub');
    if (revSub) {
      revSub.innerHTML = 'External: <span class="mono">' + esc(fmtUsd(ledger.externalRevenueUsd)) + '</span> (' + esc(ledger.externalPaymentCount) + ' paid)';
    }

    renderRollingNumber($('book-cost-val'), fmtUsd(ledger.costUsd));
    renderRollingNumber($('book-net-val'), fmtUsd(ledger.netUsd));
    var netSub = $('book-net-sub');
    if (netSub) netSub.textContent = 'Total sales: ' + String(ledger.totalPaymentCount);

    renderRollingNumber(
      $('book-runway-val'),
      ledger.runwayDays != null ? (Number(ledger.runwayDays).toFixed(1) + ' d') : 'Tracking',
    );

    if (linksEl) {
      var linksKey = [
        ledger.hcsTopicUrl || '',
        ledger.hcsTopicId || '',
        ledger.guardHashScanUrl || '',
        ledger.guardAddress || '',
        ledger.traderAccountId || '',
      ].join('|');
      if (linksEl.dataset.renderKey !== linksKey) {
        linksEl.dataset.renderKey = linksKey;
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
        linksEl.innerHTML = parts.length > 0 ? parts.join('') : '<span class="plate-note">HCS topic and guard links appear once configured.</span>';
      }
    }

    if (eventsEl) {
      var events = (ledger.recentEvents || []).slice(0, 20);
      var eventsKey = events.length === 0
        ? 'EMPTY'
        : events.map(function (ev) {
            return [ev.id || '', ev.type || '', ev.ts || '', ev.hcsSequence != null ? ev.hcsSequence : '', ev.status || '', ev.hashScanUrl || ''].join(':');
          }).join('|');

      if (eventsEl.dataset.renderKey === eventsKey) {
        if (events.length > 0) {
          var ageCells = eventsEl.querySelectorAll('td.age-cell');
          for (var ai = 0; ai < ageCells.length && ai < events.length; ai++) {
            ageCells[ai].textContent = fmtAge(events[ai].ts);
          }
        }
      } else {
        eventsEl.dataset.renderKey = eventsKey;
        if (events.length === 0) {
          eventsEl.innerHTML =
            '<tr><td colspan="5">' +
              '<div class="empty-state-box">' +
                '<span class="empty-state-dot" aria-hidden="true"></span>' +
                '<div>' +
                  '<span class="empty-state-title">Awaiting first HCS ledger entry</span>' +
                  '<span class="empty-state-sub">Publishes rev, cost, decision, and hourly beat records automatically.</span>' +
                '</div>' +
              '</div>' +
            '</td></tr>';
        } else {
          eventsEl.innerHTML = events.map(function (ev) {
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
                '<td class="mono age-cell">' + esc(fmtAge(ev.ts)) + '</td>' +
                '<td>' + esc(summary) + '</td>' +
                '<td class="num mono">' + esc(ev.hcsSequence != null ? ('#' + ev.hcsSequence) : '-') + '</td>' +
                '<td class="num">' + linkCell + '</td>' +
              '</tr>'
            );
          }).join('');
        }
      }
    }

    renderShadowDecisions();
    updateFleetLiveActions();
  }

  function renderShadowDecisions() {
    var body = $('shadow-decisions-body');
    if (!body || !state.ledger) return;

    var all = (state.ledger.shadowDecisions || []).slice(0, 50);
    var list = state.shadowTradesOnly
      ? all.filter(function (d) { return d.finalAction !== 'hold'; })
      : all;

    var shadowKey = (state.shadowTradesOnly ? 'T:' : 'A:') + (list.length === 0
      ? 'EMPTY'
      : list.map(function (d) {
          return [d.ts || '', d.snapshotStatus || '', d.finalAction || '', d.executedTxId || ''].join(':');
        }).join('|'));

    if (body.dataset.renderKey === shadowKey) {
      if (list.length > 0) {
        var ageCells = body.querySelectorAll('td.age-cell');
        for (var si = 0; si < ageCells.length && si < list.length; si++) {
          ageCells[si].textContent = fmtAge(list[si].ts);
        }
      }
      return;
    }
    body.dataset.renderKey = shadowKey;

    if (list.length === 0) {
      var title = state.shadowTradesOnly ? 'No executed trades in recent cycles' : 'Awaiting first 5-minute shadow cycle';
      var sub = state.shadowTradesOnly
        ? 'Switch back to All cycles to inspect hold evaluations and policy clamps.'
        : 'Each 5-minute cycle logs proposed actions, clamps, and holds.';
      body.innerHTML =
        '<tr><td colspan="5">' +
          '<div class="empty-state-box">' +
            '<span class="empty-state-dot" aria-hidden="true"></span>' +
            '<div>' +
              '<span class="empty-state-title">' + esc(title) + '</span>' +
              '<span class="empty-state-sub">' + esc(sub) + '</span>' +
            '</div>' +
          '</div>' +
        '</td></tr>';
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
          '<td class="mono age-cell">' + esc(fmtAge(d.ts)) + '</td>' +
          '<td><span class="badge ' + statusCls + ' mono">' + esc(d.snapshotStatus.toUpperCase()) + '</span></td>' +
          '<td class="mono">' + esc(actionLabel) + '</td>' +
          '<td>' + esc((d.reason || '') + clampNote) + '</td>' +
          '<td class="num mono">' + esc(d.executedTxId ? shortHex(d.executedTxId, 10, 6) : 'No swap') + '</td>' +
        '</tr>'
      );
    }).join('');
  }

  /* Integrate Assay Snippet Builder */
  function buildIntegrationSnippet(tabKey) {
    var base = (bootstrap.publicBaseUrl || window.location.origin || 'https://assay.assayhbar.com').replace(/\\/+$/, '');
    var net = bootstrap.network || 'mainnet';
    var cid = bootstrap.chainId || (net === 'testnet' ? 296 : 295);
    var signer = getExpectedSigner() || '0xd217Be09Dfd2D9b502316F1CeE179f93DDD3aDFd';

    if (tabKey === 'x402') {
      return [
        "import { createHederaX402Fetch } from './src/x402/buyer.js';",
        "import { verifySnapshotSignature } from './src/snapshot/signer.js';",
        '',
        'const fetch402 = createHederaX402Fetch({',
        '  accountId: process.env.HEDERA_ACCOUNT_ID,',
        '  privateKey: process.env.HEDERA_PRIVATE_KEY,',
        "  network: '" + net + "',",
        '  maxAmountUsdcRaw: 50_000n,',
        '});',
        "const res = await fetch402('" + base + "/v1/integrity/HBAR');",
        "if (!res.ok) throw new Error('Assay blocked: HTTP ' + res.status);",
        'const snapshot = await res.json();',
        "const check = await verifySnapshotSignature(snapshot, '" + signer + "', " + cid + ');',
        "if (!check.valid || snapshot.status !== 'ok') {",
        "  throw new Error('Assay blocked: ' + snapshot.status);",
        '}',
      ].join('\\n');
    }

    if (tabKey === 'plugin') {
      var clientFactory = net === 'testnet' ? 'Client.forTestnet()' : 'Client.forMainnet()';
      return [
        "import { Client } from '@hiero-ledger/sdk';",
        "import { HederaAgentAPI, ToolDiscovery } from '@hashgraph/hedera-agent-kit';",
        "import { createHederaX402Fetch } from './src/x402/buyer.js';",
        "import { AssayAuditHook, AssayPriceIntegrityPolicy, assayPlugin } from './src/plugin/index.js';",
        '',
        'const fetch402 = createHederaX402Fetch({',
        '  accountId: process.env.HEDERA_ACCOUNT_ID,',
        '  privateKey: process.env.HEDERA_PRIVATE_KEY,',
        "  network: '" + net + "',",
        '  maxAmountUsdcRaw: 50_000n,',
        '});',
        'const policy = new AssayPriceIntegrityPolicy({',
        "  endpointUrl: '" + base + "/v1/integrity/HBAR',",
        '  fetchFn: fetch402,',
        "  expectedSigner: '" + signer + "',",
        '  chainId: ' + cid + ',',
        '});',
        'const client = ' + clientFactory + ';',
        'const config = {',
        '  plugins: [assayPlugin],',
        '  context: { hooks: [policy, new AssayAuditHook({ policy })] },',
        '};',
        'const tools = ToolDiscovery.createFromConfiguration(config).getAllTools(config.context, config);',
        'const api = new HederaAgentAPI(client, config.context, tools);',
      ].join('\\n');
    }

    return [
      'curl -i ' + base + '/v1/integrity/HBAR',
      '',
      'curl -s ' + base + "/v1/preview/HBAR | jq '{id, status, reason, gapBps}'",
      '',
      'curl -s "' + base + '/v1/check-trade?sellHbar=true&amountIn=100" | jq ' + "'{wouldGuardPass, effectiveMinOutHuman}'",
    ].join('\\n');
  }

  function selectIntegrateTab(tabKey, opts) {
    state.integrateTab = tabKey;
    var seg = $('integrate-segmented');
    var idx = tabKey === 'curl' ? 0 : (tabKey === 'x402' ? 1 : 2);
    setSegmentedIndex(seg, idx, 'aria-selected', opts);
    var codeEl = $('integrate-code');
    if (codeEl) {
      codeEl.textContent = buildIntegrationSnippet(tabKey);
      codeEl.setAttribute('aria-labelledby', tabKey === 'curl' ? 'tab-curl' : (tabKey === 'x402' ? 'tab-x402' : 'tab-plugin'));
    }
  }

  /* Orchestration: deduplicated ENS + snapshot + ledger fetch via Promise.allSettled */
  async function loadFromEnsName(name, opts) {
    var cleanName = (name || '').trim() || 'assay.eth';
    var force = Boolean(opts && opts.force);
    if (!force && inFlightEnsName === cleanName) {
      return;
    }

    if (activeController) {
      activeController.abort();
    }
    if (pollController) {
      pollController.abort();
      pollController = null;
      pollSeq += 1;
      var refreshBtnReset = $('refresh-telemetry-btn');
      if (refreshBtnReset) {
        refreshBtnReset.disabled = false;
        refreshBtnReset.removeAttribute('aria-busy');
        refreshBtnReset.classList.remove('is-spinning');
      }
    }
    if (simController) {
      simController.abort();
      simController = null;
      simSeq += 1;
      setButtonBusy($('sim-submit'), false, 'Simulate guard');
    }
    if (replayController) {
      replayController.abort();
      replayController = null;
      replaySeq += 1;
      setButtonBusy($('replay-btn'), false, 'Replay at block');
      var replayOutReset = $('replay-result');
      if (replayOutReset) {
        replayOutReset.style.minHeight = '';
        replayOutReset.innerHTML = '<p class="plate-note">Click Replay at block to recompute prices directly from Hedera Mirror Node history.</p>';
      }
    }
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    activeController = controller;
    inFlightEnsName = cleanName;
    bootSeq += 1;
    var seq = bootSeq;

    if (cleanName.toLowerCase() !== state.ensName.toLowerCase()) state.ens = null;
    state.ensName = cleanName;
    var pinnedReplaySigner;
    var resolveBtn = $('ens-resolve-btn');
    setButtonBusy(resolveBtn, true, 'Resolving…');

    var signalOpt = controller ? { signal: controller.signal } : undefined;
    var snapUrl = bootstrap.initialSnapshotId
      ? ('/v1/snapshot/' + encodeURIComponent(bootstrap.initialSnapshotId))
      : '/v1/preview/HBAR';

    var ensTask = fetchJson('/v1/ens/resolve?name=' + encodeURIComponent(cleanName), signalOpt).then(
      function (ensVal) {
        if (seq !== bootSeq) return;
        state.ens = ensVal;
        renderEns(ensVal);
        if (state.snapshot) {
          renderProofPanel(state.snapshot);
          updateFleetLiveActions();
          selectIntegrateTab(state.integrateTab);
        }
        if (force) {
          announceStatus('Resolved ENSv2 identity for ' + ensVal.name);
        }
        // A pinned replay can start before ENS responds, using the configured signer.
        if (pinnedReplaySigner !== undefined && pinnedReplaySigner !== (getExpectedSigner() || '').toLowerCase()) {
          return runReplay(bootstrap.initialSnapshotId);
        }
      },
      function (err) {
        if (seq !== bootSeq || (err && err.name === 'AbortError')) return;
        var ensContainer = $('ens-content');
        if (ensContainer) {
          ensContainer.innerHTML = '<div class="notice notice-halt">ENS resolution unavailable (' + esc(err.message) + '). Check the ENS name or retry.</div>';
        }
      },
    );

    var snapTask = fetchJson(snapUrl, signalOpt).then(
      function (snapVal) {
        if (seq !== bootSeq) return;
        state.snapshot = snapVal;
        lastTelemetryAtMs = Date.now();
        renderHeroSnapshot(snapVal);
        updateFleetLiveActions();
        selectIntegrateTab(state.integrateTab);

        var simAmountEl = $('sim-amount');
        var followUps = [
          runTradeSimulation(state.sellHbar, simAmountEl ? simAmountEl.value : 100),
        ];
        if (bootstrap.initialSnapshotId) {
          pinnedReplaySigner = (getExpectedSigner() || '').toLowerCase();
          followUps.push(runReplay(snapVal.id));
        }
        return Promise.allSettled(followUps);
      },
      function (err) {
        if (seq !== bootSeq || (err && err.name === 'AbortError')) return;
        state.lastGaugeKey = '';
        if (document.body) document.body.dataset.verdict = 'warn';
        var seal = $('verdict-seal');
        var word = $('verdict-word');
        var summary = $('verdict-summary');
        if (seal) seal.dataset.status = 'warn';
        if (word) word.textContent = 'AWAITING';
        if (summary) summary.textContent = 'No signed snapshot available yet (' + err.message + ').';
      },
    );

    var ledgerTask = fetchJson('/v1/ledger', signalOpt).then(
      function (ledgerVal) {
        if (seq !== bootSeq) return;
        renderLedger(ledgerVal);
      },
      function (err) {
        if (seq !== bootSeq || (err && err.name === 'AbortError')) return;
        var evBody = $('hcs-events-body');
        var shadowBody = $('shadow-decisions-body');
        var unavailableRow =
          '<tr><td colspan="5">' +
            '<div class="empty-state-box">' +
              '<span class="empty-state-dot" aria-hidden="true"></span>' +
              '<div>' +
                '<span class="empty-state-title">Ledger endpoint unavailable</span>' +
                '<span class="empty-state-sub">' + esc(err.message || 'Retry with the telemetry refresh control.') + '</span>' +
              '</div>' +
            '</div>' +
          '</td></tr>';
        if (evBody) evBody.innerHTML = unavailableRow;
        if (shadowBody) shadowBody.innerHTML = unavailableRow;
      },
    );

    await Promise.allSettled([ensTask, snapTask, ledgerTask]);
    if (seq !== bootSeq) return;
    inFlightEnsName = null;
    setButtonBusy(resolveBtn, false, 'Resolve name');
  }

  /* Soft 30s auto-refresh + manual refresh button (pauses cleanly when tab is hidden) */
  async function refreshTelemetry(isManual) {
    if (!isManual && (document.hidden || bootstrap.initialSnapshotId || pollController)) return;
    if (inFlightEnsName) return;

    if (pollController) {
      pollController.abort();
    }
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    pollController = controller;
    pollSeq += 1;
    var myPollSeq = pollSeq;
    var seqAtStart = bootSeq;
    var btn = $('refresh-telemetry-btn');
    if (btn && isManual) {
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      btn.classList.add('is-spinning');
    }

    var snapUrl = bootstrap.initialSnapshotId
      ? ('/v1/snapshot/' + encodeURIComponent(bootstrap.initialSnapshotId))
      : '/v1/preview/HBAR';
    var signalOpt = controller ? { signal: controller.signal } : undefined;

    try {
      var results = await Promise.allSettled([
        fetchJson(snapUrl, signalOpt),
        fetchJson('/v1/ledger', signalOpt),
      ]);
      if (myPollSeq !== pollSeq || seqAtStart !== bootSeq) return;
      if (results[0].status === 'fulfilled') {
        state.snapshot = results[0].value;
        lastTelemetryAtMs = Date.now();
        renderHeroSnapshot(results[0].value);
        updateFleetLiveActions();
      }
      if (results[1].status === 'fulfilled') {
        renderLedger(results[1].value);
      }
    } finally {
      if (myPollSeq === pollSeq) {
        pollController = null;
        if (btn) {
          btn.disabled = false;
          btn.removeAttribute('aria-busy');
          btn.classList.remove('is-spinning');
        }
      }
    }
  }

  function updateTelemetryStatusBadge() {
    var statusEl = $('live-telemetry-status');
    var labelEl = $('live-telemetry-label');
    if (!statusEl || !labelEl) return;
    if (bootstrap.initialSnapshotId) {
      statusEl.dataset.mode = 'replay';
      labelEl.textContent = 'Historical replay';
    } else if (document.hidden) {
      statusEl.dataset.mode = 'paused';
      labelEl.textContent = 'Poll paused';
    } else {
      statusEl.dataset.mode = 'live';
      labelEl.textContent = 'Live 30s poll';
    }
  }

  function stopPollTimer() {
    if (pollTimer != null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPollTimer() {
    stopPollTimer();
    if (!document.hidden && !bootstrap.initialSnapshotId) {
      pollTimer = setInterval(function () {
        refreshTelemetry(false);
      }, 30000);
    }
  }

  function initPolling() {
    updateTelemetryStatusBadge();
    startPollTimer();
    document.addEventListener('visibilitychange', function () {
      updateTelemetryStatusBadge();
      if (document.hidden) {
        stopPollTimer();
      } else {
        startPollTimer();
        if (!bootstrap.initialSnapshotId && Date.now() - lastTelemetryAtMs >= 30000) {
          refreshTelemetry(false);
        }
      }
    });

    var liveBadge = $('live-telemetry-status');
    if (liveBadge && typeof IntersectionObserver === 'function') {
      var liveObs = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          liveBadge.dataset.offscreen = entries[i].isIntersecting ? 'false' : 'true';
        }
      });
      liveObs.observe(liveBadge);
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
            state.activePresetUsd = null;
            syncPresetChipsUi();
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

        document.modelContext.registerTool({
          name: 'get_ledger',
          description: 'Returns Assay public clearinghouse books (x402 revenue, costs, net USD, runway days), recent HCS events, and shadow decisions.',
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
            var target = (args && args.ensName) || state.ensName || 'assay.eth';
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

  function updateDirectionUi(sellHbar, opts) {
    var seg = $('dir-segmented');
    setSegmentedIndex(seg, sellHbar ? 0 : 1, 'aria-pressed', opts);
    var unitTag = $('sim-unit-tag');
    if (unitTag) unitTag.textContent = sellHbar ? 'HBAR' : 'USDC';
  }

  function wireSegmentedKeyboard(container, onSelect, opts) {
    if (!container) return;
    var grid2x2 = Boolean(opts && opts.grid2x2);
    container.addEventListener('keydown', function (e) {
      var key = e.key;
      var isHoriz = key === 'ArrowRight' || key === 'ArrowLeft';
      var isMobile2x2 = grid2x2 && Boolean(window.matchMedia && window.matchMedia('(max-width: 600px)').matches);
      var isVert = isMobile2x2 && (key === 'ArrowDown' || key === 'ArrowUp');
      var isEdge = key === 'Home' || key === 'End';
      if (!isHoriz && !isVert && !isEdge) return;

      var buttons = Array.prototype.slice.call(container.querySelectorAll('.segmented-btn'));
      if (buttons.length === 0) return;

      var focusedBtn = e.target && e.target.closest ? e.target.closest('.segmented-btn') : null;
      var cur = focusedBtn ? buttons.indexOf(focusedBtn) : -1;
      if (cur < 0) cur = Number(container.style.getPropertyValue('--seg-index')) || 0;

      var next = cur;
      if (key === 'Home') {
        next = 0;
      } else if (key === 'End') {
        next = buttons.length - 1;
      } else if (key === 'ArrowRight') {
        next = (cur + 1) % buttons.length;
      } else if (key === 'ArrowLeft') {
        next = (cur - 1 + buttons.length) % buttons.length;
      } else if (key === 'ArrowDown') {
        next = (cur + 2) % buttons.length;
      } else if (key === 'ArrowUp') {
        next = (cur - 2 + buttons.length) % buttons.length;
      }

      e.preventDefault();
      onSelect(next, { instant: true });
      if (buttons[next]) buttons[next].focus();
    });
  }

  function wireEvents() {
    var ensForm = $('ens-form');
    if (ensForm) {
      ensForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = $('ens-input');
        loadFromEnsName(input ? input.value : state.ensName, { force: true });
      });
    }

    var refreshBtn = $('refresh-telemetry-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        refreshTelemetry(true);
      });
    }

    var calSeg = $('calibration-segmented');
    var calOrder = ['live', '120', '180', '265'];
    if (calSeg) {
      calSeg.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.segmented-btn[data-cal]') : null;
        if (!btn) return;
        applyCalibrationPreset(btn.getAttribute('data-cal') || 'live', { instant: false });
      });
      wireSegmentedKeyboard(calSeg, function (idx, navOpts) {
        applyCalibrationPreset(calOrder[idx] || 'live', navOpts);
      }, { grid2x2: true });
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
        copyTextWithFeedback(copyBtn, url, 'Copy replay link', 'Copied link');
      });
    }

    var dirSeg = $('dir-segmented');
    function selectDirection(sellHbar, navOpts) {
      state.sellHbar = sellHbar;
      updateDirectionUi(sellHbar, navOpts);
      var input = $('sim-amount');
      if (state.activePresetUsd != null && input) {
        input.value = String(computePresetInputAmount(state.activePresetUsd, sellHbar));
      }
      runTradeSimulation(sellHbar, input ? input.value : 100);
    }

    if (dirSeg) {
      dirSeg.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.segmented-btn') : null;
        if (!btn) return;
        selectDirection(btn.id === 'dir-sell', { instant: false });
      });
      wireSegmentedKeyboard(dirSeg, function (idx, navOpts) {
        selectDirection(idx === 0, navOpts);
      });
    }

    var simAmountInput = $('sim-amount');
    if (simAmountInput) {
      simAmountInput.addEventListener('input', function () {
        state.activePresetUsd = null;
        syncPresetChipsUi();
      });
    }

    var presetGroup = document.querySelector('.preset-chips');
    if (presetGroup) {
      presetGroup.addEventListener('click', function (e) {
        var chip = e.target && e.target.closest ? e.target.closest('.preset-chip[data-usd]') : null;
        if (!chip) return;
        var usd = Number(chip.getAttribute('data-usd'));
        if (!Number.isFinite(usd) || usd <= 0) return;
        state.activePresetUsd = usd;
        syncPresetChipsUi();
        var amt = computePresetInputAmount(usd, state.sellHbar);
        var input = $('sim-amount');
        if (input) input.value = String(amt);
        runTradeSimulation(state.sellHbar, amt);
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

    var shadowSeg = $('shadow-segmented');
    function selectShadowFilter(tradesOnly, navOpts) {
      state.shadowTradesOnly = tradesOnly;
      setSegmentedIndex(shadowSeg, tradesOnly ? 1 : 0, 'aria-pressed', navOpts);
      renderShadowDecisions();
    }

    if (shadowSeg) {
      shadowSeg.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.segmented-btn') : null;
        if (!btn) return;
        selectShadowFilter(btn.id === 'shadow-filter-trades', { instant: false });
      });
      wireSegmentedKeyboard(shadowSeg, function (idx, navOpts) {
        selectShadowFilter(idx === 1, navOpts);
      });
    }

    var integrateSeg = $('integrate-segmented');
    if (integrateSeg) {
      var tabOrder = ['curl', 'x402', 'plugin'];
      integrateSeg.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.segmented-btn[data-tab]') : null;
        if (!btn) return;
        selectIntegrateTab(btn.getAttribute('data-tab') || 'curl', { instant: false });
      });
      wireSegmentedKeyboard(integrateSeg, function (idx, navOpts) {
        selectIntegrateTab(tabOrder[idx] || 'curl', navOpts);
      });
    }

    var copyIntegrateBtn = $('copy-integrate-btn');
    if (copyIntegrateBtn) {
      copyIntegrateBtn.addEventListener('click', function () {
        var codeEl = $('integrate-code');
        var snippet = codeEl ? codeEl.textContent : '';
        copyTextWithFeedback(copyIntegrateBtn, snippet, 'Copy snippet', 'Copied snippet');
      });
    }

    document.addEventListener('click', function (e) {
      var target = e.target && e.target.closest ? e.target.closest('.icon-copy-btn[data-copy-value]') : null;
      if (!target) return;
      var val = target.getAttribute('data-copy-value');
      copyTextWithFeedback(target, val, '', '');
    });
  }

  function boot() {
    if (booted) return;
    booted = true;
    initTheme();
    wireEvents();
    registerWebMcpTools();
    selectIntegrateTab(state.integrateTab, { instant: true });
    initPolling();
    loadFromEnsName(state.ensName, { force: false });
  }

  boot();
})();
`;
}
