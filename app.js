// ============================================================================
// 五上自然 & 社會雙科特訓 (app.js)
// 1. 頂部與首頁「🌿 自然科 ｜ 🏛️ 社會科」毫秒切換標籤 + 雙主題配色
// 2. 頂部嵌入式折疊題號盤 (46x42px，淨錯誤深淺色階，點擊上方按鈕向下展開)
// 3. 支援是非改錯(binary)、單選(mcq)、複選(multi)、配合(match)、紙筆自評(self_eval)與題組(group)
// 4. 帳號與儲存徹底隔離：hugo + test1~3、g5_*、/g5_science_* & /g5_social_*
// ============================================================================

const ACTIVE_SUBJECT_KEY = 'g5_scisoc_active_subject';
const ACTIVE_USER_KEY = 'g5_scisoc_active_user';
const CLOUD_SYNC_URL_KEY = 'g5_scisoc_firebase_db_url';
const DEFAULT_FIREBASE_DB_URL = 'https://math-review-6-default-rtdb.asia-southeast1.firebasedatabase.app';
const DEFAULT_PUBLIC_APP_URL = 'https://ddd8836203.github.io/science_review_5/';

const PRINT_BATCH_DEFS = [
  { id: 'ALL', label: '全部題型' },
  { id: 'binary', label: '⭕ 是非題', match: q => q.type === 'binary' },
  { id: 'mcq', label: '🔘 單選/配合', match: q => q.type === 'mcq' || q.type === 'match' },
  { id: 'multi', label: '☑️ 複選題', match: q => q.type === 'multi' },
  { id: 'group', label: '📋 綜合題組', match: q => q.type === 'group' },
  { id: 'self_eval', label: '✍️ 簡答/自評', match: q => q.type === 'self_eval' }
];

const PRINT_SECTION_DEFS = [
  { id: 'binary', title: '是非題', match: q => q.type === 'binary' },
  { id: 'mcq', title: '選擇題', match: q => !q.type || q.type === 'mcq' },
  { id: 'multi', title: '複選題', match: q => q.type === 'multi' },
  { id: 'match', title: '配合題', match: q => q.type === 'match' },
  { id: 'self_eval', title: '簡答與紙筆題', match: q => q.type === 'self_eval' },
  { id: 'group', title: '閱讀與實驗題組', match: q => q.type === 'group' }
];

const PRINT_BAND_DEFS = [
  { id: 'ALL', label: '全部難度', short: '全部難度' },
  { id: 'easy', label: '🟢 基礎 ★1', short: '基礎 ★1', match: q => (q.difficulty || 2) <= 1 },
  { id: 'mid', label: '🟡 標準 ★2', short: '標準 ★2', match: q => (q.difficulty || 2) === 2 },
  { id: 'hard', label: '🔴 進階 ★3+', short: '進階 ★3+', match: q => (q.difficulty || 2) >= 3 }
];

const USERS = [
  { id: 'hugo',  name: 'HUGO',   role: '正式學員', icon: '🦁', color: '#059669', bg: '#ecfdf5', isTest: false },
  { id: 'test1', name: 'Test 1', role: '測試帳號', icon: '🧪', color: '#0284c7', bg: '#e0f2fe', isTest: true },
  { id: 'test2', name: 'Test 2', role: '測試帳號', icon: '🔬', color: '#d97706', bg: '#fef3c7', isTest: true },
  { id: 'test3', name: 'Test 3', role: '測試帳號', icon: '🧭', color: '#7c3aed', bg: '#f3e8ff', isTest: true }
];

const state = {
  subject: localStorage.getItem(ACTIVE_SUBJECT_KEY) || 'science', // 'science' | 'social'
  currentUser: localStorage.getItem(ACTIVE_USER_KEY) || 'hugo',
  view: 'dashboard', // 'dashboard' | 'quiz' | 'result' | 'error_book' | 'print' | 'export' | 'review'
  currentReviewUnitId: 'U3',
  
  // 跨裝置雲端同步 (Firebase Realtime DB)
  cloudDbUrl: localStorage.getItem(CLOUD_SYNC_URL_KEY) || DEFAULT_FIREBASE_DB_URL,
  cloudSyncStatus: 'synced', // 'syncing' | 'synced' | 'offline'
  
  // Quiz session
  quizTitle: '',
  quizSubtitle: '',
  quizMode: 'unit', // 'unit' | 'school' | 'error_book' | 'all'
  currentUnitId: 'EXAM_MID2',
  examSchool: 'ALL',
  examSchoolByUnit: { EXAM_MID2: 'ALL' },
  quizQuestions: [],
  quizIndex: 0,
  answers: {}, // qId -> { result: 'ok'|'bad', selected: string|Array, revealed: boolean, timeSeconds: number }
  multiSelections: {},
  selfEvalRevealed: {}, // qId -> boolean (紙筆大題是否已展開看標準答案)
  subAnswers: {}, // qId -> { [subId]: { result: 'ok'|'bad', selected, revealed: true } }
  subMultiSelections: {}, // qId -> { [subId]: Set }
  subSelfEvalRevealed: {}, // qId -> { [subId]: boolean }
  sessionStartTime: 0,
  questionStartTime: 0,
  
  // Drawer (位於題目上方)
  drawerOpen: false,
  quizPreserveOrder: false,
  boardSortMode: (typeof window !== 'undefined' && window.BoardSortCore ? window.BoardSortCore.loadMode('g5_scisoc_board_sort', 'id') : 'id'),

  // Error book filter
  errorFilterSchool: 'ALL',

  // Print config (3 層級聯篩選 + 同批題序鎖定)
  printSelectionIds: null,
  printConfig: {
    unitId: null,
    unitIds: [],
    school: 'ALL',
    batch: 'ALL',
    band: 'ALL',
    count: 25,
    includeAnswers: false,
    layoutDensity: 'standard'
  }
};

// ============================================================================
// 0. 雙科動態資料與儲存空間轉接器 (Subject Adapters)
// ============================================================================
function isSocial() {
  return state.subject === 'social';
}
function getStoragePrefix() {
  return isSocial() ? 'g5_social_' : 'g5_science_';
}
function getCloudUsersNode() {
  return isSocial() ? 'g5_social_users' : 'g5_science_users';
}
function getCloudLogsNode() {
  return isSocial() ? 'g5_social_logs' : 'g5_science_logs';
}
function getActiveQuestionBank() {
  return isSocial()
    ? (window.SOCIAL_QUESTION_BANK || [])
    : (window.QUESTION_BANK || []);
}
function getActiveLessons() {
  return isSocial()
    ? (window.SOCIAL_LESSONS || [])
    : (window.LESSONS || []);
}
function isExamUnitId(unitId) {
  if (!unitId) return false;
  if (unitId === 'EXAM_MID2') return true;
  return getActiveLessons().some(u => u.id === unitId && !!u.isExam);
}
function getExamSchool(unitId = state.currentUnitId) {
  if (state.examSchoolByUnit && state.examSchoolByUnit[unitId]) {
    return state.examSchoolByUnit[unitId];
  }
  return state.examSchool || 'ALL';
}
function setExamSchool(unitId, schoolKey) {
  if (!state.examSchoolByUnit) state.examSchoolByUnit = {};
  state.examSchoolByUnit[unitId] = schoolKey || 'ALL';
  state.examSchool = schoolKey || 'ALL';
}
function getActiveSchools(unitId = state.currentUnitId) {
  if (unitId === 'EXAM_MID2' || !unitId) {
    return isSocial()
      ? (window.SOCIAL_EXAM_MID2_SCHOOLS || [])
      : (window.EXAM_MID2_SCHOOLS || []);
  }
  return isSocial()
    ? (window.SOCIAL_EXAM_MID2_SCHOOLS || window.SOCIAL_EXAM_SCHOOLS || [])
    : (window.EXAM_MID2_SCHOOLS || window.EXAM_SCHOOLS || []);
}
function getMergedErrorSchools() {
  const s2 = getActiveSchools('EXAM_MID2');
  const seen = new Set();
  const out = [];
  for (const s of s2) {
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    if (s.id === 'ALL') {
      out.push({ ...s, shortName: '全部範圍' });
    } else {
      out.push(s);
    }
  }
  return out;
}
function getActiveReviews() {
  return isSocial()
    ? (window.SOCIAL_UNIT_REVIEWS || {})
    : (window.UNIT_REVIEWS || {});
}

function updateSubjectThemeUI() {
  document.body.setAttribute('data-subject', state.subject);
  const markEl = document.getElementById('brand-mark');
  const titleEl = document.getElementById('brand-title');
  const subEl = document.getElementById('brand-subtitle');
  const tabSci = document.getElementById('tab-subj-science');
  const tabSoc = document.getElementById('tab-subj-social');

  if (isSocial()) {
    if (markEl) markEl.textContent = '社';
    if (titleEl) titleEl.textContent = '五上社會特訓';
    if (subEl) subEl.textContent = '康軒五上期末 × 14校名校真題';
    document.title = '五上社會特訓｜尋根探源・大航海時代・4D解析・名校期末真題';
  } else {
    if (markEl) markEl.textContent = '自';
    if (titleEl) titleEl.textContent = '五上自然特訓';
    if (subEl) subEl.textContent = '康軒五上期末 × 11校名校真題';
    document.title = '五上自然特訓｜神秘的天空・燃燒和生鏽・4D解析・名校期末真題';
  }
  tabSci?.classList.toggle('active', !isSocial());
  tabSoc?.classList.toggle('active', isSocial());
}

function switchSubject(subj) {
  if (subj !== 'science' && subj !== 'social') return;
  if (state.subject === subj && state.view === 'dashboard') return;
  window.ReviewTTS?.stop();
  state.subject = subj;
  localStorage.setItem(ACTIVE_SUBJECT_KEY, subj);
  state.examSchool = 'ALL';
  state.examSchoolByUnit = { EXAM_MID2: 'ALL' };
  state.errorFilterSchool = 'ALL';
  state.currentReviewUnitId = 'U3';
  state.drawerOpen = false;
  state.printSelectionIds = null;
  state.printConfig.unitId = null;
  state.printConfig.unitIds = [];
  state.printConfig.school = 'ALL';
  state.printConfig.batch = 'ALL';
  state.printConfig.band = 'ALL';
  state.view = 'dashboard';
  updateSubjectThemeUI();
  updateNavBadge();
  showToast(subj === 'social' ? '🏛️ 已切換至【五上社會科（康軒期末）】' : '🌿 已切換至【五上自然科（康軒期末）】');
  syncFromCloud(state.currentUser, false);
  render();
}

// ============================================================================
// 1. 本地儲存與計數 (LocalStorage & Error Counts)
// ============================================================================
function getUserKey(key, uid = state.currentUser) {
  return `${getStoragePrefix()}u_${uid}_${key}`;
}

function getCurrentUserObj() {
  return USERS.find(u => u.id === state.currentUser) || USERS[0];
}

function isQuestionMastered(qId, ccMap, ecMap) {
  const corr = (ccMap && ccMap[qId]) || 0;
  const err = (ecMap && ecMap[qId]) || 0;
  return corr > 0 && (err - corr) <= 0;
}

function getUserStatsSummary(uid) {
  const eb = getErrorBook(uid);
  const ec = getErrorCounts(uid);
  const cc = getCorrectCounts(uid);
  const history = getFullHistory(uid);
  const bank = getActiveQuestionBank();
  const totalInBank = bank.length || 1;

  let masteredCount = 0;
  bank.forEach(q => {
    if (isQuestionMastered(q.id, cc, ec)) masteredCount++;
  });
  const pct = totalInBank > 0 ? Math.round((masteredCount / totalInBank) * 100) : 0;
  return {
    mastered: masteredCount,
    pct,
    errCount: eb.length,
    sessions: history.length
  };
}

function updateNavUserUI() {
  const curUser = getCurrentUserObj();
  const iconEl = document.getElementById('nav-user-icon');
  const nameEl = document.getElementById('nav-user-name');
  const btn = document.getElementById('nav-user');
  if (iconEl) iconEl.textContent = curUser.icon;
  if (nameEl) nameEl.textContent = curUser.name;
  if (btn) {
    btn.style.borderColor = curUser.color;
    btn.style.background = curUser.bg;
    btn.style.color = curUser.color;
  }
}

function switchUser(uid) {
  const user = USERS.find(u => u.id === uid);
  if (!user) return;
  state.currentUser = user.id;
  localStorage.setItem(ACTIVE_USER_KEY, user.id);
  updateNavUserUI();
  updateNavBadge();
  closeUserDropdown();
  showToast(`已切換至學員：${user.name} (${user.role})`);
  syncFromCloud(user.id, false);
  render();
}

async function resetTestUser(uid) {
  const user = USERS.find(u => u.id === uid);
  if (!user || !user.isTest) return;
  // 清空本機當前科目
  localStorage.removeItem(getUserKey('errorBook', uid));
  localStorage.removeItem(getUserKey('errorCounts', uid));
  localStorage.removeItem(getUserKey('correctCounts', uid));
  localStorage.removeItem(getUserKey('full_history', uid));
  localStorage.removeItem(getUserKey('recent_answer_logs', uid));
  
  // 同步清空雲端對應節點
  if (state.cloudDbUrl) {
    try {
      const base = state.cloudDbUrl.replace(/\/+$/, '');
      await fetch(`${base}/${getCloudUsersNode()}/${uid}.json`, { method: 'DELETE' });
    } catch (e) {}
  }

  showToast(`已清空【${user.name}】在${isSocial() ? '社會科' : '自然科'}的測驗與錯題紀錄 🧹`);
  updateNavBadge();
  renderUserDropdown();
  if (state.currentUser === uid) {
    render();
  }
}

function renderUserDropdown() {
  const menu = document.getElementById('user-dropdown-menu');
  if (!menu) return;
  
  const subjLabel = isSocial() ? '社會科' : '自然科';
  const itemsHtml = USERS.map(u => {
    const isCurrent = u.id === state.currentUser;
    const st = getUserStatsSummary(u.id);
    return `
      <div class="user-dropdown-item ${isCurrent ? 'active' : ''}" style="--u-color:${u.color}; --u-bg:${u.bg};">
        <div class="user-item-main" data-select-user="${u.id}">
          <span class="user-item-avatar">${u.icon}</span>
          <div class="user-item-meta">
            <div class="user-item-header">
              <span class="user-item-name">${u.name}</span>
              <span class="user-item-role">${u.role}</span>
              ${isCurrent ? `<span class="user-item-badge">✔ 使用中</span>` : ''}
            </div>
            <div class="user-item-stats">
              <span>${subjLabel}掌握 <b>${st.pct}%</b></span>
              <span>·</span>
              <span class="${st.errCount > 0 ? 'err-alert' : ''}">錯題 <b>${st.errCount}</b> 題</span>
              <span>·</span>
              <span>練習 <b>${st.sessions}</b> 題次</span>
            </div>
          </div>
        </div>
        <div class="user-item-actions">
          ${!isCurrent ? `
            <button type="button" class="btn-dropdown-select" data-select-user="${u.id}">切換</button>
          ` : ''}
          ${u.isTest ? `
            <button type="button" class="btn-dropdown-reset" data-reset-test="${u.id}" title="一鍵清空此測試帳號紀錄">🧹 清空</button>
          ` : `
            <span class="user-protect-badge" title="HUGO 正式學員紀錄受到嚴格保護">🔒 保護中</span>
          `}
        </div>
      </div>
    `;
  }).join('');

  menu.innerHTML = `
    <div class="user-dropdown-head">
      <div class="user-dropdown-title">
        <b>👥 切換學習帳號（${subjLabel}）</b>
        <small>各學員與各科進度、錯題本完全獨立隔離</small>
      </div>
      <button type="button" class="user-dropdown-close-btn" id="btn-close-user-dropdown" aria-label="關閉選單">✕</button>
    </div>
    <div class="user-dropdown-list">
      ${itemsHtml}
    </div>
    <div class="user-dropdown-foot">
      <div class="cloud-sync-card">
        <div class="cloud-sync-header">
          <div class="cloud-sync-title">
            <span>☁️ 跨裝置雲端同步</span>
            <span class="cloud-status-badge ${state.cloudSyncStatus}">${state.cloudSyncStatus === 'synced' ? '🟢 已連線同步' : state.cloudSyncStatus === 'syncing' ? '🟡 同步中' : '⚪ 本機儲存'}</span>
          </div>
          <button type="button" class="btn-sync-now" id="btn-sync-now" title="立即與 Firebase 同步">🔄 立即同步</button>
        </div>
        <div class="cloud-sync-desc">
          ${subjLabel}進度獨立儲存在 <code>/${getCloudUsersNode()}/${state.currentUser}.json</code>，電腦與 iPad 自動即時同步。
        </div>
      </div>
      <div class="user-dropdown-foot-hint">
        <span>💡 測試帳號可隨時一鍵清空，絕不影響 HUGO 的正式作答歷程與錯題本。</span>
      </div>
    </div>
  `;

  document.getElementById('btn-close-user-dropdown')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeUserDropdown();
  });

  menu.querySelectorAll('[data-select-user]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const uid = el.getAttribute('data-select-user');
      switchUser(uid);
    });
  });

  menu.querySelectorAll('[data-reset-test]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const uid = btn.getAttribute('data-reset-test');
      const u = USERS.find(x => x.id === uid);
      if (confirm(`確定要清空測試帳號【${u?.name}】在${subjLabel}的所有測驗歷程與錯題紀錄嗎？`)) {
        resetTestUser(uid);
      }
    });
  });

  document.getElementById('btn-sync-now')?.addEventListener('click', (e) => {
    e.stopPropagation();
    syncFromCloud(state.currentUser, true);
  });
}

function toggleUserDropdown() {
  const menu = document.getElementById('user-dropdown-menu');
  const btn = document.getElementById('nav-user');
  if (!menu) return;
  const isOpen = menu.style.display === 'block';
  if (isOpen) {
    closeUserDropdown();
  } else {
    renderUserDropdown();
    menu.style.display = 'block';
    btn?.setAttribute('aria-expanded', 'true');
    btn?.classList.add('dropdown-open');
  }
}

function closeUserDropdown() {
  const menu = document.getElementById('user-dropdown-menu');
  const btn = document.getElementById('nav-user');
  if (menu) menu.style.display = 'none';
  btn?.setAttribute('aria-expanded', 'false');
  btn?.classList.remove('dropdown-open');
}

// ============================================================================
// 1.1 跨裝置雲端同步模組 (Firebase Realtime DB REST API)
// 自然節點：/g5_science_users/${uid}.json ｜ 社會節點：/g5_social_users/${uid}.json
// ============================================================================

function mergeCounts(localMap = {}, remoteMap = {}) {
  const res = { ...localMap };
  for (const [k, v] of Object.entries(remoteMap || {})) {
    res[k] = Math.max(res[k] || 0, v || 0);
  }
  return res;
}

let cloudSyncTimer = null;
function scheduleCloudPush() {
  if (!state.cloudDbUrl) return;
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => pushToCloud(state.currentUser), 1000);
}

function updateSyncStatusUI() {
  const badge = document.querySelector('.cloud-status-badge');
  if (badge) {
    badge.className = `cloud-status-badge ${state.cloudSyncStatus}`;
    badge.textContent = state.cloudSyncStatus === 'synced' ? '🟢 已連線同步' : state.cloudSyncStatus === 'syncing' ? '🟡 同步中' : '⚪ 本機儲存';
  }
}

async function pushToCloud(uid = state.currentUser) {
  if (!state.cloudDbUrl) return;
  const base = state.cloudDbUrl.replace(/\/+$/, '');
  const payload = {
    updatedAt: new Date().toISOString(),
    errorBook: getErrorBook(uid),
    errorCounts: getErrorCounts(uid),
    correctCounts: getCorrectCounts(uid),
    full_history: getFullHistory(uid)
  };
  try {
    state.cloudSyncStatus = 'syncing';
    updateSyncStatusUI();
    const res = await fetch(`${base}/${getCloudUsersNode()}/${uid}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      state.cloudSyncStatus = 'synced';
    } else {
      state.cloudSyncStatus = 'offline';
    }
  } catch (e) {
    state.cloudSyncStatus = 'offline';
  }
  updateSyncStatusUI();
}

async function syncFromCloud(uid = state.currentUser, notify = false) {
  if (!state.cloudDbUrl) return;
  const base = state.cloudDbUrl.replace(/\/+$/, '');
  try {
    state.cloudSyncStatus = 'syncing';
    updateSyncStatusUI();
    const res = await fetch(`${base}/${getCloudUsersNode()}/${uid}.json`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data && typeof data === 'object') {
      const localEB = getErrorBook(uid);
      const remoteEB = Array.isArray(data.errorBook) ? data.errorBook : [];
      const mergedEB = [...new Set([...localEB, ...remoteEB])];
      localStorage.setItem(getUserKey('errorBook', uid), JSON.stringify(mergedEB));

      if (data.errorCounts) {
        localStorage.setItem(getUserKey('errorCounts', uid), JSON.stringify(mergeCounts(getErrorCounts(uid), data.errorCounts)));
      }
      if (data.correctCounts) {
        localStorage.setItem(getUserKey('correctCounts', uid), JSON.stringify(mergeCounts(getCorrectCounts(uid), data.correctCounts)));
      }

      if (Array.isArray(data.full_history) && data.full_history.length > getFullHistory(uid).length) {
        localStorage.setItem(getUserKey('full_history', uid), JSON.stringify(data.full_history));
      }

      state.cloudSyncStatus = 'synced';
      updateNavBadge();
      updateNavUserUI();
      if (notify) showToast('✅ 雲端最新進度與作答次數已同步完成！');
      render();
    } else {
      await pushToCloud(uid);
      state.cloudSyncStatus = 'synced';
      if (notify) showToast('☁️ 已將本機做題進度備份至 Firebase 雲端！');
    }
  } catch (e) {
    state.cloudSyncStatus = 'offline';
    if (notify) showToast('⚠️ 雲端連線失敗，目前使用本機離線儲存');
  }
  updateSyncStatusUI();
}

function resolveQuestionExportInfo(q) {
  let optsStr = '';
  let correctStr = '';
  if ((q.type === 'mcq' || q.type === 'match') && Array.isArray(q.options)) {
    optsStr = q.options.map((o, idx) => `[${idx + 1}] ${o.text}${o.isCorrect ? '*' : ''}`).join(' | ');
    correctStr = q.correctAnswer || q.options.find(o => o.isCorrect)?.text || '';
  } else if (q.type === 'binary') {
    optsStr = `正解: ${q.correctAnswer}`;
    correctStr = q.correctAnswer || '';
  } else if (q.type === 'self_eval') {
    optsStr = `紙筆自評大題｜標準答案: ${q.correctAnswer}`;
    correctStr = q.correctAnswer || '';
  } else if (q.type === 'group') {
    const subs = Array.isArray(q.subQuestions) ? q.subQuestions : [];
    optsStr = `綜合題組(${subs.length}小題)`;
    correctStr = subs.map((s, idx) => {
      const lbl = s.label || `(${idx + 1})`;
      const sCorr = s.correctAnswer || (Array.isArray(s.options) ? s.options.filter(o => o.isCorrect).map(o => o.text).join('、') : '');
      return `${lbl} ${sCorr}`;
    }).join(' ｜ ');
  } else if (q.type === 'multi' && Array.isArray(q.options)) {
    optsStr = q.options.map((o, idx) => `[${idx + 1}] ${o.text}${o.isCorrect ? '*' : ''}`).join(' | ');
    correctStr = q.correctAnswer || q.options.filter(o => o.isCorrect).map(o => o.text).join('、') || '';
  } else {
    optsStr = '多選複選題';
    correctStr = q.correctAnswer || (Array.isArray(q.options) ? q.options.filter(o => o.isCorrect).map(o => o.text).join('、') : '');
  }
  const trap = q.misconception || (Array.isArray(q.subQuestions) ? q.subQuestions.map(s => s.misconception).filter(Boolean).join('；') : '');
  const concept = q.coreConcept || (Array.isArray(q.subQuestions) ? q.subQuestions.map(s => s.coreConcept).filter(Boolean).join('；') : '');
  return { optsStr, correctStr, trap, concept };
}

// 逐題做題流水帳（直推雲端，只寫不讀，供日後 AI 分析診斷）
async function pushSlimLogToCloud(q, isCorrect, studentAnswer, durationSec) {
  const nowMs = Date.now();
  const { optsStr, correctStr } = resolveQuestionExportInfo(q);
  const ansStr = Array.isArray(studentAnswer) ? studentAnswer.join('、') : String(studentAnswer);
  const resCode = isCorrect ? 'ok' : 'bad';
  const secVal = durationSec || 1;

  const entry = window.AIExportCore?.createSlimLogEntry
    ? window.AIExportCore.createSlimLogEntry({
        ts: nowMs,
        subj: state.subject,
        id: q.id,
        unit: q.unitId || '',
        cat: q.type || '',
        sch: q.school || '',
        q: q.question,
        opts: optsStr,
        correct: correctStr,
        ans: ansStr,
        res: resCode,
        sec: secVal,
        trap: q.misconception || '',
        concept: q.coreConcept || '',
        extra: { domain: q.domain || '' }
      })
    : {
        v: 2,
        ts: nowMs,
        t: new Date(nowMs).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }),
        subj: state.subject,
        id: q.id,
        unit: q.unitId || '',
        cat: q.type || '',
        sch: q.school || '',
        domain: q.domain || '',
        q: q.question,
        opts: optsStr,
        correct: correctStr,
        ans: ansStr,
        res: resCode,
        sec: secVal,
        trap: q.misconception || '',
        concept: q.coreConcept || ''
      };

  try {
    const raw = localStorage.getItem(getUserKey('recent_answer_logs')) || '[]';
    const arr = JSON.parse(raw);
    arr.unshift(entry);
    if (arr.length > 200) arr.length = 200;
    localStorage.setItem(getUserKey('recent_answer_logs'), JSON.stringify(arr));
  } catch (e) {}

  if (!state.cloudDbUrl) return;
  const base = state.cloudDbUrl.replace(/\/+$/, '');
  const uid = state.currentUser;
  const logKey = `${nowMs}_${q.id}`;
  try {
    await fetch(`${base}/${getCloudLogsNode()}/${uid}/${logKey}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry)
    });
  } catch (e) {}
}

function getErrorBook(uid = state.currentUser) {
  try { return JSON.parse(localStorage.getItem(getUserKey('errorBook', uid)) || '[]'); }
  catch { return []; }
}
function saveErrorBook(list, uid = state.currentUser) {
  localStorage.setItem(getUserKey('errorBook', uid), JSON.stringify([...new Set(list)]));
  updateNavBadge();
  scheduleCloudPush();
}

function getErrorCounts(uid = state.currentUser) {
  try { return JSON.parse(localStorage.getItem(getUserKey('errorCounts', uid)) || '{}'); }
  catch { return {}; }
}
function saveErrorCounts(map, uid = state.currentUser) {
  localStorage.setItem(getUserKey('errorCounts', uid), JSON.stringify(map));
  scheduleCloudPush();
}

function getCorrectCounts(uid = state.currentUser) {
  try { return JSON.parse(localStorage.getItem(getUserKey('correctCounts', uid)) || '{}'); }
  catch { return {}; }
}
function saveCorrectCounts(map, uid = state.currentUser) {
  localStorage.setItem(getUserKey('correctCounts', uid), JSON.stringify(map));
  scheduleCloudPush();
}

function getFullHistory(uid = state.currentUser) {
  try { return JSON.parse(localStorage.getItem(getUserKey('full_history', uid)) || '[]'); }
  catch { return []; }
}
function appendFullHistory(entry, uid = state.currentUser) {
  const history = getFullHistory(uid);
  history.push(entry);
  if (history.length > 1000) history.shift();
  localStorage.setItem(getUserKey('full_history', uid), JSON.stringify(history));
}

function getNetError(qId, uid = state.currentUser) {
  const ec = getErrorCounts(uid);
  const cc = getCorrectCounts(uid);
  return (ec[qId] || 0) - (cc[qId] || 0);
}

function getHeatClass(netError) {
  if (netError >= 3) return 'heat-bad-heavy';
  if (netError === 2) return 'heat-bad-mid';
  if (netError === 1) return 'heat-bad-light';
  if (netError === 0) return 'heat-tie';
  if (netError === -1) return 'heat-ok-light';
  return 'heat-ok-heavy';
}

function updateNavBadge() {
  const eb = getErrorBook();
  const el = document.getElementById('nav-error-count');
  if (el) {
    el.textContent = eb.length;
    el.className = `pill ${eb.length === 0 ? 'zero' : ''}`;
  }
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 2200);
}

function makeQRCode(url) {
  if (typeof qrcode === 'undefined' || !url) return '';
  try {
    const qr = qrcode(0, 'L');
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({ cellSize: 2, margin: 1 });
  } catch (e) {
    return '';
  }
}

function stripQuestionNumber(text) {
  if (typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.stripLeadingQuestionNumber === 'function') {
    return window.PrintQRCore.stripLeadingQuestionNumber(text);
  }
  return String(text == null ? '' : text).replace(/^\s*\d+[.．]\s+/, '');
}

// ============================================================================
// 2. 視圖切換與導覽 (Router)
// ============================================================================
function setView(view) {
  if (view !== 'review') {
    window.ReviewTTS?.stop();
  }
  state.view = view;
  state.drawerOpen = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  render();
}

function render() {
  const app = document.getElementById('app');
  if (!app) return;
  updateNavBadge();

  if (state.view === 'dashboard') {
    app.innerHTML = renderDashboardView();
    bindDashboardEvents();
  } else if (state.view === 'quiz') {
    app.innerHTML = renderQuizView();
    bindQuizEvents();
  } else if (state.view === 'result') {
    app.innerHTML = renderResultView();
    bindResultEvents();
  } else if (state.view === 'error_book') {
    app.innerHTML = renderErrorBookView();
    bindErrorBookEvents();
  } else if (state.view === 'print') {
    app.innerHTML = renderPrintView();
    bindPrintEvents();
  } else if (state.view === 'export') {
    app.innerHTML = renderExportView();
    bindExportEvents();
  } else if (state.view === 'review') {
    app.innerHTML = renderReviewView();
    bindReviewEvents();
  }
}

// ============================================================================
// 3. 首頁儀表板 (Dashboard) — 支援期末段考卡片 (EXAM_MID2) 與雙軌篩選
// ============================================================================
function getFilteredQuestions(unitId, schoolKey = null) {
  const bank = getActiveQuestionBank();
  if (isExamUnitId(unitId)) {
    const sk = schoolKey || getExamSchool(unitId);
    if (sk === 'ALL') {
      return bank.filter(q => q.unitId === unitId);
    }
    return bank.filter(q => q.unitId === unitId && q.schoolKey === sk);
  }
  return bank.filter(q =>
    q.unitId === unitId ||
    q.lessonId === unitId ||
    q.targetUnitId === unitId ||
    (Array.isArray(q.secondaryUnitIds) && q.secondaryUnitIds.includes(unitId))
  );
}

function getUnitStats(unitId, schoolKey = null) {
  const effectiveSchool = isExamUnitId(unitId) ? (schoolKey || getExamSchool(unitId)) : 'ALL';
  const pool = getFilteredQuestions(unitId, effectiveSchool);
  const eb = getErrorBook();
  const ccMap = getCorrectCounts();
  const ecMap = getErrorCounts();
  
  const errCount = pool.filter(q => eb.includes(q.id)).length;
  const mastered = pool.filter(q => isQuestionMastered(q.id, ccMap, ecMap)).length;
  const pct = pool.length > 0 ? Math.round((mastered / pool.length) * 100) : 0;
  return { total: pool.length, errCount, mastered, pct };
}

function getGlobalStats() {
  const bank = getActiveQuestionBank();
  const eb = getErrorBook();
  const ccMap = getCorrectCounts();
  const ecMap = getErrorCounts();
  const mastered = bank.filter(q => isQuestionMastered(q.id, ccMap, ecMap)).length;
  const pct = bank.length > 0 ? Math.round((mastered / bank.length) * 100) : 0;
  return { total: bank.length, mastered, pct, errors: eb.length };
}

function renderDashboardView() {
  const g = getGlobalStats();
  const curUser = getCurrentUserObj();
  const lessons = getActiveLessons();
  const socialMode = isSocial();
  const hasMid2 = lessons.some(u => u.id === 'EXAM_MID2') && getFilteredQuestions('EXAM_MID2', 'ALL').length > 0;

  const heroTitle = socialMode
    ? `${curUser.icon} ${curUser.name} 的五上社會特訓 🏛️`
    : `${curUser.icon} ${curUser.name} 的五上自然特訓 🔬`;
  const heroDesc = socialMode
    ? '108課綱 康軒版五上期末（尋根探源話臺灣・大航海時代的臺灣） × 4D解析＆14校期末真題'
    : '108課綱 康軒版五上期末（神秘的天空・燃燒和生鏽） × 4D解析＆11校期末真題';
  const mapDesc = socialMode
    ? '康軒版五上社會 · 第三～四單元重點 ＋ 期末名校真題（含舊制跨單元分流）'
    : '康軒版五上自然 · 第三～四單元重點 ＋ 期末名校真題';

  const unitCardsHtml = lessons.map(u => {
    const isExamUnit = !!u.isExam;
    const examSchools = isExamUnit ? getActiveSchools(u.id) : [];
    const curExamSchool = isExamUnit ? getExamSchool(u.id) : 'ALL';
    const realSchoolCount = examSchools.filter(s => s.id !== 'ALL').length;
    const schoolCountBadge = `🏆 ${realSchoolCount}校全真考卷`;
    const st = getUnitStats(u.id, curExamSchool);
    const isLocked = st.total === 0;
    const reviews = getActiveReviews();
    const hasReview = !!reviews[u.id];

    return `
      <article class="unit-card ${isExamUnit ? 'exam-card' : ''} ${isLocked ? 'locked' : ''}">
        <span class="u-no">${isExamUnit ? '🏆 段考特訓' : `UNIT ${String(u.no).padStart(2, '0')}`} · ${u.pages}</span>
        <h3>${u.title}</h3>
        <p>${u.description}</p>
        
        <div class="progress" title="掌握度 ${st.pct}%"><i style="width: ${st.pct}%"></i></div>
        
        <div class="u-meta">
          <span class="tag ${st.pct === 100 ? 'ok' : ''}">掌握 ${st.pct}%</span>
          ${st.errCount > 0 ? `<span class="tag bad">🔥 ${st.errCount} 題待消滅</span>` : ''}
          ${isExamUnit ? `<span class="tag exam-badge">${schoolCountBadge}</span>` : ''}
          <span class="tag">${st.total} 題</span>
        </div>

        ${isExamUnit && examSchools.length > 0 ? `
          <div class="exam-card-quick-select">
            <select class="exam-school-select" data-exam-school-select="${u.id}">
              ${examSchools.map(s => {
                const cnt = typeof s.count === 'number' && s.count > 0 ? s.count : getFilteredQuestions(u.id, s.id).length;
                return `
                  <option value="${s.id}" ${curExamSchool === s.id ? 'selected' : ''}>
                    ${s.shortName} (${cnt} 題)
                  </option>
                `;
              }).join('')}
            </select>
          </div>
        ` : ''}

        <div class="unit-actions-row">
          <button class="btn btn-primary" style="flex-grow: 1;" data-start-unit="${u.id}" ${isLocked ? 'disabled' : ''}>
            ${isExamUnit ? '🏆 開始段考' : '開始特訓'}
          </button>
          <button class="btn btn-secondary btn-review" data-review-unit="${u.id}" ${!hasReview && isLocked ? 'disabled' : ''}>
            📖 重點複習
          </button>
          ${st.errCount > 0 ? `
            <button class="btn btn-ghost" style="color: var(--bad); border-color: var(--bad);" data-kill-unit-errors="${u.id}">
              🔥 消滅錯題 (${st.errCount})
            </button>
          ` : ''}
          <button class="btn btn-ghost" data-print-unit="${u.id}" ${isLocked ? 'disabled' : ''}>
            🖨️ A4
          </button>
        </div>
      </article>
    `;
  }).join('');

  return `
    <div class="view dashboard-view">
      <!-- 首頁快速科目切換雙橫幅 -->
      <div class="dashboard-subject-bar">
        <button type="button" class="dash-subj-pill ${!socialMode ? 'active-science' : ''}" data-dash-subject="science">
          <span style="font-size:20px;">🌿</span>
          <span>自然科（神秘的天空・燃燒和生鏽 × 11校期末）</span>
        </button>
        <button type="button" class="dash-subj-pill ${socialMode ? 'active-social' : ''}" data-dash-subject="social">
          <span style="font-size:20px;">🏛️</span>
          <span>社會科（尋根探源・大航海時代 × 14校期末）</span>
        </button>
      </div>

      <div class="dashboard-hero">
        <div class="hero-header">
          <div>
            <h2>${heroTitle}</h2>
            <p>${heroDesc}</p>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button class="btn btn-secondary btn-lg" id="btn-quick-review" data-quick-review-id="EXAM_MID2">
              📖 期末考精華重點
            </button>
            <button class="btn btn-primary btn-lg" id="btn-quick-start">🚀 隨機特訓 20 題</button>
          </div>
        </div>
        
        <div class="stats-grid">
          <div class="stat-pill"><small>全冊掌握度</small><b style="color: var(--primary)">${g.pct}%</b></div>
          <div class="stat-pill"><small>上線總題數</small><b>${g.total} 題</b></div>
          <div class="stat-pill"><small>徹底精通題</small><b style="color: var(--ok)">${g.mastered} 題</b></div>
          <div class="stat-pill"><small>待消滅錯題</small><b style="color: ${g.errors > 0 ? 'var(--bad)' : 'var(--ink)'}">${g.errors} 題</b></div>
        </div>
      </div>

      <div class="section-title">
        <h2>📚 課次與段考進度地圖</h2>
        <span class="muted">${mapDesc}</span>
      </div>

      <div class="unit-grid">
        ${unitCardsHtml}
      </div>
    </div>
  `;
}

function bindDashboardEvents() {
  // 首頁科目橫幅切換
  document.querySelectorAll('[data-dash-subject]').forEach(btn => {
    btn.addEventListener('click', () => {
      const subj = btn.getAttribute('data-dash-subject');
      switchSubject(subj);
    });
  });

  // 學校快選切換 (支援 EXAM_MID2)
  document.querySelectorAll('[data-exam-school-select]').forEach(sel => {
    sel.addEventListener('change', (e) => {
      const uId = sel.getAttribute('data-exam-school-select');
      setExamSchool(uId, e.target.value);
      render();
    });
  });

  // 快捷重點精華複習
  document.getElementById('btn-quick-review')?.addEventListener('click', (e) => {
    const targetRev = e.currentTarget.getAttribute('data-quick-review-id') || 'EXAM_MID2';
    state.currentReviewUnitId = targetRev;
    setView('review');
  });

  // 隨機特訓
  document.getElementById('btn-quick-start')?.addEventListener('click', () => {
    const bank = getActiveQuestionBank();
    if (bank.length === 0) return showToast('題庫加載中');
    const shuffled = [...bank].sort(() => Math.random() - 0.5).slice(0, 20);
    startQuizSession('隨機綜合特訓', '20題 綜合實戰測試', shuffled, 'all', 'ALL');
  });

  // 單元重點複習
  document.querySelectorAll('[data-review-unit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uId = btn.getAttribute('data-review-unit');
      state.currentReviewUnitId = uId;
      setView('review');
    });
  });

  // 開始單元/段考
  document.querySelectorAll('[data-start-unit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uId = btn.getAttribute('data-start-unit');
      const schoolKey = isExamUnitId(uId) ? getExamSchool(uId) : 'ALL';
      const qs = getFilteredQuestions(uId, schoolKey);
      if (qs.length === 0) return showToast('此範圍題目整理中');
      
      const uObj = getActiveLessons().find(x => x.id === uId);
      const sObj = isExamUnitId(uId) ? getActiveSchools(uId).find(x => x.id === schoolKey) : null;
      const title = isExamUnitId(uId)
        ? `${sObj ? sObj.shortName : (uObj?.title || '段考真題')} 試卷`
        : (uObj?.title || uId);
      const subtitle = isExamUnitId(uId)
        ? `${uObj?.scope || '名校全真段考模考'}`
        : (uObj?.description || '');
      startQuizSession(title, subtitle, qs, 'unit', uId);
    });
  });

  // 消滅單元錯題
  document.querySelectorAll('[data-kill-unit-errors]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uId = btn.getAttribute('data-kill-unit-errors');
      const eb = getErrorBook();
      const schoolKey = isExamUnitId(uId) ? getExamSchool(uId) : 'ALL';
      const qs = getFilteredQuestions(uId, schoolKey).filter(q => eb.includes(q.id));
      if (qs.length === 0) return showToast('目前沒有錯題！');
      startQuizSession('錯題消滅特訓', '徹底搞懂剛剛失誤的題目', qs, 'error_book', uId);
    });
  });

  // 列印單元試卷
  document.querySelectorAll('[data-print-unit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uId = btn.getAttribute('data-print-unit');
      state.currentUnitId = uId;
      state.printConfig.unitId = uId;
      state.printConfig.unitIds = [uId];
      state.printConfig.school = isExamUnitId(uId) ? getExamSchool(uId) : 'ALL';
      state.printSelectionIds = null;
      setView('print');
    });
  });
}

// ============================================================================
// 4. 測驗執行邏輯 (Quiz Engine) — 頂部折疊題號盤 ＋ 學校標籤切換列
// ============================================================================

// 題目對應重點章節智慧匹配（支援康軒五上 U3 / U4 / EXAM_MID2 + reviewRef 直接指定）
function getReviewTopicForQuestion(q) {
  const reviews = getActiveReviews();
  if (!reviews) return null;

  // 1. 明確指定 reviewRef { unitId, secIndex } 時優先直連
  if (q.reviewRef && q.reviewRef.unitId && reviews[q.reviewRef.unitId]?.sections) {
    const u = reviews[q.reviewRef.unitId];
    const secIdx = Math.min(q.reviewRef.secIndex || 0, u.sections.length - 1);
    const sec = u.sections[secIdx];
    if (sec) {
      return {
        unitId: q.reviewRef.unitId,
        unitTitle: u.unitTitle || u.title || q.reviewRef.unitId,
        secIndex: secIdx,
        secTitle: sec.title,
        content: sec.content
      };
    }
  }

  const text = ((q.domain || '') + ' ' + (q.sectionName || '') + ' ' + (q.question || '') + ' ' + (q.title || '')).toLowerCase();
  const uHint = q.targetUnitId || q.lessonId || q.unitId;

  // 2. 五上期末單元智能比對 (U3 / U4 / EXAM_MID2)
  if ((uHint === 'U3' || uHint === 'U4' || uHint === 'EXAM_MID2') && reviews[uHint]?.sections?.length) {
    const u = reviews[uHint];
    let secIdx = 0;
    if (isSocial()) {
      if (uHint === 'U3') {
        if (text.includes('原住民') || text.includes('平埔') || text.includes('巴拉告') || text.includes('邵族') || text.includes('魯凱') || text.includes('8月1日') || text.includes('八月一日')) {
          secIdx = Math.min(1, u.sections.length - 1);
        } else {
          secIdx = 0;
        }
      } else if (uHint === 'U4') {
        if (text.includes('影響') || text.includes('地名') || text.includes('三貂角') || text.includes('新港文書') || text.includes('文化資產')) {
          secIdx = Math.min(2, u.sections.length - 1);
        } else if (text.includes('鄭成功') || text.includes('鄭經') || text.includes('陳永華') || text.includes('孔廟') || text.includes('承天府') || text.includes('鹿耳門') || text.includes('郭懷一')) {
          secIdx = Math.min(1, u.sections.length - 1);
        } else {
          secIdx = 0;
        }
      }
    } else {
      if (uHint === 'U3') {
        if (text.includes('北極星') || text.includes('北斗') || text.includes('仙后') || text.includes('星座盤') || text.includes('星空') || text.includes('自轉') || text.includes('公轉')) {
          secIdx = Math.min(2, u.sections.length - 1);
        } else if (text.includes('太陽系') || text.includes('行星') || text.includes('恆星') || text.includes('衛星') || text.includes('星等') || text.includes('光年') || text.includes('織女')) {
          secIdx = Math.min(1, u.sections.length - 1);
        } else {
          secIdx = 0;
        }
      } else if (uHint === 'U4') {
        if (text.includes('生鏽') || text.includes('鋼絲絨') || text.includes('防鏽') || text.includes('脫氧劑') || text.includes('暖暖包') || text.includes('氧化')) {
          secIdx = Math.min(2, u.sections.length - 1);
        } else if (text.includes('二氧化碳') || text.includes('石灰水') || text.includes('小蘇打') || text.includes('燃燒') || text.includes('燃點') || text.includes('滅火') || text.includes('防火巷')) {
          secIdx = Math.min(1, u.sections.length - 1);
        } else {
          secIdx = 0;
        }
      }
    }
    const sec = u.sections[secIdx] || u.sections[0];
    return {
      unitId: uHint,
      unitTitle: u.unitTitle || u.title || uHint,
      secIndex: secIdx,
      secTitle: sec.title,
      content: sec.content
    };
  }

  // 3. 舊制跨單元題 (U1/U2) 或其他題目：安全降落至 EXAM_MID2 或首個可用章節
  const fallbackUnitId = reviews['EXAM_MID2']?.sections?.length
    ? 'EXAM_MID2'
    : (Object.keys(reviews).find(k => reviews[k]?.sections?.length) || '');
  const fallbackUnit = fallbackUnitId ? reviews[fallbackUnitId] : null;
  const sec = fallbackUnit?.sections?.[0];
  return sec
    ? {
        unitId: fallbackUnitId,
        unitTitle: fallbackUnit.unitTitle || fallbackUnit.title || '🏆 期末考衝刺錦囊',
        secIndex: 0,
        secTitle: sec.title,
        content: sec.content
      }
    : null;
}

// 選擇題各選項深度逐項解析
function renderOptionsExplanationHtml(q) {
  if (!q.options || q.options.length === 0) return '';
  
  const qText = (q.question || '') + ' ' + (q.title || '');
  const isAskingWrong = qText.includes('錯誤') || qText.includes('不是') || qText.includes('不正確') || qText.includes('何者非') || qText.includes('無法');
  
  const itemsHtml = q.options.map((opt, idx) => {
    const num = idx + 1;
    const isCorrectChoice = opt.isCorrect;
    
    let badgeClass = '';
    let badgeText = '';
    if (isAskingWrong) {
      if (isCorrectChoice) {
        badgeClass = 'opt-badge-wrong-target';
        badgeText = '🔴 錯誤敘述（符合題目所求之正解）';
      } else {
        badgeClass = 'opt-badge-correct-fact';
        badgeText = '🟢 正確敘述（符合客觀課本事實）';
      }
    } else {
      if (isCorrectChoice) {
        badgeClass = 'opt-badge-correct-target';
        badgeText = '🟢 正確選項（本題標準答案）';
      } else {
        badgeClass = 'opt-badge-wrong-fact';
        badgeText = '🔴 錯誤選項（敘述與事實不符）';
      }
    }

    let explanationText = opt.explanation || '';
    if (!explanationText) {
      if (isCorrectChoice) {
        explanationText = q.coreConcept || '符合課本核心原理與觀念。';
      } else {
        explanationText = q.misconception || '此敘述與課本客觀事實不符。';
      }
    }

    return `
      <div class="opt-exp-row ${isCorrectChoice ? 'is-target-choice' : ''}">
        <div class="opt-exp-header">
          <span class="opt-exp-num">${num}</span>
          <span class="opt-exp-text">${escapeHtml(opt.text)}</span>
          <span class="opt-exp-badge ${badgeClass}">${badgeText}</span>
        </div>
        <div class="opt-exp-detail">
          ${escapeHtml(explanationText)}
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="options-deep-breakdown">
      <div class="breakdown-title">
        <span class="breakdown-icon">🔍</span>
        <b>各選項深度逐項解析（對的為什麼對・錯的為什麼錯）</b>
      </div>
      <div class="breakdown-list">
        ${itemsHtml}
      </div>
    </div>
  `;
}

// 是非題判斷理由詳解
function renderBinaryExplanationHtml(q) {
  const isO = q.correctAnswer === '○';
  return `
    <div class="options-deep-breakdown binary-breakdown">
      <div class="breakdown-title">
        <span class="breakdown-icon">🔍</span>
        <b>是非判斷理由詳解</b>
      </div>
      <div class="binary-exp-card ${isO ? 'binary-is-true' : 'binary-is-false'}">
        <div class="binary-exp-status">
          ${isO ? '🟢 本題敘述【正確 ○】' : '🔴 本題敘述【錯誤 ✕】'}
        </div>
        <div class="binary-exp-content">
          ${isO 
            ? `<b>核心依據：</b>${escapeHtml(q.coreConcept || '敘述完全符合課本客觀事實。')}`
            : `<b>錯在哪裡 / 陷阱剖析：</b>${escapeHtml(q.misconception || q.coreConcept || '敘述中含有常見名校考卷陷阱，請注意關鍵字判定。')}`
          }
        </div>
      </div>
    </div>
  `;
}

// 多選題逐項判定
function renderMultiExplanationHtml(q) {
  if (!q.options || q.options.length === 0) return '';
  return `
    <div class="options-deep-breakdown">
      <div class="breakdown-title">
        <span class="breakdown-icon">🔍</span>
        <b>勾選項目逐項判定（應勾選 vs 不應勾選）</b>
      </div>
      <div class="breakdown-list">
        ${q.options.map((opt, idx) => `
          <div class="opt-exp-row ${opt.isCorrect ? 'is-target-choice' : ''}">
            <div class="opt-exp-header">
              <span class="opt-exp-num">${idx + 1}</span>
              <span class="opt-exp-text">${escapeHtml(opt.text)}</span>
              <span class="opt-exp-badge ${opt.isCorrect ? 'opt-badge-correct-target' : 'opt-badge-wrong-fact'}">
                ${opt.isCorrect ? '✔ 應勾選' : '✖ 不應勾選'}
              </span>
            </div>
            <div class="opt-exp-detail">
              ${escapeHtml(opt.explanation || (opt.isCorrect ? q.coreConcept : q.misconception || '此項不符合題目條件要求。'))}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// 本題重點整理延伸伸縮折疊標籤
function renderReviewAccordionHtml(q) {
  const topic = getReviewTopicForQuestion(q);
  if (!topic) return '';

  return `
    <div class="exp-review-accordion" id="exp-review-accordion">
      <button type="button" class="btn-toggle-review-exp" id="btn-toggle-review-exp" aria-expanded="false">
        <div class="review-toggle-left">
          <span class="review-toggle-icon">📖</span>
          <span class="review-toggle-title">本題重點整理延伸：<b>${escapeHtml(topic.secTitle)}</b></span>
        </div>
        <span class="review-toggle-pill" id="review-toggle-pill">點擊展開複習 ▾</span>
      </button>
      <div class="review-exp-drawer" id="review-exp-drawer" style="display: none;">
        <div class="review-exp-drawer-inner">
          <div class="review-exp-drawer-head">
            <span class="review-topic-badge">${escapeHtml(topic.unitTitle)}</span>
            <button type="button" class="btn-goto-full-review" data-goto-unit="${topic.unitId}" data-goto-sec="${topic.secIndex}">
              ↗ 前往完整講義與圖表總表
            </button>
          </div>
          <div class="review-exp-drawer-body">
            ${formatReviewMarkdown(topic.content)}
          </div>
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// 4.1 4D 視覺積木、改錯高亮與分步診斷渲染器 (Schema v4D-SciSoc)
// ============================================================================
function renderVisualBlock(step) {
  if (!step || step.type !== 'visual' || !step.data) return '';
  const d = step.data;

  if (step.kind === 'compare_table') {
    const headers = Array.isArray(d.headers) ? d.headers : [];
    const rows = Array.isArray(d.rows) ? d.rows : [];
    const hiCol = typeof d.highlightCol === 'number' ? d.highlightCol : -1;
    return `
      <div class="visual-card visual-table-card">
        <div class="visual-card-title">${escapeHtml(d.title || '對照表')}</div>
        <div class="visual-table-scroll">
          <table class="visual-table">
            <thead>
              <tr>
                ${headers.map((h, i) => `<th class="${i === hiCol ? 'is-highlight-col' : ''}">${escapeHtml(h)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => `
                <tr>
                  ${(Array.isArray(r) ? r : []).map((cell, i) => `<td class="${i === hiCol ? 'is-highlight-col' : ''}">${escapeHtml(cell)}</td>`).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  if (step.kind === 'flow_axis') {
    const nodes = Array.isArray(d.nodes) ? d.nodes : [];
    const dirCls = d.direction === 'tb' ? 'flow-tb' : 'flow-lr';
    return `
      <div class="visual-card visual-flow-card">
        <div class="visual-card-title">${escapeHtml(d.title || '流程／時間軸')}</div>
        <div class="flow-nodes ${dirCls}">
          ${nodes.map((n, idx) => `
            <div class="flow-node ${n.highlight ? 'is-highlight' : ''}">
              ${n.tag ? `<span class="flow-tag">${escapeHtml(n.tag)}</span>` : ''}
              <div class="flow-label">${escapeHtml(n.label || '')}</div>
              ${n.sub ? `<div class="flow-sub">${escapeHtml(n.sub)}</div>` : ''}
            </div>
            ${idx < nodes.length - 1 ? `<div class="flow-arrow" aria-hidden="true">${d.direction === 'tb' ? '⬇' : '➔'}</div>` : ''}
          `).join('')}
        </div>
      </div>
    `;
  }

  if (step.kind === 'svg') {
    const rawSvg = typeof d.svg === 'string' ? d.svg.trim() : '';
    const safeSvg = (rawSvg.startsWith('<svg') && !/<script/i.test(rawSvg)) ? rawSvg : '';
    return `
      <div class="visual-card visual-svg-card">
        <div class="visual-card-title">${escapeHtml(d.title || '結構／方向示意圖')}</div>
        <div class="visual-svg-wrap">${safeSvg}</div>
        ${d.caption ? `<div class="visual-svg-caption">${escapeHtml(d.caption)}</div>` : ''}
      </div>
    `;
  }

  return '';
}

function renderCorrectionDiffHtml(diff) {
  if (!diff || !diff.wrongSpan) return '';
  return `
    <div class="correction-diff-card">
      <div class="diff-head">✏️ 錯處紅綠訂正對照</div>
      <div class="diff-inline-row">
        <del class="diff-wrong">${escapeHtml(diff.wrongSpan)}</del>
        <span class="diff-arrow">➔</span>
        <ins class="diff-right">${escapeHtml(diff.rightSpan || '')}</ins>
      </div>
      ${diff.correctedSentence ? `<div class="diff-full-sentence"><b>完整正確敘述：</b>${escapeHtml(diff.correctedSentence)}</div>` : ''}
    </div>
  `;
}

function renderDistractor4DHtml(item) {
  const exp = item.explanation || {};
  const da = exp.distractorAnalysis || {};
  const qText = (item.question || '') + ' ' + (item.title || '');
  const isAskingWrong = qText.includes('錯誤') || qText.includes('不是') || qText.includes('不正確') || qText.includes('何者非') || qText.includes('無法');

  if (item.type === 'binary') {
    const isO = item.correctAnswer === '○';
    const daEntries = Object.entries(da);
    return `
      <div class="options-deep-breakdown binary-breakdown">
        <div class="breakdown-title">
          <span class="breakdown-icon">🔍</span>
          <b>是非判斷與迷思抓包</b>
        </div>
        <div class="binary-exp-card ${isO ? 'binary-is-true' : 'binary-is-false'}">
          <div class="binary-exp-status">${isO ? '🟢 本題敘述【正確 ○】' : '🔴 本題敘述【錯誤 ✕】'}</div>
          ${daEntries.map(([k, v]) => `<div class="binary-exp-content"><b>誤判陷阱（選 ${escapeHtml(k)}）：</b>${escapeHtml(v)}</div>`).join('')}
        </div>
        ${!isO && item.correctionDiff ? renderCorrectionDiffHtml(item.correctionDiff) : ''}
      </div>
    `;
  }

  if (item.type === 'multi') {
    return `
      <div class="options-deep-breakdown">
        <div class="breakdown-title"><span class="breakdown-icon">🔍</span><b>勾選項目逐項判定（應勾選 vs 陷阱破綻）</b></div>
        <div class="breakdown-list">
          ${(item.options || []).map((opt, idx) => `
            <div class="opt-exp-row ${opt.isCorrect ? 'is-target-choice' : ''}">
              <div class="opt-exp-header">
                <span class="opt-exp-num">${idx + 1}</span>
                <span class="opt-exp-text">${escapeHtml(opt.text)}</span>
                ${opt.trapCode ? `<span class="trap-code-pill">${escapeHtml(opt.trapCode)}</span>` : ''}
                <span class="opt-exp-badge ${opt.isCorrect ? 'opt-badge-correct-target' : 'opt-badge-wrong-fact'}">${opt.isCorrect ? '✔ 應勾選' : '✖ 不應勾選'}</span>
              </div>
              <div class="opt-exp-detail">${escapeHtml(opt.explanation || '')}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  if (item.type === 'self_eval') {
    const rubric = Array.isArray(item.scoringRubric) ? item.scoringRubric : (item.scoringRubric ? [item.scoringRubric] : []);
    const daEntries = Object.entries(da);
    return `
      <div class="options-deep-breakdown">
        <div class="breakdown-title"><span class="breakdown-icon">📋</span><b>採分要點與常見失分原因</b></div>
        ${rubric.length ? `<ul class="rubric-list">${rubric.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>` : ''}
        ${daEntries.map(([k, v]) => `<div class="opt-exp-row"><div class="opt-exp-detail"><b>⚠️ ${escapeHtml(k)}：</b>${escapeHtml(v)}</div></div>`).join('')}
      </div>
    `;
  }

  // mcq & match
  const opts = item.options || [];
  if (opts.length === 0) return '';
  return `
    <div class="options-deep-breakdown">
      <div class="breakdown-title">
        <span class="breakdown-icon">🔍</span>
        <b>維度三：逐選項陷阱抓包 (Distractor Analysis)</b>
      </div>
      <div class="breakdown-list">
        ${opts.map((opt, idx) => {
          const optKey = opt.key || ['A', 'B', 'C', 'D', 'E', 'F'][idx] || String(idx + 1);
          const isTarget = !!opt.isCorrect;
          const badgeClass = isAskingWrong
            ? (isTarget ? 'opt-badge-wrong-target' : 'opt-badge-correct-fact')
            : (isTarget ? 'opt-badge-correct-target' : 'opt-badge-wrong-fact');
          const badgeText = isAskingWrong
            ? (isTarget ? '🔴 錯誤敘述（本題正解）' : '🟢 正確事實')
            : (isTarget ? '🟢 正確答案' : '🔴 誘答陷阱');
          const detail = da[optKey] || da[String(idx + 1)] || da[opt.text] || opt.explanation || (isTarget ? (exp.examPurpose || '符合核心原理與題幹條件。') : '與課本核心原理或題幹條件不符。');
          return `
            <div class="opt-exp-row ${isTarget ? 'is-target-choice' : ''}">
              <div class="opt-exp-header">
                <span class="opt-exp-num">${escapeHtml(optKey)}</span>
                <span class="opt-exp-text">${escapeHtml(opt.text)}</span>
                ${!isTarget && opt.trapCode ? `<span class="trap-code-pill">${escapeHtml(opt.trapCode)}</span>` : ''}
                <span class="opt-exp-badge ${badgeClass}">${badgeText}</span>
              </div>
              <div class="opt-exp-detail">${escapeHtml(detail)}</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderExtensionStudyHtml(ext) {
  if (!ext) return '';
  const rules = ext.coreRules || ext.coreFormulas || [];
  return `
    <div class="ext-study-card">
      <div class="ext-study-head">🚀 3E 延伸自修密技</div>
      ${rules.length ? `
        <div class="ext-block">
          <div class="ext-block-title">🔑 核心法則 (Core Rules)</div>
          <ul class="ext-rules-list">${rules.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
        </div>
      ` : ''}
      ${ext.conceptCompare ? `
        <div class="ext-block">
          <div class="ext-block-title">⚖️ 易混淆雙胞胎對照</div>
          <p>${escapeHtml(ext.conceptCompare)}</p>
        </div>
      ` : ''}
      ${ext.examVariations ? `
        <div class="ext-block">
          <div class="ext-block-title">🔮 段考變形預測</div>
          <p>${escapeHtml(ext.examVariations)}</p>
        </div>
      ` : ''}
    </div>
  `;
}

function render4DExplanationHtml(item, showExtension = true) {
  const exp = item.explanation;
  if (!exp) return '';
  const steps = Array.isArray(exp.steps) ? exp.steps : [];

  return `
    <div class="exp-4d-wrap">
      <div class="exp-4d-purpose">
        <b>🎯 維度一・命題核心</b>
        <p>${escapeHtml(exp.examPurpose || '')}</p>
      </div>

      ${steps.length ? `
        <div class="exp-4d-steps">
          <div class="exp-4d-steps-title">📐 維度二・分步推導與視覺化圖解</div>
          ${steps.map(st => {
            if (st.type === 'visual') return renderVisualBlock(st);
            if (st.type === 'answer') return `<div class="step-answer-pill">✅ ${escapeHtml(st.text)}</div>`;
            return `<div class="step-text-row">${escapeHtml(st.text)}</div>`;
          }).join('')}
        </div>
      ` : ''}

      ${renderDistractor4DHtml(item)}

      ${(exp.figureNote || exp.insight) ? `
        <div class="exp-4d-insights">
          ${exp.insight ? `<div class="insight-banner"><b>💡 秒殺口訣：</b><span>${escapeHtml(exp.insight)}</span></div>` : ''}
          ${exp.figureNote ? `<div class="figure-note-banner"><b>📊 維度四・視覺定錨：</b><span>${escapeHtml(exp.figureNote)}</span></div>` : ''}
        </div>
      ` : ''}

      ${showExtension && item.extensionStudy ? renderExtensionStudyHtml(item.extensionStudy) : ''}
    </div>
  `;
}

function renderItemFeedbackHtml(item, isSubItem = false, parentGroup = null) {
  if (item.explanation) {
    return `
      ${render4DExplanationHtml(item, !isSubItem)}
      ${!isSubItem ? renderReviewAccordionHtml(item) : ''}
    `;
  }
  const legacyBreakdown = item.type === 'mcq' || item.type === 'match'
    ? renderOptionsExplanationHtml(item)
    : item.type === 'binary'
      ? renderBinaryExplanationHtml(item)
      : item.type === 'multi'
        ? renderMultiExplanationHtml(item)
        : '';

  return `
    ${legacyBreakdown}
    <div class="dual-explanation">
      <div class="exp-core">
        <b>${isSocial() ? '🏛️ 核心社會觀念與解析' : '🌿 核心科學觀念與原理'}</b>
        <p>${escapeHtml(item.coreConcept || '依據課本核心原理與觀察。')}</p>
      </div>
      ${item.misconception ? `
        <div class="exp-trap">
          <b>⚠️ 迷思陷阱 / 易錯剖析</b>
          <p>${escapeHtml(item.misconception)}</p>
        </div>
      ` : ''}
    </div>
    ${!isSubItem ? renderReviewAccordionHtml(item) : ''}
  `;
}

function renderItemControlsHtml(item, ansObj, multiSet, isSelfEvalRevealed, subId = '') {
  const isAnswered = !!ansObj;
  const subAttr = subId ? `data-sub-id="${escapeHtml(subId)}"` : '';

  if (item.type === 'binary') {
    return `
      <div class="binary-options">
        <button class="btn-binary val-o ${getBinaryBtnClass(item, '○', ansObj)}" data-val="○" ${subAttr} ${isAnswered ? 'disabled' : ''}>
          ○
          <span class="label">正確${subId ? '' : ' (鍵盤: O 或 1)'}</span>
        </button>
        <button class="btn-binary val-x ${getBinaryBtnClass(item, '╳', ansObj)}" data-val="╳" ${subAttr} ${isAnswered ? 'disabled' : ''}>
          ╳
          <span class="label">錯誤${subId ? '' : ' (鍵盤: X 或 2)'}</span>
        </button>
      </div>
    `;
  }

  if (item.type === 'multi') {
    const curSet = multiSet || new Set();
    return `
      <div class="multi-options">
        ${(item.options || []).map(opt => {
          const optText = opt.text;
          const isChecked = curSet.has(optText);
          let statusCls = '';
          let badgeHtml = '';
          if (isAnswered) {
            const userSelected = (ansObj.selected || []).includes(optText);
            const shouldSelect = !!opt.isCorrect;
            if (userSelected && shouldSelect) {
              statusCls = 'ans-correct';
              badgeHtml = '<span class="multi-status-badge" style="background:var(--ok); color:#fff;">✔ 正確勾選</span>';
            } else if (userSelected && !shouldSelect) {
              statusCls = 'ans-wrong';
              badgeHtml = '<span class="multi-status-badge" style="background:var(--bad); color:#fff;">✘ 不應勾選</span>';
            } else if (!userSelected && shouldSelect) {
              statusCls = 'ans-missed';
              badgeHtml = '<span class="multi-status-badge" style="background:#f59e0b; color:#fff;">⚠️ 漏選此項</span>';
            }
          } else if (isChecked) {
            statusCls = 'checked';
          }
          const isBoxChecked = isChecked || (isAnswered && (ansObj.selected || []).includes(optText));
          return `
            <div class="btn-multi ${statusCls}" data-multi-opt="${escapeHtml(optText)}" ${subAttr} ${isAnswered ? 'style="cursor:default;"' : ''}>
              <span class="multi-checkbox">${isBoxChecked ? '✔' : ''}</span>
              <span class="multi-text">${escapeHtml(optText)}</span>
              ${badgeHtml}
            </div>
          `;
        }).join('')}
      </div>
      ${!isAnswered ? `
        <div class="multi-submit-row">
          <span class="multi-submit-hint">💡 多選勾選題，請選取所有符合的選項後送出</span>
          <button type="button" class="btn-multi-submit" ${subId ? '' : 'id="btn-submit-multi"'} data-submit-multi="1" ${subAttr} ${curSet.size === 0 ? 'disabled' : ''}>
            確認送出 (${curSet.size} 項)
          </button>
        </div>
      ` : ''}
    `;
  }

  if (item.type === 'self_eval') {
    return `
      <div class="self-eval-box">
        <div class="self-eval-guide">
          <span>✍️</span>
          <div><b>紙筆實戰作答</b>：請先在紙上思考並寫下答案，寫完後點擊下方按鈕核對標準答案並自我評分！</div>
        </div>
        ${!isSelfEvalRevealed ? `
          <button type="button" class="btn-reveal-answer" ${subId ? '' : 'id="btn-reveal-self-eval"'} data-reveal-self-eval="1" ${subAttr}>
            <span>👁️ 我已在紙上寫完，點此看標準答案與詳解</span>
          </button>
        ` : `
          <div class="self-eval-answer-card">
            <div class="self-eval-ans-title">✅ 標準答案核對</div>
            <div class="self-eval-ans-body">${escapeHtml(item.correctAnswer)}</div>
          </div>
          ${renderItemFeedbackHtml(item, true)}
          ${!isAnswered ? `
            <div style="text-align:center; font-weight:800; color:var(--ink); margin:12px 0 8px;">👇 請對照答案，誠實選擇你的作答結果：</div>
            <div class="self-eval-judge-row">
              <button type="button" class="btn-self-judge judge-ok" data-self-judge="ok" ${subAttr}>
                <span class="judge-icon">⭕</span><span>我答對了！</span><small>記為答對</small>
              </button>
              <button type="button" class="btn-self-judge judge-bad" data-self-judge="bad" ${subAttr}>
                <span class="judge-icon">❌</span><span>寫錯 / 不熟</span><small>加入錯題本</small>
              </button>
            </div>
          ` : `
            <div class="self-eval-judge-row">
              <button type="button" class="btn-self-judge judge-ok ${ansObj.result === 'ok' ? 'selected' : ''}" disabled>
                <span class="judge-icon">⭕</span><span>我答對了！${ansObj.result === 'ok' ? '（已選）' : ''}</span>
              </button>
              <button type="button" class="btn-self-judge judge-bad ${ansObj.result === 'bad' ? 'selected' : ''}" disabled>
                <span class="judge-icon">❌</span><span>寫錯 / 不熟${ansObj.result === 'bad' ? '（已記錄）' : ''}</span>
              </button>
            </div>
          `}
        `}
      </div>
    `;
  }

  // mcq or match
  const isMatch = item.type === 'match';
  return `
    <div class="${isMatch ? 'match-options-grid' : 'mcq-options'}">
      ${(item.options || []).map((opt, oIdx) => {
        const optBadge = opt.key || String(oIdx + 1);
        const btnClass = getMcqBtnClass(item, opt, isAnswered, ansObj);
        return `
          <button class="btn-mcq ${isMatch ? 'btn-match' : ''} ${btnClass}" data-opt-idx="${oIdx}" ${subAttr} ${isAnswered ? 'disabled' : ''}>
            <span class="opt-idx">${escapeHtml(optBadge)}</span>
            <span>${escapeHtml(opt.text)}</span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function getBoardSortOpts() {
  const ccMap = getCorrectCounts();
  const ecMap = getErrorCounts();
  return {
    getStats: (q) => ({
      ok: (q && ccMap[q.id]) || 0,
      err: (q && ecMap[q.id]) || 0,
      slow: 0
    }),
    getId: (q) => (q ? q.id : null)
  };
}

function prepareSortedQuizQuestions(questions, opts) {
  const list = Array.isArray(questions) ? questions : [];
  const preserveOrder = opts && opts.preserveOrder !== undefined ? !!opts.preserveOrder : !!state.quizPreserveOrder;
  if (typeof window !== 'undefined' && window.BoardSortCore) {
    const tagged = window.BoardSortCore.attachOrigNo(list, { force: true });
    if (preserveOrder) return tagged;
    return window.BoardSortCore.sortItems(tagged, state.boardSortMode, getBoardSortOpts());
  }
  return list;
}

function startQuizSession(title, subtitle, questions, mode, unitId = 'EXAM_MID2', opts = {}) {
  state.quizTitle = title;
  state.quizSubtitle = subtitle;
  state.quizMode = mode;
  state.currentUnitId = unitId;
  state.quizPreserveOrder = !!(opts && opts.preserveOrder);
  state.quizQuestions = prepareSortedQuizQuestions(questions, { preserveOrder: state.quizPreserveOrder });
  state.quizIndex = 0;
  state.answers = {};
  state.multiSelections = {};
  state.selfEvalRevealed = {};
  state.subAnswers = {};
  state.subMultiSelections = {};
  state.subSelfEvalRevealed = {};
  state.drawerOpen = false;
  state.sessionStartTime = Date.now();
  state.questionStartTime = Date.now();
  setView('quiz');
}

function renderQuizView() {
  const qs = state.quizQuestions;
  if (!qs || qs.length === 0) {
    return `
      <div class="view" style="text-align:center; padding: 60px 0;">
        <h2>目前沒有可測驗的題目</h2>
        <button class="btn btn-primary" onclick="setView('dashboard')">返回首頁</button>
      </div>
    `;
  }

  const idx = state.quizIndex;
  const q = qs[idx];
  const cur = idx + 1;
  const total = qs.length;
  const pct = Math.round((cur / total) * 100);

  const qAns = state.answers[q.id];
  const isAnswered = !!qAns;
  const isSelfEvalRevealed = !!(state.selfEvalRevealed && state.selfEvalRevealed[q.id]) || isAnswered;

  const ecMap = getErrorCounts();
  const ccMap = getCorrectCounts();
  const inErrorBook = getErrorBook().includes(q.id);

  // 1. 段考學校切換標籤 (支援 EXAM_MID2)
  let schoolTabsHtml = '';
  if (isExamUnitId(state.currentUnitId)) {
    const schools = getActiveSchools(state.currentUnitId);
    const curSch = getExamSchool(state.currentUnitId);
    schoolTabsHtml = `
      <div class="exam-school-tabs-wrap">
        <div class="exam-tabs-header">🏫 切換段考學校試卷：</div>
        <div class="exam-school-tabs">
          ${schools.map(s => {
            const cnt = typeof s.count === 'number' && s.count > 0 ? s.count : getFilteredQuestions(state.currentUnitId, s.id).length;
            return `
              <button type="button" class="school-tab-btn ${curSch === s.id ? 'active' : ''}" data-school-tab="${s.id}">
                <span>${s.shortName}</span>
                <span class="badge-cnt">${cnt}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  // 2. 題號速跳抽屜盤
  const boardSortToolbarHtml = state.quizPreserveOrder
    ? '<div class="bsc-locked-note">📌 掃碼對答案模式：已鎖定紙本原題號順序</div>'
    : ((typeof window !== 'undefined' && window.BoardSortCore)
      ? window.BoardSortCore.renderToolbarHtml(state.boardSortMode)
      : '');
  const drawerBtnsHtml = qs.map((item, i) => {
    const curCls = i === idx ? 'current' : '';
    const errCnt = ecMap[item.id] || 0;
    const okCnt = ccMap[item.id] || 0;
    const netErr = errCnt - okCnt;
    const heatCls = (errCnt > 0 || okCnt > 0) ? getHeatClass(netErr) : 'heat-tie';
    const origNo = item._origNo || (i + 1);

    return `
      <button type="button" class="drawer-q-btn ${heatCls} ${curCls}" data-jump-idx="${i}" title="第 ${origNo} 題：答對 ${okCnt} 次 · 答錯 ${errCnt} 次 (淨錯 ${netErr})">
        ${okCnt > 0 ? `<span class="q-badge-ok">${okCnt}</span>` : ''}
        ${errCnt > 0 ? `<span class="q-badge-bad">${errCnt}</span>` : ''}
        <span class="q-num-center">${origNo}</span>
      </button>
    `;
  }).join('');

  const typeLabel = q.type === 'group'
    ? `📋 綜合題組 (${(q.subQuestions || []).length} 小題)`
    : q.type === 'binary'
      ? '是非題'
      : q.type === 'multi'
        ? '複選題'
        : q.type === 'match'
          ? '配合題'
          : q.type === 'self_eval'
            ? '✍️ 紙筆實戰大題'
            : '選擇題';

  const cardInlineImage = q.stemImage || q.image;
  const subAnsMap = state.subAnswers[q.id] || {};
  const subMultiMap = state.subMultiSelections[q.id] || {};
  const subRevealMap = state.subSelfEvalRevealed[q.id] || {};

  return `
    <div class="view quiz-view">
      ${schoolTabsHtml}

      <div class="quiz-head">
        <div class="quiz-nav-left">
          <button type="button" class="btn btn-ghost btn-sm" id="btn-quit-quiz">← 返回</button>
          <span class="crumb">${state.quizTitle}</span>
        </div>
        <div class="progress" title="進度 ${pct}%"><i style="width: ${pct}%"></i></div>
        <div style="display:flex; align-items:center; gap:8px;">
          <button type="button" class="btn btn-ghost btn-sm" id="btn-prev-q-top" ${idx === 0 ? 'disabled' : ''}>← 上一題</button>
          <button type="button" class="count-badge-btn" id="btn-toggle-drawer" title="展開題號速跳盤">
            🔢 第 ${cur} / ${total} 題 ▾
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-next-q-top">
            ${cur === total ? '結算 🏁' : '下一題 →'}
          </button>
        </div>
      </div>

      <div id="quiz-grid-drawer" class="quiz-grid-drawer" style="display: ${state.drawerOpen ? 'block' : 'none'};">
        <div class="grid-drawer-head">
          <div class="drawer-legend-bar">
            <span class="leg-item"><b class="leg-dot ok"></b> 綠小字=答對次數</span>
            <span class="leg-item"><b class="leg-dot bad"></b> 紅小字=答錯次數</span>
            <span class="leg-item"><b class="leg-dot red-shade"></b> 底色越紅代表錯越多</span>
          </div>
          <button type="button" class="btn-close-drawer" id="btn-close-drawer">✕</button>
        </div>
        ${boardSortToolbarHtml}
        <div class="drawer-q-grid">${drawerBtnsHtml}</div>
      </div>

      <article class="q-card">
        <div class="q-top-action-bar">
          <div class="q-tags">
            <span class="tag type">${typeLabel}</span>
            ${q.level ? `<span class="tag level-tag">L${q.level}</span>` : ''}
            <span class="tag school">${escapeHtml(q.school || '精選題庫')}</span>
            <span class="tag">${escapeHtml(q.domain || q.sectionName || q.unitName || q.targetUnitId || '')}</span>
            <span class="stars">${'★'.repeat(q.difficulty || 2)}</span>
          </div>
          <div style="display: flex; gap: 8px; align-items: center;">
            ${q.examPageImage ? `
              <button class="btn btn-sm btn-ghost btn-view-exam-page" data-page-img="${q.examPageImage}" title="查看整頁考卷原稿" type="button">
                📄 查看整頁原卷
              </button>
            ` : ''}
            <button class="btn btn-sm btn-ghost" id="btn-toggle-bookmark" style="${inErrorBook ? 'color: var(--bad); border-color: var(--bad);' : ''}">
              ${inErrorBook ? '🔥 已在錯題本' : '＋ 存入錯題本'}
            </button>
          </div>
        </div>

        ${isSocial() && q.unitId === 'EXAM_MID2' && (q.targetUnitId === 'U2' || q.targetUnitId === 'U1') ? `
          <div class="legacy-unit-badge">📌 舊制跨單元題（114 版已調整至期中 ${escapeHtml(q.targetUnitId)} 地形與氣候）</div>
        ` : ''}
        ${q.factUpdateNote ? `
          <div class="fact-update-badge">${escapeHtml(q.factUpdateNote)}</div>
        ` : ''}

        ${q.passage ? `
          <div class="reading-passage">
            <div class="passage-header">📖 閱讀短文 / 實驗與背景資料</div>
            <div class="passage-content">${escapeHtml(q.passage)}</div>
          </div>
        ` : ''}

        <div class="q-text">${escapeHtml(stripQuestionNumber(q.question))}</div>

        ${cardInlineImage ? `
          <div class="diagram-box stem-image-box">
            <img src="${cardInlineImage}" alt="題目圖表" class="diagram-img stem-inline-img" data-caption="${escapeHtml(stripQuestionNumber(q.question))}" />
            <span class="diagram-hint">🔍 點擊圖片可放大</span>
          </div>
        ` : ''}

        ${q.type === 'group' ? `
          <!-- 同卡多子題互動題組 (Group) -->
          <div class="group-subq-list">
            ${(q.subQuestions || []).map((sub, sIdx) => {
              const subAns = subAnsMap[sub.subId];
              const subImg = sub.stemImage || sub.image;
              const subRevealed = !!subRevealMap[sub.subId] || !!subAns;
              const statusBadge = subAns
                ? (subAns.result === 'ok'
                  ? '<span class="subq-status-pill ok">⭕ 答對</span>'
                  : '<span class="subq-status-pill bad">❌ 答錯</span>')
                : '<span class="subq-status-pill pending">待作答</span>';
              return `
                <section class="group-subq-card ${subAns ? (subAns.result === 'ok' ? 'subq-ok' : 'subq-bad') : ''}">
                  <div class="subq-head">
                    <span class="subq-label">${escapeHtml(sub.label || `(${sIdx + 1})`)}</span>
                    <div class="subq-question">${escapeHtml(stripQuestionNumber(sub.question))}</div>
                    ${statusBadge}
                  </div>
                  ${subImg ? `
                    <div class="diagram-box stem-image-box" style="margin:10px 0;">
                      <img src="${subImg}" alt="子題圖表" class="diagram-img stem-inline-img" data-caption="${escapeHtml(stripQuestionNumber(sub.question))}" />
                      <span class="diagram-hint">🔍 點擊圖片可放大</span>
                    </div>
                  ` : ''}
                  ${renderItemControlsHtml(sub, subAns, subMultiMap[sub.subId], subRevealed, sub.subId)}
                  ${subAns && sub.type !== 'self_eval' ? renderItemFeedbackHtml(sub, true, q) : ''}
                </section>
              `;
            }).join('')}
          </div>
          ${isAnswered ? `
            <div class="group-summary-banner ${qAns.result === 'ok' ? 'ok' : 'bad'}">
              ${qAns.result === 'ok' ? '🏆 整組小題全部答對！已記錄掌握次數' : '🔥 本題組尚有答錯小題，已自動收入錯題本'}
            </div>
            ${q.extensionStudy ? renderExtensionStudyHtml(q.extensionStudy) : ''}
            ${renderReviewAccordionHtml(q)}
          ` : ''}
        ` : `
          ${renderItemControlsHtml(q, qAns, state.multiSelections[q.id], isSelfEvalRevealed, '')}
          ${isAnswered && q.type !== 'self_eval' ? renderItemFeedbackHtml(q, false, null) : ''}
        `}
      </article>

      <div class="quiz-bottom-nav">
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-ghost" id="btn-prev-q" ${idx === 0 ? 'disabled' : ''}>← 上一題</button>
          <button type="button" class="btn btn-ghost" id="btn-bottom-drawer">🔢 題號盤</button>
        </div>
        <button type="button" class="btn ${isAnswered ? 'btn-primary btn-lg' : 'btn-ghost'}" id="btn-next-q">
          ${cur === total ? '完成測驗並結算 🏁' : isAnswered ? '進入下一題 →' : '跳過，看下一題 →'}
        </button>
      </div>
    </div>
  `;
}

function getBinaryBtnClass(q, val, ansOverride = null) {
  const ans = ansOverride !== null ? ansOverride : state.answers[q.id];
  if (!ans) return '';
  const correctVal = q.correctAnswer;
  if (ans.selected === val) {
    return ans.result === 'ok' ? 'selected-correct' : 'selected-wrong';
  }
  if (val === correctVal) return 'selected-correct';
  return '';
}

function getMcqBtnClass(q, opt, isAnswered, ansOverride = null) {
  if (!isAnswered) return '';
  const ans = ansOverride !== null ? ansOverride : state.answers[q.id];
  if (ans && ans.selected === opt.text) {
    return opt.isCorrect ? 'selected-correct' : 'selected-wrong';
  }
  if (opt.isCorrect) return 'selected-correct';
  return '';
}

function bindQuizEvents() {
  const handleNext = () => {
    if (state.quizIndex < state.quizQuestions.length - 1) {
      state.quizIndex++;
      state.questionStartTime = Date.now();
      render();
    } else {
      setView('result');
    }
  };
  const handlePrev = () => {
    if (state.quizIndex > 0) {
      state.quizIndex--;
      state.questionStartTime = Date.now();
      render();
    }
  };

  document.getElementById('btn-quit-quiz')?.addEventListener('click', () => setView('dashboard'));
  document.getElementById('btn-prev-q-top')?.addEventListener('click', handlePrev);
  document.getElementById('btn-prev-q')?.addEventListener('click', handlePrev);
  document.getElementById('btn-next-q-top')?.addEventListener('click', handleNext);
  document.getElementById('btn-next-q')?.addEventListener('click', handleNext);

  const toggleDrawer = () => {
    state.drawerOpen = !state.drawerOpen;
    const d = document.getElementById('quiz-grid-drawer');
    if (d) d.style.display = state.drawerOpen ? 'block' : 'none';
  };
  document.getElementById('btn-toggle-drawer')?.addEventListener('click', toggleDrawer);
  document.getElementById('btn-bottom-drawer')?.addEventListener('click', toggleDrawer);
  document.getElementById('btn-close-drawer')?.addEventListener('click', () => {
    state.drawerOpen = false;
    const d = document.getElementById('quiz-grid-drawer');
    if (d) d.style.display = 'none';
  });

  const drawerEl = document.getElementById('quiz-grid-drawer');
  if (drawerEl && typeof window !== 'undefined' && window.BoardSortCore && !state.quizPreserveOrder) {
    window.BoardSortCore.bindToolbar(drawerEl, (mode) => {
      const curQ = state.quizQuestions[state.quizIndex];
      const curId = curQ ? curQ.id : null;
      state.boardSortMode = window.BoardSortCore.saveMode('g5_scisoc_board_sort', mode);
      const tracked = window.BoardSortCore.reorderAndTrack(
        state.quizQuestions,
        state.boardSortMode,
        curId,
        getBoardSortOpts()
      );
      state.quizQuestions = tracked.list;
      state.quizIndex = tracked.newIndex;
      state.drawerOpen = true;
      render();
      showToast(window.BoardSortCore.getModeToast(state.boardSortMode));
    });
  }

  document.querySelectorAll('.drawer-q-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.quizIndex = parseInt(btn.getAttribute('data-jump-idx'), 10);
      state.drawerOpen = false;
      state.questionStartTime = Date.now();
      render();
    });
  });

  document.querySelectorAll('.school-tab-btn[data-school-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const schId = btn.getAttribute('data-school-tab');
      setExamSchool(state.currentUnitId, schId);
      const uObj = getActiveLessons().find(x => x.id === state.currentUnitId);
      const sObj = getActiveSchools(state.currentUnitId).find(s => s.id === schId);
      state.quizTitle = `${sObj ? sObj.shortName : (uObj?.title || '段考真題')} 試卷`;
      const filtered = getFilteredQuestions(state.currentUnitId, schId);
      state.quizPreserveOrder = false;
      state.quizQuestions = prepareSortedQuizQuestions(filtered, { preserveOrder: false });
      state.quizIndex = 0;
      state.drawerOpen = false;
      state.questionStartTime = Date.now();
      render();
    });
  });

  document.getElementById('btn-toggle-bookmark')?.addEventListener('click', () => {
    const q = state.quizQuestions[state.quizIndex];
    const eb = getErrorBook();
    if (eb.includes(q.id)) {
      saveErrorBook(eb.filter(id => id !== q.id));
      showToast('已從錯題本移除');
    } else {
      saveErrorBook([...eb, q.id]);
      showToast('已存入錯題本 🔥');
    }
    render();
  });

  // 是非題作答（支援單題與 group 子題）
  document.querySelectorAll('.btn-binary').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-val');
      const subId = btn.getAttribute('data-sub-id');
      if (subId) submitSubAnswer(subId, val);
      else submitAnswer(val);
    });
  });

  // 選擇／配合題作答（支援單題與 group 子題）
  document.querySelectorAll('.btn-mcq').forEach(btn => {
    btn.addEventListener('click', () => {
      const optIdx = parseInt(btn.getAttribute('data-opt-idx'), 10);
      const subId = btn.getAttribute('data-sub-id');
      const q = state.quizQuestions[state.quizIndex];
      if (subId) {
        const sub = (q.subQuestions || []).find(s => s.subId === subId);
        const opt = sub?.options?.[optIdx];
        if (opt) submitSubAnswer(subId, opt.text, opt.isCorrect);
      } else {
        const opt = q.options?.[optIdx];
        if (opt) submitAnswer(opt.text, opt.isCorrect);
      }
    });
  });

  // 複選題點選切換（支援單題與 group 子題）
  document.querySelectorAll('.btn-multi').forEach(btn => {
    btn.addEventListener('click', () => {
      const q = state.quizQuestions[state.quizIndex];
      const subId = btn.getAttribute('data-sub-id');
      const optText = btn.getAttribute('data-multi-opt');
      if (subId) {
        if (state.subAnswers[q.id]?.[subId]) return;
        if (!state.subMultiSelections[q.id]) state.subMultiSelections[q.id] = {};
        if (!state.subMultiSelections[q.id][subId]) state.subMultiSelections[q.id][subId] = new Set();
        const s = state.subMultiSelections[q.id][subId];
        s.has(optText) ? s.delete(optText) : s.add(optText);
      } else {
        if (state.answers[q.id]) return;
        if (!state.multiSelections[q.id]) state.multiSelections[q.id] = new Set();
        const s = state.multiSelections[q.id];
        s.has(optText) ? s.delete(optText) : s.add(optText);
      }
      render();
    });
  });

  // 複選題送出
  document.querySelectorAll('[data-submit-multi]').forEach(btn => {
    btn.addEventListener('click', () => {
      const subId = btn.getAttribute('data-sub-id');
      if (subId) submitSubMultiAnswer(subId);
      else submitMultiAnswer();
    });
  });

  // 紙筆自評展開看標準答案
  document.querySelectorAll('[data-reveal-self-eval]').forEach(btn => {
    btn.addEventListener('click', () => {
      const q = state.quizQuestions[state.quizIndex];
      const subId = btn.getAttribute('data-sub-id');
      if (subId) {
        if (!state.subSelfEvalRevealed[q.id]) state.subSelfEvalRevealed[q.id] = {};
        state.subSelfEvalRevealed[q.id][subId] = true;
      } else {
        if (!state.selfEvalRevealed) state.selfEvalRevealed = {};
        state.selfEvalRevealed[q.id] = true;
      }
      render();
    });
  });

  // 紙筆自評選擇全對／有錯
  document.querySelectorAll('[data-self-judge]').forEach(btn => {
    btn.addEventListener('click', () => {
      const res = btn.getAttribute('data-self-judge');
      const subId = btn.getAttribute('data-sub-id');
      if (subId) submitSubSelfEvalAnswer(subId, res === 'ok');
      else submitSelfEvalAnswer(res === 'ok');
    });
  });

  document.querySelectorAll('.diagram-img').forEach(img => {
    img.addEventListener('click', () => {
      openLightbox(img.src, img.getAttribute('data-caption') || '');
    });
  });

  document.querySelectorAll('.btn-view-exam-page').forEach(btn => {
    btn.addEventListener('click', () => {
      const src = btn.getAttribute('data-page-img');
      const q = state.quizQuestions[state.quizIndex];
      openLightbox(src, `${q.school || ''} ${q.domain || ''} 原始考卷整頁對照`);
    });
  });

  document.getElementById('btn-toggle-review-exp')?.addEventListener('click', () => {
    const drawer = document.getElementById('review-exp-drawer');
    const btn = document.getElementById('btn-toggle-review-exp');
    const pill = document.getElementById('review-toggle-pill');
    if (!drawer || !btn) return;
    const isHidden = drawer.style.display === 'none';
    drawer.style.display = isHidden ? 'block' : 'none';
    btn.classList.toggle('active', isHidden);
    if (pill) pill.textContent = isHidden ? '收起複習 ▴' : '點擊展開複習 ▾';
  });

  document.querySelectorAll('.btn-goto-full-review').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const uId = btn.getAttribute('data-goto-unit');
      const secIdx = btn.getAttribute('data-goto-sec');
      state.currentReviewUnitId = uId;
      setView('review');
      setTimeout(() => {
        const el = document.getElementById(`review-sec-${secIdx}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    });
  });
}

function recordQuestionOutcome(q, isCorrect, selectedValue, toastOkMsg = '', toastBadMsg = '') {
  const durationSec = Math.max(1, Math.round((Date.now() - state.questionStartTime) / 1000));
  const ecMap = getErrorCounts();
  const ccMap = getCorrectCounts();
  const eb = getErrorBook();

  if (isCorrect) {
    ccMap[q.id] = (ccMap[q.id] || 0) + 1;
    saveCorrectCounts(ccMap);
    if (toastOkMsg) showToast(toastOkMsg);
  } else {
    ecMap[q.id] = (ecMap[q.id] || 0) + 1;
    saveErrorCounts(ecMap);
    if (!eb.includes(q.id)) {
      saveErrorBook([...eb, q.id]);
    }
    if (toastBadMsg) showToast(toastBadMsg);
  }

  state.answers[q.id] = {
    result: isCorrect ? 'ok' : 'bad',
    selected: selectedValue,
    revealed: true,
    timeSeconds: durationSec
  };

  appendFullHistory({
    time: new Date().toISOString(),
    qId: q.id,
    type: q.type,
    unitId: q.unitId,
    school: q.school,
    selected: selectedValue,
    isCorrect,
    durationSec
  });

  pushSlimLogToCloud(q, isCorrect, selectedValue, durationSec);
}

function evaluateSingleChoice(item, selectedText, explicitCorrect) {
  if (item.type === 'binary') return selectedText === item.correctAnswer;
  if (explicitCorrect !== undefined) return !!explicitCorrect;
  const opt = (item.options || []).find(o => o.text === selectedText);
  return !!opt?.isCorrect;
}

function submitSelfEvalAnswer(isCorrect) {
  const q = state.quizQuestions[state.quizIndex];
  if (state.answers[q.id]) return;
  const selText = isCorrect ? '紙筆自評：全對' : '紙筆自評：有錯需加強';
  recordQuestionOutcome(q, isCorrect, selText, '太棒了！已記為答對 ⭕', '已加入錯題本 🔥 之後可隨時重刷');
  render();
}

function submitAnswer(selectedText, explicitCorrect) {
  const q = state.quizQuestions[state.quizIndex];
  if (state.answers[q.id]) return;
  const isCorrect = evaluateSingleChoice(q, selectedText, explicitCorrect);
  recordQuestionOutcome(q, isCorrect, selectedText);
  render();
}

function submitMultiAnswer() {
  const q = state.quizQuestions[state.quizIndex];
  if (state.answers[q.id]) return;
  const userSelections = Array.from(state.multiSelections[q.id] || []);
  if (userSelections.length === 0) {
    showToast('請至少勾選一個選項後再送出！');
    return;
  }
  const correctOpts = (q.options || []).filter(o => o.isCorrect).map(o => o.text);
  const isAllCorrect = (userSelections.length === correctOpts.length) && userSelections.every(t => correctOpts.includes(t));
  recordQuestionOutcome(q, isAllCorrect, userSelections);
  render();
}

function finalizeGroupIfComplete(q) {
  const subs = q.subQuestions || [];
  const subMap = state.subAnswers[q.id] || {};
  if (subs.length === 0 || state.answers[q.id]) return;
  if (!subs.every(s => !!subMap[s.subId])) return;

  const allOk = subs.every(s => subMap[s.subId].result === 'ok');
  const summarySel = subs.map(s => `${s.label || s.subId}:${subMap[s.subId].result === 'ok' ? '○' : '✕'}`).join(' ');
  recordQuestionOutcome(q, allOk, summarySel, '🏆 本組小題全部答對！', '🔥 本組有答錯小題，已納入錯題本');
}

function submitSubAnswer(subId, selectedText, explicitCorrect) {
  const q = state.quizQuestions[state.quizIndex];
  if (!q || q.type !== 'group') return;
  const sub = (q.subQuestions || []).find(s => s.subId === subId);
  if (!sub) return;
  if (!state.subAnswers[q.id]) state.subAnswers[q.id] = {};
  if (state.subAnswers[q.id][subId]) return;

  const isCorrect = evaluateSingleChoice(sub, selectedText, explicitCorrect);
  state.subAnswers[q.id][subId] = { result: isCorrect ? 'ok' : 'bad', selected: selectedText, revealed: true };
  finalizeGroupIfComplete(q);
  render();
}

function submitSubMultiAnswer(subId) {
  const q = state.quizQuestions[state.quizIndex];
  if (!q || q.type !== 'group') return;
  const sub = (q.subQuestions || []).find(s => s.subId === subId);
  if (!sub) return;
  if (!state.subAnswers[q.id]) state.subAnswers[q.id] = {};
  if (state.subAnswers[q.id][subId]) return;

  const userSelections = Array.from(state.subMultiSelections[q.id]?.[subId] || []);
  if (userSelections.length === 0) {
    showToast('請至少勾選一個選項後再送出！');
    return;
  }
  const correctOpts = (sub.options || []).filter(o => o.isCorrect).map(o => o.text);
  const isAllCorrect = (userSelections.length === correctOpts.length) && userSelections.every(t => correctOpts.includes(t));
  state.subAnswers[q.id][subId] = { result: isAllCorrect ? 'ok' : 'bad', selected: userSelections, revealed: true };
  finalizeGroupIfComplete(q);
  render();
}

function submitSubSelfEvalAnswer(subId, isCorrect) {
  const q = state.quizQuestions[state.quizIndex];
  if (!q || q.type !== 'group') return;
  if (!state.subAnswers[q.id]) state.subAnswers[q.id] = {};
  if (state.subAnswers[q.id][subId]) return;

  state.subAnswers[q.id][subId] = {
    result: isCorrect ? 'ok' : 'bad',
    selected: isCorrect ? '紙筆自評：全對' : '紙筆自評：有錯',
    revealed: true
  };
  finalizeGroupIfComplete(q);
  render();
}

// ============================================================================
// 5. 測驗結果視圖 (Result View)
// ============================================================================
function renderResultView() {
  const qs = state.quizQuestions;
  const answers = state.answers;
  let correctCount = 0;
  let wrongCount = 0;
  let unreachedCount = 0;
  const wrongQuestions = [];

  qs.forEach(q => {
    const ans = answers[q.id];
    if (!ans) {
      unreachedCount++;
    } else if (ans.result === 'ok') {
      correctCount++;
    } else {
      wrongCount++;
      wrongQuestions.push(q);
    }
  });

  const totalAnswered = correctCount + wrongCount;
  const score = totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0;

  return `
    <div class="view result-view" style="max-width: 640px; margin: 0 auto; text-align: center;">
      <div class="glass" style="padding: 36px 24px;">
        <span style="font-size: 54px; display: block; margin-bottom: 12px;">
          ${score >= 90 ? '🏆' : score >= 70 ? '🌟' : '💪'}
        </span>
        <h2>${state.quizTitle} 測驗結算！</h2>
        <p class="muted">${state.quizSubtitle}</p>

        <div style="font-size: 58px; font-weight: 900; font-family: var(--font-num); color: ${score >= 80 ? 'var(--primary)' : 'var(--bad)'}; margin: 20px 0;">
          ${score}<span style="font-size: 24px; color: var(--ink-3);">分</span>
        </div>

        <div class="stats-grid" style="margin-bottom: 28px;">
          <div class="stat-pill"><small>答對</small><b style="color:var(--ok)">${correctCount} 題</b></div>
          <div class="stat-pill"><small>答錯</small><b style="color:var(--bad)">${wrongCount} 題</b></div>
          <div class="stat-pill"><small>跳過未作答</small><b>${unreachedCount} 題</b></div>
        </div>

        <div style="display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;">
          ${wrongQuestions.length > 0 ? `
            <button class="btn btn-primary" id="btn-retry-wrongs">🔥 重刷本次錯題 (${wrongQuestions.length} 題)</button>
          ` : ''}
          <button class="btn btn-ghost" onclick="setView('dashboard')">返回主選單</button>
        </div>
      </div>
    </div>
  `;
}

function bindResultEvents() {
  document.getElementById('btn-retry-wrongs')?.addEventListener('click', () => {
    const wrongQs = state.quizQuestions.filter(q => state.answers[q.id]?.result === 'bad');
    startQuizSession('錯題即時消除', '針對剛剛失誤的題目重新強化', wrongQs, 'error_book', state.currentUnitId);
  });
}

// ============================================================================
// 6. 終身錯題本視圖 (Error Book)
// ============================================================================
function renderErrorBookView() {
  const eb = getErrorBook();
  const allQs = getActiveQuestionBank();
  let errorQuestions = allQs.filter(q => eb.includes(q.id));
  if (state.errorFilterSchool !== 'ALL') {
    errorQuestions = errorQuestions.filter(q => q.schoolKey === state.errorFilterSchool);
  }
  const schools = getMergedErrorSchools();

  return `
    <div class="view error-book-view">
      <div class="section-title">
        <div>
          <h2>🔥 ${isSocial() ? '社會科' : '自然科'}終身錯題本 (${errorQuestions.length} 題)</h2>
          <span class="muted">消滅紅點、直到真正掌握所有易錯迷思</span>
        </div>
        <div style="display:flex; gap: 8px; flex-wrap: wrap;">
          ${errorQuestions.length > 0 ? `
            <button class="btn btn-primary" id="btn-start-error-quiz">開始重刷錯題</button>
            <button class="btn btn-ghost" id="btn-print-error-book">🖨️ 列印錯題卷</button>
          ` : ''}
          <button class="btn btn-ghost" onclick="setView('dashboard')">返回首頁</button>
        </div>
      </div>

      <!-- 學校快速過濾 -->
      <div class="exam-school-tabs-wrap" style="margin-bottom: 20px;">
        <div class="exam-tabs-header">🏫 依範圍／學校篩選錯題：</div>
        <div class="exam-school-tabs">
          ${schools.map(s => {
            const cnt = s.id === 'ALL' ? allQs.filter(q => eb.includes(q.id)).length : allQs.filter(q => eb.includes(q.id) && q.schoolKey === s.id).length;
            if (s.id !== 'ALL' && cnt === 0) return '';
            return `
              <button type="button" class="school-tab-btn ${state.errorFilterSchool === s.id ? 'active' : ''}" data-error-school="${s.id}">
                <span>${s.shortName}</span>
                <span class="badge-cnt">${cnt}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      ${errorQuestions.length === 0 ? `
        <div class="glass" style="text-align: center; padding: 60px 20px;">
          <span style="font-size: 48px;">🎉</span>
          <h3>太棒了！目前沒有任何待消滅的錯題</h3>
          <p class="muted">繼續保持，在段考中奪得滿分！</p>
          <button class="btn btn-primary" style="margin-top: 14px;" onclick="setView('dashboard')">前往刷題</button>
        </div>
      ` : `
        <div style="display: flex; flex-direction: column; gap: 14px;">
          ${errorQuestions.map((q, idx) => {
            const ec = getErrorCounts()[q.id] || 0;
            const cc = getCorrectCounts()[q.id] || 0;
            const tLabel = q.type === 'group' ? '題組' : q.type === 'binary' ? '是非' : q.type === 'multi' ? '複選' : q.type === 'self_eval' ? '紙筆大題' : '選擇';
            const ebImg = q.stemImage || q.image;
            const ebAns = q.type === 'group'
              ? (q.subQuestions || []).map(s => `${s.label || ''} ${s.correctAnswer || ''}`).join(' ｜ ')
              : (q.correctAnswer || '');
            const ebCore = q.explanation?.examPurpose || q.coreConcept || '';
            const ebInsight = q.explanation?.insight || q.misconception || '';
            return `
              <article class="q-card" style="margin-bottom: 0;">
                <div class="q-top-action-bar">
                  <div class="q-tags">
                    <span class="tag type">${tLabel}</span>
                    <span class="tag school">${escapeHtml(q.school || '精選題庫')}</span>
                    <span class="tag" style="background:#fee2e2; color:#b91c1c;">錯 ${ec} 次 · 對 ${cc} 次</span>
                  </div>
                  <button class="btn btn-ghost btn-sm btn-remove-error" data-qid="${q.id}">✓ 標記已熟練移出</button>
                </div>
                ${isSocial() && q.unitId === 'EXAM_MID2' && (q.targetUnitId === 'U2' || q.targetUnitId === 'U1') ? `
          <div class="legacy-unit-badge">📌 舊制跨單元題（114 版已調整至期中 ${escapeHtml(q.targetUnitId)} 地形與氣候）</div>
        ` : ''}
        ${q.factUpdateNote ? `
          <div class="fact-update-badge">${escapeHtml(q.factUpdateNote)}</div>
        ` : ''}

        ${q.passage ? `<div class="reading-passage" style="margin-bottom:8px;"><div class="passage-content">${escapeHtml(q.passage)}</div></div>` : ''}
                <div class="q-text err-q-text">${idx + 1}. ${escapeHtml(stripQuestionNumber(q.question))}</div>
                ${ebImg ? `<div class="diagram-box" style="margin: 8px 0;"><img src="${ebImg}" class="diagram-img" style="max-height: 180px;"></div>` : ''}
                <div class="dual-explanation" style="margin-top: 10px; padding: 10px;">
                  <div class="exp-core"><p><b>正解：</b>${escapeHtml(ebAns)}${ebCore ? ' — ' + escapeHtml(ebCore) : ''}</p></div>
                  ${ebInsight ? `<div class="exp-trap"><p><b>解析／陷阱：</b>${escapeHtml(ebInsight)}</p></div>` : ''}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

function bindErrorBookEvents() {
  document.getElementById('btn-start-error-quiz')?.addEventListener('click', () => {
    const eb = getErrorBook();
    const allQs = getActiveQuestionBank();
    let qs = allQs.filter(q => eb.includes(q.id));
    if (state.errorFilterSchool !== 'ALL') {
      qs = qs.filter(q => q.schoolKey === state.errorFilterSchool);
    }
    startQuizSession('錯題專項複習', '徹底搞懂每個失誤點', qs, 'error_book', 'ALL');
  });

  document.getElementById('btn-print-error-book')?.addEventListener('click', () => {
    state.printConfig.unitId = 'ERROR_BOOK';
    state.printConfig.unitIds = ['ERROR_BOOK'];
    state.printConfig.school = state.errorFilterSchool || 'ALL';
    state.printConfig.batch = 'ALL';
    state.printConfig.band = 'ALL';
    state.printSelectionIds = null;
    setView('print');
  });

  document.querySelectorAll('[data-error-school]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.errorFilterSchool = btn.getAttribute('data-error-school');
      render();
    });
  });

  document.querySelectorAll('.btn-remove-error').forEach(btn => {
    btn.addEventListener('click', () => {
      const qId = btn.getAttribute('data-qid');
      const eb = getErrorBook();
      saveErrorBook(eb.filter(id => id !== qId));
      showToast('已從錯題本移出 ✓');
      render();
    });
  });
}

// ============================================================================
// 7. A4 考卷列印 (Print View) — 3 層級聯篩選 + PrintQRCore 掃碼對答案
// ============================================================================
function renderPrintItemHtml(item, labelPrefix, includeAnswers, opts) {
  opts = opts || {};
  const isCompact = !!opts.isCompact;
  const isSubQuestion = !!opts.isSubQuestion;
  const qNoAttr = opts.qNo != null ? ` data-print-qno="${opts.qNo}"` : '';
  const inlineImg = item.stemImage || item.image;
  const cleanStem = stripQuestionNumber(item.question);
  const subTag = isSubQuestion
    ? (item.type === 'binary' ? ' [是非]' : item.type === 'multi' ? ' [複選]' : item.type === 'match' ? ' [配合]' : item.type === 'self_eval' ? ' [簡答]' : '')
    : '';
  const optCols = (item.options && typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.computeOptionColumns === 'function')
    ? window.PrintQRCore.computeOptionColumns(item.options, { compact: isCompact })
    : 2;
  let bodyHtml = '';

  if ((!item.type || item.type === 'mcq' || item.type === 'match') && item.options) {
    bodyHtml = `
      <div class="print-opt-grid cols-${optCols}">
        ${item.options.map((opt, oIdx) => `<span>${opt.key || '①②③④⑤⑥'[oIdx] || (oIdx + 1)}. ${escapeHtml(opt.text)}</span>`).join('')}
      </div>
    `;
  } else if (item.type === 'multi' && item.options) {
    bodyHtml = `
      <div class="print-opt-grid cols-${optCols}">
        ${item.options.map(opt => `<span>□ ${escapeHtml(opt.text)}</span>`).join('')}
      </div>
    `;
  } else if (item.type === 'self_eval') {
    bodyHtml = `<div class="print-answer-lines"></div>`;
  }

  let ansHtml = '';
  if (includeAnswers) {
    const ansText = item.type === 'multi'
      ? (item.options || []).filter(o => o.isCorrect).map(o => o.text).join('、')
      : (item.correctAnswer || '');
    const noteText = item.explanation?.insight || item.explanation?.examPurpose || item.coreConcept || '';
    const diffText = item.correctionDiff ? `（訂正：${item.correctionDiff.wrongSpan} ➔ ${item.correctionDiff.rightSpan}）` : '';
    ansHtml = `
      <div class="print-ans-note">
        <b>【解答】${escapeHtml(ansText)}${escapeHtml(diffText)}</b>
        ${noteText ? `<span> — ${escapeHtml(noteText)}</span>` : ''}
      </div>
    `;
  }

  const stemHtml = item.type === 'binary'
    ? `<div class="print-q-stem"><span class="print-tf-lead">( &nbsp;&nbsp;&nbsp; )</span><b>${escapeHtml(labelPrefix)}${subTag}</b> ${escapeHtml(cleanStem)}</div>`
    : `<div class="print-q-stem"><b>${escapeHtml(labelPrefix)}${subTag}</b> ${escapeHtml(cleanStem)}</div>`;
  const factHtml = item.factUpdateNote ? `<div class="fact-update-badge">${escapeHtml(item.factUpdateNote)}</div>` : '';
  const hasSideImg = !!(inlineImg && !isSubQuestion);
  const mainContent = `
    ${stemHtml}
    ${factHtml}
    ${!hasSideImg && inlineImg ? `<div class="print-q-img"><img src="${inlineImg}" alt="試題附圖"></div>` : ''}
    ${item.type !== 'binary' ? bodyHtml : ''}
    ${ansHtml}
  `;

  return `
    <div class="print-q-item${hasSideImg ? ' has-inline-img' : ''}"${qNoAttr}>
      ${hasSideImg
        ? `<div class="print-q-main">${mainContent}</div><div class="print-q-img"><img src="${inlineImg}" alt="試題附圖"></div>`
        : mainContent}
    </div>
  `;
}

function getEffectivePrintUnitIds() {
  const lessons = getActiveLessons();
  const validSet = new Set(['ERROR_BOOK', ...lessons.map(l => l.id)]);
  if (Array.isArray(state.printConfig.unitIds) && state.printConfig.unitIds.length > 0) {
    const filtered = state.printConfig.unitIds.filter(id => validSet.has(id));
    if (filtered.length > 0) return filtered;
  }
  const legacyUnit = state.printConfig.unitId;
  if (legacyUnit === 'ALL') {
    return lessons.map(l => l.id);
  }
  if (legacyUnit && validSet.has(legacyUnit)) {
    return [legacyUnit];
  }
  const defUnit = isExamUnitId(state.currentUnitId)
    ? state.currentUnitId
    : (lessons.find(u => u.isExam)?.id || lessons[0]?.id || 'U3');
  return [defUnit];
}

function getPrintBasePool() {
  const bank = getActiveQuestionBank();
  const unitIds = getEffectivePrintUnitIds();
  const hasErrorBook = unitIds.includes('ERROR_BOOK');
  const normalUnitIds = unitIds.filter(id => id !== 'ERROR_BOOK');
  const schoolKey = state.printConfig.school || 'ALL';

  const allowedIds = new Set();
  if (normalUnitIds.length > 0) {
    for (const uId of normalUnitIds) {
      const sk = isExamUnitId(uId) ? schoolKey : 'ALL';
      for (const q of getFilteredQuestions(uId, sk)) {
        allowedIds.add(q.id);
      }
    }
  }

  if (hasErrorBook) {
    const ebSet = new Set(getErrorBook());
    return bank.filter(q => {
      if (!ebSet.has(q.id)) return false;
      if (normalUnitIds.length > 0) return allowedIds.has(q.id);
      if (schoolKey !== 'ALL') return q.schoolKey === schoolKey;
      return true;
    });
  }

  return bank.filter(q => allowedIds.has(q.id));
}

function normalizePrintMultiSelection(raw, defs, counts) {
  if (typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.normalizeMultiSelection === 'function') {
    return window.PrintQRCore.normalizeMultiSelection(raw, defs, counts);
  }
  const validNonAll = (Array.isArray(defs) ? defs : [])
    .map(d => (typeof d === 'string' ? d : d && d.id))
    .filter(id => id && id !== 'ALL');
  const nonZeroIds = counts ? validNonAll.filter(id => (counts[id] || 0) > 0) : validNonAll;
  if (raw == null || raw === '' || raw === 'ALL') return ['ALL'];
  const rawArr = Array.isArray(raw) ? raw : [raw];
  if (rawArr.length === 0 || rawArr.includes('ALL')) return ['ALL'];
  const rawSet = new Set(rawArr.map(v => String(v)));
  const filtered = nonZeroIds.filter(id => rawSet.has(id));
  if (filtered.length === 0 || (nonZeroIds.length > 0 && filtered.length >= nonZeroIds.length)) {
    return ['ALL'];
  }
  return filtered;
}

function togglePrintMultiSelection(current, clickedId, defs, counts) {
  if (typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.toggleMultiSelection === 'function') {
    return window.PrintQRCore.toggleMultiSelection(current, clickedId, defs, counts);
  }
  if (!clickedId || clickedId === 'ALL') return ['ALL'];
  const cur = normalizePrintMultiSelection(current, defs, counts);
  if (cur.includes('ALL')) {
    return normalizePrintMultiSelection([clickedId], defs, counts);
  }
  const next = cur.includes(clickedId) ? cur.filter(id => id !== clickedId) : [...cur, clickedId];
  return normalizePrintMultiSelection(next, defs, counts);
}

function isPrintSelectionActive(activeVal, id) {
  if (typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.isSelectionActive === 'function') {
    return window.PrintQRCore.isSelectionActive(activeVal, id);
  }
  if (Array.isArray(activeVal)) {
    if (activeVal.length === 0 || activeVal.includes('ALL')) return id === 'ALL';
    return id !== 'ALL' && activeVal.includes(id);
  }
  if (!activeVal || activeVal === 'ALL') return id === 'ALL';
  return activeVal === id;
}

function getPrintCascadeData() {
  const basePool = getPrintBasePool();
  const reqBatch = state.printConfig.batch || 'ALL';
  const reqBand = state.printConfig.band || 'ALL';

  let cascadeRes;
  if (typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.computeCascadeCounts === 'function') {
    cascadeRes = window.PrintQRCore.computeCascadeCounts({
      basePool,
      batchDefs: PRINT_BATCH_DEFS,
      bandDefs: PRINT_BAND_DEFS,
      activeBatch: reqBatch,
      activeBand: reqBand
    });
  } else {
    const batchCounts = { ALL: basePool.length };
    PRINT_BATCH_DEFS.forEach(def => {
      if (def.id !== 'ALL') batchCounts[def.id] = basePool.filter(q => def.match(q)).length;
    });
    const activeBatches = normalizePrintMultiSelection(reqBatch, PRINT_BATCH_DEFS, batchCounts);
    const activeBatchDefs = PRINT_BATCH_DEFS.filter(d => activeBatches.includes(d.id));
    const batchPool = activeBatches.includes('ALL')
      ? basePool
      : basePool.filter(q => activeBatchDefs.some(def => def.match(q)));

    const bandCounts = { ALL: batchPool.length };
    PRINT_BAND_DEFS.forEach(def => {
      if (def.id !== 'ALL') bandCounts[def.id] = batchPool.filter(q => def.match(q)).length;
    });
    const activeBands = normalizePrintMultiSelection(reqBand, PRINT_BAND_DEFS, bandCounts);
    const activeBandDefs = PRINT_BAND_DEFS.filter(d => activeBands.includes(d.id));
    const pool = activeBands.includes('ALL')
      ? batchPool
      : batchPool.filter(q => activeBandDefs.some(def => def.match(q)));

    const activeBatch = activeBatches.length === 1 ? activeBatches[0] : activeBatches;
    const activeBand = activeBands.length === 1 ? activeBands[0] : activeBands;
    cascadeRes = { basePool, batchPool, pool, batchCounts, bandCounts, activeBatch, activeBand, activeBatches, activeBands };
  }

  state.printConfig.batch = cascadeRes.activeBatch;
  state.printConfig.band = cascadeRes.activeBand;
  return cascadeRes;
}

function buildPaperSheetHtml(cascade) {
  const lessons = getActiveLessons();
  const unitIds = getEffectivePrintUnitIds();
  const hasErrorBook = unitIds.includes('ERROR_BOOK');
  const normalUnitIds = unitIds.filter(id => id !== 'ERROR_BOOK');
  const hasExam = normalUnitIds.some(id => isExamUnitId(id));
  const schools = getActiveSchools('EXAM_MID2');
  const schoolKey = (hasExam || hasErrorBook) ? (state.printConfig.school || 'ALL') : 'ALL';
  const includeAns = !!state.printConfig.includeAnswers;
  const isCompact = state.printConfig.layoutDensity === 'compact';
  const layoutClass = isCompact ? 'layout-compact' : 'layout-standard';
  const pool = cascade.pool || [];

  if (pool.length === 0) {
    state.printSelectionIds = null;
    return `
      <div class="paper print-page ${layoutClass}">
        <div class="empty" style="padding: 48px 20px; text-align: center;">
          <div style="font-size: 42px;">${hasErrorBook ? '🔥' : '⭐'}</div>
          <h3>${hasErrorBook ? '目前個人錯題本在這個條件下沒有待消滅題目' : '目前勾選的單元／學校在這個條件內沒有題目'}</h3>
          <p class="muted">請在左側調整出題範圍、題型分類或星星難度，即可立即產生試卷！</p>
        </div>
      </div>
    `;
  }

  const poolById = new Map(pool.map(q => [q.id, q]));
  let rawSelected = [];
  if (Array.isArray(state.printSelectionIds) && state.printSelectionIds.length > 0) {
    rawSelected = state.printSelectionIds.map(id => poolById.get(id)).filter(Boolean);
  }
  if (rawSelected.length === 0) {
    const rawCount = state.printConfig.count;
    const limit = rawCount === 'ALL' ? pool.length : Math.min(Math.max(1, Number(rawCount) || 25), pool.length);
    rawSelected = [...pool].sort(() => Math.random() - 0.5).slice(0, limit);
  }

  let ordered = rawSelected;
  let sections = [];
  if (typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.groupAndOrderForPrint === 'function') {
    const grouped = window.PrintQRCore.groupAndOrderForPrint(rawSelected, PRINT_SECTION_DEFS);
    ordered = grouped.ordered;
    sections = grouped.sections;
  } else {
    sections = [{
      id: 'all',
      title: '綜合試題',
      chineseNo: '一',
      items: rawSelected.map((item, idx) => ({ item, qNo: idx + 1 })),
      startNo: 1,
      endNo: rawSelected.length,
      count: rawSelected.length
    }];
  }
  state.printSelectionIds = ordered.map(q => q.id);

  const curUser = getCurrentUserObj();
  let checkUrl = '';
  if (typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.buildPrintQrUrl === 'function') {
    checkUrl = window.PrintQRCore.buildPrintQrUrl({
      defaultPublicUrl: 'https://ddd8836203.github.io/science_review_5/',
      user: state.currentUser,
      mode: hasErrorBook ? 'error_book' : '',
      subj: state.subject,
      school: schoolKey && schoolKey !== 'ALL' ? schoolKey : '',
      unit: normalUnitIds.length === 1 ? normalUnitIds[0] : '',
      selected: ordered,
      bank: getActiveQuestionBank()
    });
  } else {
    const qIds = ordered.map(q => encodeURIComponent(q.id)).join(',');
    const modePart = hasErrorBook ? '&mode=error_book' : '';
    checkUrl = `${DEFAULT_PUBLIC_APP_URL}?user=${encodeURIComponent(state.currentUser)}${modePart}&subj=${encodeURIComponent(state.subject)}&quiz_ids=${qIds}`;
  }
  const qrSvg = makeQRCode(checkUrl);

  const sObj = schoolKey !== 'ALL' ? schools.find(s => s.id === schoolKey) : null;
  const scopeParts = unitIds.map(uId => {
    if (uId === 'ERROR_BOOK') return `🔥 ${curUser.name} 個人錯題本`;
    const uObj = lessons.find(u => u.id === uId);
    if (isExamUnitId(uId) && sObj) return `${uObj?.title || uId}（${sObj.shortName}）`;
    return uObj?.title || uId;
  });
  const sourceLabel = scopeParts.join('、') + (hasErrorBook && !hasExam && sObj ? `（${sObj.shortName}）` : '');
  const activeBatches = Array.isArray(cascade.activeBatches)
    ? cascade.activeBatches
    : (Array.isArray(cascade.activeBatch) ? cascade.activeBatch : [cascade.activeBatch || 'ALL']);
  const activeBands = Array.isArray(cascade.activeBands)
    ? cascade.activeBands
    : (Array.isArray(cascade.activeBand) ? cascade.activeBand : [cascade.activeBand || 'ALL']);
  const batchLabel = activeBatches.includes('ALL')
    ? ''
    : PRINT_BATCH_DEFS.filter(b => b.id !== 'ALL' && activeBatches.includes(b.id)).map(b => b.label).join('＋');
  const bandLabel = activeBands.includes('ALL')
    ? ''
    : PRINT_BAND_DEFS.filter(bd => bd.id !== 'ALL' && activeBands.includes(bd.id)).map(bd => bd.short).join('＋');
  const subjHeading = isSocial() ? '國小五年級上學期 社會科評量試卷' : '國小五年級上學期 自然科學評量試卷';

  return `
    <div class="paper print-page ${layoutClass}">
      <div class="paper-head">
        <div>
          <h2>${subjHeading}${includeAns ? '（詳解教師版）' : (hasErrorBook ? '（🔥 錯題消滅卷）' : '')}</h2>
          <div class="sub">範圍：${escapeHtml(sourceLabel)}${batchLabel ? ` ｜ 題型：${escapeHtml(batchLabel)}` : ''}${bandLabel ? ` ｜ 難度：${escapeHtml(bandLabel)}` : ''}（共 ${ordered.length} 題）</div>
          <div class="paper-fields">
            <span>五年 _____ 班</span>
            <span>座號：_____ 號</span>
            <span>姓名：${escapeHtml(curUser.name)}（_____________）</span>
            <span>得分：<i></i> 分</span>
          </div>
        </div>
        <div class="paper-qr">
          ${qrSvg || '<div style="width:24mm;height:24mm;border:1px dashed #cbd5e1;display:grid;place-items:center;font-size:8pt;color:#94a3b8;">QR</div>'}
          <span>掃碼線上對答案</span>
        </div>
      </div>

      <div class="print-questions-flow">
        ${sections.map(sec => `
          <section class="print-section print-section-${sec.id}">
            <h3 class="print-section-head">${sec.chineseNo}、${escapeHtml(sec.title)} <small>（第 ${sec.startNo}${sec.endNo > sec.startNo ? `～${sec.endNo}` : ''} 題，共 ${sec.count} 題）</small></h3>
            <div class="print-section-body">
              ${sec.items.map(({ item: q, qNo }) => {
                if (q.type === 'group') {
                  const gImg = q.stemImage || q.image;
                  const cleanGroupStem = stripQuestionNumber(q.question);
                  return `
                    <div class="print-q-item print-group-box" data-print-qno="${qNo}">
                      <div class="print-q-stem"><b>${qNo}.</b> ${escapeHtml(cleanGroupStem)}</div>
                      ${isSocial() && q.unitId === 'EXAM_MID2' && (q.targetUnitId === 'U2' || q.targetUnitId === 'U1') ? `
                        <div class="legacy-unit-badge">📌 舊制跨單元題（114 版已調整至期中 ${escapeHtml(q.targetUnitId)} 地形與氣候）</div>
                      ` : ''}
                      ${q.factUpdateNote ? `
                        <div class="fact-update-badge">${escapeHtml(q.factUpdateNote)}</div>
                      ` : ''}
                      ${q.passage ? `<div class="print-passage">${escapeHtml(q.passage)}</div>` : ''}
                      ${gImg ? `<div class="print-q-img"><img src="${gImg}" alt="題組附圖"></div>` : ''}
                      <div class="print-subq-list">
                        ${(q.subQuestions || []).map((sub, sIdx) => renderPrintItemHtml(sub, sub.label || `(${sIdx + 1})`, includeAns, { isCompact, isSubQuestion: true })).join('')}
                      </div>
                    </div>
                  `;
                }
                return renderPrintItemHtml(q, `${qNo}.`, includeAns, { isCompact, qNo });
              }).join('')}
            </div>
          </section>
        `).join('')}
      </div>

      <div class="paper-foot">五上自然社會特訓・康軒版 A4 智慧出卷系統｜掃描右上角 QR Code 立即線上作答與檢視 4D 解析</div>
    </div>
  `;
}

function renderPaperSheet() {
  const container = document.getElementById('paper-container');
  if (!container) return;
  container.innerHTML = buildPaperSheetHtml(getPrintCascadeData());
}

function renderPrintView() {
  const lessons = getActiveLessons();
  const unitIds = getEffectivePrintUnitIds();
  const ebCount = getErrorBook().length;
  const hasErrorBook = unitIds.includes('ERROR_BOOK');
  const hasExam = unitIds.some(id => isExamUnitId(id));
  const schools = getActiveSchools('EXAM_MID2');
  const schoolKey = state.printConfig.school || 'ALL';
  const includeAns = !!state.printConfig.includeAnswers;

  const cascade = getPrintCascadeData();
  const totalAvail = cascade.pool.length;
  const sliderMax = Math.max(1, totalAvail);
  const rawCount = state.printConfig.count;
  const curCount = rawCount === 'ALL'
    ? totalAvail
    : Math.min(Math.max(1, Number(rawCount) || 25), sliderMax);

  const errorBookCheckHtml = `
    <label class="unit-error-book ${ebCount === 0 ? 'disabled' : ''}" title="${ebCount === 0 ? '目前沒有任何待消滅錯題' : '從個人錯題本中篩選出題'}">
      <input type="checkbox" value="ERROR_BOOK" ${hasErrorBook ? 'checked' : ''} ${ebCount === 0 ? 'disabled' : ''} data-print-unit-toggle>
      <span>🔥 個人錯題本 (${ebCount} 題)</span>
    </label>
  `;

  const unitChecksHtml = errorBookCheckHtml + lessons.map(u => {
    const chk = unitIds.includes(u.id) ? 'checked' : '';
    const labelText = u.isExam ? `🏆 ${u.title}` : u.title;
    return `
      <label>
        <input type="checkbox" value="${u.id}" ${chk} data-print-unit-toggle>
        <span>${escapeHtml(labelText)}</span>
      </label>
    `;
  }).join('');

  const batchChipsHtml = PRINT_BATCH_DEFS.map(b => {
    const cnt = cascade.batchCounts[b.id] || 0;
    const isOn = isPrintSelectionActive(cascade.activeBatches, b.id);
    const disabled = b.id !== 'ALL' && cnt === 0 ? 'disabled' : '';
    return `<button type="button" class="chip ${isOn ? 'on' : ''}" data-print-batch="${b.id}" aria-pressed="${isOn ? 'true' : 'false'}" ${disabled}>${b.label} <small>(${cnt})</small></button>`;
  }).join('');

  const bandChipsHtml = PRINT_BAND_DEFS.map(bd => {
    const cnt = cascade.bandCounts[bd.id] || 0;
    const isOn = isPrintSelectionActive(cascade.activeBands, bd.id);
    const disabled = bd.id !== 'ALL' && cnt === 0 ? 'disabled' : '';
    const cls = bd.id !== 'ALL' ? `diff-${bd.id}` : '';
    return `<button type="button" class="chip ${cls} ${isOn ? 'on' : ''}" data-print-band="${bd.id}" aria-pressed="${isOn ? 'true' : 'false'}" ${disabled}>${bd.label} <small>(${cnt})</small></button>`;
  }).join('');

  return `
    <div class="view print-setup">
      <aside class="glass setup-panel no-print">
        <h3>🖨️ A4 ${isSocial() ? '社會科' : '自然科'}考卷設定</h3>

        <div class="field">
          <label>輸出模式（同批題目即時切換）：</label>
          <div class="seg print-mode-seg">
            <button type="button" class="chip ${!includeAns ? 'on' : ''}" data-print-mode="student">📄 學生空白卷</button>
            <button type="button" class="chip ${includeAns ? 'on' : ''}" data-print-mode="teacher">🔑 附解答詳解卷</button>
          </div>
        </div>

        <div class="field">
          <label>版面密度（同批題目即時切換）：</label>
          <div class="seg" id="print-layout-mode-seg">
            <button type="button" class="chip ${state.printConfig.layoutDensity !== 'compact' ? 'on' : ''}" data-print-layout-mode="standard">📄 大字標準 (13pt)</button>
            <button type="button" class="chip ${state.printConfig.layoutDensity === 'compact' ? 'on' : ''}" data-print-layout-mode="compact">📰 考卷省紙 (雙欄)</button>
          </div>
        </div>

        <div class="field">
          <label>1. 選擇出題範圍（可複選）：</label>
          <div class="check-list">${unitChecksHtml}</div>
        </div>

        <div class="field" id="print-school-field" style="display:${(hasExam || hasErrorBook) && schools.length > 0 ? 'block' : 'none'};">
          <label>段考學校篩選：</label>
          <select id="print-school-select" class="exam-school-select">
            ${schools.map(s => `<option value="${s.id}" ${schoolKey === s.id ? 'selected' : ''}>${escapeHtml(s.shortName)}</option>`).join('')}
          </select>
        </div>

        <div class="field">
          <label>2. 考卷題型分類：</label>
          <div class="seg" id="print-batch-seg">${batchChipsHtml}</div>
        </div>

        <div class="field">
          <label>3. ⭐ 題目難度：</label>
          <div class="seg" id="print-band-seg">${bandChipsHtml}</div>
        </div>

        <div class="field">
          <div class="print-count-head">
            <label style="margin-bottom:0;">題目數量：</label>
            <button type="button" class="btn btn-sm btn-ghost" id="btn-print-pick-all" title="直接設為目前可用題池全部題數">
              ⚡ 全部印出 (<span id="avail-pool-count">${totalAvail}</span> 題)
            </button>
          </div>
          <div class="range-row">
            <input type="range" id="print-q-count" min="1" max="${sliderMax}" value="${curCount}">
            <b id="print-q-count-val">${curCount}</b>
          </div>
        </div>

        <button type="button" class="btn btn-primary btn-lg btn-block" id="btn-do-print">
          🖨️ 立即列印此考卷 (A4)
        </button>
        <button type="button" class="btn btn-ghost btn-block" id="btn-shuffle-print" style="margin-top: 8px;">
          🎲 換一批題目
        </button>
        <button type="button" class="btn btn-ghost btn-block" id="btn-print-back" style="margin-top: 8px;">
          ← 返回首頁
        </button>
      </aside>

      <section class="preview-wrap">
        <div id="paper-container">${buildPaperSheetHtml(cascade)}</div>
      </section>
    </div>
  `;
}

function bindPrintEvents() {
  const syncPrintCascadeUI = () => {
    const unitIds = getEffectivePrintUnitIds();
    const hasErrorBook = unitIds.includes('ERROR_BOOK');
    const hasExam = unitIds.some(id => isExamUnitId(id));
    const schoolField = document.getElementById('print-school-field');
    if (schoolField) {
      schoolField.style.display = (hasExam || hasErrorBook) ? 'block' : 'none';
    }

    const nextCascade = getPrintCascadeData();
    const batchSeg = document.getElementById('print-batch-seg');
    if (batchSeg) {
      batchSeg.querySelectorAll('[data-print-batch]').forEach(btn => {
        const bid = btn.getAttribute('data-print-batch');
        const cnt = nextCascade.batchCounts[bid] || 0;
        const isOn = isPrintSelectionActive(nextCascade.activeBatches, bid);
        btn.classList.toggle('on', isOn);
        btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        btn.disabled = bid !== 'ALL' && cnt === 0;
        const sm = btn.querySelector('small');
        if (sm) sm.textContent = `(${cnt})`;
      });
    }

    const bandSeg = document.getElementById('print-band-seg');
    if (bandSeg) {
      bandSeg.querySelectorAll('[data-print-band]').forEach(btn => {
        const bdid = btn.getAttribute('data-print-band');
        const cnt = nextCascade.bandCounts[bdid] || 0;
        const isOn = isPrintSelectionActive(nextCascade.activeBands, bdid);
        btn.classList.toggle('on', isOn);
        btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        btn.disabled = bdid !== 'ALL' && cnt === 0;
        const sm = btn.querySelector('small');
        if (sm) sm.textContent = `(${cnt})`;
      });
    }

    const avail = nextCascade.pool.length;
    const nextMax = Math.max(1, avail);
    const curCount = state.printConfig.count === 'ALL'
      ? avail
      : Math.min(Math.max(1, Number(state.printConfig.count) || 25), nextMax);
    state.printConfig.count = curCount;

    const availEl = document.getElementById('avail-pool-count');
    if (availEl) availEl.textContent = String(avail);
    const rangeEl = document.getElementById('print-q-count');
    const valEl = document.getElementById('print-q-count-val');
    if (rangeEl) {
      rangeEl.max = String(nextMax);
      rangeEl.value = String(curCount);
    }
    if (valEl) valEl.textContent = String(curCount);

    const container = document.getElementById('paper-container');
    if (container) container.innerHTML = buildPaperSheetHtml(nextCascade);
  };

  document.querySelectorAll('[data-print-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const isTeacher = btn.getAttribute('data-print-mode') === 'teacher';
      state.printConfig.includeAnswers = isTeacher;
      document.querySelectorAll('[data-print-mode]').forEach(b => b.classList.remove('on'));
      btn.classList.add('on');
      renderPaperSheet();
    });
  });

  document.querySelectorAll('[data-print-layout-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-print-layout-mode') === 'compact' ? 'compact' : 'standard';
      state.printConfig.layoutDensity = mode;
      document.querySelectorAll('[data-print-layout-mode]').forEach(b => b.classList.remove('on'));
      btn.classList.add('on');
      renderPaperSheet();
    });
  });

  document.querySelectorAll('[data-print-unit-toggle]').forEach(chk => {
    chk.addEventListener('change', () => {
      let nextUnits = [...getEffectivePrintUnitIds()];
      const uId = chk.value;
      if (chk.checked) {
        if (!nextUnits.includes(uId)) nextUnits.push(uId);
      } else {
        nextUnits = nextUnits.filter(x => x !== uId);
      }
      if (nextUnits.length === 0) {
        chk.checked = true;
        showToast('至少勾選一個出題範圍！');
        return;
      }
      state.printConfig.unitIds = nextUnits;
      state.printConfig.unitId = nextUnits[0];
      state.printSelectionIds = null;
      syncPrintCascadeUI();
    });
  });

  document.getElementById('print-school-select')?.addEventListener('change', (e) => {
    state.printConfig.school = e.target.value || 'ALL';
    state.printSelectionIds = null;
    syncPrintCascadeUI();
  });

  document.querySelectorAll('[data-print-batch]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const clickedId = btn.getAttribute('data-print-batch') || 'ALL';
      const curCascade = getPrintCascadeData();
      const nextArr = togglePrintMultiSelection(state.printConfig.batch, clickedId, PRINT_BATCH_DEFS, curCascade.batchCounts);
      state.printConfig.batch = nextArr.length === 1 ? nextArr[0] : nextArr;
      state.printSelectionIds = null;
      syncPrintCascadeUI();
    });
  });

  document.querySelectorAll('[data-print-band]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const clickedId = btn.getAttribute('data-print-band') || 'ALL';
      const curCascade = getPrintCascadeData();
      const nextArr = togglePrintMultiSelection(state.printConfig.band, clickedId, PRINT_BAND_DEFS, curCascade.bandCounts);
      state.printConfig.band = nextArr.length === 1 ? nextArr[0] : nextArr;
      state.printSelectionIds = null;
      syncPrintCascadeUI();
    });
  });

  const rangeInput = document.getElementById('print-q-count');
  const rangeVal = document.getElementById('print-q-count-val');
  rangeInput?.addEventListener('input', () => {
    const val = parseInt(rangeInput.value, 10) || 1;
    state.printConfig.count = val;
    if (rangeVal) rangeVal.textContent = String(val);
    state.printSelectionIds = null;
    renderPaperSheet();
  });

  document.getElementById('btn-print-pick-all')?.addEventListener('click', () => {
    const cascade = getPrintCascadeData();
    const avail = cascade.pool.length;
    if (avail <= 0) {
      showToast('目前篩選條件下沒有可用題目喔！');
      return;
    }
    state.printConfig.count = avail;
    if (rangeInput) {
      rangeInput.max = String(avail);
      rangeInput.value = String(avail);
    }
    if (rangeVal) rangeVal.textContent = String(avail);
    state.printSelectionIds = null;
    const container = document.getElementById('paper-container');
    if (container) container.innerHTML = buildPaperSheetHtml(cascade);
    showToast(`⚡ 已設為全部印出 ${avail} 題！`);
  });

  document.getElementById('btn-shuffle-print')?.addEventListener('click', () => {
    state.printSelectionIds = null;
    renderPaperSheet();
    showToast('🎲 已隨機換一批考卷題目！');
  });

  document.getElementById('btn-do-print')?.addEventListener('click', () => window.print());
  document.getElementById('btn-print-back')?.addEventListener('click', () => setView('dashboard'));
}

// ============================================================================
// 8. AI Slim 日誌匯出中心 (AI Export)
// ============================================================================
function buildExportQuestionsMap() {
  const allQs = getActiveQuestionBank();
  const map = {};
  allQs.forEach(q => {
    if (!q || !q.id) return;
    const { optsStr, correctStr, trap, concept } = resolveQuestionExportInfo(q);
    let qText = q.question || '';
    let optsOut = optsStr;
    if (q.type === 'group' && Array.isArray(q.subQuestions) && q.subQuestions.length > 0) {
      const subLines = q.subQuestions.map((s, idx) => {
        const lbl = s.label || `(${idx + 1})`;
        const sCorr = s.correctAnswer || (Array.isArray(s.options) ? s.options.filter(o => o.isCorrect).map(o => o.text).join('、') : '');
        const sOpts = Array.isArray(s.options) ? s.options.map((o, i) => `[${i + 1}] ${o.text}${o.isCorrect ? '*' : ''}`).join(' | ') : '';
        return `${lbl} ${s.question || ''}${sOpts ? ` [${sOpts}]` : ''}（正解：${sCorr}）`;
      });
      qText = `${qText}\n[題組子題]\n${subLines.join('\n')}`;
      optsOut = `${optsStr}：${subLines.join(' ； ')}`;
    }
    map[q.id] = {
      unit: q.unitId || '',
      cat: q.type || '',
      sch: q.school || '',
      q: qText,
      opts: optsOut,
      correct: correctStr,
      trap,
      concept,
      qType: q.type || ''
    };
  });
  return map;
}

function renderExportView() {
  if (!window.AIExportCore || typeof window.AIExportCore.mountExportCenter !== 'function') {
    return `
      <div class="view export-view" style="max-width: 800px; margin: 0 auto;">
        <div class="section-title">
          <div>
            <h2>📤 匯出${isSocial() ? '社會科' : '自然科'}學習日誌給 AI</h2>
            <span class="muted">AI 匯出核心載入失敗，請重新整理頁面</span>
          </div>
          <button class="btn btn-ghost" onclick="setView('dashboard')">返回首頁</button>
        </div>
      </div>
    `;
  }
  return `<div id="aix-export-root"></div>`;
}

function bindExportEvents() {
  if (state._exportCtrl && typeof state._exportCtrl.dispose === 'function') {
    state._exportCtrl.dispose();
    state._exportCtrl = null;
  }
  const rootEl = document.getElementById('aix-export-root');
  if (!rootEl || !window.AIExportCore || typeof window.AIExportCore.mountExportCenter !== 'function') return;

  let localLogs = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(getUserKey('recent_answer_logs')) || '[]');
    if (Array.isArray(parsed)) localLogs = parsed;
  } catch (e) {}

  state._exportCtrl = window.AIExportCore.mountExportCenter(rootEl, {
    subjectKey: isSocial() ? 'g5_social' : 'g5_science',
    dbUrl: state.cloudDbUrl,
    logsNode: getCloudLogsNode(),
    uid: state.currentUser,
    user: getCurrentUserObj(),
    supportsSlow: false,
    allQuestionsMap: buildExportQuestionsMap(),
    errorBookIds: getErrorBook(),
    errorCounts: getErrorCounts(),
    localLogs,
    legacyHistory: getFullHistory(),
    onBack: () => setView('dashboard'),
    onToast: showToast,
    downloadFilenamePrefix: isSocial() ? '五上社會AI練習' : '五上自然AI練習'
  });
}

// ============================================================================
// 10. 重點複習模組 (Review Engine) — 108課綱 康軒五上重點整理 ＋ 全真考點 100% 覆蓋
// ============================================================================

function formatReviewMarkdown(md) {
  if (!md) return '';
  const lines = md.split('\n');
  const html = [];
  let inTable = false;
  let tableHeaders = [];
  let tableRows = [];
  let inList = false;
  let listType = 'ul';
  let ttsBlockIdx = 0;

  function isTtsTrap(text, extra = false) {
    return extra || /⚠️|❌|陷阱|防雷|魔鬼|迷思|易錯|禁用|嚴禁|絕對不是|切勿|偷換字|地雷/.test(text || '');
  }

  function ttsAttrs(text, extraTrap = false) {
    const trap = isTtsTrap(text, extraTrap);
    return ` data-tts-block="${ttsBlockIdx++}"${trap ? ' data-tts-trap="1"' : ''}`;
  }

  function closeList() {
    if (inList) {
      html.push(`</${listType}>`);
      inList = false;
    }
  }

  function closeTable() {
    if (inTable) {
      const headersAttr = escapeHtml(JSON.stringify(tableHeaders));
      let tHtml = '<div class="review-table-wrap"><table class="review-table"><thead><tr>';
      tableHeaders.forEach(h => {
        tHtml += `<th>${inlineFormat(h)}</th>`;
      });
      tHtml += '</tr></thead><tbody>';
      tableRows.forEach(row => {
        tHtml += `<tr${ttsAttrs(row.join(' '))} data-tts-headers="${headersAttr}">`;
        row.forEach(cell => {
          tHtml += `<td>${inlineFormat(cell)}</td>`;
        });
        tHtml += '</tr>';
      });
      tHtml += '</tbody></table></div>';
      html.push(tHtml);
      inTable = false;
      tableHeaders = [];
      tableRows = [];
    }
  }

  function inlineFormat(text) {
    if (!text) return '';
    return text
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/➔/g, '<span class="arrow-sym">➔</span>');
  }

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    // Markdown 表格處理
    if (line.startsWith('|') && line.endsWith('|')) {
      closeList();
      const cells = line.split('|').slice(1, -1).map(c => c.trim());
      // 判斷是否為分隔線 |:---|:---|
      if (cells.every(c => /^:?-+:?$/.test(c))) {
        continue;
      }
      if (!inTable) {
        inTable = true;
        tableHeaders = cells;
      } else {
        tableRows.push(cells);
      }
      continue;
    } else {
      closeTable();
    }

    // 空行
    if (!line) {
      closeList();
      continue;
    }

    // 分隔線 ---
    if (line === '---' || line === '***') {
      closeList();
      html.push('<hr class="review-divider">');
      continue;
    }

    // 標題 ###
    if (line.startsWith('### ')) {
      closeList();
      const hText = line.slice(4);
      let hClass = 'review-h4';
      const isTrapH = hText.includes('⚠️') || hText.includes('🔥');
      if (hText.includes('🔬') || hText.includes('🧪')) hClass += ' review-h4-exp';
      if (isTrapH) hClass += ' review-h4-trap';
      html.push(`<h4 class="${hClass}"${ttsAttrs(hText, isTrapH)}>${inlineFormat(hText)}</h4>`);
      continue;
    }
    if (line.startsWith('## ')) {
      closeList();
      const hText = line.slice(3);
      html.push(`<h3 class="review-h3"${ttsAttrs(hText)}>${inlineFormat(hText)}</h3>`);
      continue;
    }

    // 醒目提示框 / 易錯陷阱 / 實驗
    if (line.startsWith('⚠️') || line.startsWith('🔥 【易錯') || line.startsWith('🔥 【段考') || line.includes('【易錯陷阱】')) {
      closeList();
      html.push(`<div class="review-callout callout-trap"${ttsAttrs(line, true)}><div class="callout-icon">⚠️</div><div class="callout-content">${inlineFormat(line)}</div></div>`);
      continue;
    }
    if (line.startsWith('🔬 【實驗') || line.startsWith('🧪 【實驗') || line.includes('【實驗操作】') || line.includes('【實驗拆解】')) {
      closeList();
      html.push(`<div class="review-callout callout-exp"${ttsAttrs(line)}><div class="callout-icon">🔬</div><div class="callout-content">${inlineFormat(line)}</div></div>`);
      continue;
    }
    if (line.startsWith('💡 【名校') || line.startsWith('💡 【解題') || line.includes('【考點提示】')) {
      closeList();
      html.push(`<div class="review-callout callout-tip"${ttsAttrs(line)}><div class="callout-icon">💡</div><div class="callout-content">${inlineFormat(line)}</div></div>`);
      continue;
    }

    // 清單項目 -
    if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList || listType !== 'ul') {
        closeList();
        inList = true;
        listType = 'ul';
        html.push('<ul class="review-ul">');
      }
      const itemContent = line.slice(2);
      const isTrapLi = itemContent.includes('⚠️') || itemContent.includes('【易錯');
      let liClass = '';
      if (isTrapLi) liClass = ' class="review-li-trap"';
      else if (itemContent.includes('🔬') || itemContent.includes('【實驗')) liClass = ' class="review-li-exp"';
      else if (itemContent.includes('💡') || itemContent.includes('【名校')) liClass = ' class="review-li-tip"';
      html.push(`<li${liClass}${ttsAttrs(itemContent, isTrapLi)}>${inlineFormat(itemContent)}</li>`);
      continue;
    }

    // 數字清單 1. 2.
    const numMatch = line.match(/^(\d+)\.\s+(.*)$/);
    if (numMatch) {
      if (!inList || listType !== 'ol') {
        closeList();
        inList = true;
        listType = 'ol';
        html.push('<ol class="review-ol">');
      }
      const itemContent = numMatch[2];
      const isTrapLi = itemContent.includes('⚠️') || itemContent.includes('【易錯');
      let liClass = '';
      if (isTrapLi) liClass = ' class="review-li-trap"';
      else if (itemContent.includes('🔬') || itemContent.includes('【實驗')) liClass = ' class="review-li-exp"';
      else if (itemContent.includes('💡') || itemContent.includes('【名校')) liClass = ' class="review-li-tip"';
      html.push(`<li${liClass}${ttsAttrs(itemContent, isTrapLi)}>${inlineFormat(itemContent)}</li>`);
      continue;
    }

    // 一般段落
    closeList();
    html.push(`<p class="review-p"${ttsAttrs(line)}>${inlineFormat(line)}</p>`);
  }

  closeList();
  closeTable();
  return html.join('\n');
}

function renderReviewView() {
  const reviews = getActiveReviews();
  const lessons = getActiveLessons();
  const iconMap = {
    U3: isSocial() ? '🏺' : '🔭',
    U4: isSocial() ? '⛵' : '🔥',
    EXAM_MID2: '🎓'
  };

  const tabUnits = lessons
    .filter(u => !!reviews[u.id])
    .map(u => {
      const r = reviews[u.id];
      return {
        id: u.id,
        title: r.unitTitle || r.title || u.title,
        icon: iconMap[u.id] || (u.isExam ? '🏆' : '📘')
      };
    });

  let curUnitId = state.currentReviewUnitId || 'U3';
  if (!reviews[curUnitId]) {
    curUnitId = tabUnits[0]?.id || 'U3';
    state.currentReviewUnitId = curUnitId;
  }
  const curUnit = reviews[curUnitId] || { unitTitle: curUnitId, unitSubtitle: '', sections: [] };
  const curTitle = curUnit.unitTitle || curUnit.title || curUnitId;
  const curSub = curUnit.unitSubtitle || curUnit.summary || '';
  const curNotice = curUnit.coverageNotice || curUnit.examTarget || '本章節彙整課本重點、名校圖表與易錯陷阱，讀完保證段考真題輕鬆掌握！';

  const tabsHtml = tabUnits.map(t => {
    const isActive = t.id === curUnitId;
    return `
      <button type="button" class="review-tab-btn ${isActive ? 'active' : ''}" data-switch-review-tab="${t.id}">
        <span>${t.icon}</span>
        <span>${escapeHtml(t.title)}</span>
      </button>
    `;
  }).join('');

  // 章節 Quick Jump TOC
  const sections = curUnit.sections || [];
  const subjCode = isSocial() ? 'soc' : 'sci';
  const hasUnitPodcast = !!(window.ReviewTTS?.hasUnitPodcast(subjCode, curUnitId, sections.length));
  const tocHtml = sections.map((sec, idx) => `
    <a href="#review-sec-${idx}" class="review-toc-item">
      ${escapeHtml(sec.title.split(' ')[0] || `小節 ${idx+1}`)}
    </a>
  `).join('');

  // 章節卡片
  const sectionsHtml = sections.map((sec, idx) => {
    const secHasPodcast = !!(window.ReviewTTS?.hasPodcast(subjCode, curUnitId, idx));
    return `
    <article class="review-section-card" id="review-sec-${idx}">
      <div class="review-section-header">
        <h3>${escapeHtml(sec.title)}</h3>
        <div class="review-sec-header-right">
          <div class="tts-sec-actions no-print">
            <button type="button" class="tts-sec-btn" data-tts-play-sec="${idx}" data-tts-play-mode="follow" title="逐段語音跟讀">
              ${secHasPodcast ? '📖 跟讀' : '🔊 跟讀'}
            </button>
            ${secHasPodcast ? `
              <button type="button" class="tts-sec-btn tts-sec-btn-podcast" data-tts-play-sec="${idx}" data-tts-play-mode="podcast" title="雙師重點講解＋3秒快問快答">
                🎙️ 老師講
              </button>
            ` : ''}
          </div>
          <span class="review-sec-badge">重點主題 ${idx + 1}</span>
        </div>
      </div>
      <div class="review-body">
        ${formatReviewMarkdown(sec.content)}
      </div>
    </article>
  `;
  }).join('');

  // 測驗題數統計
  const qsForThisUnit = getFilteredQuestions(curUnitId, 'ALL');
  const qCount = qsForThisUnit.length;

  return `
    <div class="view review-view">
      <!-- 頂部單元切換 Tabs -->
      <nav class="review-nav-tabs" aria-label="重點複習單元切換">
        ${tabsHtml}
      </nav>

      <!-- 單元 Hero 卡片 -->
      <header class="review-hero">
        <div class="review-hero-title-row">
          <div>
            <h2>${escapeHtml(curTitle)}</h2>
            <p>${escapeHtml(curSub)}</p>
          </div>
          <div class="review-hero-actions">
            <button type="button" class="btn btn-primary" id="btn-review-start-quiz">
              🎯 立即測驗此單元 (${qCount} 題)
            </button>
            <button type="button" class="btn btn-secondary tts-hero-btn no-print" id="btn-tts-unit-follow">
              ${hasUnitPodcast ? '📖 跟讀本單元' : '🔊 語音跟讀'}
            </button>
            ${hasUnitPodcast ? `
              <button type="button" class="btn btn-secondary tts-hero-btn tts-hero-podcast no-print" id="btn-tts-unit-podcast">
                🎙️ 老師講重點
              </button>
            ` : ''}
            <button type="button" class="btn btn-ghost tts-hero-btn no-print" id="btn-cloak-toggle">
              🙈 遮罩背誦
            </button>
            <button type="button" class="btn btn-ghost" id="btn-review-print">
              🖨️ A4 重點手冊
            </button>
            <button type="button" class="btn btn-ghost" id="btn-review-back-dash">
              ← 回學習地圖
            </button>
          </div>
        </div>

        <div class="review-coverage-badge">
          <span style="font-size: 20px;">🛡️</span>
          <div>
            <b>${isSocial() ? '108課綱 康軒五上社會完整核心概念 ＋ 全國名校考點 100% 覆蓋承諾' : '108課綱 康軒五上自然完整核心概念 ＋ 全國名校考點 100% 覆蓋承諾'}</b>
            <span>${escapeHtml(curNotice)}</span>
          </div>
        </div>
      </header>

      <!-- 章節快速導航 TOC -->
      ${sections.length > 0 ? `
        <div class="review-toc">
          <div class="review-toc-title">📑 核心知識點快速跳轉</div>
          <div class="review-toc-list">
            ${tocHtml}
          </div>
        </div>
      ` : ''}

      <!-- 🙈 遮罩背誦輔助工具列 -->
      <div class="cloak-toolbar no-print" id="cloak-toolbar" style="display:none;">
        <span class="cloak-toolbar-hint">🙈 <b>背誦遮罩已開啟</b>：邊聽邊想關鍵字，點擊任意色塊即可偷看解答！</span>
        <div class="cloak-toolbar-btns">
          <button type="button" class="btn btn-ghost" id="btn-cloak-reveal-all">👁️ 全部暫看</button>
          <button type="button" class="btn btn-ghost" id="btn-cloak-reset-all">🙈 重新全遮</button>
        </div>
      </div>

      <!-- 章節卡片清單 -->
      <main class="review-sections-list">
        ${sectionsHtml}
      </main>

      <!-- 底部行動列 -->
      <footer class="review-bottom-actions">
        <button type="button" class="btn btn-ghost" id="btn-review-bottom-back">
          ← 返回學習地圖
        </button>
        <div style="display: flex; gap: 10px;">
          <button type="button" class="btn btn-secondary" onclick="window.scrollTo({top: 0, behavior: 'smooth'})">
            ⬆️ 回到頂端
          </button>
          <button type="button" class="btn btn-primary btn-lg" id="btn-review-bottom-start-quiz">
            🎯 複習完畢！立即前往測驗 (${qCount} 題)
          </button>
        </div>
      </footer>
    </div>
  `;
}

function bindReviewEvents() {
  const curUnitId = state.currentReviewUnitId || 'U3';
  const curUnit = getActiveReviews()[curUnitId] || {};
  const curTitle = curUnit.unitTitle || curUnit.title || '重點特訓';

  // 單元 Tabs 切換
  document.querySelectorAll('[data-switch-review-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uId = btn.getAttribute('data-switch-review-tab');
      state.currentReviewUnitId = uId;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      render();
    });
  });

  // 立即開始此單元測驗
  const handleStartQuiz = () => {
    const qs = getFilteredQuestions(curUnitId, 'ALL');
    if (qs.length === 0) {
      showToast('此單元題庫準備中');
      return;
    }
    startQuizSession(`${curTitle} 實戰測驗`, '複習後立即檢驗學習成效', qs, 'unit', curUnitId);
  };
  document.getElementById('btn-review-start-quiz')?.addEventListener('click', handleStartQuiz);
  document.getElementById('btn-review-bottom-start-quiz')?.addEventListener('click', handleStartQuiz);

  // A4 列印
  document.getElementById('btn-review-print')?.addEventListener('click', () => {
    window.print();
  });

  // 返回學習地圖
  document.getElementById('btn-review-back-dash')?.addEventListener('click', () => setView('dashboard'));
  document.getElementById('btn-review-bottom-back')?.addEventListener('click', () => setView('dashboard'));

  // 語音播放與遮罩背誦接線
  const sections = curUnit.sections || [];
  window.ReviewTTS?.bindReviewPage({
    subject: isSocial() ? 'soc' : 'sci',
    unitId: curUnitId,
    unitTitle: curTitle,
    sectionCount: sections.length,
    sectionTitles: sections.map(s => s.title)
  });
}

// ============================================================================
// 9. 輔助函式與鍵盤快速鍵 (Helpers & Hotkeys)
// ============================================================================
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openLightbox(src, caption) {
  const modal = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  if (!modal || !img) return;
  img.src = src;
  if (cap) cap.textContent = caption;
  modal.classList.add('show');
}
function closeLightbox() {
  const modal = document.getElementById('lightbox');
  if (modal) modal.classList.remove('show');
}

// 全域快捷鍵綁定
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeLightbox();
    closeUserDropdown();
    state.drawerOpen = false;
    const d = document.getElementById('quiz-grid-drawer');
    if (d) d.style.display = 'none';
  }

  if (state.view !== 'quiz') return;
  const qs = state.quizQuestions;
  if (!qs || qs.length === 0) return;
  const q = qs[state.quizIndex];
  const isAnswered = !!state.answers[q.id];

  // 是非題快捷鍵: O/1, X/2
  if (q.type === 'binary' && !isAnswered) {
    if (e.key === 'o' || e.key === 'O' || e.key === '1') {
      submitAnswer('○');
    } else if (e.key === 'x' || e.key === 'X' || e.key === '2') {
      submitAnswer('╳');
    }
  }

  // 選擇題快捷鍵: 1, 2, 3, 4
  if (q.type === 'mcq' && !isAnswered) {
    if (['1', '2', '3', '4'].includes(e.key)) {
      const idx = parseInt(e.key, 10) - 1;
      const opt = q.options[idx];
      if (opt) submitAnswer(opt.text, opt.isCorrect);
    }
  }

  // 左右換題快捷鍵
  if (e.key === ' ') {
    const lightboxOpen = !!document.getElementById('lightbox')?.classList.contains('show');
    const dropdownEl = document.getElementById('user-dropdown-menu');
    const dropdownOpen = !!(dropdownEl && dropdownEl.style.display !== 'none');
    const interactiveEl = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (el.isContentEditable) return true;
      return !!el.closest('button, a, summary, input, textarea, select, [role="button"]');
    };
    if (lightboxOpen || dropdownOpen || interactiveEl(e.target) || interactiveEl(document.activeElement)) {
      return;
    }
    e.preventDefault();
    if (state.quizIndex < qs.length - 1) {
      state.quizIndex++;
      state.questionStartTime = Date.now();
      render();
    }
  } else if (e.key === 'ArrowRight') {
    if (state.quizIndex < qs.length - 1) {
      state.quizIndex++;
      state.questionStartTime = Date.now();
      render();
    }
  } else if (e.key === 'ArrowLeft') {
    if (state.quizIndex > 0) {
      state.quizIndex--;
      state.questionStartTime = Date.now();
      render();
    }
  }
});

// ============================================================================
// 9. QR 深層連結解析與啟動入口 (Deep Link & Bootstrap)
// ============================================================================
function checkDeepLinkOnLoad() {
  const searchStr = (typeof window !== 'undefined' && window.location && window.location.search) || '';
  if (!searchStr) return false;

  const params = new URLSearchParams(searchStr);
  const subjParam = (params.get('subj') || '').trim();
  if (subjParam === 'science' || subjParam === 'social') {
    if (state.subject !== subjParam) {
      state.subject = subjParam;
      localStorage.setItem(ACTIVE_SUBJECT_KEY, subjParam);
      state.examSchool = 'ALL';
      state.examSchoolByUnit = { EXAM_MID2: 'ALL' };
      state.errorFilterSchool = 'ALL';
      state.currentReviewUnitId = 'U3';
      state.printSelectionIds = null;
    }
    updateSubjectThemeUI();
  }

  const bank = getActiveQuestionBank();
  let resolved = null;
  if (typeof window !== 'undefined' && window.PrintQRCore && typeof window.PrintQRCore.resolveOrderedItemsFromParams === 'function') {
    resolved = window.PrintQRCore.resolveOrderedItemsFromParams(searchStr, bank, {
      filterBySchool: (list, sk) => list.filter(q => q.schoolKey === sk),
      filterByUnit: (list, uId) => getFilteredQuestions(uId, 'ALL')
    });
  } else {
    const userParam = (params.get('user') || '').trim();
    const modeParam = (params.get('mode') || '').trim();
    const unitParam = (params.get('unit') || '').trim();
    const qIdsRaw = (params.get('quiz_ids') || '').trim();
    const byId = new Map(bank.map(q => [q.id, q]));
    const items = [];
    const seen = new Set();
    if (qIdsRaw) {
      qIdsRaw.split(',').map(s => s.trim()).filter(Boolean).forEach(id => {
        if (!seen.has(id) && byId.has(id)) {
          seen.add(id);
          items.push(byId.get(id));
        }
      });
    }
    resolved = { items, userParam, modeParam, subjParam, unitParam };
  }

  if (resolved.userParam && USERS.some(u => u.id === resolved.userParam)) {
    state.currentUser = resolved.userParam;
    localStorage.setItem(ACTIVE_USER_KEY, resolved.userParam);
    updateNavUserUI();
    updateNavBadge();
  }

  if (resolved.items && resolved.items.length > 0) {
    if (window.history && typeof window.history.replaceState === 'function') {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    const isErrSheet = resolved.modeParam === 'error_book';
    const subjLabel = isSocial() ? '社會科' : '自然科';
    const title = isErrSheet
      ? `🔥 ${subjLabel} A4 錯題消滅卷掃碼對答案 (${resolved.items.length}題)`
      : `🖨️ ${subjLabel} A4 考卷掃碼對答案 (${resolved.items.length}題)`;
    const subtitle = isErrSheet
      ? '掃碼還原錯題本試卷，答對自動消滅錯題'
      : '掃碼精準還原紙本考卷題序與 4D 解析';
    startQuizSession(title, subtitle, resolved.items, isErrSheet ? 'error_book' : 'all', resolved.unitParam || 'ALL', { preserveOrder: true });
    showToast(isErrSheet ? '🔥 已載入 A4 錯題消滅卷專屬題目，答對自動消滅錯題！' : '📱 已載入 A4 考卷專屬題目，開始對答案！');
    return true;
  }
  return false;
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('lightbox-close')?.addEventListener('click', closeLightbox);
  document.getElementById('lightbox-backdrop')?.addEventListener('click', closeLightbox);
  document.getElementById('nav-home')?.addEventListener('click', () => setView('dashboard'));
  document.getElementById('nav-review')?.addEventListener('click', () => setView('review'));
  document.getElementById('nav-errors')?.addEventListener('click', () => setView('error_book'));
  document.getElementById('nav-print')?.addEventListener('click', () => {
    if (!Array.isArray(state.printConfig.unitIds) || state.printConfig.unitIds.length === 0) {
      const lessons = getActiveLessons();
      const defUnit = state.printConfig.unitId
        || (isExamUnitId(state.currentUnitId) ? state.currentUnitId : (lessons.find(u => u.isExam)?.id || lessons[0]?.id || 'U3'));
      state.printConfig.unitId = defUnit;
      state.printConfig.unitIds = defUnit === 'ALL' ? lessons.map(u => u.id) : [defUnit];
    }
    setView('print');
  });
  document.getElementById('nav-export')?.addEventListener('click', () => setView('export'));

  // 頂部科目切換按鈕 (自然科 / 社會科)
  document.querySelectorAll('[data-switch-subject]').forEach(btn => {
    btn.addEventListener('click', () => {
      const subj = btn.getAttribute('data-switch-subject');
      switchSubject(subj);
    });
  });

  // 使用者切換下拉選單
  document.getElementById('nav-user')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleUserDropdown();
  });

  // 點擊外部自動收起下拉選單
  document.addEventListener('click', (e) => {
    const wrap = document.querySelector('.user-dropdown-wrap');
    if (wrap && !wrap.contains(e.target)) {
      closeUserDropdown();
    }
  });

  updateSubjectThemeUI();
  updateNavUserUI();
  updateNavBadge();
  if (window.FontScaleCore && typeof window.FontScaleCore.init === 'function') {
    window.FontScaleCore.init({
      triggerId: 'nav-font',
      labelId: 'nav-font-label',
      storageKey: 'g5_scisoc_font_scale',
      warmKey: 'g5_scisoc_warm_paper',
      tabletDefault: 1.15,
      desktopDefault: 1,
      showToast,
    });
  }
  if (!checkDeepLinkOnLoad()) {
    render();
  }

  // 若已配置 Firebase 雲端資料庫網址，於啟動時自動拉取雲端進度進行雙向合併
  if (state.cloudDbUrl) {
    syncFromCloud(state.currentUser, false);
  }
});
