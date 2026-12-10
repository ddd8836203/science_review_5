/**
 * FontScaleCore v1.0.0
 * 共用全域字級縮放與護眼暖紙底控制核心
 * Zero-Build Vanilla JS UMD/IIFE (支援瀏覽器 window.FontScaleCore 與 Node.js module.exports)
 * 紅線規範：嚴格禁用 backdrop-filter，確保 iPadOS 120Hz 零掉幀；@media print 強制鎖回 100% 純白底
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FontScaleCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const VERSION = '1.0.0';
  const GLOBAL_SCALE_KEY = 'edu_preferred_font_scale';
  const GLOBAL_WARM_KEY = 'edu_preferred_warm_paper';

  const DEFAULT_PRESETS = [
    { val: 1, label: '標準', pct: '100%' },
    { val: 1.15, label: '舒適', pct: '115%' },
    { val: 1.3, label: '大字', pct: '130%' },
    { val: 1.45, label: '特大', pct: '145%' }
  ];

  function normalizePresets(presets) {
    const src = Array.isArray(presets) && presets.length > 0 ? presets : DEFAULT_PRESETS;
    return src.map(function (item) {
      if (typeof item === 'number') {
        const pct = Math.round(item * 100) + '%';
        return { val: item, label: pct, pct: pct };
      }
      const v = Number(item.val);
      const pct = item.pct || (Math.round(v * 100) + '%');
      return { val: v, label: item.label || pct, pct: pct };
    });
  }

  function isTabletViewport(win) {
    const w = win || (typeof window !== 'undefined' ? window : null);
    if (!w) return false;
    try {
      const innerW = Number(w.innerWidth) || 0;
      const coarse = typeof w.matchMedia === 'function' && w.matchMedia('(pointer: coarse)').matches;
      const nav = w.navigator || {};
      const ua = String(nav.userAgent || '');
      const platform = String(nav.platform || '');
      const maxTouch = Number(nav.maxTouchPoints) || 0;
      const isIPadOS = platform === 'MacIntel' && maxTouch > 1;
      return (innerW > 0 && innerW <= 1200) || !!coarse || /iPad|Tablet/i.test(ua) || isIPadOS;
    } catch (e) {
      return false;
    }
  }

  function findClosestPreset(numVal, presets) {
    const list = normalizePresets(presets);
    if (!Number.isFinite(numVal)) return null;
    let best = list[0];
    let bestDiff = Math.abs(list[0].val - numVal);
    for (let i = 1; i < list.length; i++) {
      const diff = Math.abs(list[i].val - numVal);
      if (diff < bestDiff) {
        best = list[i];
        bestDiff = diff;
      }
    }
    return best;
  }

  function normalizeLegacyScale(raw, presets) {
    const list = normalizePresets(presets);
    if (raw == null || raw === '') return null;
    const s = String(raw).trim().toLowerCase();
    if (s === 'normal' || s === 'sm' || s === 'md') {
      return (findClosestPreset(1, list) || list[0]).val;
    }
    if (s === 'lg' || s === 'large' || s === 'xl') {
      const exact13 = list.find(function (p) { return Math.abs(p.val - 1.3) < 0.001; });
      if (exact13) return exact13.val;
      const ge125 = list.find(function (p) { return p.val >= 1.25; });
      return (ge125 || list[list.length - 1]).val;
    }
    const parsed = parseFloat(s);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    const match = findClosestPreset(parsed, list);
    return match ? match.val : null;
  }

  function safeGetStorage(storage, key) {
    if (!storage || !key) return null;
    try {
      return storage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function safeSetStorage(storage, key, val) {
    if (!storage || !key) return false;
    try {
      storage.setItem(key, String(val));
      return true;
    } catch (e) {
      return false;
    }
  }

  function resolveInitialScale(opts) {
    const o = opts || {};
    const list = normalizePresets(o.presets);
    const storage = o.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    const win = o.window || (typeof window !== 'undefined' ? window : null);
    const globalScaleKey = o.globalScaleKey || GLOBAL_SCALE_KEY;

    const projRaw = safeGetStorage(storage, o.storageKey);
    const projVal = normalizeLegacyScale(projRaw, list);
    if (projVal !== null) return projVal;

    const globalRaw = safeGetStorage(storage, globalScaleKey);
    const globalVal = normalizeLegacyScale(globalRaw, list);
    if (globalVal !== null) return globalVal;

    const tabletDef = Number.isFinite(o.tabletDefault) ? o.tabletDefault : 1.15;
    const desktopDef = Number.isFinite(o.desktopDefault) ? o.desktopDefault : 1;
    const targetDef = isTabletViewport(win) ? tabletDef : desktopDef;
    const matched = findClosestPreset(targetDef, list);
    return matched ? matched.val : list[0].val;
  }

  function parseWarmFlag(raw) {
    if (raw == null || raw === '') return null;
    const s = String(raw).trim().toLowerCase();
    if (s === '1' || s === 'true' || s === 'on') return true;
    if (s === '0' || s === 'false' || s === 'off') return false;
    return null;
  }

  function resolveInitialWarmPaper(opts) {
    const o = opts || {};
    const storage = o.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    const globalWarmKey = o.globalWarmKey || GLOBAL_WARM_KEY;

    const projWarm = parseWarmFlag(safeGetStorage(storage, o.warmKey));
    if (projWarm !== null) return projWarm;

    const globalWarm = parseWarmFlag(safeGetStorage(storage, globalWarmKey));
    if (globalWarm !== null) return globalWarm;

    return !!o.warmDefault;
  }

  function injectCoreStyles(doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.head) return;
    if (d.getElementById('fsc-core-styles')) return;
    const style = d.createElement('style');
    style.id = 'fsc-core-styles';
    style.textContent = [
      '.fsc-popover {',
      '  position: fixed; z-index: 2600; width: min(308px, calc(100vw - 20px));',
      '  background: #ffffff; border: 1.5px solid #cbd5e1; border-radius: 16px;',
      '  box-shadow: 0 16px 40px rgba(15, 23, 42, 0.22); padding: 14px;',
      '  color: #1e293b; font-family: "Noto Sans TC", system-ui, -apple-system, sans-serif;',
      '  font-size: 14px; line-height: 1.45; display: none;',
      '}',
      '.fsc-popover.is-open { display: block; }',
      'body.warm-paper .fsc-popover { background: #fbf4e2; border-color: #d8c8a2; color: #2b2419; }',
      '.fsc-pop-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }',
      '.fsc-pop-title { font-size: 14px; font-weight: 800; margin: 0; }',
      '.fsc-pop-close {',
      '  width: 28px; height: 28px; border-radius: 8px; border: 1px solid #cbd5e1;',
      '  background: #f8fafc; color: #475569; font-weight: 800; cursor: pointer;',
      '  display: inline-grid; place-items: center; font-size: 13px;',
      '}',
      '.fsc-pop-close:hover { background: #e2e8f0; }',
      '.fsc-step-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }',
      '.fsc-step-btn {',
      '  min-width: 48px; height: 34px; border-radius: 10px; border: 1.5px solid #cbd5e1;',
      '  background: #f8fafc; color: #0f172a; font-weight: 800; font-size: 14px; cursor: pointer;',
      '}',
      '.fsc-step-btn:hover:not(:disabled) { border-color: #3b82f6; background: #eff6ff; }',
      '.fsc-step-btn:disabled { opacity: 0.45; cursor: not-allowed; }',
      '.fsc-step-readout { font-size: 13.5px; font-weight: 800; color: #1d4ed8; text-align: center; flex: 1; }',
      '.fsc-preset-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(56px, 1fr)); gap: 6px; margin-bottom: 12px; }',
      '.fsc-preset-btn {',
      '  padding: 7px 4px; border-radius: 10px; border: 1.5px solid #cbd5e1;',
      '  background: #ffffff; color: #334155; cursor: pointer; text-align: center;',
      '  display: flex; flex-direction: column; align-items: center; gap: 1px;',
      '}',
      '.fsc-preset-btn strong { font-size: 12.5px; font-weight: 800; line-height: 1.2; }',
      '.fsc-preset-btn small { font-size: 11px; font-weight: 700; color: #64748b; line-height: 1.1; }',
      '.fsc-preset-btn:hover { border-color: #3b82f6; background: #f0f9ff; }',
      '.fsc-preset-btn.is-active { background: #2563eb; border-color: #1d4ed8; color: #ffffff; }',
      '.fsc-preset-btn.is-active small { color: #dbeafe; }',
      '.fsc-warm-btn {',
      '  width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px;',
      '  padding: 9px 12px; border-radius: 11px; border: 1.5px solid #e2d5b5;',
      '  background: #fffbeb; color: #78350f; font-size: 13.5px; font-weight: 800; cursor: pointer;',
      '}',
      '.fsc-warm-btn.is-active { background: #fef3c7; border-color: #d97706; color: #451a03; }',
      '.fsc-warm-pill {',
      '  font-size: 11.5px; padding: 2px 8px; border-radius: 999px;',
      '  background: rgba(120, 53, 15, 0.12); color: inherit; font-weight: 800;',
      '}',
      '.fsc-warm-btn.is-active .fsc-warm-pill { background: #d97706; color: #ffffff; }',
      '@media print {',
      '  :root { --font-scale: 1 !important; }',
      '  .fsc-popover { display: none !important; }',
      '  html, body, body.warm-paper { background: #ffffff !important; }',
      '}'
    ].join('\n');
    d.head.appendChild(style);
  }

  function init(opts) {
    const o = opts || {};
    const d = o.document || (typeof document !== 'undefined' ? document : null);
    const w = o.window || (typeof window !== 'undefined' ? window : null);
    const storage = o.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    const presets = normalizePresets(o.presets);
    const cssVarName = o.cssVarName || '--font-scale';
    const globalScaleKey = o.globalScaleKey || GLOBAL_SCALE_KEY;
    const globalWarmKey = o.globalWarmKey || GLOBAL_WARM_KEY;

    let currentScale = resolveInitialScale({
      presets: presets,
      storage: storage,
      window: w,
      storageKey: o.storageKey,
      globalScaleKey: globalScaleKey,
      tabletDefault: o.tabletDefault,
      desktopDefault: o.desktopDefault
    });
    let currentWarm = resolveInitialWarmPaper({
      storage: storage,
      warmKey: o.warmKey,
      globalWarmKey: globalWarmKey,
      warmDefault: o.warmDefault
    });
    let isOpen = false;
    let popoverEl = null;

    function getPreset(val) {
      return findClosestPreset(val, presets) || presets[0];
    }

    function notify(msg) {
      if (typeof o.showToast === 'function' && msg) {
        o.showToast(msg);
      }
    }

    function syncTriggerLabel(preset) {
      if (!d) return;
      if (o.labelId) {
        const lbl = d.getElementById(o.labelId);
        if (lbl) {
          lbl.textContent = typeof o.labelFormatter === 'function'
            ? o.labelFormatter(preset, currentWarm)
            : preset.pct;
        }
      }
      if (o.triggerId) {
        const trig = d.getElementById(o.triggerId);
        if (trig) {
          trig.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        }
      }
    }

    function syncPopoverUI() {
      if (!popoverEl) return;
      const preset = getPreset(currentScale);
      const idx = presets.findIndex(function (p) { return Math.abs(p.val - preset.val) < 0.001; });
      const decBtn = popoverEl.querySelector('[data-fsc-act="dec"]');
      const incBtn = popoverEl.querySelector('[data-fsc-act="inc"]');
      const readout = popoverEl.querySelector('[data-fsc-readout]');
      const warmBtn = popoverEl.querySelector('[data-fsc-act="warm"]');
      const warmPill = popoverEl.querySelector('[data-fsc-warm-pill]');
      if (decBtn) decBtn.disabled = idx <= 0;
      if (incBtn) incBtn.disabled = idx >= presets.length - 1;
      if (readout) readout.textContent = preset.label + ' · ' + preset.pct;
      const pBtns = popoverEl.querySelectorAll('[data-fsc-val]');
      for (let i = 0; i < pBtns.length; i++) {
        const v = parseFloat(pBtns[i].getAttribute('data-fsc-val'));
        pBtns[i].classList.toggle('is-active', Math.abs(v - preset.val) < 0.001);
      }
      if (warmBtn) {
        warmBtn.classList.toggle('is-active', currentWarm);
        warmBtn.setAttribute('aria-pressed', currentWarm ? 'true' : 'false');
      }
      if (warmPill) {
        warmPill.textContent = currentWarm ? '已開啟' : '關閉';
      }
    }

    function apply() {
      const preset = getPreset(currentScale);
      currentScale = preset.val;
      if (d && d.documentElement) {
        d.documentElement.style.setProperty(cssVarName, String(preset.val));
        d.documentElement.setAttribute('data-font-scale', String(preset.val));
      }
      if (d && d.body) {
        d.body.classList.toggle('warm-paper', !!currentWarm);
        if (o.legacyLgClass) {
          d.body.classList.toggle(o.legacyLgClass, preset.val >= 1.25);
        }
      }
      syncTriggerLabel(preset);
      syncPopoverUI();
      if (typeof o.onChange === 'function') {
        o.onChange({ scale: preset.val, preset: preset, warmPaper: currentWarm });
      }
    }

    function setScale(val, announce) {
      const preset = getPreset(val);
      currentScale = preset.val;
      safeSetStorage(storage, o.storageKey, preset.val);
      safeSetStorage(storage, globalScaleKey, preset.val);
      apply();
      if (announce) {
        notify('🔤 字體已切換為「' + preset.label + '」(' + preset.pct + ')');
      }
      return currentScale;
    }

    function stepScale(delta, announce) {
      const preset = getPreset(currentScale);
      const curIdx = presets.findIndex(function (p) { return Math.abs(p.val - preset.val) < 0.001; });
      const nextIdx = Math.max(0, Math.min(presets.length - 1, (curIdx < 0 ? 0 : curIdx) + delta));
      if (nextIdx === curIdx) {
        if (announce) {
          notify(delta < 0 ? '🔤 已是最小字級 (' + preset.pct + ')' : '🔤 已是最大字級 (' + preset.pct + ')');
        }
        return currentScale;
      }
      return setScale(presets[nextIdx].val, announce);
    }

    function setWarmPaper(enabled, announce) {
      currentWarm = !!enabled;
      safeSetStorage(storage, o.warmKey, currentWarm ? '1' : '0');
      safeSetStorage(storage, globalWarmKey, currentWarm ? '1' : '0');
      apply();
      if (announce) {
        notify(currentWarm ? '🌅 已開啟護眼暖紙底' : '📄 已恢復標準背景');
      }
      return currentWarm;
    }

    function positionPopover() {
      if (!popoverEl || !d || !w) return;
      const trig = o.triggerId ? d.getElementById(o.triggerId) : null;
      const vw = w.innerWidth || 1024;
      const vh = w.innerHeight || 768;
      const popW = Math.min(308, vw - 20);
      if (trig && typeof trig.getBoundingClientRect === 'function') {
        const rect = trig.getBoundingClientRect();
        let left = rect.right - popW;
        if (left < 10) left = 10;
        if (left + popW > vw - 10) left = Math.max(10, vw - popW - 10);
        let top = rect.bottom + 8;
        if (top + 220 > vh) top = Math.max(10, rect.top - 220);
        popoverEl.style.left = Math.round(left) + 'px';
        popoverEl.style.top = Math.round(top) + 'px';
      } else {
        popoverEl.style.right = '14px';
        popoverEl.style.top = '64px';
      }
    }

    function closePopover() {
      if (!isOpen) return;
      isOpen = false;
      if (popoverEl) popoverEl.classList.remove('is-open');
      syncTriggerLabel(getPreset(currentScale));
    }

    function openPopover() {
      if (!popoverEl) return;
      isOpen = true;
      syncPopoverUI();
      popoverEl.classList.add('is-open');
      positionPopover();
      syncTriggerLabel(getPreset(currentScale));
    }

    function togglePopover(force) {
      const next = typeof force === 'boolean' ? force : !isOpen;
      if (next) openPopover();
      else closePopover();
    }

    function buildPopover() {
      if (!d || !d.body) return;
      const existing = d.getElementById('fsc-popover');
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      const pop = d.createElement('div');
      pop.id = 'fsc-popover';
      pop.className = 'fsc-popover no-print';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', '字體大小與護眼設定');

      const presetButtonsHtml = presets.map(function (p) {
        return '<button type="button" class="fsc-preset-btn" data-fsc-val="' + p.val + '">' +
          '<strong>' + p.label + '</strong><small>' + p.pct + '</small></button>';
      }).join('');

      pop.innerHTML = [
        '<div class="fsc-pop-head">',
        '  <h4 class="fsc-pop-title">🔠 字體大小與護眼</h4>',
        '  <button type="button" class="fsc-pop-close" data-fsc-act="close" aria-label="關閉">✕</button>',
        '</div>',
        '<div class="fsc-step-row">',
        '  <button type="button" class="fsc-step-btn" data-fsc-act="dec" title="縮小字體">A-</button>',
        '  <span class="fsc-step-readout" data-fsc-readout></span>',
        '  <button type="button" class="fsc-step-btn" data-fsc-act="inc" title="放大字體">A+</button>',
        '</div>',
        '<div class="fsc-preset-grid">' + presetButtonsHtml + '</div>',
        '<button type="button" class="fsc-warm-btn" data-fsc-act="warm" aria-pressed="false">',
        '  <span>🌅 護眼暖紙底</span>',
        '  <span class="fsc-warm-pill" data-fsc-warm-pill>關閉</span>',
        '</button>'
      ].join('');

      pop.addEventListener('click', function (ev) {
        const target = ev.target && ev.target.closest ? ev.target.closest('[data-fsc-act],[data-fsc-val]') : null;
        if (!target) return;
        const act = target.getAttribute('data-fsc-act');
        const valAttr = target.getAttribute('data-fsc-val');
        if (act === 'close') {
          closePopover();
        } else if (act === 'dec') {
          stepScale(-1, true);
        } else if (act === 'inc') {
          stepScale(1, true);
        } else if (act === 'warm') {
          setWarmPaper(!currentWarm, true);
        } else if (valAttr !== null) {
          setScale(parseFloat(valAttr), true);
        }
      });

      d.body.appendChild(pop);
      popoverEl = pop;
    }

    if (d) {
      injectCoreStyles(d);
      buildPopover();
      apply();

      if (o.triggerId) {
        const trig = d.getElementById(o.triggerId);
        if (trig) {
          trig.setAttribute('aria-haspopup', 'dialog');
          trig.setAttribute('aria-expanded', 'false');
          trig.addEventListener('click', function (ev) {
            ev.stopPropagation();
            togglePopover();
          });
        }
      }
      if (o.decBtnId) {
        const dec = d.getElementById(o.decBtnId);
        if (dec) {
          dec.addEventListener('click', function () {
            stepScale(-1, true);
          });
        }
      }
      if (o.incBtnId) {
        const inc = d.getElementById(o.incBtnId);
        if (inc) {
          inc.addEventListener('click', function () {
            stepScale(1, true);
          });
        }
      }

      d.addEventListener('click', function (ev) {
        if (!isOpen || !popoverEl) return;
        const trig = o.triggerId ? d.getElementById(o.triggerId) : null;
        if (popoverEl.contains(ev.target)) return;
        if (trig && trig.contains(ev.target)) return;
        closePopover();
      });

      d.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && isOpen) closePopover();
      });

      if (w && typeof w.addEventListener === 'function') {
        w.addEventListener('resize', function () {
          if (isOpen) positionPopover();
        });
      }
    }

    return {
      VERSION: VERSION,
      getScale: function () { return currentScale; },
      getPreset: function () { return getPreset(currentScale); },
      setScale: function (v, announce) { return setScale(v, announce !== false); },
      stepScale: function (delta, announce) { return stepScale(delta, announce !== false); },
      isWarmPaper: function () { return currentWarm; },
      setWarmPaper: function (flag, announce) { return setWarmPaper(flag, announce !== false); },
      togglePopover: togglePopover,
      openPopover: openPopover,
      closePopover: closePopover,
      apply: apply
    };
  }

  return {
    VERSION: VERSION,
    GLOBAL_SCALE_KEY: GLOBAL_SCALE_KEY,
    GLOBAL_WARM_KEY: GLOBAL_WARM_KEY,
    DEFAULT_PRESETS: DEFAULT_PRESETS,
    isTabletViewport: isTabletViewport,
    normalizeLegacyScale: normalizeLegacyScale,
    resolveInitialScale: resolveInitialScale,
    resolveInitialWarmPaper: resolveInitialWarmPaper,
    injectCoreStyles: injectCoreStyles,
    init: init
  };
});
