'use strict';

/* ============================================================
   人物谱系 —— 纯静态页面。
   数据只有一份：私有 GitHub 仓库 <站点名>-data 里的 data.json（头像也内嵌在里面）。
   · 没有令牌（或邀请链接）就只显示锁屏，什么数据都读不到；
   · 有令牌就能看、能改，页面定时拉取最新数据，每次修改直接提交到仓库；
   · 两人同时改时，后提交的一方会自动拉最新数据、重放自己的修改再提交。
   ============================================================ */

// 关系种类：默认名称、颜色、两端箭头
const TYPES = [
  { key: 'love',     name: '爱情', color: '#ff5c9a', from: false, to: true },
  { key: 'crush',    name: '暗恋', color: '#c084fc', from: false, to: true, dashed: true },
  { key: 'friend',   name: '朋友', color: '#4fc3f7', from: false, to: false },
  { key: 'bestie',   name: '挚友', color: '#2dd4bf', from: true,  to: true },
  { key: 'roommate', name: '室友', color: '#a3e635', from: false, to: false },
  { key: 'family',   name: '家人', color: '#fb923c', from: false, to: false },
  { key: 'mentor',   name: '师生', color: '#facc15', from: false, to: true },
  { key: 'rival',    name: '冤家', color: '#f87171', from: true,  to: true },
  { key: 'other',    name: '其他', color: '#a1a1aa', from: false, to: true },
];
const SWATCHES = [...new Set(TYPES.map(t => t.color)), '#60a5fa', '#e5e7eb'];
const typeOf = k => TYPES.find(t => t.key === k) || TYPES[TYPES.length - 1];

const NODE = 52, HALF = NODE / 2;
const K_MIN = 0.2, K_MAX = 3;
const F = { charge: -380, gravity: 0.07, link: 170, collide: 46, decay: 0.42, alphaMin: 0.002, alphaDecay: 0.0228 };
const POLL_EDIT = 20000;

const ICON = {
  person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6"/></svg>',
  link: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="12" r="2.5"/><path d="M7.5 12h8.5M13.5 9l3 3-3 3"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.3"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19h14"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><circle cx="6" cy="7" r="2.2"/><circle cx="18" cy="7" r="2.2"/><circle cx="12" cy="17.5" r="2.2"/><path d="M8.2 7h7.6M7.2 9l3.7 6.6M16.8 9l-3.7 6.6"/></svg>',
  key: '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="3.5"/><path d="M10.5 12.5 19 4M15.5 7.5l2.5 2.5M13.5 9.5l2 2"/></svg>',
  logout: '<svg viewBox="0 0 24 24"><path d="M14 5h4.5v14H14M10 8l-4 4 4 4M6 12h9"/></svg>',
  history: '<svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4"/><path d="M12 8v4.5l3 1.8"/></svg>',
};

/* ---------- helpers ---------- */
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const cleanColor = c => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) ? c.toLowerCase() : null;
const displayName = p => (p ? (p.name || p.en || '').trim() : '') || '未命名';
const firstChar = s => [...s][0] || '?';
const person = id => state.people.find(p => p.id === id);
const relCount = id => state.relations.filter(r => r.from === id || r.to === id).length;
const matches = (p, q) => [p.name, p.en, p.college].some(s => (s || '').toLowerCase().includes(q));
const colleges = () => [...new Set(state.people.map(p => p.college).filter(Boolean))].sort();
function hueOf(id) { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }
function clip(s, max = 12) {
  let w = 0, out = '';
  for (const ch of s) {
    const cw = ch.charCodeAt(0) > 255 ? 2 : 1;
    if (w + cw > max) return out + '…';
    out += ch; w += cw;
  }
  return out;
}
function avatarHTML(p, size) {
  if (p.avatar) return `<img class="av" src="${esc(p.avatar)}" alt="" width="${size}" height="${size}">`;
  return `<span class="av av-ph" style="--h:${hueOf(p.id)};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px">${esc(firstChar(displayName(p)))}</span>`;
}
// 关系方向符号（A=from, B=to）
function relSym(r) {
  if (r.arrowFrom && r.arrowTo) return '↔';
  if (r.arrowTo) return '→';
  if (r.arrowFrom) return '←';
  return '—';
}
function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/* ============================================================
   GitHub
   ============================================================ */
// 网页代码在公开仓库 <site>，数据在私有仓库 <site>-data：没有令牌什么都读不到
const GH = (() => {
  let owner = 'EL142857', site = 'people-graph';
  const m = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
  if (m) {
    owner = m[1];
    const seg = location.pathname.split('/').filter(Boolean)[0];
    if (seg && !seg.includes('.')) site = seg;
  }
  const repo = site + '-data';
  // 只在本机开发时允许把 API 指向本机的模拟服务器（防止链接参数把令牌发到别处）
  let api = 'https://api.github.com';
  const isLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const q = new URLSearchParams(location.search).get('api');
  if (isLocal && q && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(q)) api = q;
  return { owner, repo, branch: 'main', path: 'data.json', api };
})();
const REPO_URL = `${GH.api}/repos/${GH.owner}/${GH.repo}`;
const CONTENTS_URL = `${REPO_URL}/contents/${GH.path}`;
const HISTORY_URL = `https://github.com/${GH.owner}/${GH.repo}/commits/${GH.branch}/${GH.path}`;
const TOKEN_KEY = 'people-graph:token:' + GH.api;

let token = '';
try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch {}
const canEdit = () => !!token;

class HttpError extends Error {
  constructor(status, message) { super(message || `HTTP ${status}`); this.status = status; }
}
async function toHttpError(res) {
  let msg = '';
  try { msg = (await res.json()).message || ''; } catch {}
  const err = new HttpError(res.status, msg);
  err.rateLimited = res.headers.get('x-ratelimit-remaining') === '0';
  return err;
}
function ghHeaders(extra = {}) {
  const h = { Accept: 'application/vnd.github+json', ...extra };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

let etag = null;
// 读 data.json（API，最新）。没变化时返回 null。
async function ghGet() {
  const headers = ghHeaders(etag ? { 'If-None-Match': etag } : {});
  const res = await fetch(`${CONTENTS_URL}?ref=${GH.branch}`, { headers, cache: 'no-store' });
  if (res.status === 304) return null;
  if (!res.ok) throw await toHttpError(res);
  const j = await res.json();
  let b64 = j.encoding === 'base64' ? j.content : '';
  if (!b64 && j.git_url) {           // 超过 1MB 时 contents 接口不带内容，改用 blob 接口
    const br = await fetch(j.git_url, { headers: ghHeaders(), cache: 'no-store' });
    if (!br.ok) throw await toHttpError(br);
    b64 = (await br.json()).content;
  }
  const data = JSON.parse(b64decode(b64));
  etag = res.headers.get('ETag');
  return { data, sha: j.sha };
}
async function ghPut(text, sha, message) {
  const body = { message, content: b64encode(text), branch: GH.branch };
  if (sha) body.sha = sha;
  const res = await fetch(CONTENTS_URL, {
    method: 'PUT', headers: ghHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body),
  });
  if (!res.ok) throw await toHttpError(res);
  etag = null;
  return (await res.json()).content.sha;
}

/* ============================================================
   数据：remote（仓库里的版本） + pending（还没提交的修改）= state
   ============================================================ */
let state = { people: [], relations: [] };
let remote = { data: null, sha: null };
let knownTs = 0;              // 当前采用的数据版本时间
let pending = [];             // 待提交的修改
let flushing = false, flushTimer = 0, flushWaitStart = 0;
let syncError = '';
let loaded = false, loadError = false, loadErrorDetail = '';
const APP_VERSION = 'v7';
let selectedId = null;
let dragId = null;
let refreshOpenView = null;   // 打开的列表弹窗，数据变化时刷新

function normalize(d) {
  const people = (Array.isArray(d?.people) ? d.people : [])
    .filter(p => p && p.id != null)
    .map(p => ({
      id: String(p.id),
      name: String(p.name ?? ''), en: String(p.en ?? ''), college: String(p.college ?? ''),
      avatar: typeof p.avatar === 'string' ? p.avatar : '',
      x: num(p.x), y: num(p.y),
    }));
  const ids = new Set(people.map(p => p.id));
  const relations = (Array.isArray(d?.relations) ? d.relations : [])
    .filter(r => r && ids.has(String(r.from)) && ids.has(String(r.to)) && String(r.from) !== String(r.to))
    .map(r => {
      const t = typeOf(r.type);
      return {
        id: String(r.id ?? uid('r')), from: String(r.from), to: String(r.to),
        type: t.key, label: String(r.label ?? '') || t.name,
        color: cleanColor(r.color) || t.color,
        arrowFrom: !!r.arrowFrom, arrowTo: !!r.arrowTo, dashed: !!r.dashed,
      };
    });
  return { people, relations };
}

// 把一条修改应用到数据上（重放时对象可能已被别人删掉，要能安全跳过）
function applyOp(d, op) {
  const has = id => d.people.some(p => p.id === id);
  switch (op.t) {
    case 'addPerson':
      if (!has(op.p.id)) d.people.push({ ...op.p });
      break;
    case 'updatePerson': {
      const p = d.people.find(x => x.id === op.id);
      if (p) Object.assign(p, op.f);
      break;
    }
    case 'delPerson':
      d.people = d.people.filter(p => p.id !== op.id);
      d.relations = d.relations.filter(r => r.from !== op.id && r.to !== op.id);
      break;
    case 'addRel':
      if (has(op.r.from) && has(op.r.to) && !d.relations.some(r => r.id === op.r.id)) d.relations.push({ ...op.r });
      break;
    case 'updateRel': {
      const r = d.relations.find(x => x.id === op.id);
      if (r && has(op.f.from ?? r.from) && has(op.f.to ?? r.to)) Object.assign(r, op.f);
      break;
    }
    case 'delRel':
      d.relations = d.relations.filter(r => r.id !== op.id);
      break;
    case 'replace': {
      const n = normalize(op.data);
      d.people = n.people; d.relations = n.relations;
      break;
    }
    // move / relayout：只改位置，位置在提交时从画面上取
  }
  return d;
}

function describe(op) {
  const nm = id => displayName(person(id));
  const rel = r => `${nm(r.from)} ${relSym(r)} ${nm(r.to)}（${r.label}）`;
  switch (op.t) {
    case 'addPerson': return `新建人物：${displayName(op.p)}`;
    case 'updatePerson': return `编辑人物：${nm(op.id)}`;
    case 'delPerson': return `删除人物：${nm(op.id)}`;
    case 'addRel': return `新建关系：${rel(op.r)}`;
    case 'updateRel': {
      const r = state.relations.find(x => x.id === op.id);
      return r ? `编辑关系：${rel({ ...r, ...op.f })}` : '编辑关系';
    }
    case 'delRel': {
      const r = state.relations.find(x => x.id === op.id);
      return r ? `删除关系：${rel(r)}` : '删除关系';
    }
    case 'move': return '调整位置';
    case 'relayout': return '重新排列';
    case 'replace': return '导入数据';
  }
  return '修改';
}

function commitMessage(batch) {
  let list = [...new Set(batch.map(o => o.desc))];
  if (list.length > 1) list = list.filter(s => s !== '调整位置');
  const msg = list.join('；');
  return msg.length > 120 ? msg.slice(0, 118) + '…' : msg;
}

// 基于仓库里的版本 + 一批修改，生成要提交的新 data.json（位置取自当前画面）
function buildDoc(base, ops) {
  const d = normalize(base);
  for (const op of ops) applyOp(d, op);
  for (const p of d.people) {
    const n = sim.nodes.get(p.id);
    if (n) { p.x = Math.round(n.x); p.y = Math.round(n.y); }
  }
  return { version: 1, updatedAt: Math.max(Date.now(), knownTs + 1), people: d.people, relations: d.relations };
}

function setRemote(data, sha) {
  remote = { data, sha };
  knownTs = num(data?.updatedAt) ?? Date.now();
}

// 用 remote + pending 重建 state，并同步到画面
function rebuildState({ overwritePositions }) {
  const d = normalize(remote.data);
  for (const op of pending) applyOp(d, op);
  state = d;
  const ids = new Set(state.people.map(p => p.id));
  for (const id of [...sim.nodes.keys()]) if (!ids.has(id)) sim.nodes.delete(id);
  let added = 0;
  for (const p of state.people) {
    const n = sim.nodes.get(p.id);
    if (!n) {
      if (p.x != null && p.y != null) sim.nodes.set(p.id, { id: p.id, x: p.x, y: p.y, vx: 0, vy: 0, fx: null, fy: null });
      else { addSimNode(p); added++; }
    } else if (overwritePositions && p.x != null && p.y != null && dragId !== p.id) {
      n.x = p.x; n.y = p.y; n.vx = n.vy = 0;
    }
  }
  render();
  afterDataChange();
  if (added) reheat(0.3);
  else if (overwritePositions && autoFit) fitView();
}

function afterDataChange() {
  if (selectedId) {
    if (person(selectedId)) renderCard(selectedId);
    else { selectedId = null; updateHighlight(); hideCard(); }
  }
  refreshOpenView?.();
  preloadAvatars();
}

// 所有修改的入口
function doOp(op, { reheatTo = 0, quiet = false } = {}) {
  if (!canEdit()) { showLock(); return false; }
  op.desc = describe(op);
  pending.push(op);
  applyOp(state, op);
  if (op.t === 'addPerson') addSimNode(person(op.p.id));
  if (op.t === 'delPerson') sim.nodes.delete(op.id);
  if (!quiet) { render(); afterDataChange(); }
  if (reheatTo) reheat(reheatTo);
  scheduleFlush();
  return true;
}

function queueMove() {
  if (!pending.some(o => o.t === 'move')) pending.push({ t: 'move', desc: '调整位置' });
  scheduleFlush(1200);
}

// 等动画停下来再提交，这样提交的是摆好之后的位置
function scheduleFlush(delay = 900) {
  if (!flushWaitStart) flushWaitStart = Date.now();
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = 0;
    if ((sim.running || dragId) && Date.now() - flushWaitStart < 4000) { scheduleFlush(300); return; }
    flushWaitStart = 0;
    flush();
  }, delay);
  updateSyncStatus();
}

async function flush() {
  if (flushing || !pending.length || !canEdit()) { updateSyncStatus(); return; }
  flushing = true;
  syncError = '';
  updateSyncStatus();
  const batch = pending.slice();
  let conflictMerged = false;
  try {
    for (let attempt = 0; ; attempt++) {
      if (!remote.sha) {
        etag = null;
        const r = await ghGet();
        if (r) setRemote(r.data, r.sha);
      }
      const doc = buildDoc(remote.data, batch);
      const text = JSON.stringify(doc, null, 1) + '\n';
      try {
        const sha = await ghPut(text, remote.sha, commitMessage(batch));
        setRemote(doc, sha);
        pending.splice(0, batch.length);
        break;
      } catch (e) {
        // 别人先提交了：拉最新的，重放自己的修改再试
        if ((e.status === 409 || e.status === 422) && attempt < 6) {
          etag = null;
          const r = await ghGet();
          if (r) setRemote(r.data, r.sha);
          conflictMerged = true;
          continue;
        }
        throw e;
      }
    }
  } catch (e) {
    if (e.status === 401) syncError = '令牌无效或已过期';
    else if (e.status === 403 || e.status === 404) syncError = '令牌没有写入权限';
    else syncError = '保存失败';
    console.warn('[sync] 提交失败', e);
  } finally {
    flushing = false;
  }
  // 合并过别人的修改时，把别人的位置也用上
  rebuildState({ overwritePositions: conflictMerged });
  updateSyncStatus();
  if (syncError === '令牌无效或已过期') lockOut('令牌无效或已过期，请重新输入');
  else if (pending.length && !syncError) scheduleFlush(300);
}

/* ---------- 拉取 ---------- */
let pollTimer = 0;
function schedulePoll(ms) { clearTimeout(pollTimer); pollTimer = setTimeout(poll, ms); }

function isNewer(r) {
  if (!r) return false;
  if (r.sha && r.sha === remote.sha) return false;
  const ts = num(r.data?.updatedAt);
  if (ts == null) return !!r.sha;     // 有人直接在 GitHub 上改了 data.json（没有时间戳）：只认 API 读到的
  return ts > knownTs;
}

// 401：令牌无效/过期；404：令牌看不到私有数据仓库
const accessDenied = e => e && (e.status === 401 || e.status === 404);
const deniedMessage = e => (e.status === 401 ? '令牌无效或已过期，请重新输入' : '这个令牌没有访问数据的权限');

async function poll() {
  if (!canEdit()) return;
  if (!loaded) { await initialLoad(); return; }
  if (document.hidden || flushing) { schedulePoll(POLL_EDIT); return; }
  try {
    const got = await ghGet();
    if (isNewer(got) && !flushing) {
      setRemote(got.data, got.sha);
      rebuildState({ overwritePositions: true });
    }
  } catch (e) {
    if (accessDenied(e)) { lockOut(deniedMessage(e)); return; }
    if (e.status === 403 && !e.rateLimited) { lockOut('这个令牌没有读取数据的权限（GitHub 返回 403）'); return; }
  }
  if (pending.length && !flushing && !flushTimer && !syncError) flush();
  updateSyncStatus();
  schedulePoll(POLL_EDIT);
}

async function initialLoad() {
  if (!canEdit()) { showLock(); return; }
  hideLock();
  let got = null;
  try { got = await ghGet(); }
  catch (e) {
    if (accessDenied(e)) { lockOut(deniedMessage(e)); return; }
    if (e.status === 403 && !e.rateLimited) { lockOut('这个令牌没有读取数据的权限（GitHub 返回 403）'); return; }
    loadErrorDetail =
      e.rateLimited ? 'GitHub 请求太频繁，稍后会自动重试'
      : e.status ? `GitHub 返回 ${e.status}${e.message ? '：' + e.message : ''}`
      : '连不上 api.github.com（可能是网络问题，或者当前网络访问不了 GitHub）';
    console.warn('[load] 读取失败', e);
  }
  if (!got) {
    loadError = true;
    updateStats(); updateSyncStatus();
    schedulePoll(8000);
    return;
  }
  loadError = false;
  loaded = true;
  setRemote(got.data, got.sha);
  state = normalize(got.data);
  sim.nodes.clear();
  layoutFresh();
  render();
  fitView();
  preloadAvatars();
  updateSyncStatus();
  schedulePoll(POLL_EDIT);
}

// 清掉令牌和页面上的所有数据，回到锁屏
function forgetToken() {
  token = '';
  etag = null;
  try { localStorage.removeItem(TOKEN_KEY); } catch {}
  clearTimeout(pollTimer);
  clearTimeout(flushTimer); flushTimer = 0;
  pending = [];
  syncError = '';
  loaded = false; loadError = false;
  remote = { data: null, sha: null };
  knownTs = 0;
  state = { people: [], relations: [] };
  sim.nodes.clear();
  selectedId = null;
  hideCard();
  closeModal();
  render();
  updateSyncStatus();
}

/* ---------- 锁屏：没有令牌什么都看不到 ---------- */
const lockEl = $('#lock');
function showLock(msg) {
  document.body.classList.add('locked');
  lockEl.hidden = false;
  const err = $('#lock-err');
  err.textContent = msg || '';
  err.hidden = !msg;
  if (matchMedia('(pointer: fine)').matches) $('#lock-token').focus();
}
function hideLock() {
  document.body.classList.remove('locked');
  lockEl.hidden = true;
  $('#lock-token').value = '';
}
function lockOut(msg) {
  forgetToken();
  showLock(msg);
}

async function submitLock() {
  const input = $('#lock-token'), err = $('#lock-err'), ok = $('#lock-ok');
  const t = input.value.trim();
  if (!t) { err.textContent = '先粘贴令牌'; err.hidden = false; return; }
  ok.disabled = true; ok.textContent = '验证中…'; err.hidden = true;
  const problem = await verifyToken(t);
  ok.disabled = false; ok.textContent = '进入';
  if (problem) { err.textContent = problem; err.hidden = false; return; }
  token = t;
  etag = null;
  try { localStorage.setItem(TOKEN_KEY, t); } catch {}
  initialLoad();
}

/* ============================================================
   力导向布局
   ============================================================ */
const sim = { nodes: new Map(), alpha: 0, alphaTarget: 0, running: false, gx: 1, gy: 1 };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function updateAspect() {
  const r = svg.getBoundingClientRect();
  const a = r.width > 10 && r.height > 10 ? clamp(r.width / r.height, 0.6, 1.7) : 1;
  sim.gx = 1 / a; sim.gy = a;
}

function tick() {
  const nodes = [...sim.nodes.values()];
  const a = sim.alpha;
  const deg = new Map();
  for (const r of state.relations) {
    deg.set(r.from, (deg.get(r.from) || 0) + 1);
    deg.set(r.to, (deg.get(r.to) || 0) + 1);
  }
  // 弹簧（关系）
  for (const r of state.relations) {
    const s = sim.nodes.get(r.from), t = sim.nodes.get(r.to);
    if (!s || !t) continue;
    let dx = t.x + t.vx - s.x - s.vx, dy = t.y + t.vy - s.y - s.vy;
    let l = Math.hypot(dx, dy) || 1e-6;
    const ds = deg.get(r.from), dt = deg.get(r.to);
    l = (l - F.link) / l * a / Math.min(ds, dt);
    dx *= l; dy *= l;
    const bias = ds / (ds + dt);
    t.vx -= dx * bias; t.vy -= dy * bias;
    s.vx += dx * (1 - bias); s.vy += dy * (1 - bias);
  }
  // 互斥
  for (let i = 0; i < nodes.length; i++) {
    const ni = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const nj = nodes[j];
      let dx = nj.x - ni.x, dy = nj.y - ni.y, l2 = dx * dx + dy * dy;
      if (l2 < 1) { dx = (i - j) * 0.37 + 0.1; dy = 0.23; l2 = dx * dx + dy * dy; }
      if (l2 < 900) l2 = Math.sqrt(900 * l2);
      const w = F.charge * a / l2;
      ni.vx += dx * w; ni.vy += dy * w;
      nj.vx -= dx * w; nj.vy -= dy * w;
    }
  }
  // 向心（按屏幕长宽比压扁成椭圆，竖屏手机上更好看）
  for (const n of nodes) { n.vx -= n.x * F.gravity * sim.gx * a; n.vy -= n.y * F.gravity * sim.gy * a; }
  // 积分
  for (const n of nodes) {
    if (n.fx != null) { n.x = n.fx; n.y = n.fy; n.vx = n.vy = 0; continue; }
    n.vx *= 1 - F.decay; n.vy *= 1 - F.decay;
    n.x += n.vx; n.y += n.vy;
  }
  // 防重叠
  const minD = F.collide * 2;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const ni = nodes[i], nj = nodes[j];
      const dx = nj.x - ni.x, dy = nj.y - ni.y, d = Math.hypot(dx, dy) || 0.01;
      if (d >= minD) continue;
      const push = (minD - d) / d * 0.35;
      const fi = ni.fx != null, fj = nj.fx != null;
      if (!fi) { ni.x -= dx * push * (fj ? 2 : 1); ni.y -= dy * push * (fj ? 2 : 1); }
      if (!fj) { nj.x += dx * push * (fi ? 2 : 1); nj.y += dy * push * (fi ? 2 : 1); }
    }
  }
}

function prerun(alpha, n) {
  sim.alpha = alpha;
  for (let i = 0; i < n && sim.alpha > F.alphaMin; i++) {
    sim.alpha += (0 - sim.alpha) * F.alphaDecay;
    tick();
  }
  sim.alpha = 0;
}

function reheat(alpha) {
  updateAspect();
  if (reducedMotion.matches && sim.alphaTarget === 0) {
    prerun(alpha, 200); updatePositions(); return;
  }
  sim.alpha = Math.max(sim.alpha, alpha);
  if (!sim.running) { sim.running = true; requestAnimationFrame(loop); }
}

function loop() {
  sim.alpha += (sim.alphaTarget - sim.alpha) * F.alphaDecay;
  tick();
  updatePositions();
  if (sim.alpha < F.alphaMin && sim.alphaTarget === 0) { sim.running = false; return; }
  requestAnimationFrame(loop);
}

// 没有坐标的人按向日葵螺旋摆开，再预跑一段模拟
function layoutFresh() {
  updateAspect();
  const missing = state.people.filter(p => p.x == null || p.y == null).length;
  state.people.forEach((p, i) => {
    if (p.x == null || p.y == null) {
      const ang = i * Math.PI * (3 - Math.sqrt(5)), rr = 46 * Math.sqrt(i + 0.5);
      p.x = rr * Math.cos(ang); p.y = rr * Math.sin(ang);
    }
    sim.nodes.set(p.id, { id: p.id, x: p.x, y: p.y, vx: 0, vy: 0, fx: null, fy: null });
  });
  if (missing) prerun(missing === state.people.length ? 1 : 0.3, missing === state.people.length ? 320 : 160);
}

function addSimNode(p) {
  if (!p) return;
  const c = viewCenterWorld();
  sim.nodes.set(p.id, { id: p.id, x: c.x + (Math.random() - 0.5) * 90, y: c.y + (Math.random() - 0.5) * 90, vx: 0, vy: 0, fx: null, fy: null });
}

/* ============================================================
   绘制
   ============================================================ */
const svg = $('#graph'), vp = $('#viewport'), gEdges = $('#edges'), gNodes = $('#nodes'), defs = $('#defs');
const nodeEls = new Map(), edgeEls = new Map();
const cam = { x: 0, y: 0, k: 1 };

const markerId = c => 'mk-' + c.slice(1);
function makeMarker(c) {
  const m = svgEl('marker', {
    id: markerId(c), viewBox: '0 0 10 10', refX: 8.6, refY: 5,
    markerWidth: 12, markerHeight: 12, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse',
  });
  m.append(svgEl('path', { d: 'M0,0.6 L10,5 L0,9.4 L2.8,5 Z', fill: c }));
  return m;
}

function buildNode(p) {
  const g = svgEl('g', { class: 'node', 'data-id': p.id });
  g.append(svgEl('rect', { class: 'node-ring', x: -HALF - 4, y: -HALF - 4, width: NODE + 8, height: NODE + 8, rx: 15 }));
  if (p.avatar) {
    g.append(svgEl('rect', { class: 'node-bg', x: -HALF, y: -HALF, width: NODE, height: NODE, rx: 12 }));
    const img = svgEl('image', { x: -HALF, y: -HALF, width: NODE, height: NODE, 'clip-path': 'url(#avatar-clip)', preserveAspectRatio: 'xMidYMid slice' });
    img.setAttribute('href', p.avatar);
    g.append(img);
  } else {
    g.append(svgEl('rect', { x: -HALF, y: -HALF, width: NODE, height: NODE, rx: 12, fill: `hsl(${hueOf(p.id)} 35% 38%)` }));
    const t = svgEl('text', { class: 'node-initial', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    t.textContent = firstChar(displayName(p));
    g.append(t);
  }
  const label = svgEl('text', { class: 'node-label', y: HALF + 18, 'text-anchor': 'middle' });
  label.textContent = clip(displayName(p));
  const title = svgEl('title');
  title.textContent = [displayName(p), p.en, p.college].filter(Boolean).join(' · ');
  g.append(label, title);
  return g;
}

function buildEdge(r) {
  const g = svgEl('g', { class: 'edge', 'data-id': r.id });
  const hit = svgEl('path', { class: 'edge-hit' });
  const line = svgEl('path', { class: 'edge-line', stroke: r.color });
  if (r.dashed) line.setAttribute('stroke-dasharray', '7 5');
  const mk = `url(#${markerId(r.color)})`;
  if (r.arrowFrom) line.setAttribute('marker-start', mk);
  if (r.arrowTo) line.setAttribute('marker-end', mk);
  const label = svgEl('text', { class: 'edge-label', fill: r.color, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
  label.textContent = clip(r.label, 14);
  const title = svgEl('title');
  title.textContent = `${displayName(person(r.from))} ${relSym(r)} ${displayName(person(r.to))}：${r.label}`;
  g.append(hit, line, label, title);
  return { g, hit, line, label, offset: 0 };
}

function render() {
  $$('marker', defs).forEach(m => m.remove());
  for (const c of new Set(state.relations.map(r => r.color))) defs.append(makeMarker(c));

  gNodes.replaceChildren(); nodeEls.clear();
  for (const p of state.people) {
    const g = buildNode(p);
    gNodes.append(g); nodeEls.set(p.id, g);
  }
  gEdges.replaceChildren(); edgeEls.clear();
  const groups = new Map();
  for (const r of state.relations) {
    const e = buildEdge(r);
    gEdges.append(e.g); edgeEls.set(r.id, e);
    const key = [r.from, r.to].sort().join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  // 同一对人之间有多条关系时，分开画成弧线
  for (const list of groups.values()) list.forEach((e, i) => { e.offset = (i - (list.length - 1) / 2) * 38; });

  updatePositions();
  updateHighlight();
  updateStats();
}

function boxExit(n, dx, dy) {
  const l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  const k = (HALF + 6) / Math.max(Math.abs(ux), Math.abs(uy));
  return { x: n.x + ux * k, y: n.y + uy * k };
}

function edgeGeom(r, offset) {
  const s = sim.nodes.get(r.from), t = sim.nodes.get(r.to);
  const dx = t.x - s.x, dy = t.y - s.y, d = Math.hypot(dx, dy) || 1;
  let nx = -dy / d, ny = dx / d;
  if (r.from > r.to) { nx = -nx; ny = -ny; }
  const mx = (s.x + t.x) / 2, my = (s.y + t.y) / 2;
  const cx = mx + nx * offset * 2, cy = my + ny * offset * 2;
  const p0 = boxExit(s, cx - s.x, cy - s.y), p2 = boxExit(t, cx - t.x, cy - t.y);
  const f = v => v.toFixed(1);
  return {
    d: offset ? `M${f(p0.x)},${f(p0.y)} Q${f(cx)},${f(cy)} ${f(p2.x)},${f(p2.y)}` : `M${f(p0.x)},${f(p0.y)} L${f(p2.x)},${f(p2.y)}`,
    lx: mx + nx * offset, ly: my + ny * offset,
  };
}

function updatePositions() {
  for (const [id, g] of nodeEls) {
    const n = sim.nodes.get(id);
    if (n) g.setAttribute('transform', `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`);
  }
  for (const r of state.relations) {
    const e = edgeEls.get(r.id);
    if (!e || !sim.nodes.get(r.from) || !sim.nodes.get(r.to)) continue;
    const geo = edgeGeom(r, e.offset);
    e.line.setAttribute('d', geo.d);
    e.hit.setAttribute('d', geo.d);
    e.label.setAttribute('x', geo.lx.toFixed(1));
    e.label.setAttribute('y', geo.ly.toFixed(1));
  }
}

function updateHighlight() {
  svg.classList.toggle('has-sel', !!selectedId);
  const near = new Set(selectedId ? [selectedId] : []);
  for (const r of state.relations) {
    const on = !!selectedId && (r.from === selectedId || r.to === selectedId);
    edgeEls.get(r.id)?.g.classList.toggle('hl', on);
    if (on) { near.add(r.from); near.add(r.to); }
  }
  for (const [id, g] of nodeEls) {
    g.classList.toggle('hl', near.has(id));
    g.classList.toggle('sel', id === selectedId);
  }
}

function updateStats() {
  $('#stats').textContent = loaded ? `${state.people.length} 人 · ${state.relations.length} 条关系` : '';
  const hint = $('#empty-hint');
  if (loadError) hint.textContent = `读取失败：${loadErrorDetail || '原因不明'} · 正在自动重试（${APP_VERSION}）`;
  else if (!loaded) hint.textContent = '正在从 GitHub 读取数据…';
  else if (!state.people.length) hint.textContent = '点右上角「新建」添加第一个人';
  else if (!state.relations.length) hint.textContent = '点右上角「新建 → 新建关系」把人连起来 · 拖动头像可以调整位置';
  else { hint.hidden = true; return; }
  hint.hidden = false;
}

function updateSyncStatus() {
  const el = $('#sync');
  if (!el) return;
  let text, cls;
  if (!loaded) { text = loadError ? '读取失败 · 点此重新输入令牌' : '读取中…'; cls = loadError ? 'err' : 'busy'; }
  else if (flushing) { text = '正在保存…'; cls = 'busy'; }
  else if (syncError) { text = `${syncError} · 点此重试`; cls = 'err'; }
  else if (pending.length) { text = '待保存…'; cls = 'busy'; }
  else if (canEdit()) { text = '可编辑 · 已同步'; cls = 'ok'; }
  else { text = ''; cls = 'ro'; }
  el.textContent = text;
  el.className = 'sync ' + cls;
}

/* ---------- camera ---------- */
let autoFit = true;   // 用户还没手动平移/缩放时，窗口变化自动重新适配
new ResizeObserver(() => { if (autoFit) fitView(); }).observe(svg);

function applyCam() { vp.setAttribute('transform', `translate(${cam.x.toFixed(2)},${cam.y.toFixed(2)}) scale(${cam.k.toFixed(4)})`); }
function toWorld(cx, cy) {
  const r = svg.getBoundingClientRect();
  return { x: (cx - r.left - cam.x) / cam.k, y: (cy - r.top - cam.y) / cam.k };
}
function viewCenterWorld() {
  const r = svg.getBoundingClientRect();
  return { x: (r.width / 2 - cam.x) / cam.k, y: (r.height / 2 - cam.y) / cam.k };
}
function zoomAt(px, py, factor) {
  autoFit = false;
  const k = clamp(cam.k * factor, K_MIN, K_MAX);
  cam.x = px - (px - cam.x) * (k / cam.k);
  cam.y = py - (py - cam.y) * (k / cam.k);
  cam.k = k;
  applyCam();
}
function fitView() {
  autoFit = true;
  const r = svg.getBoundingClientRect(), W = r.width, H = r.height;
  if (W < 10 || H < 10) return;
  if (!sim.nodes.size) { cam.x = W / 2; cam.y = H / 2; cam.k = 1; applyCam(); return; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of sim.nodes.values()) {
    x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y);
  }
  x0 -= 56; x1 += 56; y0 -= 40; y1 += 60;
  const top = 96, bottom = 30, side = 20;
  const k = clamp(Math.min((W - 2 * side) / (x1 - x0), (H - top - bottom) / (y1 - y0)), K_MIN, 1.25);
  cam.k = k;
  cam.x = W / 2 - (x0 + x1) / 2 * k;
  cam.y = top + (H - top - bottom) / 2 - (y0 + y1) / 2 * k;
  applyCam();
}
function centerOn(id) {
  const n = sim.nodes.get(id);
  if (!n) return;
  const r = svg.getBoundingClientRect();
  autoFit = false;
  cam.k = Math.max(cam.k, 0.9);
  cam.x = r.width / 2 - n.x * cam.k;
  cam.y = r.height * 0.42 - n.y * cam.k;
  applyCam();
}

/* ---------- graph interaction ---------- */
function bindGraph() {
  const pts = new Map();
  let g = null;

  svg.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { svg.setPointerCapture(e.pointerId); } catch {}
    if (pts.size === 2) {
      if (g?.type === 'node' && g.moved) releaseNode(g);
      svg.classList.remove('panning');
      const [a, b] = [...pts.values()];
      g = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: cam.k, cx: cam.x, cy: cam.y, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    if (pts.size > 2) return;
    const nodeEl = e.target.closest?.('.node'), edgeEl = e.target.closest?.('.edge');
    const base = { sx: e.clientX, sy: e.clientY, moved: false };
    if (nodeEl && sim.nodes.get(nodeEl.dataset.id)) {
      const n = sim.nodes.get(nodeEl.dataset.id);
      const w = toWorld(e.clientX, e.clientY);
      g = { ...base, type: 'node', id: n.id, ox: n.x - w.x, oy: n.y - w.y };
    } else {
      g = { ...base, type: 'pan', edgeId: edgeEl?.dataset.id || null, cx: cam.x, cy: cam.y };
    }
  });

  svg.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!g) return;
    if (g.type === 'pinch') {
      if (pts.size < 2) return;
      const [a, b] = [...pts.values()];
      const r = svg.getBoundingClientRect();
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const k = clamp(g.k * d / g.d, K_MIN, K_MAX);
      const wx = (g.mx - r.left - g.cx) / g.k, wy = (g.my - r.top - g.cy) / g.k;
      cam.k = k; cam.x = mx - r.left - wx * k; cam.y = my - r.top - wy * k;
      autoFit = false;
      applyCam();
      return;
    }
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      g.moved = true;
      if (g.type === 'pan') { svg.classList.add('panning'); autoFit = false; }
      if (g.type === 'node') { dragId = g.id; sim.alphaTarget = 0.12; reheat(0.12); }
    }
    if (g.type === 'node') {
      const n = sim.nodes.get(g.id);
      if (!n) return;
      const w = toWorld(e.clientX, e.clientY);
      n.fx = n.x = w.x + g.ox; n.fy = n.y = w.y + g.oy;
    } else {
      cam.x = g.cx + dx; cam.y = g.cy + dy;
      applyCam();
    }
  });

  const end = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (!g) return;
    if (g.type === 'pinch') { g = null; return; }
    svg.classList.remove('panning');
    if (e.type === 'pointercancel') { if (g.type === 'node' && g.moved) releaseNode(g); g = null; return; }
    if (g.type === 'node') { if (g.moved) releaseNode(g); else selectPerson(g.id); }
    else if (!g.moved) { if (g.edgeId) requireEdit(() => openRelationForm(g.edgeId)); else clearSelection(); }
    g = null;
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);

  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
  }, { passive: false });
}

function releaseNode(g) {
  const n = sim.nodes.get(g.id);
  if (n) n.fx = n.fy = null;
  sim.alphaTarget = 0;
  dragId = null;
  if (canEdit()) queueMove();
}

function selectPerson(id) {
  selectedId = id;
  updateHighlight();
  renderCard(id);
}
function clearSelection() {
  selectedId = null;
  updateHighlight();
  hideCard();
}
const requireEdit = fn => (canEdit() ? fn() : showLock());

/* ---------- person card (non-modal) ---------- */
const card = $('#card');

function renderCard(id) {
  const p = person(id);
  if (!p) { hideCard(); return; }
  const rels = state.relations.filter(r => r.from === id || r.to === id);
  const items = rels.map(r => {
    const o = person(r.from === id ? r.to : r.from);
    const atMe = r.from === id ? r.arrowFrom : r.arrowTo, atOther = r.from === id ? r.arrowTo : r.arrowFrom;
    const sym = atMe && atOther ? '↔' : atOther ? '→' : atMe ? '←' : '—';
    return `<li class="row" data-rel="${esc(r.id)}">${avatarHTML(o, 32)}
      <div class="row-main"><div class="row-title">${esc(displayName(o))}</div>
      <div class="row-sub"><span class="rel-sym" style="color:${r.color}">${sym} ${esc(r.label)}</span></div></div></li>`;
  }).join('');
  card.innerHTML = `
    <div class="card-head">
      ${avatarHTML(p, 60)}
      <div class="card-id">
        <h2>${esc(displayName(p))}</h2>
        ${p.en ? `<div class="card-en">${esc(p.en)}</div>` : ''}
        ${p.college ? `<div class="card-college">${esc(p.college)}</div>` : ''}
      </div>
      <button class="x" type="button" data-act="close" aria-label="关闭">×</button>
    </div>
    <div class="card-body">
      <div class="card-sec">关系 · ${rels.length}</div>
      ${rels.length ? `<ul class="list">${items}</ul>` : '<p class="empty small">还没有关系</p>'}
    </div>
    <div class="card-foot">
      <button class="btn" type="button" data-act="edit">编辑资料</button>
      <button class="btn btn-primary" type="button" data-act="rel">＋ 关系</button>
    </div>`;
  card.hidden = false;
  document.body.classList.add('card-open');
}
function hideCard() {
  card.hidden = true;
  document.body.classList.remove('card-open');
}
card.addEventListener('click', e => {
  const t = e.target.closest('[data-act],[data-rel]');
  if (!t || !selectedId) return;
  const id = selectedId;
  if (t.dataset.rel) return requireEdit(() => openRelationForm(t.dataset.rel));
  if (t.dataset.act === 'close') clearSelection();
  else if (t.dataset.act === 'edit') requireEdit(() => openPersonForm(id));
  else if (t.dataset.act === 'rel') requireEdit(() => openRelationForm(null, { from: id }));
});

function deletePerson(id) {
  const p = person(id);
  if (!p || !canEdit()) return false;
  const n = relCount(id);
  if (!confirm(`删除「${displayName(p)}」？${n ? `\nTA 的 ${n} 条关系也会一起删除。` : ''}\n（会同步给所有人，可以在 GitHub 修改记录里找回）`)) return false;
  doOp({ t: 'delPerson', id });
  toast(`已删除「${displayName(p)}」`);
  return true;
}

function deleteRelation(id) {
  if (!canEdit() || !confirm('删除这条关系？')) return false;
  doOp({ t: 'delRel', id });
  toast('已删除关系');
  return true;
}

/* ---------- modal plumbing ---------- */
const modal = $('#modal'), modalBody = $('#modal-body');
const head = title => `<div class="sheet-head"><h2>${title}</h2><button class="x" type="button" data-close aria-label="关闭">×</button></div>`;

// iPadOS 15.3 及更早没有 <dialog>：退化成普通的固定定位弹层
const nativeDialog = typeof modal.showModal === 'function';
const modalBackdrop = document.createElement('div');
if (!nativeDialog) {
  document.documentElement.classList.add('no-dialog');
  modalBackdrop.id = 'modal-backdrop';
  modalBackdrop.hidden = true;
  modalBackdrop.addEventListener('click', () => closeModal());
  document.body.append(modalBackdrop);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
}
const modalIsOpen = () => modal.hasAttribute('open');

function openModal(html, mount) {
  refreshOpenView = null;
  const view = document.createElement('div');
  view.className = 'view';
  view.innerHTML = html;
  modalBody.replaceChildren(view);
  mount?.(view);
  if (modalIsOpen()) return;
  if (nativeDialog) modal.showModal();
  else { modal.setAttribute('open', ''); modalBackdrop.hidden = false; }
}
function closeModal() {
  if (!modalIsOpen()) return;
  if (nativeDialog) modal.close();
  else { modal.removeAttribute('open'); modalBackdrop.hidden = true; modal.dispatchEvent(new Event('close')); }
}
modal.addEventListener('close', () => { refreshOpenView = null; });

let downOnBackdrop = false;
modal.addEventListener('pointerdown', e => { downOnBackdrop = e.target === modal; });
modal.addEventListener('click', e => { if (e.target === modal && downOnBackdrop) closeModal(); });
modalBody.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeModal(); });

/* ---------- 令牌验证 ---------- */
async function verifyToken(t) {
  let res;
  try {
    res = await fetch(REPO_URL, { headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${t}` }, cache: 'no-store' });
  } catch { return '连不上 GitHub，检查一下网络'; }
  if (res.status === 401) return '令牌无效，检查一下有没有复制完整';
  if (res.status === 404 || res.status === 403) return `这个令牌访问不到数据（生成令牌时 Repository access 要选 ${GH.repo}）`;
  if (!res.ok) return `验证失败（${res.status}）`;
  return '';
}

// 旧入口统一改成锁屏
function openTokenModal(_after, notice) {
  if (notice) lockOut(notice); else showLock();
}

/* ---------- 新建菜单 ---------- */
function openNewMenu() {
  openModal(`${head('新建')}
    <div class="sheet-body">
      <div class="choice-grid">
        <button class="choice" type="button" data-act="person">
          <span class="choice-ico">${ICON.person}</span>
          <span class="choice-text"><b>新建人物</b><small>头像、姓名、学院、英文名，都可以不填</small></span>
        </button>
        <button class="choice" type="button" data-act="relation">
          <span class="choice-ico">${ICON.link}</span>
          <span class="choice-text"><b>新建关系</b><small>选两个人，定种类、名称和箭头</small></span>
        </button>
      </div>
    </div>`, view => {
    $('[data-act=person]', view).onclick = () => openPersonForm(null);
    $('[data-act=relation]', view).onclick = () => openRelationForm(null);
  });
}

/* ---------- 人物表单 ---------- */
function resizeImage(file, size) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#2e2e31';
      ctx.fillRect(0, 0, size, size);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

function openPersonForm(id, back) {
  const p = id ? person(id) : null;
  if (id && !p) return;
  let avatar = p?.avatar || '';
  const done = () => (back ? back() : closeModal());
  openModal(`${head(p ? '编辑人物' : '新建人物')}
    <div class="sheet-body">
      <div class="pf-top">
        <label class="avatar-pick" title="上传头像"><span class="ap-inner"></span><input type="file" accept="image/*" hidden></label>
        <div>
          <div class="pf-top-title">头像</div>
          <p class="hint">点左边上传图片，会自动裁成正方形</p>
          <button type="button" class="btn-text" data-act="rm-avatar" style="margin-left:-8px">移除头像</button>
        </div>
      </div>
      <label class="field"><span class="field-label">姓名</span><input class="input" name="name" maxlength="40" autocomplete="off" placeholder="例如：张三"></label>
      <label class="field"><span class="field-label">英文名<em>可不填</em></span><input class="input" name="en" maxlength="40" autocomplete="off"></label>
      <label class="field"><span class="field-label">学院<em>可不填</em></span><input class="input" name="college" maxlength="40" autocomplete="off" list="college-options"></label>
      <datalist id="college-options">${colleges().map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
      <p class="hint">所有项都可以不填，之后随时能改。保存后会同步给所有人。</p>
    </div>
    <div class="sheet-foot">
      ${p ? '<button class="btn btn-danger" type="button" data-act="delete">删除</button>' : ''}
      <span class="grow"></span>
      <button class="btn" type="button" data-act="cancel">${back ? '返回' : '取消'}</button>
      <button class="btn btn-primary" type="button" data-act="save">保存</button>
    </div>`, view => {
    const field = n => $(`[name=${n}]`, view);
    if (p) { field('name').value = p.name; field('en').value = p.en; field('college').value = p.college; }
    const pick = $('.avatar-pick', view), inner = $('.ap-inner', view), rm = $('[data-act=rm-avatar]', view);
    const paint = () => {
      inner.innerHTML = avatar ? `<img src="${esc(avatar)}" alt="">` : `${ICON.camera}<span>上传</span>`;
      pick.classList.toggle('has', !!avatar);
      rm.hidden = !avatar;
    };
    paint();
    $('input[type=file]', view).onchange = async ev => {
      const file = ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      try { avatar = await resizeImage(file, 128); paint(); }
      catch { alert('这张图片读不了，换一张试试'); }
    };
    rm.onclick = () => { avatar = ''; paint(); };
    $('[data-act=cancel]', view).onclick = done;
    $('[data-act=delete]', view)?.addEventListener('click', () => { if (deletePerson(p.id)) done(); });
    const doSave = () => {
      const data = { name: field('name').value.trim(), en: field('en').value.trim(), college: field('college').value.trim(), avatar };
      if (p) {
        if (!doOp({ t: 'updatePerson', id: p.id, f: data })) return;
        toast('已保存');
      } else {
        const np = { id: uid('p'), ...data, x: null, y: null };
        if (!doOp({ t: 'addPerson', p: np }, { reheatTo: 0.25 })) return;
        toast(`已添加「${displayName(np)}」`);
      }
      done();
    };
    $('[data-act=save]', view).onclick = doSave;
    $$('.input', view).forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) doSave(); }));
  });
}

/* ---------- 关系表单 ---------- */
const ARROW_L = '<svg viewBox="0 0 28 28"><path class="on" d="M3,14 L21,5.5 L16.5,14 L21,22.5 Z"/><path class="off" d="M5,14 L19,7.5 L15.5,14 L19,20.5 Z"/></svg>';
const ARROW_R = '<svg viewBox="0 0 28 28"><path class="on" d="M25,14 L7,5.5 L11.5,14 L7,22.5 Z"/><path class="off" d="M23,14 L9,7.5 L12.5,14 L9,20.5 Z"/></svg>';

function openRelationForm(id, opts = {}) {
  const r0 = id ? state.relations.find(r => r.id === id) : null;
  if (id && !r0) return;
  const t0 = typeOf('love');
  const f = r0 ? { ...r0 } : { from: opts.from ?? null, to: opts.to ?? null, type: t0.key, label: t0.name, color: t0.color, arrowFrom: t0.from, arrowTo: t0.to, dashed: false };
  let picking = r0 ? null : (!f.from ? 'from' : !f.to ? 'to' : null);
  const back = opts.back;
  const done = () => (back ? back() : closeModal());

  openModal(`${head(r0 ? '编辑关系' : '新建关系')}
    <div class="sheet-body">
      <div class="rel-pair">
        <button type="button" class="slot" data-slot="from"></button>
        <div class="arrow-editor">
          <div class="arrow-track"></div>
          <span class="arrow-label"></span>
          <button type="button" class="end-btn left" data-end="arrowFrom" title="A 这一端的箭头，点击开关">${ARROW_L}</button>
          <button type="button" class="end-btn right" data-end="arrowTo" title="B 这一端的箭头，点击开关">${ARROW_R}</button>
        </div>
        <button type="button" class="slot" data-slot="to"></button>
      </div>
      <div class="pair-tools">
        <button type="button" class="btn-text" data-act="swap" style="margin-left:-8px">⇄ 交换两人</button>
        <span class="arrow-mode"></span>
      </div>
      <div class="picker" hidden>
        <p class="picker-title"></p>
        <input type="search" class="input" placeholder="搜索姓名 / 英文名 / 学院" autocomplete="off">
        <div class="picker-grid"></div>
      </div>
      <div class="field"><span class="field-label">种类</span>
        <div class="chips">${TYPES.map(t => `<button type="button" class="chip" data-type="${t.key}" style="--c:${t.color}"><i></i>${t.name}</button>`).join('')}</div>
      </div>
      <label class="field"><span class="field-label">名称</span><input class="input" name="label" maxlength="20" autocomplete="off" placeholder="默认和种类一样"></label>
      <div class="field"><span class="field-label">颜色</span>
        <div class="swatches">
          ${SWATCHES.map(c => `<button type="button" class="sw" data-color="${c}" style="--c:${c}" aria-label="${c}"></button>`).join('')}
          <label class="sw sw-custom" title="自定义颜色"><input type="color"></label>
        </div>
      </div>
      <label class="check"><input type="checkbox" name="dashed">虚线</label>
      <p class="hint">点线两端的箭头可以开关：A→B、B→A、双向、无箭头，一共四种。</p>
      <p class="form-error" hidden></p>
    </div>
    <div class="sheet-foot">
      ${r0 ? '<button class="btn btn-danger" type="button" data-act="delete">删除</button>' : ''}
      <span class="grow"></span>
      <button class="btn" type="button" data-act="cancel">${back ? '返回' : '取消'}</button>
      <button class="btn btn-primary" type="button" data-act="save">保存</button>
    </div>`, view => {
    const labelInput = $('[name=label]', view);
    const picker = $('.picker', view), grid = $('.picker-grid', view), search = $('input[type=search]', view);
    const colorInput = $('.sw-custom input', view), err = $('.form-error', view);
    labelInput.value = f.label;

    const paint = () => {
      view.style.setProperty('--c', f.color);
      for (const slot of ['from', 'to']) {
        const b = $(`.slot[data-slot=${slot}]`, view), p = person(f[slot]);
        b.classList.toggle('active', picking === slot);
        b.innerHTML = `<span class="slot-tag">${slot === 'from' ? 'A' : 'B'}</span>`
          + (p ? avatarHTML(p, 48) : '<span class="slot-empty">＋</span>')
          + `<span class="slot-name">${p ? esc(displayName(p)) : '选择'}</span>`;
      }
      $$('.end-btn', view).forEach(b => b.setAttribute('aria-pressed', String(!!f[b.dataset.end])));
      $('.arrow-track', view).classList.toggle('dashed', !!f.dashed);
      $('.arrow-label', view).textContent = labelInput.value.trim() || typeOf(f.type).name;
      $$('.chip', view).forEach(c => c.setAttribute('aria-pressed', String(c.dataset.type === f.type)));
      $$('.sw[data-color]', view).forEach(s => s.setAttribute('aria-pressed', String(s.dataset.color === f.color)));
      $('.sw-custom', view).setAttribute('aria-pressed', String(!SWATCHES.includes(f.color)));
      colorInput.value = f.color;
      $('[name=dashed]', view).checked = !!f.dashed;
      const A = f.from ? displayName(person(f.from)) : 'A', B = f.to ? displayName(person(f.to)) : 'B';
      $('.arrow-mode', view).textContent =
        f.arrowFrom && f.arrowTo ? `双向：${A} ↔ ${B}` :
        f.arrowTo ? `单向：${A} → ${B}` :
        f.arrowFrom ? `单向：${B} → ${A}` : `无箭头：${A} — ${B}`;
    };
    const paintPicker = () => {
      picker.hidden = !picking;
      if (!picking) return;
      $('.picker-title', view).textContent = picking === 'from' ? '选择 A' : '选择 B';
      const other = picking === 'from' ? f.to : f.from;
      const q = search.value.trim().toLowerCase();
      const list = state.people.filter(p => !q || matches(p, q));
      grid.innerHTML = list.length
        ? list.map(p => `<button type="button" class="pick" data-id="${esc(p.id)}"${p.id === other ? ' disabled' : ''}>${avatarHTML(p, 40)}<span>${esc(displayName(p))}</span></button>`).join('')
        : '<p class="empty">没有找到</p>';
    };
    const setPicking = s => {
      picking = s;
      search.value = '';
      paint(); paintPicker();
      if (s && matchMedia('(pointer: fine)').matches) search.focus();
    };

    view.addEventListener('click', e => {
      const t = e.target.closest('button');
      if (!t || t.disabled) return;
      if (t.matches('.slot')) setPicking(picking === t.dataset.slot ? null : t.dataset.slot);
      else if (t.matches('.pick')) {
        f[picking] = t.dataset.id;
        err.hidden = true;
        setPicking(picking === 'from' && !f.to ? 'to' : picking === 'to' && !f.from ? 'from' : null);
      }
      else if (t.matches('.end-btn')) { f[t.dataset.end] = !f[t.dataset.end]; paint(); }
      else if (t.dataset.act === 'swap') { [f.from, f.to] = [f.to, f.from]; paint(); paintPicker(); }
      else if (t.matches('.chip')) {
        const prev = typeOf(f.type).name, ty = typeOf(t.dataset.type);
        Object.assign(f, { type: ty.key, color: ty.color, arrowFrom: ty.from, arrowTo: ty.to, dashed: !!ty.dashed });
        const cur = labelInput.value.trim();
        if (!cur || cur === prev || TYPES.some(x => x.name === cur)) labelInput.value = ty.name;
        paint();
      }
      else if (t.matches('.sw[data-color]')) { f.color = t.dataset.color; paint(); }
      else if (t.dataset.act === 'cancel') done();
      else if (t.dataset.act === 'delete') { if (deleteRelation(r0.id)) done(); }
      else if (t.dataset.act === 'save') doSave();
    });
    labelInput.addEventListener('input', paint);
    labelInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) doSave(); });
    search.addEventListener('input', paintPicker);
    colorInput.addEventListener('input', () => { f.color = cleanColor(colorInput.value) || f.color; paint(); });
    $('[name=dashed]', view).addEventListener('change', e => { f.dashed = e.target.checked; paint(); });

    function doSave() {
      if (!f.from || !f.to || !person(f.from) || !person(f.to)) {
        err.textContent = '先选好两个人';
        err.hidden = false;
        setPicking(!f.from || !person(f.from) ? 'from' : 'to');
        return;
      }
      if (f.from === f.to) { err.textContent = '两边不能是同一个人'; err.hidden = false; return; }
      const rec = {
        from: f.from, to: f.to, type: f.type,
        label: labelInput.value.trim() || typeOf(f.type).name,
        color: f.color, arrowFrom: !!f.arrowFrom, arrowTo: !!f.arrowTo, dashed: !!f.dashed,
      };
      const cur = r0 && state.relations.find(r => r.id === r0.id);
      if (r0 && !cur) { err.textContent = '这条关系刚刚被别人删掉了'; err.hidden = false; return; }
      const pairChanged = !cur || [cur.from, cur.to].sort().join() !== [rec.from, rec.to].sort().join();
      const ok = r0
        ? doOp({ t: 'updateRel', id: r0.id, f: rec }, { reheatTo: pairChanged ? 0.35 : 0 })
        : doOp({ t: 'addRel', r: { id: uid('r'), ...rec } }, { reheatTo: 0.35 });
      if (!ok) return;
      toast(r0 ? '已保存' : '已添加关系');
      done();
    }

    paint();
    paintPicker();
  });
}

/* ---------- 所有人员 / 所有关系 ---------- */
function openPeopleList(tab = 'people') {
  openModal(`${head('所有人员')}
    <div class="sheet-body">
      <div class="tabs" role="tablist">
        <button class="tab" type="button" role="tab" data-tab="people">人员 <span class="cnt"></span></button>
        <button class="tab" type="button" role="tab" data-tab="rels">关系 <span class="cnt"></span></button>
      </div>
      <input type="search" class="input" autocomplete="off">
      <ul class="list"></ul>
    </div>
    <div class="sheet-foot">
      <span class="grow"></span>
      <button class="btn btn-primary" type="button" data-act="add">＋ 新建</button>
    </div>`, view => {
    const list = $('.list', view), search = $('input[type=search]', view), tabs = $$('.tab', view);
    const back = () => openPeopleList(tab);

    const paint = () => {
      tabs.forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === tab)));
      $('.cnt', tabs[0]).textContent = state.people.length;
      $('.cnt', tabs[1]).textContent = state.relations.length;
      $('h2', view).textContent = tab === 'people' ? '所有人员' : '所有关系';
      search.placeholder = tab === 'people' ? '搜索姓名 / 英文名 / 学院' : '搜索人名或关系名称';
      const q = search.value.trim().toLowerCase();
      if (tab === 'people') {
        const items = state.people.filter(p => !q || matches(p, q));
        list.innerHTML = items.map(p => {
          const n = relCount(p.id);
          const sub = [p.college, n ? `${n} 条关系` : ''].filter(Boolean).map(esc).join(' · ') || '—';
          return `<li class="row" data-id="${esc(p.id)}" title="在图上定位">${avatarHTML(p, 40)}
            <div class="row-main">
              <div class="row-title">${esc(displayName(p))}${p.en && p.name ? `<span class="row-en">${esc(p.en)}</span>` : ''}</div>
              <div class="row-sub">${sub}</div>
            </div>
            <div class="row-actions">
              <button class="icon-btn" type="button" data-act="edit" title="编辑" aria-label="编辑">${ICON.edit}</button>
              <button class="icon-btn danger" type="button" data-act="del" title="删除" aria-label="删除">${ICON.trash}</button>
            </div></li>`;
        }).join('') || `<li class="empty">${q ? '没有找到' : '还没有人，点下面「新建」添加'}</li>`;
      } else {
        const items = state.relations.filter(r => {
          if (!q) return true;
          return [person(r.from), person(r.to)].some(p => p && matches(p, q)) || r.label.toLowerCase().includes(q);
        });
        list.innerHTML = items.map(r => {
          const a = person(r.from), b = person(r.to);
          return `<li class="row" data-rid="${esc(r.id)}" title="编辑这条关系">
            <span class="pair-av">${avatarHTML(a, 30)}${avatarHTML(b, 30)}</span>
            <div class="row-main">
              <div class="row-title">${esc(displayName(a))} <span class="rel-sym" style="color:${r.color}">${relSym(r)}</span> ${esc(displayName(b))}</div>
              <div class="row-sub"><span style="color:${r.color}">${esc(r.label)}</span>${r.label !== typeOf(r.type).name ? ` · ${typeOf(r.type).name}` : ''}</div>
            </div>
            <div class="row-actions">
              <button class="icon-btn" type="button" data-act="edit" title="编辑" aria-label="编辑">${ICON.edit}</button>
              <button class="icon-btn danger" type="button" data-act="del" title="删除" aria-label="删除">${ICON.trash}</button>
            </div></li>`;
        }).join('') || `<li class="empty">${q ? '没有找到' : '还没有关系，点下面「新建」添加'}</li>`;
      }
    };

    view.addEventListener('click', e => {
      const tabBtn = e.target.closest('.tab');
      if (tabBtn) { tab = tabBtn.dataset.tab; search.value = ''; paint(); return; }
      if (e.target.closest('[data-act=add]')) {
        return requireEdit(() => (tab === 'people' ? openPersonForm(null, back) : openRelationForm(null, { back })));
      }
      const row = e.target.closest('.row');
      if (!row) return;
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (row.dataset.id) {
        const id = row.dataset.id;
        if (act === 'edit') requireEdit(() => openPersonForm(id, back));
        else if (act === 'del') requireEdit(() => { deletePerson(id); back(); });
        else { closeModal(); centerOn(id); selectPerson(id); }
      } else if (row.dataset.rid) {
        const id = row.dataset.rid;
        if (act === 'del') requireEdit(() => { deleteRelation(id); back(); });
        else requireEdit(() => openRelationForm(id, { back }));
      }
    });
    search.addEventListener('input', paint);
    refreshOpenView = paint;
    paint();
  });
}

/* ---------- 更多 ---------- */
function openMoreMenu() {
  openModal(`${head('更多')}
    <div class="sheet-body">
      <div class="menu">
        <button class="menu-item" type="button" data-act="invite">${ICON.link}<span><b>复制邀请链接</b><small>发给朋友，点开就能看、能改，不用自己弄令牌</small></span></button>
        <button class="menu-item" type="button" data-act="relayout">${ICON.shuffle}<span><b>重新排列</b><small>按现在的关系重新自动布局</small></span></button>
        <a class="menu-item" href="${HISTORY_URL}" target="_blank" rel="noopener">${ICON.history}<span><b>修改记录</b><small>在 GitHub 上看每一次修改，改错了可以找回（仓库主人可见）</small></span></a>
        <button class="menu-item" type="button" data-act="export">${ICON.download}<span><b>导出备份</b><small>下载当前的 data.json</small></span></button>
        <button class="menu-item" type="button" data-act="import">${ICON.upload}<span><b>导入数据</b><small>用 data.json 覆盖现在的数据（会同步给所有人）</small></span></button>
        <button class="menu-item danger" type="button" data-act="logout">${ICON.logout}<span><b>退出并锁上</b><small>清除这台设备上的令牌，之后要重新输入或点邀请链接才能看</small></span></button>
      </div>
      <p class="hint">数据存在私有仓库 ${esc(GH.owner)}/${esc(GH.repo)} 里，没有令牌看不到。页面会自动拉取最新数据，别人的修改一般几十秒内就能看到。</p>
    </div>`, view => {
    view.addEventListener('click', e => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'relayout') {
        state.people.forEach(p => { p.x = p.y = null; });
        sim.nodes.clear();
        layoutFresh(); render(); fitView();
        if (canEdit()) { pending.push({ t: 'relayout', desc: '重新排列' }); scheduleFlush(); }
        closeModal();
        toast('已重新排列');
      } else if (act === 'export') {
        const d = { version: 1, people: state.people.map(p => { const n = sim.nodes.get(p.id); return { ...p, x: n ? Math.round(n.x) : p.x, y: n ? Math.round(n.y) : p.y }; }), relations: state.relations };
        const blob = new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'data.json';
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      } else if (act === 'import') {
        $('#file-import').click();
      } else if (act === 'invite') {
        openInviteModal();
      } else if (act === 'logout') {
        if (pending.length && !confirm('还有修改没保存到 GitHub，退出会丢掉这些修改。确定退出？')) return;
        lockOut();
      }
    });
  });
}

/* ---------- 邀请链接 ----------
   令牌放在 # 后面：这部分不会发给任何服务器，也不在仓库代码里。
   拿到链接的人点开就能进入，页面随即把它从地址栏去掉。 */
function inviteLink() {
  return `${location.origin}${location.pathname}#invite=${encodeURIComponent(token)}`;
}

function takeInviteFromUrl() {
  const m = location.hash.match(/(?:^#|&)invite=([^&]+)/);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  let t = '';
  try { t = decodeURIComponent(m[1]).trim(); } catch {}
  if (!t || !/^[\w-]{10,255}$/.test(t)) return false;
  token = t;
  etag = null;
  try { localStorage.setItem(TOKEN_KEY, t); } catch {}
  return true;
}

function openInviteModal() {
  if (!canEdit()) return;
  const link = inviteLink();
  openModal(`${head('邀请链接')}
    <div class="sheet-body">
      <p class="lead">把这个链接发给朋友，他们点开就能看到人物谱系，也能新建、修改、删除，不用自己生成令牌。没有链接或令牌的人什么都看不到。</p>
      <label class="field"><span class="field-label">链接</span><input class="input" readonly value="${esc(link)}"></label>
      <p class="hint">链接里带着令牌：<b>拿到链接的人都能看、能改</b>，只发给信得过的人（私聊或小群），别发到公开的地方。<br>万一泄露：去 GitHub 删掉这个令牌、重新生成一个，旧链接就失效了；所有修改都有记录，可以在「修改记录」里找回。</p>
    </div>
    <div class="sheet-foot">
      <span class="grow"></span>
      <button class="btn" type="button" data-close>关闭</button>
      <button class="btn btn-primary" type="button" data-act="copy">复制链接</button>
    </div>`, view => {
    const input = $('input', view);
    input.addEventListener('focus', () => input.select());
    $('[data-act=copy]', view).onclick = async () => {
      let ok = false;
      try { await navigator.clipboard.writeText(link); ok = true; } catch {}
      if (!ok) {
        input.focus();
        input.setSelectionRange(0, link.length);
        try { ok = document.execCommand('copy'); } catch {}
      }
      toast(ok ? '已复制邀请链接' : '复制失败，请长按链接手动复制');
    };
  });
}

$('#file-import').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !canEdit()) return;
  let d;
  try { d = JSON.parse(await file.text()); } catch { alert('这个文件不是有效的 JSON'); return; }
  const n = normalize(d);
  if (!n.people.length) { alert('文件里没有找到人员数据'); return; }
  if (!confirm(`导入 ${n.people.length} 人、${n.relations.length} 条关系？\n会覆盖现在的数据，并同步给所有人（可以在修改记录里找回）。`)) return;
  const op = { t: 'replace', data: n, desc: '导入数据' };
  pending.push(op);
  applyOp(state, op);
  selectedId = null; hideCard();
  sim.nodes.clear();
  layoutFresh(); render(); fitView();
  scheduleFlush();
  closeModal();
  toast('导入完成，正在同步');
});

/* ---------- toast ---------- */
const toastEl = $('#toast');
if (typeof toastEl.showPopover !== 'function') toastEl.removeAttribute('popover');
let toastTimer = 0;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  // 支持 popover 时放到最上层（盖过弹窗）；iPadOS 16 及更早没有 popover，就靠 .show 显示
  try { toastEl.hidePopover(); toastEl.showPopover(); } catch {}
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
    try { toastEl.hidePopover(); } catch {}
  }, 1900);
}

/* ---------- 头像预加载 ---------- */
const avatarCache = new Map();
function preloadAvatars() {
  for (const p of state.people) {
    if (!p.avatar || avatarCache.has(p.avatar) || p.avatar.startsWith('data:')) continue;
    const img = new Image();
    img.src = p.avatar;
    img.decode?.().catch(() => {});
    avatarCache.set(p.avatar, img);
  }
}

/* ---------- boot ---------- */
function init() {
  bindGraph();
  $('#btn-add').onclick = () => requireEdit(openNewMenu);
  $('#btn-people').onclick = () => openPeopleList('people');
  $('#btn-more').onclick = openMoreMenu;
  // iPad 上双指捏合只缩放关系图，不要缩放整个网页
  document.addEventListener('gesturestart', e => e.preventDefault());
  if (!$('#sync')) $('.topbar').insertAdjacentHTML('beforeend', '<button type="button" id="sync" class="sync busy">读取中…</button>');
  $('#sync').onclick = () => {
    if (!loaded && loadError) lockOut();
    else if (syncError === '令牌无效或已过期') lockOut('令牌无效或已过期，请重新输入');
    else if (syncError) { syncError = ''; flush(); }
  };
  $('#lock-ok').onclick = submitLock;
  $('#lock-token').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) submitLock(); });
  $('#zoom-in').onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.25); };
  $('#zoom-out').onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 0.8); };
  $('#zoom-fit').onclick = fitView;
  document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded) schedulePoll(400); });
  window.addEventListener('beforeunload', e => {
    if (pending.length || flushing) { e.preventDefault(); e.returnValue = ''; }
  });
  const invited = takeInviteFromUrl();
  // 页面已经开着、又在同一个标签里点了邀请链接：只有 # 后面变了，不会刷新
  window.addEventListener('hashchange', async () => {
    if (!takeInviteFromUrl()) return;
    if (!loaded) { initialLoad().then(() => { if (canEdit()) toast('已通过邀请链接进入'); }); return; }
    syncError = '';
    updateSyncStatus();
    try {
      const r = await ghGet();
      if (r && (isNewer(r) || !remote.sha)) { setRemote(r.data, r.sha); rebuildState({ overwritePositions: true }); }
      toast('已通过邀请链接进入');
    } catch (e) {
      if (accessDenied(e)) lockOut('邀请链接里的令牌无效或已过期');
    }
    updateSyncStatus();
    schedulePoll(POLL_EDIT);
  });
  updateStats();
  updateSyncStatus();
  initialLoad().then(() => {
    if (invited && canEdit()) toast('已通过邀请链接进入');
  });
}

init();
