'use strict';
// Waitlist form: posts straight to Supabase's REST API with the public key.
// The waitlist table only accepts inserts (see supabase/waitlist.sql), so nothing can be read back from here.
(function () {
  const CFG = window.OUTGOINGS_CONFIG || {};
  const $ = id => document.getElementById(id);
  const form = $('wl'), email = $('wl-email'), consent = $('wl-consent'), submit = $('wl-submit'), msg = $('wl-msg');
  const DONE_KEY = 'outgoings:waitlisted';

  // Where the visitor came from (?ref=mybroadband, ?utm_source=tiktok), kept for the session
  const params = new URLSearchParams(location.search);
  const clean = v => String(v || '').toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 60);
  let source = clean(params.get('ref') || params.get('utm_source'));
  try {
    if (source) sessionStorage.setItem('outgoings:source', source);
    else source = sessionStorage.getItem('outgoings:source') || '';
  } catch (e) { /* storage blocked: keep what the URL gave */ }
  if (!source && document.referrer) { try { source = clean('ref-' + new URL(document.referrer).hostname.replace(/^www\./, '')); } catch (e) { /* ignore */ } }

  const emailOk = v => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v.trim()) && v.trim().length <= 254;
  const touched = new Set();
  function validate() {
    const eGood = emailOk(email.value), cGood = consent.checked;
    const showE = touched.has('email') && !eGood, showC = touched.has('consent') && !cGood;
    email.setAttribute('aria-invalid', showE);
    $('wl-email-err').textContent = showE ? (email.value.trim() ? 'Check your email address, e.g. name@example.com.' : 'Enter your email address.') : '';
    $('wl-consent-err').textContent = showC ? 'Tick this so we can email you about early access.' : '';
    return eGood && cGood;
  }
  email.addEventListener('blur', () => { touched.add('email'); validate(); });
  email.addEventListener('input', validate);
  consent.addEventListener('change', () => { touched.add('consent'); validate(); });

  function showDone() {
    form.hidden = true;
    $('wl-done').hidden = false;
    try { localStorage.setItem(DONE_KEY, '1'); } catch (e) { /* not essential */ }
  }
  try { if (localStorage.getItem(DONE_KEY) === '1') { form.hidden = true; $('wl-done').hidden = false; } } catch (e) { /* ignore */ }

  function say(text, bad) { msg.textContent = text; msg.classList.toggle('bad', !!bad); }

  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    touched.add('email'); touched.add('consent');
    if (!validate()) { (emailOk(email.value) ? consent : email).focus(); return; }
    // Bots fill the hidden field; give them the same success screen and save nothing
    if ($('wl-company').value) { showDone(); return; }
    if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) { say('The waitlist isn\'t connected yet. Please try again later.', true); return; }

    const pay = form.querySelector('input[name="would_pay"]:checked');
    const body = {
      email: email.value.trim().toLowerCase(),
      bank: $('wl-bank').value.slice(0, 40),
      debit_orders: $('wl-do').value,
      would_pay: pay ? pay.value : '',
      pain: $('wl-pain').value.trim().slice(0, 500),
      source,
      consent: true,
    };
    submit.disabled = true; say('Adding you…');
    try {
      const res = await fetch(CFG.supabaseUrl.replace(/\/$/, '') + '/rest/v1/waitlist', {
        method: 'POST',
        headers: { apikey: CFG.supabaseAnonKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(body),
      });
      // 409 means the address is already on the list. Show the same screen so the page doesn't reveal who has signed up.
      if (res.ok || res.status === 409) { say(''); showDone(); $('wl-done').focus(); return; }
      say(res.status === 429 ? 'Too many sign-ups from here just now. Wait a minute and try again.' : 'Something went wrong on our side. Please try again in a moment.', true);
    } catch (e) {
      say(navigator.onLine === false ? 'You\'re offline. Connect to the internet and try again.' : 'Couldn\'t reach the waitlist. Check your connection and try again.', true);
    } finally { submit.disabled = false; }
  });

  $('wl-share').addEventListener('click', async () => {
    const url = location.origin + location.pathname + '?ref=share';
    const data = { title: 'Outgoings', text: 'Find every debit order you\'re paying for. No bank login needed.', url };
    try {
      if (navigator.share) { await navigator.share(data); return; }
      await navigator.clipboard.writeText(url);
      $('wl-share-msg').textContent = 'Link copied. Paste it anywhere.';
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      $('wl-share-msg').textContent = 'Copy this link: ' + url;
    }
  });
})();
