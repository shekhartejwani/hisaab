'use strict';
/* "Install app" bar. Uses sheet(), toast() and route() from app.js. */
(() => {
  const bar = document.getElementById('install'), DONE = 'hisaab.installed', LATER = 'hisaab.installLater';
  const read = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const write = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const inApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const phone = apple || /Android/.test(navigator.userAgent);
  let ask = null;

  function show() {
    const page = route().p, later = Date.now() < Number(read(LATER) || 0);
    const on = !inApp && !read(DONE) && /^https?:$/.test(location.protocol) && (page === 'more' || (page === 'today' && !later));
    bar.hidden = !on;
    bar.innerHTML = on ? `<p><b>Keep Hisaab on this ${phone ? 'phone' : 'computer'}</b><br>Open it from its own icon, like any app.</p>
      <div class="row"><button class="btn main grow" id="insYes">Install app</button>${page === 'today' ? '<button class="btn" id="insNo">Later</button>' : ''}</div>` : '';
  }
  const steps = a => `<ol class="steps">${a.map(s => `<li>${s}</li>`).join('')}</ol>`;
  function help() {
    const body = apple
      ? steps(['Open this page in <b>Safari</b>.', 'Tap the <b>Share</b> button, the square with an arrow pointing up.', 'Scroll down and tap <b>Add to Home Screen</b>.', 'Tap <b>Add</b>.']) + '<p class="preview"><b>Install first, then add people.</b> On an iPhone, the installed app does not show what was saved in Safari. If you have already added people, save a backup file first and restore it in the app.</p>'
      : phone
      ? steps(['Open this page in <b>Chrome</b>.', 'Tap the <b>three dots</b> at the top right.', 'Tap <b>Install app</b> or <b>Add to Home screen</b>.', 'Tap <b>Install</b>.'])
      : steps(['Open this page in <b>Chrome</b> or <b>Edge</b>.', 'Click the install icon at the right end of the address bar.', 'Click <b>Install</b>.']);
    sheet('Install app', body, '<button type="button" class="btn main" data-act="x">OK</button>');
  }
  bar.addEventListener('click', async e => {
    if (e.target.closest('#insNo')) { write(LATER, String(Date.now() + 3 * 864e5)); show(); toast('To install later, open Settings.', [['Open Settings', () => { location.hash = '#/more'; scrollTo(0, 0); }]]); return; }
    if (!e.target.closest('#insYes')) return;
    if (!ask) { help(); return; }
    const p = ask; ask = null;
    p.prompt();
    await Promise.resolve(p.userChoice).catch(() => {});
  });
  // The browser offers installing only while the app is not installed
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; write(DONE, null); show(); });
  addEventListener('appinstalled', () => { ask = null; write(DONE, '1'); show(); });
  addEventListener('hashchange', show);
  if (inApp) write(DONE, '1');
  show();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
