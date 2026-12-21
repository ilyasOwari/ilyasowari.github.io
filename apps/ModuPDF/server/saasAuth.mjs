// SaaS license/session & daily quota enforcement (stateless HMAC tokens + rate limiting).
import crypto from 'node:crypto';

export const PLAN_RULES = {
  free: { dailyExport: 5, dailyOcr: 10, features: { docx: false, batchOcr: false } },
  pro: { dailyExport: 500, dailyOcr: 1000, features: { docx: true, batchOcr: true } },
  admin: { dailyExport: 100000, dailyOcr: 100000, features: { docx: true, batchOcr: true } },
};

const dayKey = () => new Date().toISOString().slice(0, 10);

function b64Url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function unb64Url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export class SaasAuthStore {
  constructor({
    secret = process.env.SAAS_SECRET || crypto.randomBytes(32).toString('hex'),
    requireAuth = true,
    keys = null,
    tokenTtlSec = 7 * 86400,
    maxFailedAttempts = 10,
    lockoutMs = 10 * 60 * 1000,
  } = {}) {
    this.secret = secret;
    this.requireAuth = requireAuth;
    this.tokenTtlSec = tokenTtlSec;
    this.maxFailedAttempts = maxFailedAttempts;
    this.lockoutMs = lockoutMs;
    this.keys = new Map();
    this.usage = new Map(); // `${subject}:${day}` -> { export, ocr }
    this.failed = new Map(); // ip -> { count, resetAt }

    if (Array.isArray(keys)) {
      for (const k of keys) if (k && k.key) this.addKey(k.key, k);
    } else if (keys && typeof keys === 'object') {
      for (const [k, v] of Object.entries(keys)) this.addKey(k, v);
    }
    if (process.env.SAAS_ADMIN_KEY) {
      this.addKey(process.env.SAAS_ADMIN_KEY, { plan: 'admin', label: 'Admin' });
    }
  }

  addKey(rawKey, { plan = 'pro', label = 'User' } = {}) {
    const hash = crypto.createHash('sha256').update(String(rawKey)).digest('hex');
    this.keys.set(hash, { plan: PLAN_RULES[plan] ? plan : 'free', label, id: hash.slice(0, 12) });
  }

  signToken(payload) {
    const exp = Math.floor(Date.now() / 1000) + this.tokenTtlSec;
    const data = b64Url(JSON.stringify({ ...payload, exp }));
    const sig = b64Url(crypto.createHmac('sha256', this.secret).update(data).digest());
    return `${data}.${sig}`;
  }

  verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const data = token.slice(0, dot), sig = token.slice(dot + 1);
    const expected = b64Url(crypto.createHmac('sha256', this.secret).update(data).digest());
    const ab = Buffer.from(sig), bb = Buffer.from(expected);
    if (ab.length !== bb.length || !crypto.timingSafeEqual(ab, bb)) return null;
    try {
      const obj = JSON.parse(unb64Url(data).toString('utf8'));
      if (!obj || typeof obj !== 'object' || obj.exp < Math.floor(Date.now() / 1000)) return null;
      return obj;
    } catch {
      return null;
    }
  }

  checkRateLimit(ip) {
    const rec = this.failed.get(ip);
    if (!rec) return { ok: true };
    if (Date.now() > rec.resetAt) { this.failed.delete(ip); return { ok: true }; }
    return { ok: rec.count < this.maxFailedAttempts };
  }

  recordFailure(ip) {
    const now = Date.now();
    const rec = this.failed.get(ip);
    if (!rec || now > rec.resetAt) {
      this.failed.set(ip, { count: 1, resetAt: now + this.lockoutMs });
    } else {
      rec.count++;
    }
  }

  authenticate(rawKey, ip = 'local') {
    if (!this.checkRateLimit(ip).ok) return { ok: false, status: 429, error: 'rate_limited' };
    const hash = crypto.createHash('sha256').update(String(rawKey || '')).digest('hex');
    const rec = this.keys.get(hash);
    if (!rec) {
      this.recordFailure(ip);
      return { ok: false, status: 401, error: 'invalid_key' };
    }
    this.failed.delete(ip);
    const token = this.signToken({ sub: rec.id, plan: rec.plan, label: rec.label });
    return { ok: true, token, session: this.sessionInfo({ sub: rec.id, plan: rec.plan, label: rec.label }, ip) };
  }

  getUsage(subject) {
    const k = `${subject}:${dayKey()}`;
    let u = this.usage.get(k);
    if (!u) { u = { export: 0, ocr: 0 }; this.usage.set(k, u); }
    return u;
  }

  sessionInfo(claims, ip = 'local') {
    const authenticated = !!claims;
    const plan = authenticated ? (claims.plan || 'free') : (this.requireAuth ? 'guest' : 'free');
    const rules = PLAN_RULES[plan] || { dailyExport: 0, dailyOcr: 0, features: { docx: false, batchOcr: false } };
    const subject = authenticated ? claims.sub : `anon:${ip}`;
    const used = this.getUsage(subject);
    return {
      authenticated,
      requireAuth: this.requireAuth,
      plan,
      label: claims?.label || null,
      features: { ...rules.features },
      remaining: {
        export: Math.max(0, rules.dailyExport - used.export),
        ocr: Math.max(0, rules.dailyOcr - used.ocr),
      },
    };
  }

  authorizeAction(claims, ip, action) {
    if (this.requireAuth && !claims) return { allowed: false, status: 401, error: 'auth_required' };
    const info = this.sessionInfo(claims, ip);
    if (action === 'export_docx' && !info.features.docx) {
      return { allowed: false, status: 403, error: 'feature_locked', session: info };
    }
    const bucket = action === 'ocr' ? 'ocr' : 'export';
    if (info.remaining[bucket] <= 0) {
      return { allowed: false, status: 429, error: 'quota_exceeded', session: info };
    }
    const subject = claims ? claims.sub : `anon:${ip}`;
    this.getUsage(subject)[bucket] += 1;
    return { allowed: true, status: 200, session: this.sessionInfo(claims, ip) };
  }
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}
