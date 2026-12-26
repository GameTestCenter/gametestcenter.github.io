(() => {
  'use strict';
  const qs = s => document.querySelector(s);
  const gate = qs('#gate');
  const guide = qs('#guide');
  const form = qs('#gate form');
  const input = qs('#code');
  const submit = qs('#gate [type=submit]');
  const status = qs('#status');
  const title = document.title;
  const games = new Map();
  const gates = window.testGates = new Map();
  let active, running, attempt = 0;

  // 游戏在独立的 iframe 里，右键菜单事件不会传到外层窗口。
  // 只取消浏览器菜单，保留游戏的按下、长按和松开操作。
  function preventMenu(event) {
    if (event.pointerType === 'touch' && event.target === input) return;
    event.preventDefault();
  }
  window.addEventListener('contextmenu', preventMenu, true);

  // 《梦境》没有 R 键操作。游戏和外层窗口都可能获得焦点。
  function guardRefresh(event) {
    const r = event.code === 'KeyR' || event.key === 'r' || event.key === 'R';
    const reload = event.key === 'F5' || event.code === 'F5' ||
      (r && (event.ctrlKey || event.metaKey));
    const unusedR = r && active?.id === 'mengjing' &&
      !event.target?.isContentEditable && !event.target?.closest?.('input,textarea,select');
    if (!reload && !unusedR) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  // 工具栏刷新等操作可能不会向网页发送按键，让浏览器询问是否离开。
  function confirmUnload(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  // 只有通过验证才请求相应的加密包。关闭对话框、后退或离开页面会取消本次启动。
  function report(message = '', error = false) {
    status.textContent = message;
    status.classList.toggle('error', error);
    input.setAttribute('aria-invalid', error ? 'true' : 'false');
  }
  function busy(label) {
    submit.disabled = input.readOnly = Boolean(label);
    submit.querySelector('span').textContent = label || '验证并进入';
    form.setAttribute('aria-busy', String(Boolean(label)));
  }
  function discard() {
    attempt++;
    window.removeEventListener('keydown', guardRefresh, true);
    window.removeEventListener('beforeunload', confirmUnload);
    if (running) {
      clearTimeout(running.timer);
      running.frame.remove();
      running = null;
    }
    input.value = '';
    busy('');
    report();
    document.body.classList.remove('playing');
    document.title = title;
  }
  function leave() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    history.replaceState(null, '', location.pathname + location.search);
    if (gate.open) gate.close();
    discard();
    active?.link.focus({preventScroll:true});
    active = null;
  }
  window.leaveTest = leave;
  function route() {
    if (gate.open) gate.close();
    if (guide.open) guide.close();
    discard();
    const previous = active;
    active = games.get(location.hash.slice(1));
    if (!active) {
      previous?.link.focus({preventScroll:true});
      return;
    }
    qs('#gameName').textContent = active.name;
    gate.showModal();
    input.focus();
  }
  for (const link of document.querySelectorAll('#games tbody a[href^="#"]')) {
    const id = link.hash.slice(1);
    games.set(id, {id, link, name:link.textContent.trim()});
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('pagehide', () => {
    if (gate.open) gate.close();
    discard();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) route(); });
  qs('#help').addEventListener('click', () => guide.showModal());
  for (const dialog of [gate, guide]) {
    const cancel = () => dialog === gate ? leave() : guide.close();
    dialog.querySelector('.dismiss').addEventListener('click', cancel);
    dialog.addEventListener('cancel', e => { e.preventDefault(); cancel(); });
    dialog.addEventListener('click', e => {
      if (e.target !== dialog) return;
      const b = dialog.getBoundingClientRect();
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) cancel();
    });
  }
  input.addEventListener('input', () => report());
  route();

  const encoder = new TextEncoder();
  function decode(string) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(string);
    const binary = atob(string);
    const bytes = new Uint8Array(binary.length);
    for (let i=0; i<binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  async function unlock(code, config) {
    const material = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({
      name:'PBKDF2', salt:decode(config.salt), iterations:config.rounds, hash:'SHA-256'
    }, material, {name:'AES-GCM',length:256}, false, ['decrypt']);
  }
  async function openPart(key, id, part, encoded) {
    const bytes = decode(encoded);
    return crypto.subtle.decrypt({
      name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:encoder.encode(id + '/' + part)
    },key,bytes.subarray(12));
  }

  // 数据文件同时适用于 HTTPS 和本地双击预览，不把内测码拼进网址或浏览器存储。
  const downloads = new Map();
  window.receiveGame = (id, data) => downloads.get(id)?.receive(data);
  function loadGame(config) {
    if (downloads.has(config.id)) return downloads.get(config.id).promise;
    const script = document.createElement('script');
    script.src = 'games/' + config.id + '.js?v=' + encodeURIComponent(config.salt);
    let receive;
    const promise = new Promise((resolve,reject) => {
      let data;
      receive = content => { data = content; };
      const finish = () => {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        script.remove();
        downloads.delete(config.id);
        if (data) resolve(data);
        else reject(new Error('download'));
      };
      const timer = setTimeout(finish, 90000);
      script.onload = script.onerror = finish;
    });
    downloads.set(config.id, {promise, receive});
    document.head.append(script);
    return promise;
  }
  function failed(message) {
    if (running) {
      clearTimeout(running.timer);
      running.frame.remove();
      running = null;
    }
    busy('');
    report(message, true);
    input.focus();
    input.select();
  }
  window.testReady = (source, ok) => {
    if (!running || running.frame.contentWindow !== source) return;
    if (!ok) {
      failed('游戏启动失败。请使用支持 WebGL 2 的电脑浏览器，并开启硬件加速。');
      return;
    }
    clearTimeout(running.timer);
    source.addEventListener('contextmenu', preventMenu, true);
    source.addEventListener('keydown', guardRefresh, true);
    window.addEventListener('keydown', guardRefresh, true);
    window.addEventListener('beforeunload', confirmUnload);
    gate.close();
    input.value = '';
    document.body.classList.add('playing');
    document.title = active.name + ' · GameTestCenter';
    running.frame.classList.remove('loading');
    running.frame.focus();
  };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!gate.open || !active || submit.disabled) return;
    const code = input.value.normalize('NFKC').replace(/[\s\u200B‐‑‒–—-]/g,'').toUpperCase();
    if (!code) return failed('请先填写内测码。');
    if (!/^[A-Z0-9]{16}$/.test(code)) return failed('请核对内测码，应为 16 位字母或数字。');
    if (!window.crypto?.subtle || !window.DecompressionStream) {
      return failed('请通过 HTTPS 访问，并使用新版 Chrome 或 Edge 浏览器。');
    }
    const config = gates.get(active.id);
    if (!config) return failed('内测信息加载失败，请刷新页面重试。');
    const current = ++attempt;
    busy('正在验证…');
    report();
    let problem = '验证失败，请刷新后重试。';
    try {
      const key = await unlock(code, config);
      problem = '内测码不正确，请核对后重试。';
      await openPart(key, active.id, 'gate', config.proof);
      if (current !== attempt) return;
      input.value = '';
      busy('正在加载游戏…');
      problem = '游戏包加载失败，请检查网络后重试。';
      const data = await loadGame(config);
      if (current !== attempt) return;
      problem = '游戏包不完整或已更新，请刷新后重试。';
      const bytes = await openPart(key, active.id, 'game', data);
      if (current !== attempt) return;
      const html = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      if (current !== attempt) return;
      busy('正在启动…');
      const frame = document.createElement('iframe');
      frame.className = 'loading';
      frame.title = active.name;
      frame.allowFullscreen = true;
      frame.srcdoc = html;
      running = {frame, timer:setTimeout(() => failed('启动超时，请检查硬件加速设置后重试。'), 45000)};
      document.body.append(frame);
    } catch {
      if (current === attempt) failed(problem);
    }
  });
})();
