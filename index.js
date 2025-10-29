// index.js
const express = require('express');
const bodyParser = require('body-parser');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');
const obfuscator = require('./obfuscator'); // ensure obfuscator.js is in same folder
const app = express();

// Basic middleware
app.use(bodyParser.json({ limit: '1mb' }));
app.use(morgan('combined'));

// Rate limiter - protects from trivial abuse
const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // 60 requests per minute per IP
});
app.use(limiter);

// Simple in-memory hidestore (demo only). Use Redis for production.
const hidestore = new Map();
// store: id => { code: string, expiresAt: number }

// Cleanup interval to prevent memory leak
setInterval(() => {
  const now = Date.now();
  for (const [id, rec] of hidestore.entries()) {
    if (rec.expiresAt <= now) hidestore.delete(id);
  }
}, 60 * 1000); // every minute

function storeHidden(code, ttlSecs = 300) {
  const id = uuidv4();
  const expiresAt = Date.now() + ttlSecs * 1000;
  hidestore.set(id, { code, expiresAt });
  // schedule eventual cleanup (defensive)
  setTimeout(() => hidestore.delete(id), ttlSecs * 1000 + 2000);
  return id;
}

function getHidden(id) {
  const rec = hidestore.get(id);
  if (!rec) return null;
  if (rec.expiresAt < Date.now()) {
    hidestore.delete(id);
    return null;
  }
  return rec.code;
}

// Health endpoint
app.get('/health', (req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

// POST /obfuscate
// body: { code: string, options: {...}, hide: boolean, ttlSecs: number }
app.post('/obfuscate', async (req, res) => {
  try {
    const body = req.body || {};
    const code = body.code;
    const options = body.options || {};
    const hide = Boolean(body.hide);
    const ttlSecs = Number(body.ttlSecs) || 300;

    if (!code || typeof code !== 'string') {
      return res.status(400).json({ error: 'missing code' });
    }

    // perform obfuscation (obfuscator.obfuscate returns a Promise)
    const obf = await obfuscator.obfuscate(code, options);

    if (hide) {
      const id = storeHidden(obf, ttlSecs);
      return res.json({ id, expiresIn: ttlSecs });
    } else {
      return res.json({ code: obf });
    }
  } catch (err) {
    console.error('obfuscate error:', err);
    return res.status(500).json({ error: 'internal error' });
  }
});

// GET /fetch/:id
// MUST include header X-Obf-Token: <id>
app.get('/fetch/:id', (req, res) => {
  const id = req.params.id;
  const header = req.header('X-Obf-Token');
  if (!header || header !== id) {
    return res.status(403).send('forbidden');
  }
  const code = getHidden(id);
  if (!code) return res.status(404).send('not found or expired');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.send(code);
});

// POST /fetch
// body: { id: "..." } and header X-Obf-Token: <id>
app.post('/fetch', (req, res) => {
  const id = (req.body && req.body.id) || '';
  const header = req.header('X-Obf-Token');
  if (!header || header !== id) {
    return res.status(403).json({ error: 'forbidden' });
  }
  const code = getHidden(id);
  if (!code) return res.status(404).json({ error: 'not found or expired' });
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.send(code);
});

// Optional: small ping endpoint to help external pings / keepalives
app.get('/ping', (req, res) => {
  res.json({ ok: true, uptimeMs: process.uptime() * 1000 });
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Obfuscation API listening on port ${PORT}`);
});
