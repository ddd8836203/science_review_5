/**
 * BoardSortCore v1.0.0
 * 共用熱力題盤三態排序 ＋ 佇列連動控制核心
 * Zero-Build Vanilla JS UMD/IIFE (支援瀏覽器 window.BoardSortCore 與 Node.js module.exports)
 * 紅線規範：嚴格禁用 backdrop-filter，確保 iPadOS 120Hz 零掉幀；@media print 強制隱藏排序列
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BoardSortCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const VERSION = '1.0.0';
  const MODES = {
    ID: 'id',
    NET: 'net',
    ERR: 'err'
  };
  const VALID_MODES = ['id', 'net', 'err'];

  const DEFAULT_LABELS = {
    standard: {
      id: '🔢 題號順序',
      net: '⚖️ 錯−對排序',
      err: '🔥 答錯數排序'
    },
    kids: {
      id: '🔢 照題號',
      net: '⚖️ 錯最多先練',
      err: '🔥 最常錯'
    }
  };

  const DEFAULT_TOASTS = {
    standard: {
      id: '🔢 已依「題號順序」排列',
      net: '⚖️ 已依「錯−對」重新排序（最弱題優先）',
      err: '🔥 已依「答錯數」重新排序（累計最多錯優先）'
    },
    kids: {
      id: '🔢 回到原來的題號順序囉',
      net: '⚖️ 錯最多的題目排到前面囉',
      err: '🔥 最常錯的題目排到前面囉'
    }
  };

  function normalizeMode(raw, fallback) {
    const fb = VALID_MODES.includes(fallback) ? fallback : MODES.ID;
    const val = String(raw || '').trim().toLowerCase();
    return VALID_MODES.includes(val) ? val : fb;
  }

  function safeStorage(customStorage) {
    if (customStorage) return customStorage;
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        return globalThis.localStorage;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch (e) {}
    return null;
  }

  function loadMode(storageKey, fallback, customStorage) {
    const fb = normalizeMode(fallback, MODES.ID);
    if (!storageKey) return fb;
    try {
      const st = safeStorage(customStorage);
      if (!st || typeof st.getItem !== 'function') return fb;
      const raw = st.getItem(String(storageKey));
      if (!raw) return fb;
      return normalizeMode(raw, fb);
    } catch (e) {
      return fb;
    }
  }

  function saveMode(storageKey, mode, customStorage) {
    const normalized = normalizeMode(mode, MODES.ID);
    if (!storageKey) return normalized;
    try {
      const st = safeStorage(customStorage);
      if (st && typeof st.setItem === 'function') {
        st.setItem(String(storageKey), normalized);
      }
    } catch (e) {}
    return normalized;
  }

  function toNum(v, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? n : (fallback || 0);
  }

  function defaultGetId(item) {
    if (!item || typeof item !== 'object') return item;
    if (item.id !== undefined && item.id !== null) return item.id;
    if (item.code !== undefined && item.code !== null) return item.code;
    if (item.qid !== undefined && item.qid !== null) return item.qid;
    return null;
  }

  function defaultGetOrigNo(item, idx) {
    if (item && typeof item === 'object' && item._origNo !== undefined && item._origNo !== null) {
      return item._origNo;
    }
    return idx + 1;
  }

  function compareOrigNo(a, b) {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
      return na - nb;
    }
    const sa = String(a === undefined || a === null ? '' : a);
    const sb = String(b === undefined || b === null ? '' : b);
    if (sa < sb) return -1;
    if (sa > sb) return 1;
    return 0;
  }

  function cloneWithOrigNo(item, origNo) {
    if (item && typeof item === 'object') {
      const copy = Object.assign({}, item);
      copy._origNo = origNo;
      return copy;
    }
    return item;
  }

  /**
   * 淺拷貝題池並掛載 _origNo，絕不突變原始題庫物件。
   */
  function attachOrigNo(items, opts) {
    if (!Array.isArray(items)) return [];
    const o = opts || {};
    const getOrigNo = typeof o.getOrigNo === 'function' ? o.getOrigNo : null;
    const force = !!o.force;

    return items.map(function (item, idx) {
      if (!item || typeof item !== 'object') return item;
      const hasOrig = item._origNo !== undefined && item._origNo !== null;
      const origNo = (!force && hasOrig)
        ? item._origNo
        : (getOrigNo ? getOrigNo(item, idx) : (idx + 1));
      return cloneWithOrigNo(item, origNo);
    });
  }

  function readStats(item, getStats) {
    if (typeof getStats !== 'function') return { ok: 0, err: 0, slow: 0 };
    try {
      const raw = getStats(item) || {};
      const ok = Math.max(0, toNum(raw.ok !== undefined ? raw.ok : raw.correct, 0));
      const err = Math.max(0, toNum(raw.err !== undefined ? raw.err : (raw.incorrect !== undefined ? raw.incorrect : raw.bad), 0));
      const slow = Math.max(0, toNum(raw.slow, 0));
      return { ok: ok, err: err, slow: slow };
    } catch (e) {
      return { ok: 0, err: 0, slow: 0 };
    }
  }

  /**
   * 依 mode ('id' | 'net' | 'err') 排序題池。
   * 支援 getGroupKey(item) 保護同題組（如國語 passageId）不被拆散。
   */
  function sortItems(items, sortMode, opts) {
    if (!Array.isArray(items)) return [];
    if (items.length <= 1) return items.slice();

    const o = opts || {};
    const mode = normalizeMode(sortMode, MODES.ID);
    const getStats = typeof o.getStats === 'function' ? o.getStats : null;
    const getOrigNo = typeof o.getOrigNo === 'function' ? o.getOrigNo : defaultGetOrigNo;
    const getGroupKey = typeof o.getGroupKey === 'function' ? o.getGroupKey : null;

    // 先打包索引與排序特徵，確保穩定且不突變輸入陣列
    const entries = items.map(function (item, idx) {
      const st = readStats(item, getStats);
      const origNo = getOrigNo(item, idx);
      const gKeyRaw = getGroupKey ? getGroupKey(item, idx) : null;
      const gKey = (gKeyRaw !== undefined && gKeyRaw !== null && String(gKeyRaw) !== '') ? String(gKeyRaw) : null;
      return {
        item: item,
        idx: idx,
        origNo: origNo,
        ok: st.ok,
        err: st.err,
        slow: st.slow,
        net: st.err - st.ok,
        gKey: gKey
      };
    });

    // 若無 groupKey，直接對單題排序
    if (!getGroupKey) {
      entries.sort(function (a, b) {
        if (mode === MODES.NET) {
          if (b.net !== a.net) return b.net - a.net;
          if (b.err !== a.err) return b.err - a.err;
          if (b.slow !== a.slow) return b.slow - a.slow;
          const c = compareOrigNo(a.origNo, b.origNo);
          return c !== 0 ? c : (a.idx - b.idx);
        }
        if (mode === MODES.ERR) {
          if (b.err !== a.err) return b.err - a.err;
          if (b.slow !== a.slow) return b.slow - a.slow;
          if (a.ok !== b.ok) return a.ok - b.ok;
          const c = compareOrigNo(a.origNo, b.origNo);
          return c !== 0 ? c : (a.idx - b.idx);
        }
        const c = compareOrigNo(a.origNo, b.origNo);
        return c !== 0 ? c : (a.idx - b.idx);
      });
      return entries.map(function (e) { return e.item; });
    }

    // 有 groupKey 時聚合成不可拆散題組；無 groupKey 之單題各自成一組
    const groupMap = new Map();
    const groups = [];

    entries.forEach(function (entry) {
      if (entry.gKey !== null) {
        if (groupMap.has(entry.gKey)) {
          groupMap.get(entry.gKey).members.push(entry);
          return;
        }
        const g = { key: entry.gKey, members: [entry], orderIdx: groups.length };
        groupMap.set(entry.gKey, g);
        groups.push(g);
      } else {
        groups.push({ key: null, members: [entry], orderIdx: groups.length });
      }
    });

    groups.forEach(function (g) {
      let minOrigNo = g.members[0].origNo;
      let maxNet = g.members[0].net;
      let maxErr = g.members[0].err;
      let maxSlow = g.members[0].slow;
      let minOkAtMaxErr = g.members[0].ok;

      for (let i = 1; i < g.members.length; i++) {
        const m = g.members[i];
        if (compareOrigNo(m.origNo, minOrigNo) < 0) minOrigNo = m.origNo;
        if (m.net > maxNet) maxNet = m.net;
        if (m.err > maxErr) {
          maxErr = m.err;
          minOkAtMaxErr = m.ok;
        } else if (m.err === maxErr && m.ok < minOkAtMaxErr) {
          minOkAtMaxErr = m.ok;
        }
        if (m.slow > maxSlow) maxSlow = m.slow;
      }

      g.minOrigNo = minOrigNo;
      g.maxNet = maxNet;
      g.maxErr = maxErr;
      g.maxSlow = maxSlow;
      g.minOkAtMaxErr = minOkAtMaxErr;
    });

    groups.sort(function (a, b) {
      if (mode === MODES.NET) {
        if (b.maxNet !== a.maxNet) return b.maxNet - a.maxNet;
        if (b.maxErr !== a.maxErr) return b.maxErr - a.maxErr;
        if (b.maxSlow !== a.maxSlow) return b.maxSlow - a.maxSlow;
        const c = compareOrigNo(a.minOrigNo, b.minOrigNo);
        return c !== 0 ? c : (a.orderIdx - b.orderIdx);
      }
      if (mode === MODES.ERR) {
        if (b.maxErr !== a.maxErr) return b.maxErr - a.maxErr;
        if (b.maxSlow !== a.maxSlow) return b.maxSlow - a.maxSlow;
        if (a.minOkAtMaxErr !== b.minOkAtMaxErr) return a.minOkAtMaxErr - b.minOkAtMaxErr;
        const c = compareOrigNo(a.minOrigNo, b.minOrigNo);
        return c !== 0 ? c : (a.orderIdx - b.orderIdx);
      }
      const c = compareOrigNo(a.minOrigNo, b.minOrigNo);
      return c !== 0 ? c : (a.orderIdx - b.orderIdx);
    });

    const out = [];
    groups.forEach(function (g) {
      g.members.forEach(function (m) {
        out.push(m.item);
      });
    });
    return out;
  }

  /**
   * 執行排序並追蹤 currentId 的新索引，確保切換排序時當前題不跳走。
   */
  function reorderAndTrack(items, sortMode, currentId, opts) {
    const o = opts || {};
    const mode = normalizeMode(sortMode, MODES.ID);
    const getId = typeof o.getId === 'function' ? o.getId : defaultGetId;
    const list = sortItems(items, mode, o);

    let newIndex = 0;
    if (list.length > 0 && currentId !== undefined && currentId !== null && currentId !== '') {
      const targetStr = String(currentId);
      const found = list.findIndex(function (item) {
        const id = getId(item);
        return id !== undefined && id !== null && String(id) === targetStr;
      });
      if (found !== -1) newIndex = found;
    }

    return {
      list: list,
      newIndex: newIndex,
      mode: mode
    };
  }

  function getModeToast(mode, opts) {
    const o = opts || {};
    const normalized = normalizeMode(mode, MODES.ID);
    const variant = o.variant === 'kids' ? 'kids' : 'standard';
    if (o.toasts && o.toasts[normalized]) return o.toasts[normalized];
    return DEFAULT_TOASTS[variant][normalized];
  }

  function escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function injectCoreStyles(doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.head || typeof d.getElementById !== 'function') return false;
    if (d.getElementById('bsc-core-styles')) return true;

    const style = d.createElement('style');
    style.id = 'bsc-core-styles';
    style.textContent = [
      '.bsc-sort-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin:8px 0 10px;padding:6px 0;}',
      '.bsc-sort-group{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;}',
      '.bsc-sort-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:36px;padding:6px 12px;border-radius:10px;border:1.5px solid var(--bsc-border,#cbd5e1);background:var(--bsc-bg,#ffffff);color:var(--bsc-ink,#334155);font-size:13px;font-weight:700;line-height:1.25;cursor:pointer;touch-action:manipulation;transition:background-color .15s ease,border-color .15s ease,color .15s ease,transform .1s ease;}',
      '.bsc-sort-btn:hover:not(:disabled){border-color:var(--bsc-accent,#4f46e5);color:var(--bsc-accent,#4f46e5);background:var(--bsc-accent-soft,#eef2ff);}',
      '.bsc-sort-btn:active:not(:disabled){transform:translateY(1px);}',
      '.bsc-sort-btn.active{background:var(--bsc-accent,#4f46e5);border-color:var(--bsc-accent,#4f46e5);color:#ffffff;box-shadow:0 2px 6px rgba(15,23,42,.16);}',
      '.bsc-sort-btn:disabled{opacity:.55;cursor:not-allowed;}',
      '.bsc-sort-btn:focus-visible{outline:2.5px solid var(--bsc-accent,#4f46e5);outline-offset:2px;}',
      '.bsc-sort-bar.is-kids .bsc-sort-btn{min-height:42px;padding:8px 14px;border-radius:14px;font-size:15px;font-weight:800;}',
      '.bsc-sort-hint{font-size:12px;font-weight:700;color:#b45309;background:#fef3c7;border:1px solid #fcd34d;padding:3px 9px;border-radius:999px;}',
      '.bsc-sort-extra{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;}',
      '@media (max-width:480px){.bsc-sort-btn{font-size:12.5px;padding:6px 10px;}.bsc-sort-bar.is-kids .bsc-sort-btn{font-size:14px;padding:7px 11px;}}',
      '@media print{.bsc-sort-bar{display:none !important;}}'
    ].join('\n');
    d.head.appendChild(style);
    return true;
  }

  function renderToolbarHtml(activeMode, opts) {
    const o = opts || {};
    if (typeof document !== 'undefined' && o.autoInjectStyles !== false) {
      injectCoreStyles(document);
    }
    const mode = normalizeMode(activeMode, MODES.ID);
    const variant = o.variant === 'kids' ? 'kids' : 'standard';
    const baseLabels = DEFAULT_LABELS[variant];
    const labels = Object.assign({}, baseLabels, o.labels || {});
    const annotate = typeof o.annotate === 'function' ? o.annotate : null;
    const disabled = !!o.disabled;
    const disabledAttr = disabled ? ' disabled aria-disabled="true"' : '';
    const extraCls = o.toolbarClass ? (' ' + escapeHtml(o.toolbarClass)) : '';
    const kidsCls = variant === 'kids' ? ' is-kids' : '';
    const ariaLabel = escapeHtml(o.ariaLabel || '題號表排序方式');

    const buttonsHtml = VALID_MODES.map(function (m) {
      const isAct = m === mode;
      const rawLabel = labels[m] || baseLabels[m];
      const labelHtml = annotate ? annotate(rawLabel) : escapeHtml(rawLabel);
      return (
        '<button type="button" class="bsc-sort-btn' + (isAct ? ' active' : '') + '"' +
        ' data-bsc-sort="' + m + '"' +
        ' aria-pressed="' + (isAct ? 'true' : 'false') + '"' +
        disabledAttr + '>' + labelHtml + '</button>'
      );
    }).join('');

    const hintHtml = (disabled && o.disabledHint)
      ? '<span class="bsc-sort-hint">' + escapeHtml(o.disabledHint) + '</span>'
      : '';

    const extraRightHtml = o.extraRightHtml
      ? '<div class="bsc-sort-extra">' + o.extraRightHtml + '</div>'
      : '';

    return (
      '<div class="bsc-sort-bar' + kidsCls + extraCls + '" data-bsc-toolbar="1">' +
      '<div class="bsc-sort-group" role="group" aria-label="' + ariaLabel + '">' +
      buttonsHtml +
      hintHtml +
      '</div>' +
      extraRightHtml +
      '</div>'
    );
  }

  function bindToolbar(rootEl, onChange) {
    if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return;
    const buttons = rootEl.querySelectorAll('[data-bsc-sort]');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        const mode = normalizeMode(btn.getAttribute('data-bsc-sort'), MODES.ID);
        buttons.forEach(function (b) {
          const isAct = b.getAttribute('data-bsc-sort') === mode;
          if (b.classList) b.classList.toggle('active', isAct);
          if (typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        });
        if (typeof onChange === 'function') onChange(mode, btn);
      });
    });
  }

  return {
    VERSION: VERSION,
    MODES: MODES,
    VALID_MODES: VALID_MODES.slice(),
    DEFAULT_LABELS: DEFAULT_LABELS,
    normalizeMode: normalizeMode,
    loadMode: loadMode,
    saveMode: saveMode,
    attachOrigNo: attachOrigNo,
    sortItems: sortItems,
    reorderAndTrack: reorderAndTrack,
    getModeToast: getModeToast,
    renderToolbarHtml: renderToolbarHtml,
    bindToolbar: bindToolbar,
    injectCoreStyles: injectCoreStyles
  };
});
