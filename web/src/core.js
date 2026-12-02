/* ================= 基础 ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// 内联 onclick 传 id：JSON.stringify 再 HTML 转义，避免 id 里的引号把 JS 拼坏
const jsq = v => esc(JSON.stringify(String(v ?? '')));

// 站点可能挂在域名子路径下（例如 https://域名/zhihe/）。
// 前端所有绝对路径都带上这个前缀：根部署得到 ''，子路径部署得到 '/zhihe'。
// 从地址栏推导，不用额外配置；反代只需把前缀剥掉再转发给本服务。
const BASE = (() => {
  const dir = location.pathname.slice(0, location.pathname.lastIndexOf('/'));
  return dir === '/' ? '' : dir;
})();

const API = BASE + '/api';
// 知识库与社区是同一个站点，知识库挂在 /kb，不再开新窗口
const KB_BASE = BASE + '/kb';

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5"/>',
  book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5z"/><path d="M8 2v20"/>',
  graph: '<circle cx="6" cy="6" r="2.4"/><circle cx="18" cy="7.5" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M8.2 6.4 15.7 7.2M7.4 8.2 10.9 15.8M16.6 9.6 13.1 15.7"/>',
  spark: '<path d="m12 3 2.4 6.2L21 12l-6.6 2.8L12 21l-2.4-6.2L3 12l6.6-2.8z"/>',
  user: '<circle cx="12" cy="8" r="3.4"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5.6a3 3 0 0 1 0 5.6M17 20a6 6 0 0 0-2-4.6"/>',
  grid: '<rect x="3" y="3" width="7.2" height="7.2" rx="1.6"/><rect x="13.8" y="3" width="7.2" height="7.2" rx="1.6"/><rect x="3" y="13.8" width="7.2" height="7.2" rx="1.6"/><rect x="13.8" y="13.8" width="7.2" height="7.2" rx="1.6"/>',
  upload: '<path d="M12 16V4m0 0 4 4m-4-4-4 4"/><path d="M4 16.5V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-2.5"/>',
  link: '<path d="M10 13a4 4 0 0 0 5.7 0l2.3-2.3a4 4 0 1 0-5.7-5.7L11 6.3"/><path d="M14 11a4 4 0 0 0-5.7 0L6 13.3a4 4 0 1 0 5.7 5.7l1.3-1.3"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  search: '<circle cx="11" cy="11" r="6.4"/><path d="m15.8 15.8 4.7 4.7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  arrowR: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.6V12l3 1.9"/>',
  quote: '<path d="M9 7H5v6h4v4H5m14-10h-4v6h4v4h-4"/>',
  target: '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
  logout: '<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="m10 8-4 4 4 4"/><path d="M6 12h9"/>',
  edit: '<path d="M4 20h4l10-10a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5z"/><path d="M13.5 6.5 17.5 10.5"/>',
  shield: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/><path d="m9 12 2 2 4-4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  download: '<path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 19h16"/>',
  send: '<path d="m4 12 16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5 20 4"/>',
  command: '<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/><path d="M10 11v5M14 11v5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  bell: '<path d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
};
const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

// 两枚相扣的方胜：既像两张知识卡，也像彼此咬合的关系
const BRAND_MARK = `<svg class="brand-logo" viewBox="0 0 40 40" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><rect x="7.5" y="11.5" width="17" height="17" rx="4" transform="rotate(45 16 20)"/><rect x="15.5" y="11.5" width="17" height="17" rx="4" transform="rotate(45 24 20)"/></g><circle cx="20" cy="20" r="2.1" fill="currentColor"/></svg>`;

/* ================= 状态 ================= */
/* ================= 状态 ================= */
function loadIngest() {
  const empty = {
    configured: null, materials: [], material: '', text: '', fileName: '',
    sourceTitle: '', kind: 'transcript', occurredOn: '', originalBase64: '', sources: [], sourceId: '', event: '', speaker: '', segment: '', box: [], current: null, summary: '',
    forceBatches: [], loading: false, rebuilding: false, error: null,
  };
  try {
    const s = JSON.parse(localStorage.getItem('tea-ingest') || '{}');
    // 旧版本可能把正文存在 localStorage 里，读到就顺手清掉
    if ('text' in s || 'fileName' in s) {
      delete s.text; delete s.fileName;
      try { localStorage.setItem('tea-ingest', JSON.stringify(s)); } catch {}
    }
    // 兼容旧版单一 drafts：读进来时包装成一组草稿
    let box = Array.isArray(s.box) ? s.box : [];
    if (!box.length && Array.isArray(s.drafts) && s.drafts.length) {
      box = [{
        id: 'g-legacy', event: s.event || '', speaker: s.speaker || '', segment: s.segment || '',
        drafts: s.drafts, transcript: '', createdAt: Date.now(),
      }];
    }
    return {
      ...empty,
      material: '', event: '', speaker: '',
      segment: s.segment || '', box, summary: s.summary || '',
    };
  } catch {
    return empty;
  }
}

function newGroupId() {
  return 'g-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function saveIngest() {
  const st = state.ingest;
  try {
    // 只存草稿和归属信息；转写正文（box[].transcript）不落本地存储
    const box = (st.box || []).filter(g => !g.source_id).map(g => ({
      id: g.id, event: g.event, speaker: g.speaker, segment: g.segment,
      source_id: g.source_id, raw_path: g.raw_path, drafts: g.drafts, createdAt: g.createdAt,
    }));
    localStorage.setItem('tea-ingest', JSON.stringify({
      material: st.material, event: st.event, speaker: st.speaker, segment: st.segment,
      box, summary: st.summary,
    }));
  } catch {}
}

let ingestSaveTimer;
function saveIngestSoon() {
  clearTimeout(ingestSaveTimer);
  ingestSaveTimer = setTimeout(saveIngest, 400);
}

function loadReport() {
  const empty = {
    events: [], sources: [], tones: {}, loaded: false, event: '', source: '', tone: 'wechat',
    includeNeeds: true, includeConcepts: false,
    result: null, error: null, loading: false, startedAt: 0, elapsed: 0,
    archiving: false, rebuilding: false, archive: null, archiveError: '',
  };
  try {
    const s = JSON.parse(localStorage.getItem('tea-report') || '{}');
    const source = s.source || (s.event ? 'event:' + s.event : '');
    return {
      ...empty,
      event: s.event || '',
      source,
      tone: s.tone || 'wechat',
      includeNeeds: s.includeNeeds !== false,
      includeConcepts: !!s.includeConcepts,
      result: s.result || null,
    };
  } catch {
    return empty;
  }
}

function saveReport() {
  const st = state.report;
  try {
    localStorage.setItem('tea-report', JSON.stringify({
      event: st.event, source: st.source, tone: st.tone, result: st.result,
      includeNeeds: st.includeNeeds, includeConcepts: st.includeConcepts,
    }));
  } catch {}
}

const state = {
  view: 'home',
  theme: localStorage.getItem('tea-theme') || 'light',
  members: [],
  needs: [],
  filter: 'all',
  needTab: 'open',          // 需求大厅：招募中 / 跟进中 / 已结束
  claimsMine: [],           // 我发起过的对接申请（判断「已采纳」提示）
  notifications: { items: [], unread: 0, open: false, loading: false },
  life: {
    loaded: false, loading: false, question: '', answer: '', sources: [], safety: false,
    error: '', seconds: 0, chapters: [], daily: null, asked: false,
    chapter: null, chapterLoading: false,
  },
  query: '',
  selectedMember: null,
  ready: false,
  error: null,
  match: { needId: null, data: null, loading: false, intros: [] },
  ingest: loadIngest(),
  report: loadReport(),
  ask: { question: '', answer: '', sources: [], loading: false, error: '', seconds: 0 },
  checkin: {
    loaded: false, loading: false, sessions: [], events: [], session: null, detail: null,
    q: '', error: '', busy: false, selectedEvent: '', startsAt: '', timer: null, autoRefresh: true,
    mode: 'existing', newTitle: '', newDate: '',
  },
  transcripts: {
    loaded: false, loading: false, groups: [], q: '',
    path: '', title: '', body: '', error: '',
  },
  editor: {
    loaded: false, groups: [], items: [], q: '', path: '', title: '', body: '', mtime: '',
    dirty: false, loading: false, saving: false, rebuilding: false,
    error: '', conflict: false, url: '', lastRebuild: null,
    versions: [], versionsLoading: false, showVersions: false, diff: null, restoring: false,
  },
  palette: { open: false, q: '', active: 0, items: [] },
  // 登录态不存本地：cookie 才是唯一真相，每次启动都问一次后端
  auth: {
    user: null, member: null, needCount: 0, checked: false,
    mode: 'login', error: '', busy: false,
    draft: { provides: [], needs: [] },
  },
};

/* ================= API ================= */
let accountGeneration = 0;
async function api(path, opts = {}) {
  const generation = accountGeneration;
  const res = await fetch(API + path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  if (generation !== accountGeneration) throw new Error('账号已切换，请重新操作');

  // 会话过期或被踢下线：除了登录/注册本身，任何 401 都回登录页
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (state.auth.checked) {
      state.auth.user = null;
      state.auth.member = null;
      showAuthScreen('登录状态已失效，请重新登录');
    }
    throw new Error('未登录');
  }

  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      const d = await res.json();
      if (d.code === 'LEGAL_CONSENT_REQUIRED') {
        location.assign(BASE + '/legal/confirm?next=' + encodeURIComponent(location.pathname + location.search));
      }
      msg = typeof d.detail === 'string' ? d.detail : (d.detail?.[0]?.msg || msg);
    } catch {}
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

