'use strict';
// เว็บเช็คชื่อแก๊งด้วยรูปภาพ — ล็อคอิน Discord — ไม่ต้องลงแพ็กเกจเพิ่ม (Node 18+)

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const CONFIG_FILE = process.env.CONFIG_FILE || path.join(ROOT, 'config.js');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const IMG_DIR = path.join(DATA_DIR, 'img');
const DB_FILE = path.join(DATA_DIR, 'db.json');

let config;
try {
  config = require(CONFIG_FILE);
} catch (e) {
  console.error('ไม่พบหรืออ่าน config.js ไม่ได้: ' + e.message);
  console.error('คัดลอก config.example.js เป็น config.js แล้วตั้งค่าก่อนครับ');
  process.exit(1);
}

const D = config.discord || {};
const GANGS = config.gangs || {};
const TZ = config.timezone || 'Asia/Bangkok';
const MAX_BYTES = (config.maxImageMB || 5) * 1024 * 1024;
const PUBLIC = String(config.publicUrl || '').replace(/\/$/, '');
const ORIGIN = new URL(PUBLIC).origin;
const SECURE = PUBLIC.startsWith('https://');
const REDIRECT = PUBLIC + '/auth/callback';
const UA = 'DiscordBot (gang-attendance-web, 1.0)';
const SESSION_TTL = 7 * 86400;

fs.mkdirSync(IMG_DIR, { recursive: true });

/* ------------------------------------------------------------ ฐานข้อมูล (ไฟล์ JSON) */

let db = { users: {}, rounds: [], checks: [], sessions: {}, nextRound: 1, nextCheck: 1 };
try {
  db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
} catch (_) { /* เริ่มใหม่ */ }

let saveTimer = null;
function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
function save() {
  if (!saveTimer) saveTimer = setTimeout(flush, 200);
}
process.on('SIGINT', () => { flush(); process.exit(0); });
process.on('SIGTERM', () => { flush(); process.exit(0); });

/* ------------------------------------------------------------ ตัวช่วย */

const now = () => Math.floor(Date.now() / 1000);
const rid = n => crypto.randomBytes(n).toString('hex');
const fmtTime = ts => new Date(ts * 1000).toLocaleString('en-GB', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' });

function send(res, code, ctype, body, headers) {
  res.writeHead(code, Object.assign({ 'Content-Type': ctype }, headers || {}));
  res.end(body);
}
const json = (res, code, obj, headers) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(obj), headers);
const redirect = (res, url, headers) => { res.writeHead(302, Object.assign({ Location: url }, headers || {})); res.end(); };
const msgPage = (res, code, msg) => send(res, code, 'text/html; charset=utf-8',
  '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<body style="background:#0f1115;color:#e8eaee;font-family:sans-serif;text-align:center;padding-top:20vh">' +
  '<h2>' + msg + '</h2><p><a style="color:#5b8cff" href="/">กลับหน้าแรก</a></p></body>');

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0, big = false;
    req.on('data', c => {
      n += c.length;
      if (n > limit) { big = true; return; }
      if (!big) chunks.push(c);
    });
    req.on('end', () => big ? reject(Object.assign(new Error('ไฟล์ใหญ่เกินไป'), { status: 413 })) : resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const b = await readBody(req, 20 * 1024);
  try { return JSON.parse(b.toString('utf8') || '{}'); } catch (_) { return {}; }
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/* ------------------------------------------------------------ session / สิทธิ์ */

function getSession(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)ga=([0-9a-f]+)/);
  if (!m) return null;
  const s = db.sessions[m[1]];
  if (s && s.exp > now()) { s.token = m[1]; return s; }
  if (s) { delete db.sessions[m[1]]; save(); }
  return null;
}

const cookie = (token, maxAge) =>
  `ga=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`;

function computePerms(userId, roles) {
  const set = new Set(roles || []);
  const all = (D.adminUsers || []).includes(userId) || (D.adminRoles || []).some(r => set.has(r));
  const member = [], lead = [];
  for (const [key, g] of Object.entries(GANGS)) {
    if (g.roleId && set.has(g.roleId)) member.push(key);
    if (all || (g.leaderRoleId && set.has(g.leaderRoleId))) lead.push(key);
  }
  return { all, member, lead, ok: member.length > 0 || lead.length > 0 };
}

/* ------------------------------------------------------------ รอบเช็คชื่อ */

const roundById = id => db.rounds.find(r => r.id === id);
const isOpen = r => !r.closedAt && (!r.closesAt || r.closesAt > now());

function openRound(gang) {
  for (let i = db.rounds.length - 1; i >= 0; i--) {
    const r = db.rounds[i];
    if (r.gang === gang && isOpen(r)) return r;
  }
  return null;
}

const pubRound = r => ({ id: r.id, gang: r.gang, title: r.title, openedAt: r.openedAt, closesAt: r.closesAt || null, closedAt: r.closedAt || null, open: isOpen(r) });

/* ------------------------------------------------------------ รายชื่อสมาชิก (ใช้หาคน "ไม่มา") */

let botCache = { t: 0, members: null };
async function guildMembers() {
  if (!D.botToken || !D.guildId) return null;
  if (botCache.members && Date.now() - botCache.t < 300000) return botCache.members;
  const all = [];
  let after = '0';
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`https://discord.com/api/v10/guilds/${D.guildId}/members?limit=1000&after=${after}`, {
      headers: { Authorization: 'Bot ' + D.botToken, 'User-Agent': UA },
    });
    if (!r.ok) { console.error('[roster] Discord ตอบ', r.status); return botCache.members; }
    const page = await r.json();
    all.push(...page);
    if (page.length < 1000) break;
    after = page[page.length - 1].user.id;
  }
  botCache = { t: Date.now(), members: all };
  return all;
}

async function roster(gangKey) {
  const g = GANGS[gangKey];
  const map = new Map();
  let source = 'login';
  let ms = null;
  try { ms = await guildMembers(); } catch (e) { console.error('[roster]', e.message); }
  if (ms && g.roleId) {
    source = 'bot';
    for (const m of ms) {
      if (m.user.bot || !(m.roles || []).includes(g.roleId)) continue;
      map.set(m.user.id, m.nick || m.user.global_name || m.user.username);
    }
  } else {
    for (const u of Object.values(db.users)) {
      if ((u.gangs || []).includes(gangKey)) map.set(u.id, u.name);
    }
  }
  return { map, source };
}

/* ------------------------------------------------------------ Discord webhook */

async function webhook(gangKey, embed, imgFile) {
  const g = GANGS[gangKey];
  const url = (g && g.webhook) || D.webhook;
  if (!url) return;
  embed.color = (g && g.color) || 3447003;
  embed.footer = { text: 'แก๊ง: ' + (g ? g.label : gangKey) };
  embed.timestamp = new Date().toISOString();
  try {
    const payload = { username: config.botName || 'ระบบเช็คชื่อแก๊ง', embeds: [embed] };
    if (imgFile) {
      embed.image = { url: 'attachment://' + imgFile };
      const fd = new FormData();
      fd.append('payload_json', JSON.stringify(payload));
      fd.append('files[0]', new Blob([fs.readFileSync(path.join(IMG_DIR, imgFile))], { type: 'image/jpeg' }), imgFile);
      await fetch(url, { method: 'POST', body: fd });
    } else {
      await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    }
  } catch (e) {
    console.error('[webhook]', e.message);
  }
}

async function finalizeRound(r) {
  if (!r.closedAt) r.closedAt = now();
  save();
  const { map } = await roster(r.gang);
  const checks = db.checks.filter(c => c.round === r.id);
  const present = new Set(checks.map(c => c.userId));
  for (const c of checks) if (!map.has(c.userId)) map.set(c.userId, c.name);
  const absent = [...map].filter(([id]) => !present.has(id)).map(([, n]) => n);
  webhook(r.gang, {
    title: '🔒 ปิดรอบเช็คชื่อ',
    fields: [
      { name: 'รอบ', value: r.title },
      { name: 'มา', value: `${present.size}/${map.size}`, inline: true },
      { name: 'ไม่มา', value: absent.length ? absent.join(', ').slice(0, 1000) : '-' },
    ],
  });
}

// ปิดรอบที่หมดเวลาอัตโนมัติ
setInterval(() => {
  for (const r of db.rounds) {
    if (!r.closedAt && r.closesAt && r.closesAt <= now()) {
      r.closedAt = r.closesAt;
      finalizeRound(r).catch(e => console.error('[finalize]', e.message));
    }
  }
}, 30000);

/* ------------------------------------------------------------ ล็อคอิน Discord */

const states = new Map(); // state -> หมดอายุ

function startLogin(res) {
  if (!D.clientId || !D.clientSecret) return msgPage(res, 500, 'ยังไม่ได้ตั้งค่า Discord Login ใน config.js');
  for (const [k, exp] of states) if (exp < now()) states.delete(k);
  const state = rid(16);
  states.set(state, now() + 600);
  const url = 'https://discord.com/oauth2/authorize?' + new URLSearchParams({
    client_id: D.clientId, redirect_uri: REDIRECT, response_type: 'code',
    scope: 'identify guilds.members.read', state,
  });
  redirect(res, url);
}

async function finishLogin(res, q) {
  const state = q.get('state'), code = q.get('code');
  if (!state || !states.has(state) || states.get(state) < now()) return msgPage(res, 400, 'ลิงก์หมดอายุ กรุณาเข้าสู่ระบบใหม่');
  states.delete(state);
  if (!code) return msgPage(res, 400, 'ยกเลิกการเข้าสู่ระบบ');

  const tr = await fetch('https://discord.com/api/v10/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: new URLSearchParams({
      client_id: D.clientId, client_secret: D.clientSecret,
      grant_type: 'authorization_code', code, redirect_uri: REDIRECT,
    }),
  });
  if (!tr.ok) return msgPage(res, 400, 'เข้าสู่ระบบ Discord ไม่สำเร็จ');
  const tok = await tr.json();
  const auth = { Authorization: 'Bearer ' + tok.access_token, 'User-Agent': UA };

  const ur = await fetch('https://discord.com/api/v10/users/@me', { headers: auth });
  if (!ur.ok) return msgPage(res, 400, 'อ่านข้อมูลผู้ใช้ Discord ไม่ได้');
  const user = await ur.json();

  let roles = [], nick = null;
  if (D.guildId) {
    const mr = await fetch(`https://discord.com/api/v10/users/@me/guilds/${D.guildId}/member`, { headers: auth });
    if (mr.ok) {
      const m = await mr.json();
      roles = m.roles || [];
      nick = m.nick;
    }
  }

  const perms = computePerms(user.id, roles);
  if (!perms.ok) return msgPage(res, 403, 'คุณไม่มีสิทธิ์เข้าใช้งานหน้านี้ (ไม่มียศแก๊งใน Discord)');

  const name = nick || user.global_name || user.username;
  db.users[user.id] = { id: user.id, name, gangs: perms.member, seen: now() };

  const token = rid(24);
  db.sessions[token] = { id: user.id, name, member: perms.member, lead: perms.lead, all: perms.all, exp: now() + SESSION_TTL };
  save();
  redirect(res, '/', { 'Set-Cookie': cookie(token, SESSION_TTL) });
}

/* ------------------------------------------------------------ API */

function needGang(s, key, needLead) {
  const g = GANGS[key];
  if (!g) throw new HttpError(404, 'ไม่พบแก๊ง');
  const lead = s.lead.includes(key), member = s.member.includes(key);
  if (needLead ? !lead : !(lead || member)) throw new HttpError(403, 'ไม่มีสิทธิ์');
  return { g, lead, member };
}

async function api(req, res, p, q, s) {
  const method = req.method;
  let m;

  if (p === '/api/me' && method === 'GET') {
    const keys = [...new Set([...s.member, ...s.lead])];
    return json(res, 200, {
      user: { id: s.id, name: s.name },
      gangs: keys.map(k => ({ key: k, label: GANGS[k].label, member: s.member.includes(k), lead: s.lead.includes(k) })),
    });
  }

  if ((m = p.match(/^\/api\/gang\/([\w-]+)$/)) && method === 'GET') {
    const key = m[1];
    const { lead, member } = needGang(s, key, false);
    const open = openRound(key);
    const mine = open ? db.checks.find(c => c.round === open.id && c.userId === s.id) : null;
    const history = db.checks
      .filter(c => c.userId === s.id && (roundById(c.round) || {}).gang === key)
      .slice(-10).reverse()
      .map(c => ({ title: roundById(c.round).title, ts: c.ts }));
    const out = {
      gang: { key, label: GANGS[key].label }, member, lead,
      open: open ? pubRound(open) : null,
      mine: mine ? { ts: mine.ts, img: mine.img } : null,
      history,
    };
    if (lead) {
      out.rounds = db.rounds.filter(r => r.gang === key).slice(-30).reverse().map(r => {
        const o = pubRound(r);
        o.present = db.checks.filter(c => c.round === r.id).length;
        return o;
      });
    }
    return json(res, 200, out);
  }

  if (p === '/api/rounds' && method === 'POST') {
    const b = await readJson(req);
    const key = String(b.gang || '');
    needGang(s, key, true);
    if (openRound(key)) throw new HttpError(409, 'มีรอบที่เปิดอยู่แล้ว ปิดรอบเดิมก่อน');
    const minutes = Math.max(0, Math.min(1440, parseInt(b.minutes, 10) || 0));
    const t = now();
    const title = String(b.title || '').trim().slice(0, 100) || ('เช็คชื่อ ' + fmtTime(t));
    const r = { id: db.nextRound++, gang: key, title, openedBy: s.id, openedAt: t, closesAt: minutes ? t + minutes * 60 : null, closedAt: null };
    db.rounds.push(r);
    save();
    webhook(key, {
      title: '📢 เปิดรอบเช็คชื่อ',
      fields: [
        { name: 'รอบ', value: title, inline: true },
        { name: 'เปิดโดย', value: s.name, inline: true },
        { name: 'ปิดรับ', value: r.closesAt ? fmtTime(r.closesAt) : 'จนกว่าหัวหน้าจะปิดรอบ' },
      ],
    });
    return json(res, 200, { ok: true, round: pubRound(r) });
  }

  if ((m = p.match(/^\/api\/rounds\/(\d+)\/close$/)) && method === 'POST') {
    const r = roundById(+m[1]);
    if (!r) throw new HttpError(404, 'ไม่พบรอบ');
    needGang(s, r.gang, true);
    if (!isOpen(r)) throw new HttpError(409, 'รอบนี้ปิดไปแล้ว');
    await finalizeRound(r);
    return json(res, 200, { ok: true });
  }

  if ((m = p.match(/^\/api\/round\/(\d+)$/)) && method === 'GET') {
    const r = roundById(+m[1]);
    if (!r) throw new HttpError(404, 'ไม่พบรอบ');
    needGang(s, r.gang, true);
    const { map, source } = await roster(r.gang);
    const checks = db.checks.filter(c => c.round === r.id);
    const byUser = new Map(checks.map(c => [c.userId, c]));
    for (const c of checks) if (!map.has(c.userId)) map.set(c.userId, c.name);
    const rows = [...map].map(([id, name]) => {
      const c = byUser.get(id);
      return { userId: id, name, present: !!c, ts: c ? c.ts : null, img: c ? c.img : null, checkId: c ? c.id : null };
    }).sort((a, b) => a.name.localeCompare(b.name, 'th'));
    return json(res, 200, { round: pubRound(r), rows, present: checks.length, total: rows.length, source });
  }

  if (p === '/api/checkin' && method === 'POST') {
    const r = roundById(parseInt(q.get('round'), 10));
    if (!r) throw new HttpError(404, 'ไม่พบรอบ');
    if (!s.member.includes(r.gang)) throw new HttpError(403, 'คุณไม่ได้เป็นสมาชิกแก๊งนี้');
    if (!isOpen(r)) throw new HttpError(409, 'รอบนี้ปิดแล้ว');

    const buf = await readBody(req, MAX_BYTES);
    if (buf.length < 100 || !(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) {
      throw new HttpError(400, 'ไฟล์ต้องเป็นรูป JPEG');
    }
    if (!isOpen(r)) throw new HttpError(409, 'รอบนี้ปิดแล้ว');

    const file = rid(16) + '.jpg';
    fs.writeFileSync(path.join(IMG_DIR, file), buf);

    const t = now();
    let c = db.checks.find(x => x.round === r.id && x.userId === s.id);
    if (c) {
      try { fs.unlinkSync(path.join(IMG_DIR, c.img)); } catch (_) { /* ไม่มีไฟล์เก่า */ }
      c.img = file; c.ts = t; c.name = s.name;
    } else {
      c = { id: db.nextCheck++, round: r.id, userId: s.id, name: s.name, img: file, ts: t };
      db.checks.push(c);
    }
    save();

    const total = (await roster(r.gang)).map.size;
    const count = db.checks.filter(x => x.round === r.id).length;
    webhook(r.gang, {
      title: '✅ เช็คชื่อ',
      fields: [
        { name: 'ชื่อ', value: s.name, inline: true },
        { name: 'รอบ', value: r.title, inline: true },
        { name: 'มาแล้ว', value: `${count}/${Math.max(total, count)}`, inline: true },
      ],
    }, file);
    return json(res, 200, { ok: true, ts: t });
  }

  if ((m = p.match(/^\/api\/checks\/(\d+)\/remove$/)) && method === 'POST') {
    const c = db.checks.find(x => x.id === +m[1]);
    if (!c) throw new HttpError(404, 'ไม่พบรายการ');
    needGang(s, roundById(c.round).gang, true);
    try { fs.unlinkSync(path.join(IMG_DIR, c.img)); } catch (_) { /* ไม่มีไฟล์ */ }
    db.checks = db.checks.filter(x => x.id !== c.id);
    save();
    return json(res, 200, { ok: true });
  }

  throw new HttpError(404, 'ไม่พบ');
}

/* ------------------------------------------------------------ เส้นทางหลัก */

const INDEX = path.join(ROOT, 'index.html');

async function route(req, res) {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname, q = u.searchParams;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');

  if (req.method === 'POST') {
    const o = req.headers.origin;
    if (o && o !== ORIGIN) return json(res, 403, { error: 'origin ไม่ถูกต้อง' });
  }

  if (p === '/' && req.method === 'GET') {
    return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(INDEX));
  }
  if (p === '/login') return startLogin(res);
  if (p === '/auth/callback') return finishLogin(res, q);
  if (p === '/logout') {
    const s = getSession(req);
    if (s) { delete db.sessions[s.token]; save(); }
    return redirect(res, '/', { 'Set-Cookie': cookie('', 0) });
  }

  const s = getSession(req);
  if (!s) return json(res, 401, { error: 'unauthorized' });

  // รูปภาพ: เจ้าของรูป หรือหัวหน้าแก๊งเท่านั้น
  const im = p.match(/^\/img\/([0-9a-f]{32}\.jpg)$/);
  if (im) {
    const c = db.checks.find(x => x.img === im[1]);
    const r = c && roundById(c.round);
    if (!r || !(c.userId === s.id || s.lead.includes(r.gang))) return json(res, 403, { error: 'ไม่มีสิทธิ์' });
    try {
      return send(res, 200, 'image/jpeg', fs.readFileSync(path.join(IMG_DIR, im[1])), { 'Cache-Control': 'private, max-age=3600' });
    } catch (_) {
      return json(res, 404, { error: 'ไม่พบรูป' });
    }
  }

  if (p.startsWith('/api/')) return api(req, res, p, q, s);
  return json(res, 404, { error: 'ไม่พบ' });
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) json(res, status, { error: status === 500 ? 'เซิร์ฟเวอร์ผิดพลาด' : e.message });
    else res.end();
  }
});

// ล้าง session ที่หมดอายุตอนเริ่ม
for (const [t, s] of Object.entries(db.sessions)) if (s.exp <= now()) delete db.sessions[t];

server.listen(config.port || 3000, () => {
  console.log(`เว็บเช็คชื่อพร้อมแล้ว: ${PUBLIC}  (พอร์ต ${config.port || 3000})`);
  if (!D.clientId) console.log('คำเตือน: ยังไม่ได้ตั้งค่า Discord Login ใน config.js');
  if (!D.botToken) console.log('หมายเหตุ: ไม่มี botToken — รายชื่อ "ไม่มา" จะมาจากคนที่เคยล็อคอินเข้าเว็บเท่านั้น');
});
