import { makeHandler, json, err, html, esc, now, readJson, v, currentUser, rateLimit, rid, HttpError, clientIp, verifyTurnstile, log , emailEnabled, sendEmail } from './core.js';

const PLANS = {
  free: { name: 'Free', price: 0, limits: { forms: 2, monthly: 100, webhooks: false }, features: ['2 forms', '100 submissions a month', 'Spam filter and inbox', 'Email alerts', 'Automatic reply to the sender', 'CSV export'] },
  pro: { name: 'Pro', price: 199, popular: true, limits: { forms: 20, monthly: 2000, webhooks: true }, features: ['20 forms', '2,000 submissions a month', 'Webhooks (Zapier, Make, Sheets)', 'Custom thank-you page', 'Allowed-domain lock'] },
  business: { name: 'Business', price: 599, limits: { forms: 100, monthly: 20000, webhooks: true }, features: ['100 forms', '20,000 submissions a month', 'Everything in Pro', 'Best for agencies'] },
};
const lim = (plan) => PLANS[plan]?.limits || PLANS.free.limits;
const month = (ts = now()) => new Date(ts * 1000).toISOString().slice(0, 7);
const MAX_FIELDS = 40, MAX_VALUE = 5000;

async function auth(env, req) {
  const u = await currentUser(env, req);
  if (!u) throw new HttpError(401, 'Please log in');
  return u;
}
async function ownForm(env, u, id) {
  const f = await env.DB.prepare('SELECT * FROM forms WHERE id = ? AND user_id = ?').bind(id, u.id).first();
  if (!f) throw new HttpError(404, 'Form not found');
  return f;
}
async function ownerPlan(env, uid) {
  const u = await env.DB.prepare('SELECT plan, plan_expires FROM users WHERE id = ?').bind(uid).first();
  return u && u.plan !== 'free' && u.plan_expires > now() ? u.plan : 'free';
}
function formInput(b, plan) {
  const o = { name: v.str(b.name, 'Form name', 1, 80) };
  o.notify_email = b.notify_email ? v.email(b.notify_email) : null;
  o.redirect_url = b.redirect_url ? v.url(b.redirect_url, 'Thank-you page') : null;
  o.webhook_url = b.webhook_url ? v.url(b.webhook_url, 'Webhook') : null;
  if (o.webhook_url && !o.webhook_url.startsWith('https://')) throw new HttpError(400, 'Webhook must start with https://');
  if ((o.webhook_url || o.redirect_url || b.allowed_domains) && plan === 'free') throw new HttpError(402, 'Webhooks, thank-you pages and domain lock are on the Pro plan');
  o.allowed_domains = String(b.allowed_domains || '').toLowerCase().split(/[\s,]+/).map((d) => d.replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean).slice(0, 10).join(',') || null;
  o.autoreply = v.optStr(b.autoreply, 2000) || null;
  o.enabled = b.enabled === undefined ? 1 : b.enabled ? 1 : 0;
  return o;
}

// Parse any normal form post: urlencoded, multipart (files ignored) or JSON.
async function parseSubmission(req) {
  const ct = req.headers.get('content-type') || '';
  const len = Number(req.headers.get('content-length') || 0);
  if (len > 200000) throw new HttpError(413, 'Submission too large');
  let obj = {};
  if (ct.includes('application/json')) obj = await readJson(req, 200000);
  else if (ct.includes('multipart/form-data') || ct.includes('application/x-www-form-urlencoded')) {
    const fd = await req.formData();
    for (const [k, val] of fd.entries()) {
      if (typeof val !== 'string') continue; // files not stored
      obj[k] = k in obj ? [].concat(obj[k], val) : val;
    }
  } else throw new HttpError(415, 'Send the form as a normal HTML form post or JSON');
  const meta = {}, data = {};
  for (const [k, val] of Object.entries(obj).slice(0, MAX_FIELDS + 10)) {
    if (k.startsWith('_') || k === 'cf-turnstile-response') { meta[k] = val; continue; }
    if (Object.keys(data).length >= MAX_FIELDS) break;
    const s = Array.isArray(val) ? val.map(String).join(', ') : typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '');
    data[String(k).slice(0, 100)] = s.slice(0, MAX_VALUE);
  }
  return { data, meta };
}
const SPAM_WORDS = /\b(viagra|casino|crypto ?invest|seo services|backlinks|porn|loan offer)\b/i;
function looksSpam(data) {
  const text = Object.values(data).join(' ');
  const links = (text.match(/https?:\/\//g) || []).length;
  return SPAM_WORDS.test(text) || links > 3;
}
function wantsJson(req) {
  return (req.headers.get('accept') || '').includes('application/json') || (req.headers.get('content-type') || '').includes('application/json');
}
function cors(req) {
  const o = req.headers.get('origin');
  return o ? { 'access-control-allow-origin': o, vary: 'origin' } : {};
}
function safeRedirect(u) {
  try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.toString() : null; } catch { return null; }
}
const thanksHtml = (back) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Thank you</title><link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="/app.css"></head>
<body><main style="min-height:100vh;display:grid;place-items:center;padding:20px;text-align:center"><div class="card" style="max-width:440px;padding:36px"><div style="font-size:42px">✓</div><h1 style="font-size:26px">Thanks, your message was sent.</h1><p class="muted">The site owner will get back to you.</p>
${back ? `<a class="btn btn-primary" href="${esc(back)}">Go back</a>` : ''}<p class="small muted" style="margin-top:22px">Form handled by <a href="/">Formyard</a></p></div></main></body></html>`;

async function notify(env, f, data) {
  const jobs = [];
  if (f.notify_email && emailEnabled(env)) {
    const body = Object.entries(data).map(([k, x]) => `${k}: ${x}`).join('\n');
    const reply = Object.entries(data).find(([k, x]) => /e-?mail/i.test(k) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))?.[1];
    if (reply && f.autoreply) jobs.push(sendEmail(env, { fromName: f.name.replace(/[<>"\r\n]/g, '').slice(0, 60), to: reply, subject: `Thanks for contacting us`, text: `${f.autoreply}\n\n---\nYour message:\n${body}`, replyTo: f.notify_email }));
    jobs.push(sendEmail(env, { fromName: 'Formyard', to: f.notify_email, subject: `New submission: ${f.name}`, text: `${body}\n\nSee all submissions in your Formyard inbox: https://formyard.c2cv.com/app`, replyTo: reply }));
  }
  if (f.webhook_url && lim(await ownerPlan(env, f.user_id)).webhooks) {
    jobs.push(fetch(f.webhook_url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ form: { id: f.public_id, name: f.name }, data, submitted_at: new Date().toISOString() }) }));
  }
  const r = await Promise.allSettled(jobs);
  if (jobs.length) log({ msg: 'notify', form: f.id, sent: r.filter((x) => x.status === 'fulfilled' && (x.value === true || x.value?.ok)).length, total: jobs.length });
}

async function handleSubmit(req, env, ctx, pid) {
  const f = await env.DB.prepare('SELECT * FROM forms WHERE public_id = ?').bind(pid).first();
  const asJson = wantsJson(req);
  const fail = (status, msg) => asJson ? json({ ok: false, error: msg }, status, cors(req)) : html(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;text-align:center;padding:15vh 20px"><h1>Couldn't send</h1><p>${esc(msg)}</p><p><a href="javascript:history.back()">Go back</a></p>`, status);
  if (!f || !f.enabled) return fail(404, 'This form is not accepting submissions.');
  const origin = req.headers.get('origin') || req.headers.get('referer') || '';
  let host = '';
  try { host = new URL(origin).hostname.toLowerCase(); } catch {}
  if (f.allowed_domains) {
    const ok = f.allowed_domains.split(',').some((d) => host === d || host.endsWith('.' + d));
    if (!ok) return fail(403, 'This form only accepts submissions from its own website.');
  }
  const ip = clientIp(req);
  if (!(await rateLimit(env, `sub:${pid}:${ip}`, 15, 600))) return fail(429, 'Too many submissions. Please wait a few minutes.');
  const { data, meta } = await parseSubmission(req);
  if (meta._gotcha) return asJson ? json({ ok: true }, 200, cors(req)) : Response.redirect(new URL('/thanks', req.url).toString(), 303);
  if (!Object.keys(data).length) return fail(400, 'The form was empty.');
  if (env.TURNSTILE_SECRET && meta['cf-turnstile-response'] !== undefined && !(await verifyTurnstile(env, meta['cf-turnstile-response'], ip))) return fail(400, 'Bot check failed. Please try again.');
  const plan = await ownerPlan(env, f.user_id);
  const used = await env.DB.prepare(`INSERT INTO usage_monthly (user_id, month, count) VALUES (?, ?, 1) ON CONFLICT(user_id, month) DO UPDATE SET count = count + 1 RETURNING count`).bind(f.user_id, month()).first();
  if (used.count > lim(plan).monthly) return fail(429, 'This form has reached its monthly limit. Please contact the site owner another way.');
  const spam = looksSpam(data) ? 1 : 0;
  await env.DB.prepare('INSERT INTO submissions (form_id, data, origin, is_spam, created_at) VALUES (?, ?, ?, ?, ?)').bind(f.id, JSON.stringify(data), host || null, spam, now()).run();
  if (!spam) ctx.waitUntil(notify(env, f, data).catch((e) => log({ level: 'warn', msg: 'notify failed', e: e.message })));
  if (asJson) return json({ ok: true }, 200, cors(req));
  const next = (plan !== 'free' && (safeRedirect(meta._next) || f.redirect_url)) || null;
  return Response.redirect(next || new URL(`/thanks${host ? `?back=${encodeURIComponent(origin)}` : ''}`, req.url).toString(), 303);
}

function toCsv(rows) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r.data)))];
  const q = (s) => { s = String(s ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [['submitted_at', ...cols].map(q).join(','), ...rows.map((r) => [new Date(r.created_at * 1000).toISOString(), ...cols.map((c) => r.data[c])].map(q).join(','))].join('\n');
}

async function cleanup(env) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now() - 86400),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    env.DB.prepare('DELETE FROM submissions WHERE is_spam = 1 AND created_at < ?').bind(now() - 30 * 86400),
  ]);
}

async function route(req, env, url, ctx) {
  // Free plan allows only 5 cron triggers per account, so housekeeping runs on about 1 in 100 requests.
  if (Math.random() < 0.01 && ctx) ctx.waitUntil(cleanup(env).catch((e) => log({ level: 'warn', msg: 'cleanup failed', e: e.message })));
  const p = url.pathname, M = req.method;
  let m;
  if ((m = p.match(/^\/f\/([A-Za-z0-9]{6,20})$/))) {
    if (M === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors(req), 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, accept', 'access-control-max-age': '86400' } });
    if (M === 'POST') return handleSubmit(req, env, ctx, m[1]);
    return html('<body style="font-family:system-ui;text-align:center;padding:15vh 20px"><h1>Formyard endpoint</h1><p>Point your form\'s <code>action</code> here with <code>method="POST"</code>.</p>', 405);
  }
  if (p === '/thanks' && M === 'GET') return html(thanksHtml(safeRedirect(url.searchParams.get('back'))));
  if (!p.startsWith('/api/')) return null;

  if (p === '/api/overview' && M === 'GET') {
    const u = await auth(env, req);
    const forms = (await env.DB.prepare(`SELECT f.id, f.name, f.public_id, f.enabled, (SELECT COUNT(*) FROM submissions WHERE form_id = f.id AND is_spam = 0) total,
      (SELECT COUNT(*) FROM submissions WHERE form_id = f.id AND is_spam = 0 AND is_read = 0) unread, (SELECT MAX(created_at) FROM submissions WHERE form_id = f.id) last FROM forms f WHERE f.user_id = ? ORDER BY f.id`).bind(u.id).all()).results;
    const used = await env.DB.prepare('SELECT count FROM usage_monthly WHERE user_id = ? AND month = ?').bind(u.id, month()).first();
    const days = (await env.DB.prepare(`SELECT date(s.created_at, 'unixepoch') d, COUNT(*) c FROM submissions s JOIN forms f ON f.id = s.form_id WHERE f.user_id = ? AND s.is_spam = 0 AND s.created_at > ? GROUP BY d ORDER BY d`).bind(u.id, now() - 14 * 86400).all()).results;
    return json({ forms, used: used?.count || 0, limit: lim(u.plan).monthly, days });
  }
  if (p === '/api/forms' && M === 'GET') {
    const u = await auth(env, req);
    return json({ forms: (await env.DB.prepare('SELECT * FROM forms WHERE user_id = ? ORDER BY id').bind(u.id).all()).results, limits: lim(u.plan) });
  }
  if (p === '/api/forms' && M === 'POST') {
    const u = await auth(env, req);
    const c = await env.DB.prepare('SELECT COUNT(*) c FROM forms WHERE user_id = ?').bind(u.id).first();
    if (c.c >= lim(u.plan).forms) return err(402, `Your plan allows ${lim(u.plan).forms} forms. Upgrade to add more.`);
    const b = await readJson(req);
    if (!b.notify_email) b.notify_email = u.email;
    const d = formInput(b, u.plan);
    const row = await env.DB.prepare('INSERT INTO forms (user_id, public_id, name, notify_email, redirect_url, allowed_domains, webhook_url, autoreply, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *')
      .bind(u.id, rid(6), d.name, d.notify_email, d.redirect_url, d.allowed_domains, d.webhook_url, d.autoreply, d.enabled, now()).first();
    return json({ form: row }, 201);
  }
  if ((m = p.match(/^\/api\/forms\/(\d+)$/))) {
    const u = await auth(env, req);
    const f = await ownForm(env, u, Number(m[1]));
    if (M === 'GET') return json({ form: f, email_enabled: emailEnabled(env) });
    if (M === 'PATCH') {
      const d = formInput({ ...f, ...(await readJson(req)) }, u.plan);
      await env.DB.prepare('UPDATE forms SET name = ?, notify_email = ?, redirect_url = ?, allowed_domains = ?, webhook_url = ?, autoreply = ?, enabled = ? WHERE id = ?')
        .bind(d.name, d.notify_email, d.redirect_url, d.allowed_domains, d.webhook_url, d.autoreply, d.enabled, f.id).run();
      return json({ form: await ownForm(env, u, f.id) });
    }
    if (M === 'DELETE') {
      await env.DB.batch([env.DB.prepare('DELETE FROM submissions WHERE form_id = ?').bind(f.id), env.DB.prepare('DELETE FROM forms WHERE id = ?').bind(f.id)]);
      return json({ ok: true });
    }
  }
  if ((m = p.match(/^\/api\/forms\/(\d+)\/submissions$/)) && M === 'GET') {
    const u = await auth(env, req);
    const f = await ownForm(env, u, Number(m[1]));
    const spam = url.searchParams.get('spam') === '1' ? 1 : 0;
    const rows = (await env.DB.prepare('SELECT * FROM submissions WHERE form_id = ? AND is_spam = ? ORDER BY created_at DESC LIMIT 500').bind(f.id, spam).all()).results;
    return json({ submissions: rows.map((r) => ({ ...r, data: JSON.parse(r.data) })) });
  }
  if ((m = p.match(/^\/api\/forms\/(\d+)\/export\.csv$/)) && M === 'GET') {
    const u = await auth(env, req);
    const f = await ownForm(env, u, Number(m[1]));
    const rows = (await env.DB.prepare('SELECT data, created_at FROM submissions WHERE form_id = ? AND is_spam = 0 ORDER BY created_at DESC LIMIT 20000').bind(f.id).all()).results.map((r) => ({ ...r, data: JSON.parse(r.data) }));
    return new Response(toCsv(rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${f.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-submissions.csv"` } });
  }
  if ((m = p.match(/^\/api\/forms\/(\d+)\/read-all$/)) && M === 'POST') {
    const u = await auth(env, req);
    const f = await ownForm(env, u, Number(m[1]));
    await env.DB.prepare('UPDATE submissions SET is_read = 1 WHERE form_id = ?').bind(f.id).run();
    return json({ ok: true });
  }
  if ((m = p.match(/^\/api\/submissions\/(\d+)$/))) {
    const u = await auth(env, req);
    const s = await env.DB.prepare('SELECT s.* FROM submissions s JOIN forms f ON f.id = s.form_id WHERE s.id = ? AND f.user_id = ?').bind(Number(m[1]), u.id).first();
    if (!s) return err(404, 'Submission not found');
    if (M === 'PATCH') {
      const b = await readJson(req);
      await env.DB.prepare('UPDATE submissions SET is_read = ?, is_spam = ? WHERE id = ?').bind(b.is_read === undefined ? s.is_read : b.is_read ? 1 : 0, b.is_spam === undefined ? s.is_spam : b.is_spam ? 1 : 0, s.id).run();
      return json({ ok: true });
    }
    if (M === 'DELETE') { await env.DB.prepare('DELETE FROM submissions WHERE id = ?').bind(s.id).run(); return json({ ok: true }); }
  }
  return null;
}

export default makeHandler({
  name: 'Formyard',
  PLANS,
  route,
  scheduled: (event, env) => cleanup(env),
  async usage(env, u) {
    const c = await env.DB.prepare('SELECT COUNT(*) c FROM forms WHERE user_id = ?').bind(u.id).first();
    const used = await env.DB.prepare('SELECT count FROM usage_monthly WHERE user_id = ? AND month = ?').bind(u.id, month()).first();
    return [{ label: 'Forms', used: c.c, limit: lim(u.plan).forms }, { label: 'Submissions this month', used: used?.count || 0, limit: lim(u.plan).monthly }];
  },
  async adminStats(env) {
    const c = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM forms) f, (SELECT COUNT(*) FROM submissions WHERE created_at > ?) s, (SELECT COUNT(*) FROM submissions WHERE is_spam = 1 AND created_at > ?) sp`).bind(now() - 86400, now() - 86400).first();
    return [{ label: 'Forms', value: c.f }, { label: 'Submissions 24h', value: c.s }, { label: 'Spam caught 24h', value: c.sp }];
  },
  async deleteUserData(env, uid) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM submissions WHERE form_id IN (SELECT id FROM forms WHERE user_id = ?)').bind(uid),
      env.DB.prepare('DELETE FROM forms WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM usage_monthly WHERE user_id = ?').bind(uid),
    ]);
  },
});
