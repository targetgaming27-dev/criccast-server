// CRIC CAST user tracking server (no dependencies, Node >= 18)
// Endpoints: POST /register, POST /heartbeat, POST /live,
//            GET /admin?key=ADMIN_KEY, GET /health
// Data is stored in users.json next to this file. NOTE: on hosts with an
// ephemeral filesystem (e.g. Railway free) the file resets on redeploy —
// attach a volume or a database later for permanent records.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 8080;
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const DATA_FILE = path.join(__dirname, 'users.json');

let users = {};
try { users = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { users = {}; }

function save() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(users, null, 1)); } catch (e) {}
}
function now() { return new Date().toISOString(); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtTime(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  } catch (e) { return iso; }
}
function upsert(body) {
  const id = String(body.deviceId || '').slice(0, 80);
  if (!id) return null;
  const u = users[id] || (users[id] = {
    deviceId: id, name: '', mobile: '', guest: false,
    firstSeen: now(), lastSeen: now(), appVersion: '',
    liveCount: 0, liveNow: false, lastLiveAt: null
  });
  if (body.name) u.name = String(body.name).slice(0, 60);
  if (body.mobile) u.mobile = String(body.mobile).slice(0, 15);
  if (typeof body.guest === 'boolean') u.guest = body.guest;
  if (body.appVersion) u.appVersion = String(body.appVersion).slice(0, 20);
  u.lastSeen = now();
  return u;
}
function readBody(req, cb) {
  let data = '';
  req.on('data', c => { data += c; if (data.length > 65536) req.destroy(); });
  req.on('end', () => {
    try { cb(JSON.parse(data || '{}')); } catch (e) { cb({}); }
  });
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (req.method === 'GET' && p === '/health') {
    const online = Object.values(users)
      .filter(u => Date.now() - new Date(u.lastSeen) < 3 * 60 * 1000).length;
    return json(res, 200, { ok: true, app: 'CRIC CAST', users: Object.keys(users).length, online });
  }

  if (req.method === 'POST' && (p === '/register' || p === '/heartbeat')) {
    return readBody(req, body => {
      const u = upsert(body);
      if (!u) return json(res, 400, { ok: false, error: 'deviceId chahiye' });
      save();
      json(res, 200, { ok: true });
    });
  }

  if (req.method === 'POST' && p === '/live') {
    return readBody(req, body => {
      const u = upsert(body);
      if (!u) return json(res, 400, { ok: false, error: 'deviceId chahiye' });
      if (body.event === 'started') {
        u.liveNow = true; u.liveCount = (u.liveCount || 0) + 1; u.lastLiveAt = now();
      } else if (body.event === 'stopped') {
        u.liveNow = false;
      }
      save();
      json(res, 200, { ok: true });
    });
  }

  if (req.method === 'GET' && p === '/admin') {
    if (!ADMIN_KEY || url.searchParams.get('key') !== ADMIN_KEY) {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<h2>403 — Admin key galat hai</h2>');
    }
    const list = Object.values(users)
      .sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen));
    const online = list.filter(u => Date.now() - new Date(u.lastSeen) < 3 * 60 * 1000).length;
    const liveNow = list.filter(u => u.liveNow).length;
    const rows = list.map(u => `<tr>
      <td>${esc(u.name || (u.guest ? 'Guest' : '-'))}${u.guest ? ' <span class="g">(Guest)</span>' : ''}</td>
      <td>${esc(u.mobile || '-')}</td>
      <td>${esc(fmtTime(u.firstSeen))}</td>
      <td>${esc(fmtTime(u.lastSeen))}</td>
      <td>${esc(u.appVersion || '-')}</td>
      <td>${u.liveCount || 0}${u.liveNow ? ' 🔴' : ''}</td>
    </tr>`).join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!DOCTYPE html><html lang="hi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CRIC CAST — Users</title>
<style>
body{font-family:system-ui,sans-serif;background:#1a0a2e;color:#fff;margin:0;padding:16px}
h1{color:#f0c14e;font-size:22px;margin:4px 0 12px}
.cards{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}
.card{background:#2e1650;border:1px solid #f0c14e55;border-radius:14px;padding:12px 18px}
.card b{font-size:26px;color:#f0c14e;display:block}
table{width:100%;border-collapse:collapse;background:#241040;border-radius:12px;overflow:hidden;font-size:14px}
th,td{padding:9px 10px;text-align:left;border-bottom:1px solid #ffffff1a}
th{color:#f0c14e}
.g{color:#cbb8e8;font-size:12px}
.wrap{overflow-x:auto}
</style></head><body>
<h1>🏏 CRIC CAST — यूज़र लिस्ट</h1>
<div class="cards">
  <div class="card"><b>${list.length}</b>कुल यूज़र</div>
  <div class="card"><b>${online}</b>अभी ऑनलाइन</div>
  <div class="card"><b>${liveNow}</b>अभी लाइव 🔴</div>
</div>
<div class="wrap"><table>
<tr><th>नाम</th><th>मोबाइल</th><th>पहली बार</th><th>आख़िरी बार</th><th>वर्शन</th><th>लाइव बार</th></tr>
${rows || '<tr><td colspan="6">अभी कोई यूज़र नहीं</td></tr>'}
</table></div>
<p style="color:#cbb8e8;font-size:12px">समय भारत (IST) के अनुसार है।</p>
</body></html>`);
  }

  if (req.method === 'GET' && p === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('CRIC CAST सर्वर चालू है 🏏');
  }

  json(res, 404, { ok: false, error: 'not found' });
});

server.listen(PORT, () => console.log('CRIC CAST server on port ' + PORT));
