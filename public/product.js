window.PRODUCT = {
  name: 'Formyard',
  logo: '<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#14b8a6"/><rect x="8" y="9" width="16" height="4" rx="2" fill="#fff"/><rect x="8" y="16" width="16" height="4" rx="2" fill="#fff" opacity=".7"/><rect x="8" y="23" width="9" height="3" rx="1.5" fill="#0b1f1d"/></svg>',
  authArt: { title: 'Working contact forms for any website. No server needed.', points: ['Point your form at one link and you are done', 'Spam filtered, every message saved in your inbox', 'Email alerts, webhooks and CSV export'] },
  nav: [
    { id: 'overview', label: 'Overview', icon: 'home' },
    { id: 'forms', label: 'Forms', icon: 'inbox' },
  ],
  views: {},
};
(() => {
  const V = window.PRODUCT.views;
  const endpoint = (f) => `${location.origin}/f/${f.public_id}`;

  V.overview = async (el, A) => {
    el.innerHTML = `<div class="topbar"><h1>Overview</h1></div>${A.skeleton(4)}`;
    const d = await A.api('/api/overview');
    const total = d.forms.reduce((a, f) => a + f.total, 0), unread = d.forms.reduce((a, f) => a + f.unread, 0);
    const steps = [
      { label: 'Create a form', done: d.forms.length > 0, href: '#/app/forms' },
      { label: 'Paste the link into your website', done: total > 0, href: d.forms[0] ? `#/app/form/${d.forms[0].id}` : '#/app/forms' },
      { label: 'Get your first submission', done: total > 0, href: d.forms[0] ? `#/app/form/${d.forms[0].id}` : '#/app/forms' },
    ];
    const n = steps.filter((s) => s.done).length;
    const max = Math.max(1, ...d.days.map((x) => x.c));
    const days = Array.from({ length: 14 }, (_, i) => { const dt = new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10); return { d: dt, c: d.days.find((x) => x.d === dt)?.c || 0 }; });
    el.innerHTML = `<div class="topbar"><h1>Hi ${A.esc(A.me.name.split(' ')[0])}</h1><div class="spacer"></div><a class="btn btn-primary" href="#/app/forms/new">+ New form</a></div>
      ${n < 3 ? `<div class="card" style="margin-bottom:18px"><div class="row"><h3 style="margin:0">Get set up</h3><span class="muted small">${n} of 3 done</span></div><div class="progress" style="margin:12px 0"><i style="width:${(n / 3) * 100}%"></i></div>
        ${steps.map((s) => `<a class="check ${s.done ? 'done' : ''}" href="${s.href}" style="color:inherit;text-decoration:none"><span class="box">${s.done ? '✓' : ''}</span><span>${s.label}</span></a>`).join('')}</div>` : ''}
      <div class="grid g4" style="margin-bottom:18px"><div class="card stat"><div class="k">Forms</div><div class="v">${d.forms.length}</div></div><div class="card stat"><div class="k">Submissions</div><div class="v">${total}</div></div>
        <div class="card stat"><div class="k">Unread</div><div class="v" style="color:var(--brand)">${unread}</div></div><div class="card stat"><div class="k">This month</div><div class="v">${d.used}<span class="small muted" style="font-weight:500"> / ${d.limit}</span></div></div></div>
      <div class="grid g2"><div class="card"><h3>Last 14 days</h3><svg viewBox="0 0 280 110" width="100%" height="140" role="img" aria-label="Submissions per day">${days.map((x, i) => `<rect x="${i * 20 + 3}" y="${100 - (x.c / max) * 90}" width="14" height="${Math.max(2, (x.c / max) * 90)}" rx="3" fill="${x.c ? 'var(--brand)' : 'var(--line)'}"><title>${x.d}: ${x.c}</title></rect>`).join('')}</svg></div>
      <div class="card"><h3>Forms</h3>${d.forms.length ? `<table class="t"><tbody>${d.forms.map((f) => `<tr><td><a href="#/app/form/${f.id}"><strong>${A.esc(f.name)}</strong></a><div class="small muted">Last: ${A.ago(f.last)}</div></td><td style="text-align:right">${f.unread ? `<span class="badge ok">${f.unread} new</span>` : `<span class="badge">${f.total}</span>`}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No forms yet.</p>'}</div></div>`;
  };

  function formFields(A, f = {}) {
    const pro = A.me.plan !== 'free';
    return `<div class="field"><label for="fn">Form name</label><input id="fn" name="name" required maxlength="80" value="${A.esc(f.name || '')}" placeholder="Contact form"></div>
      <div class="field"><label for="fe">Send new submissions to</label><input id="fe" name="notify_email" type="email" value="${A.esc(f.notify_email ?? A.me.email)}"></div>
      <div class="field"><label for="fa">Automatic reply to the sender (optional)</label><textarea id="fa" name="autoreply" rows="3" maxlength="2000" placeholder="Thanks for writing to us. We reply within one working day.">${A.esc(f.autoreply || '')}</textarea><div class="hint">Sent when the form has an email field.</div></div>
      <fieldset ${pro ? '' : 'disabled'} style="border:1px solid var(--line);border-radius:12px;padding:14px;margin:0 0 14px"><legend class="small" style="font-weight:600;padding:0 6px">Pro features${pro ? '' : ' (upgrade to use)'}</legend>
      <div class="field"><label for="fr">Your own thank-you page</label><input id="fr" name="redirect_url" type="url" value="${A.esc(f.redirect_url || '')}" placeholder="https://yoursite.com/thanks"></div>
      <div class="field"><label for="fd">Only accept from these domains</label><input id="fd" name="allowed_domains" value="${A.esc(f.allowed_domains || '')}" placeholder="yoursite.com"><div class="hint">Comma separated. Leave empty to accept from anywhere.</div></div>
      <div class="field" style="margin:0"><label for="fw">Webhook (Zapier, Make, Google Sheets script)</label><input id="fw" name="webhook_url" type="url" value="${A.esc(f.webhook_url || '')}" placeholder="https://hooks.zapier.com/…"></div></fieldset>`;
  }
  function openForm(A, f) {
    A.modal(`<h3>${f ? 'Form settings' : 'New form'}</h3><div id="fm"></div><form id="ff">${formFields(A, f)}
      ${f ? `<label class="row" style="font-weight:500"><input type="checkbox" name="enabled" ${f.enabled ? 'checked' : ''} style="width:auto"> Accepting submissions</label>` : ''}
      <div class="row" style="margin-top:16px">${f ? '<button type="button" class="btn btn-danger" id="dfm">Delete form</button>' : ''}<span class="spacer"></span><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">${f ? 'Save' : 'Create form'}</button></div></form>`, (m, close) => {
      m.querySelector('#ff').onsubmit = async (e) => {
        e.preventDefault(); const b = A.formData(e.target); if (f) b.enabled = !!b.enabled;
        for (const k of ['redirect_url', 'allowed_domains', 'webhook_url']) if (!(k in b)) b[k] = '';
        try { const r = await A.api(f ? `/api/forms/${f.id}` : '/api/forms', { method: f ? 'PATCH' : 'POST', body: b }); close(); A.toast(f ? 'Saved' : 'Form created'); A.go(`#/app/form/${r.form.id}`); if (f) window.dispatchEvent(new HashChangeEvent('hashchange')); }
        catch (er) { m.querySelector('#fm').innerHTML = A.errorBox(er); }
      };
      m.querySelector('#dfm')?.addEventListener('click', async () => { if (!confirm(`Delete ${f.name} and all its submissions?`)) return; await A.api(`/api/forms/${f.id}`, { method: 'DELETE' }); close(); A.toast('Form deleted'); A.go('#/app/forms'); });
    });
  }

  V.forms = async (el, A, param) => {
    el.innerHTML = `<div class="topbar"><h1>Forms</h1></div>${A.skeleton()}`;
    const d = await A.api('/api/forms');
    el.innerHTML = `<div class="topbar"><h1>Forms</h1><span class="badge">${d.forms.length} of ${d.limits.forms}</span><div class="spacer"></div><button class="btn btn-primary" id="nf">+ New form</button></div>
      ${d.forms.length ? `<div class="card" style="padding:0"><div class="table-wrap"><table class="t"><thead><tr><th>Form</th><th>Endpoint</th><th>Status</th></tr></thead><tbody>${d.forms.map((f) => `<tr><td><a href="#/app/form/${f.id}"><strong>${A.esc(f.name)}</strong></a></td><td class="mono small">/f/${f.public_id}</td><td>${f.enabled ? '<span class="badge ok">Live</span>' : '<span class="badge">Paused</span>'}</td></tr>`).join('')}</tbody></table></div></div>`
        : `<div class="empty"><h3>No forms yet</h3><p>Create a form, then point your website's form at the link we give you.</p><button class="btn btn-primary" id="nf2">Create your first form</button></div>`}`;
    el.querySelector('#nf').onclick = () => openForm(A);
    el.querySelector('#nf2')?.addEventListener('click', () => openForm(A));
    if (param === 'new') openForm(A);
  };

  V.form = async (el, A, id) => {
    el.innerHTML = A.skeleton(5);
    const spam = el.dataset.spam === '1';
    const [{ form: f, email_enabled }, s] = await Promise.all([A.api(`/api/forms/${id}`), A.api(`/api/forms/${id}/submissions${spam ? '?spam=1' : ''}`)]);
    const snippet = `<form action="${endpoint(f)}" method="POST">
  <input name="name" placeholder="Your name" required>
  <input name="email" type="email" placeholder="Email" required>
  <textarea name="message" required></textarea>
  <!-- spam trap: keep hidden -->
  <input name="_gotcha" style="display:none" tabindex="-1" autocomplete="off">
  <button>Send</button>
</form>`;
    const js = `fetch("${endpoint(f)}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name, email, message })
}).then(r => r.json()); // { ok: true }`;
    el.innerHTML = `<div class="topbar"><div><a class="small muted" href="#/app/forms">← Forms</a><h1>${A.esc(f.name)}</h1></div><div class="spacer"></div>${f.enabled ? '<span class="badge ok">Live</span>' : '<span class="badge">Paused</span>'}<button class="btn btn-ghost btn-sm" id="set">Settings</button><a class="btn btn-ghost btn-sm" href="/api/forms/${f.id}/export.csv">Export CSV</a></div>
      <div class="card" style="margin-bottom:18px"><div class="row"><h3 style="margin:0">Your form endpoint</h3><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-copy="${A.esc(endpoint(f))}">Copy link</button></div>
        <input readonly value="${endpoint(f)}" class="mono" style="margin:10px 0" aria-label="Endpoint">
        <details><summary class="small" style="cursor:pointer;font-weight:600">Show setup code</summary><div class="grid g2" style="margin-top:12px"><div><div class="row small"><strong>HTML form</strong><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-copy-el="sn">Copy</button></div><pre class="code" id="sn">${A.esc(snippet)}</pre></div>
        <div><div class="row small"><strong>JavaScript</strong><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-copy-el="sj">Copy</button></div><pre class="code" id="sj">${A.esc(js)}</pre></div></div></details>
        ${f.notify_email && !email_enabled ? '<p class="small muted" style="margin:10px 0 0">Email alerts are being set up; every submission is saved here meanwhile.</p>' : ''}</div>
      <div class="card" style="padding:0"><div class="row" style="padding:14px 18px;border-bottom:1px solid var(--line)"><button class="btn btn-sm ${spam ? 'btn-ghost' : 'btn-primary'}" data-spam="0">Inbox</button><button class="btn btn-sm ${spam ? 'btn-primary' : 'btn-ghost'}" data-spam="1">Spam</button><span class="spacer"></span>${spam ? '' : '<button class="btn btn-ghost btn-sm" id="ra">Mark all read</button>'}</div>
      ${s.submissions.length ? s.submissions.map((x) => `<div style="padding:16px 18px;border-bottom:1px solid var(--line);${x.is_read || spam ? '' : 'background:var(--surface-2)'}"><div class="row small"><strong>${x.is_read || spam ? '' : '● '}${A.fmtDate(x.created_at)}</strong>${x.origin ? `<span class="muted">from ${A.esc(x.origin)}</span>` : ''}<span class="spacer"></span>
          ${spam ? `<button class="btn btn-ghost btn-sm" data-ns="${x.id}">Not spam</button>` : `${x.is_read ? '' : `<button class="btn btn-ghost btn-sm" data-rd="${x.id}">Mark read</button>`}<button class="btn btn-ghost btn-sm" data-sp="${x.id}">Spam</button>`}<button class="btn btn-danger btn-sm" data-del="${x.id}">Delete</button></div>
          <dl style="display:grid;grid-template-columns:minmax(90px,160px) 1fr;gap:4px 14px;margin:10px 0 0">${Object.entries(x.data).map(([k, val]) => `<dt class="small muted" style="font-weight:600">${A.esc(k)}</dt><dd style="margin:0;white-space:pre-wrap;word-break:break-word">${A.esc(val)}</dd>`).join('')}</dl></div>`).join('')
        : `<div class="empty" style="margin:18px"><h3>${spam ? 'No spam caught' : 'No submissions yet'}</h3><p>${spam ? 'Messages that look like spam land here.' : 'Send a test from your site, or try the HTML code above.'}</p></div>`}</div>`;
    const re = () => V.form(el, A, id);
    el.querySelector('#set').onclick = () => openForm(A, f);
    el.querySelectorAll('[data-copy]').forEach((b) => b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copy); A.toast('Copied'); });
    el.querySelectorAll('[data-copy-el]').forEach((b) => b.onclick = async () => { await navigator.clipboard.writeText(el.querySelector('#' + b.dataset.copyEl).textContent); A.toast('Copied'); });
    el.querySelectorAll('[data-spam]').forEach((b) => b.onclick = () => { el.dataset.spam = b.dataset.spam; re(); });
    el.querySelector('#ra')?.addEventListener('click', async () => { await A.api(`/api/forms/${f.id}/read-all`, { method: 'POST' }); re(); });
    const patch = (sid, body, msg) => A.api(`/api/submissions/${sid}`, { method: 'PATCH', body }).then(() => { if (msg) A.toast(msg); re(); }).catch((e) => A.toast(e.message));
    el.querySelectorAll('[data-rd]').forEach((b) => b.onclick = () => patch(b.dataset.rd, { is_read: true }));
    el.querySelectorAll('[data-sp]').forEach((b) => b.onclick = () => patch(b.dataset.sp, { is_spam: true }, 'Moved to spam'));
    el.querySelectorAll('[data-ns]').forEach((b) => b.onclick = () => patch(b.dataset.ns, { is_spam: false }, 'Moved to inbox'));
    el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('Delete this submission?')) return; await A.api(`/api/submissions/${b.dataset.del}`, { method: 'DELETE' }); re(); });
  };
})();
