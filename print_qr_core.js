/**
 * PrintQRCore v1.0.0
 * 共用 A4 列印 3 層級聯計算、題幹重複題號清理、QR URL 壓縮組裝與保序解析核心
 * Zero-Build Vanilla JS UMD/IIFE (支援瀏覽器 window.PrintQRCore 與 Node.js module.exports)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PrintQRCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const VERSION = '1.0.0';

  function resolvePublicBaseUrl(defaultPublicUrl, loc) {
    const targetLoc = loc || (typeof window !== 'undefined' && window.location ? window.location : null);
    const proto = (targetLoc && targetLoc.protocol) || '';
    const host = (targetLoc && targetLoc.hostname) || '';
    const origin = (targetLoc && targetLoc.origin) || '';
    const pathname = (targetLoc && targetLoc.pathname) || '';
    const isLocal = proto === 'file:' || host === 'localhost' || host === '127.0.0.1' || host === '::1' || !host || origin === 'null';
    if (isLocal && defaultPublicUrl) {
      return String(defaultPublicUrl);
    }
    if (origin && origin !== 'null') {
      return origin + pathname;
    }
    return String(defaultPublicUrl || '');
  }

  function defaultGetId(item) {
    if (item == null) return '';
    if (typeof item === 'object') return item.id != null ? String(item.id).trim() : '';
    return String(item).trim();
  }

  function encodeQueryPairs(pairs) {
    return pairs
      .filter(p => p && p[0] && p[1] != null && String(p[1]) !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
  }

  function buildPrintQrUrl(opts) {
    const o = opts || {};
    const baseUrl = resolvePublicBaseUrl(o.defaultPublicUrl || '', o.location);
    const getId = typeof o.getId === 'function' ? o.getId : defaultGetId;
    const compactThreshold = Number.isFinite(o.compactThreshold) ? o.compactThreshold : 15;
    const maxUrlLen = Number.isFinite(o.maxUrlLen) ? o.maxUrlLen : 1800;

    const basePairs = [];
    if (o.user) basePairs.push(['user', o.user]);
    if (o.mode) basePairs.push(['mode', o.mode]);
    if (o.subj) basePairs.push(['subj', o.subj]);
    if (o.school) basePairs.push(['school', o.school]);
    if (o.unit) basePairs.push(['unit', o.unit]);
    if (o.extraParams && typeof o.extraParams === 'object') {
      for (const [k, v] of Object.entries(o.extraParams)) {
        if (v != null && String(v) !== '') basePairs.push([k, v]);
      }
    }

    const seenIds = new Set();
    const ids = [];
    const selectedList = Array.isArray(o.selected) ? o.selected : [];
    for (const item of selectedList) {
      const id = getId(item);
      if (id && !seenIds.has(id)) {
        seenIds.add(id);
        ids.push(id);
      }
    }

    const joinUrl = (qs) => (qs ? `${baseUrl}?${qs}` : baseUrl);
    const baseQs = encodeQueryPairs(basePairs);

    if (ids.length === 0) {
      return joinUrl(baseQs);
    }

    let paramPart = '';
    const bank = Array.isArray(o.bank) ? o.bank : null;
    if (ids.length > compactThreshold && bank && bank.length > 0) {
      const idxMap = new Map();
      for (let i = 0; i < bank.length; i++) {
        const bid = getId(bank[i]);
        if (bid && !idxMap.has(bid)) idxMap.set(bid, i);
      }
      const indices = [];
      let allMapped = true;
      for (const id of ids) {
        if (!idxMap.has(id)) {
          allMapped = false;
          break;
        }
        indices.push(idxMap.get(id));
      }
      if (allMapped && indices.length > 0) {
        paramPart = `q_idx=${indices.map(n => n.toString(36)).join('.')}`;
      }
    }

    if (!paramPart) {
      paramPart = `quiz_ids=${ids.map(id => encodeURIComponent(id)).join(',')}`;
    }

    const fullUrl = joinUrl(baseQs ? `${baseQs}&${paramPart}` : paramPart);
    if (fullUrl.length <= maxUrlLen) {
      return fullUrl;
    }

    // URL 超長降級：優先使用 fallbackParams（或既有的 school / unit），避免 QR 容量爆表無法對焦
    const fbPairs = [...basePairs];
    const hasPair = (k) => fbPairs.some(p => p[0] === k);
    if (o.fallbackParams && typeof o.fallbackParams === 'object') {
      for (const [k, v] of Object.entries(o.fallbackParams)) {
        if (v != null && String(v) !== '' && !hasPair(k)) {
          fbPairs.push([k, v]);
        }
      }
    }
    const fbQs = encodeQueryPairs(fbPairs);
    return joinUrl(fbQs);
  }

  function toSearchParams(searchOrParams) {
    if (searchOrParams && typeof searchOrParams.get === 'function') {
      return searchOrParams;
    }
    if (typeof searchOrParams === 'string') {
      return new URLSearchParams(searchOrParams);
    }
    if (searchOrParams && typeof searchOrParams === 'object') {
      const sp = new URLSearchParams();
      for (const [k, v] of Object.entries(searchOrParams)) {
        if (v != null) sp.set(k, String(v));
      }
      return sp;
    }
    if (typeof window !== 'undefined' && window.location) {
      return new URLSearchParams(window.location.search || '');
    }
    return new URLSearchParams();
  }

  function resolveOrderedItemsFromParams(searchOrParams, bank, opts) {
    const o = opts || {};
    const params = toSearchParams(searchOrParams);
    const getId = typeof o.getId === 'function' ? o.getId : defaultGetId;
    const legacyIdMap = (o.legacyIdMap && typeof o.legacyIdMap === 'object') ? o.legacyIdMap : null;
    const list = Array.isArray(bank) ? bank : [];

    const userParam = (params.get('user') || '').trim();
    const modeParam = (params.get('mode') || '').trim();
    const subjParam = (params.get('subj') || '').trim();
    const schoolParam = (params.get('school') || '').trim();
    const unitParam = (params.get('unit') || '').trim();
    const quizIdsRaw = (params.get('quiz_ids') || '').trim();
    const qIdxRaw = (params.get('q_idx') || '').trim();

    const byId = new Map();
    for (const item of list) {
      const id = getId(item);
      if (id && !byId.has(id)) byId.set(id, item);
    }

    const seen = new Set();
    const items = [];
    let sourceType = '';

    if (quizIdsRaw) {
      sourceType = 'quiz_ids';
      const tokens = quizIdsRaw.split(',').map(s => s.trim()).filter(Boolean);
      for (const rawTok of tokens) {
        const mappedId = (legacyIdMap && legacyIdMap[rawTok]) ? legacyIdMap[rawTok] : rawTok;
        if (seen.has(mappedId)) continue;
        const found = byId.get(mappedId);
        if (found) {
          seen.add(mappedId);
          items.push(found);
        }
      }
    } else if (qIdxRaw) {
      sourceType = 'q_idx';
      const tokens = qIdxRaw.split('.').map(s => s.trim()).filter(Boolean);
      for (const tok of tokens) {
        if (!/^[0-9a-z]+$/i.test(tok)) continue;
        const idx = parseInt(tok, 36);
        if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) continue;
        const found = list[idx];
        const fid = getId(found);
        const dedupKey = fid || `__idx_${idx}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        items.push(found);
      }
    } else if (schoolParam && typeof o.filterBySchool === 'function') {
      sourceType = 'school';
      const filtered = o.filterBySchool(list, schoolParam) || [];
      for (const found of filtered) {
        const fid = getId(found);
        if (fid && !seen.has(fid)) {
          seen.add(fid);
          items.push(found);
        } else if (!fid) {
          items.push(found);
        }
      }
    } else if (unitParam && typeof o.filterByUnit === 'function') {
      sourceType = 'unit';
      const filtered = o.filterByUnit(list, unitParam) || [];
      for (const found of filtered) {
        const fid = getId(found);
        if (fid && !seen.has(fid)) {
          seen.add(fid);
          items.push(found);
        } else if (!fid) {
          items.push(found);
        }
      }
    }

    return {
      items,
      ids: items.map(getId).filter(Boolean),
      sourceType,
      userParam,
      modeParam,
      subjParam,
      schoolParam,
      unitParam,
    };
  }

  function stripLeadingQuestionNumber(text) {
    return String(text == null ? '' : text).replace(/^\s*\d+[.．]\s+/, '');
  }

  function computeCascadeCounts(opts) {
    const o = opts || {};
    const basePool = Array.isArray(o.basePool) ? o.basePool : [];
    const batchDefs = Array.isArray(o.batchDefs) ? o.batchDefs : [{ id: 'ALL', label: '全部' }];
    const bandDefs = Array.isArray(o.bandDefs) ? o.bandDefs : [{ id: 'ALL', label: '全部' }];
    const getBatch = typeof o.getBatch === 'function' ? o.getBatch : (q => (q && q.batch) || '');
    const getBand = typeof o.getBand === 'function' ? o.getBand : (q => (q && q.band) || '');

    const batchCounts = { ALL: basePool.length };
    for (const def of batchDefs) {
      if (def.id === 'ALL') continue;
      batchCounts[def.id] = basePool.filter(q => {
        if (typeof def.match === 'function') return !!def.match(q);
        return getBatch(q) === def.id;
      }).length;
    }

    let activeBatch = o.activeBatch || 'ALL';
    if (!batchDefs.some(d => d.id === activeBatch) || (activeBatch !== 'ALL' && (batchCounts[activeBatch] || 0) === 0)) {
      activeBatch = 'ALL';
    }

    const batchDef = batchDefs.find(d => d.id === activeBatch);
    const batchPool = activeBatch === 'ALL'
      ? basePool
      : basePool.filter(q => (batchDef && typeof batchDef.match === 'function') ? !!batchDef.match(q) : getBatch(q) === activeBatch);

    const bandCounts = { ALL: batchPool.length };
    for (const def of bandDefs) {
      if (def.id === 'ALL') continue;
      bandCounts[def.id] = batchPool.filter(q => {
        if (typeof def.match === 'function') return !!def.match(q);
        return getBand(q) === def.id;
      }).length;
    }

    let activeBand = o.activeBand || 'ALL';
    if (!bandDefs.some(d => d.id === activeBand) || (activeBand !== 'ALL' && (bandCounts[activeBand] || 0) === 0)) {
      activeBand = 'ALL';
    }

    const bandDef = bandDefs.find(d => d.id === activeBand);
    const pool = activeBand === 'ALL'
      ? batchPool
      : batchPool.filter(q => (bandDef && typeof bandDef.match === 'function') ? !!bandDef.match(q) : getBand(q) === activeBand);

    return {
      basePool,
      batchPool,
      pool,
      batchCounts,
      bandCounts,
      activeBatch,
      activeBand,
    };
  }

  return {
    VERSION,
    resolvePublicBaseUrl,
    buildPrintQrUrl,
    resolveOrderedItemsFromParams,
    stripLeadingQuestionNumber,
    computeCascadeCounts,
  };
});
