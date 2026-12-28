/* KTM GROUP Portal — Firebase 로그인 · 데이터 연결
 * index.html의 기존 화면 코드(S, render, h, $, logoHTML 등)를 그대로 쓰고,
 * 데이터 저장소만 Firebase Firestore로, PIN 로그인만 Firebase 로그인으로 바꿉니다. */
(function () {
  const cfg = window.FIREBASE_CONFIG;
  if (!window.firebase || !cfg || !cfg.apiKey || /여기에/.test(cfg.apiKey)) { S.noDb = true; render(); return; }

  firebase.initializeApp(cfg);
  const auth = firebase.auth();
  auth.languageCode = 'ko';
  // 한 번 로그인하면 로그아웃할 때까지 이 기기에서 계속 로그인 유지
  try { auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {}); } catch (e) {}
  const LAST_EM = 'ktm_last_email';
  const rememberEmail = em => { try { localStorage.setItem(LAST_EM, em); } catch (e) {} };
  const lastEmail = () => { try { return localStorage.getItem(LAST_EM) || ''; } catch (e) { return ''; } };
  const db = firebase.firestore();
  // 기기 저장(오프라인 캐시)은 끔: 데이터를 덮어쓴 뒤 예전 저장본 때문에 '불러오는 중'에서 멈추는 문제가 있었음.
  // 예전에 저장돼 있던 Firestore 저장본은 지워서 정리함.
  try { if (indexedDB.databases) indexedDB.databases().then(ds => ds.forEach(d => { if (/firestore/i.test(d.name || '')) indexedDB.deleteDatabase(d.name); })).catch(() => {}); } catch (e) {}

  const OWNER = String(window.OWNER_EMAIL || '').trim().toLowerCase();
  const lower = x => String(x || '').trim().toLowerCase();
  const empEmails = e => [...new Set(emailsOf(e).map(lower).filter(Boolean))];
  // 카카오톡·인스타그램 등 앱 안의 브라우저: Google 로그인이 막혀서 버튼을 숨기고 외부 브라우저로 안내
  const inAppUA = /KAKAOTALK|Instagram|FBAN|FBAV|Line\/|NAVER\(inapp|DaumApps|everytimeApp|; wv\)/i;
  const isInApp = () => inAppUA.test(navigator.userAgent);
  const isKakao = () => /KAKAOTALK/i.test(navigator.userAgent);
  // 아이폰·아이패드(사파리·크롬 모두)는 다른 사이트 저장소를 막아서, GitHub Pages에서는 Google 로그인이 실패함
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const isIOSStandalone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && (navigator.standalone || matchMedia('(display-mode: standalone)').matches);

  S.db = db;
  S.auth = 'loading';
  S.user = null;
  S.authMode = 'login';
  let unsubs = [];

  /* ---------- 로그인 상태 ---------- */
  auth.onAuthStateChanged(async u => {
    unsubs.forEach(f => { try { f(); } catch (e) {} }); unsubs = [];
    S.user = u; S.me = null;
    if (!u) { S.auth = 'signedOut'; render(); return; }
    if (!u.emailVerified) { S.auth = 'unverified'; render(); return; }
    const em = lower(u.email);
    rememberEmail(em);
    S.isOwner = !!OWNER && em === OWNER;
    S.isPA = (window.PORTAL_ADMINS || []).map(lower).includes(em); // 포털 관리 담당
    S.isFV = (window.FULL_VIEWERS || []).map(lower).includes(em); // 전 직원 보기
    let mem = null;
    let memErr = null;
    try { const d = await db.doc('members/' + em).get(); mem = d.exists ? d.data() : null; } catch (e) { memErr = e; console.warn('member check', e); }
    // 서버 문제(사용량 초과·연결 끊김 등)로 확인을 못 한 경우는 '등록 안 된 이메일'이 아니라 다시 시도 안내
    if (memErr && !S.isOwner && memErr.code !== 'permission-denied') { S.auth = 'serverErr'; S.authErr = memErr.code || ''; render(); return; }
    if (!S.isOwner && !(mem && mem.active !== false)) { S.auth = 'notMember'; render(); return; }
    S.member = mem; S.canWrite = true; S.auth = 'ready';
    render();
    startListeners(em, mem);
  });

  /* ---------- 자주 안 바뀌는 큰 데이터: 기기 저장 + 바뀐 것만 받기 ----------
   * 처음(또는 7일마다) 한 번 전체를 받고, 그다음부터는 timeField가 저장본보다 최신인 문서만 서버에서 읽음.
   * 이 컬렉션들은 '가져오기'로만 추가·덮어쓰기 되고 지워지지 않아서 이 방식이 맞음. */
  const CACHE_VER = 1, CACHE_DAYS = 7;
  function cachedSync(col, timeField, onDocs) {
    const key = `ktm_cache_${col}_v${CACHE_VER}`, uid = (auth.currentUser && auth.currentUser.uid) || '';
    let c = null;
    try { c = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
    if (!c || c.uid !== uid || !(Date.now() - c.at < CACHE_DAYS * 864e5) || !Array.isArray(c.docs)) c = null;
    const map = new Map(); let max = 0;
    if (c) { c.docs.forEach(d => map.set(d.id, d)); max = c.max || 0; onDocs([...map.values()]); }
    const at = c ? c.at : Date.now();
    const q = c ? db.collection(col).where(timeField, '>', max) : db.collection(col);
    return q.onSnapshot(s => {
      s.docChanges().forEach(ch => {
        if (ch.type === 'removed') { if (!c) map.delete(ch.doc.id); return; }
        const d = { id: ch.doc.id, ...ch.doc.data() }; map.set(d.id, d);
      });
      map.forEach(d => { const t = +d[timeField] || 0; if (t > max) max = t; });
      const docs = [...map.values()];
      try { localStorage.setItem(key, JSON.stringify({ uid, at, max, docs })); } catch (e) { try { localStorage.removeItem(key); } catch (e2) {} }
      onDocs(docs);
    }, e => console.warn(col, e));
  }

  /* ---------- 데이터 실시간 연결 ---------- */
  function startListeners(em, mem) {
    const role = S.isOwner ? 'director' : (mem && mem.role) || 'staff';
    const isAdmin = S.isOwner || role === 'director';
    const isManager = isAdmin || role === 'lead' || role === 'exec';
    const on = (q, next, err) => unsubs.push(q.onSnapshot(next, err || (e => console.warn(e))));
    const denied = e => { if (e && e.code === 'permission-denied') { S.auth = 'notMember'; render(); } };

    on(db.collection('employees'), s => {
      S.emps = {}; s.docs.forEach(d => { S.emps[d.id] = { id: d.id, ...d.data() }; });
      if (!S.me) { const mine = Object.values(S.emps).find(e => e.active !== false && empEmails(e).includes(em)); if (mine) { S.me = mine; S.tab = 'mine'; const qt = new URLSearchParams(location.search).get('tab'); if (qt) { S.tab = qt; history.replaceState(null, '', location.pathname); } setTimeout(refreshPushToken, 1500); } }
      S.loaded.e = 1; S.empsOk = true; if (S.onMe) S.onMe(S.me); render(); autoApproveRun(); scheduleSync();
    }, e => { S.loaded.e = 1; denied(e); render(); });
    on(db.collection('entries'), s => { S.entries = s.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.n = 1; render(); autoApproveRun(); }, e => { S.loaded.n = 1; render(); });
    on(db.collection('requests'), s => { const prev = S.reqs; S.reqs = s.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.r = 1; render(); autoApproveRun(); try { watchReqs(prev, S.reqs); } catch (e) { console.warn(e); } }, e => { S.loaded.r = 1; render(); });
    // 출퇴근 기록: 일반 직원은 본인 것만 불러옴 (읽기 횟수 절약 + 보안 규칙과 일치)
    let fullClock = false, unClock = null;
    const subClock = full => {
      if (unClock) { unClock(); unClock = null; }
      fullClock = full;
      if (!full) {
        unClock = db.collection('timeclock').where('empId', '==', mem.empId).onSnapshot(s => { S.clock = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, e => console.warn(e));
      } else {
        // 전체 출퇴근 기록은 이 기기에 저장해 두고, 새로 가져온(importedAt이 더 최신인) 기록만 서버에서 받음 → 읽기 횟수 크게 절약
        unClock = cachedSync('timeclock', 'importedAt', docs => { S.clock = docs; render(); });
      }
      unsubs.push(() => unClock && unClock());
      if (full) unsubs.push(cachedSync('clockfiles', 'uploadedAt', docs => { S.cfiles = docs; render(); }));
    };
    subClock(isManager || S.isFV || !mem || !mem.empId);
    // 시트 업로드 권한(canImport)이 있는 직원은 전체 출퇴근 기록이 필요함
    S.onMe = me => { if (!fullClock && me && me.canImport) subClock(true); };
    on(db.collection('settings'), s => { const d = s.docs.find(x => x.id === 'eventCats'); S.ecats = d ? (d.data().cats || null) : null; render(); });
    on(db.collection('events'), s => { S.events = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); });
    on(db.collection('clocknotes'), s => { S.cnotes = {}; s.docs.forEach(d => { S.cnotes[d.id] = d.data(); }); render(); });
    // Directory에 직원이 직접 추가한 연락처 (규칙을 아직 안 바꿨으면 조용히 비어 있음)
    on(db.collection('contacts'), s => { S.contacts = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, () => { S.contacts = []; });
    if (isAdmin || S.isPA) on(db.collection('members'), s => { memDocs = {}; s.docs.forEach(d => { memDocs[d.id] = d.data(); }); scheduleSync(); });
  }

  /* ---------- 로그인 허용 목록(members) 자동 동기화: 실장/관리자가 접속해 있을 때 ---------- */
  let memDocs = null, syncT = null;
  function scheduleSync() { clearTimeout(syncT); syncT = setTimeout(syncMembers, 1500); }
  async function syncMembers() {
    if (!memDocs || !S.loaded.e || !S.empsOk || !Object.keys(S.emps || {}).length) return; // 직원 목록을 제대로 못 받았으면 절대 동기화하지 않음
    if (!(S.isOwner || S.isPA || (S.me && S.me.role === 'director'))) return;
    const want = {};
    Object.values(S.emps).forEach(e => empEmails(e).forEach(x => {
      want[x] = { empId: e.id, role: e.role || 'staff', active: e.active !== false, name: e.name || '' };
    }));
    const batch = db.batch(); let n = 0;
    for (const [k, v] of Object.entries(want)) {
      const c = memDocs[k];
      if (!c || c.empId !== v.empId || c.role !== v.role || c.active !== v.active || c.name !== v.name) { batch.set(db.doc('members/' + k), { ...v, updatedAt: Date.now() }); n++; }
    }
    const gone = Object.keys(memDocs).filter(k => !want[k]);
    // 안전장치: 한 번에 많이(3개 초과) 지워야 하면 데이터 이상으로 보고 지우지 않음
    if (gone.length <= 3) for (const k of gone) { batch.delete(db.doc('members/' + k)); n++; }
    else console.warn('members sync: skipped deleting', gone.length);
    if (n) { try { await batch.commit(); } catch (e) { console.warn('member sync failed', e); } }
  }

  /* ---------- 결재 알림 메일: Google Apps Script(ktmgroupnyc@gmail.com)로 발송 ---------- */
  if (window.MAIL_WEBAPP_URL && /^https:\/\/script\.google\.com\//.test(window.MAIL_WEBAPP_URL)) {
    window.sendPortalMail = async ({ to, subject, body, htmlBody }) => {
      const u = auth.currentUser; if (!u) throw { code: 'web' };
      const idToken = await u.getIdToken();
      let j;
      try {
        const r = await fetch(window.MAIL_WEBAPP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ idToken, to, subject, body, htmlBody }) });
        j = await r.json();
      } catch (e) { throw { code: 'network' }; }
      if (!j || !j.ok) throw { code: (j && j.code) || 'network', message: j && j.error };
      return j;
    };
  }

  /* ---------- 알림: 앱 안 팝업 + 푸시 알림 ---------- */
  const css = document.createElement('style');
  css.textContent = `
  .inapp-stack{position:fixed;left:50%;transform:translateX(-50%);top:calc(10px + env(safe-area-inset-top,0px));z-index:30;display:grid;gap:8px;width:min(420px,calc(100% - 20px))}
  .inapp{background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.18);padding:12px 14px;display:flex;gap:10px;align-items:center;animation:inapp-in .2s ease-out}
  .inapp .t{flex:1;min-width:0;font-size:14px;line-height:1.4}.inapp .t b{display:block;font-size:14.5px}
  .inapp .x{border:0;background:none;color:var(--muted);font-size:18px;padding:2px 4px;cursor:pointer}
  @keyframes inapp-in{from{transform:translateY(-12px);opacity:0}to{transform:none;opacity:1}}
  .push-banner{display:flex;gap:10px;align-items:center;justify-content:space-between;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:14px;font-size:13.5px}
  .push-banner .row{flex-wrap:nowrap;gap:6px}`;
  document.head.appendChild(css);

  function inAppNotice(title, text, btnLabel, onClick) {
    let stack = document.querySelector('.inapp-stack');
    if (!stack) { stack = document.createElement('div'); stack.className = 'inapp-stack'; document.body.appendChild(stack); }
    const el = document.createElement('div'); el.className = 'inapp';
    el.innerHTML = `<div class="t"><b></b><span></span></div>${btnLabel ? '<button class="btn primary small go"></button>' : ''}<button class="x" aria-label="닫기">×</button>`;
    el.querySelector('b').textContent = title; el.querySelector('span').textContent = text;
    const close = () => el.remove();
    if (btnLabel) { const g = el.querySelector('.go'); g.textContent = btnLabel; g.onclick = () => { close(); onClick && onClick(); }; }
    el.querySelector('.x').onclick = close;
    stack.appendChild(el); setTimeout(close, 12000);
  }

  // 결재 목록이 바뀔 때: 새 결재 → 승인자에게 팝업 / 승인·반려 → 요청자에게 팝업, 처리한 사람이 요청자에게 푸시
  let reqSeen = false;
  function watchReqs(prev, next) {
    if (!S.me) return;
    if (!reqSeen) { reqSeen = true; return; }
    const before = new Map((prev || []).map(r => [r.id, r]));
    const goPending = () => { S.view = null; S.tab = 'pending'; render(); };
    next.forEach(r => {
      const p = before.get(r.id);
      const who = (S.emps[r.empId] || {}).name || '';
      if (!p && r.status === 'pending' && r.empId !== S.me.id && canApprove(r)) {
        inAppNotice(`${who}님의 ${reqKindLabel(r)}`, reqSummary(r), '보기', goPending);
      }
      if (p && p.status === 'pending' && (r.status === 'approved' || r.status === 'rejected')) {
        const ok = r.status === 'approved';
        const kind = reqKindLabel(r).replace(/ 요청$/, '');
        if (r.empId === S.me.id && r.decidedBy !== S.me.name) {
          inAppNotice(ok ? '결재가 승인됐어요' : '결재가 반려됐어요', `${kind} · ${reqSummary(r)}`, '보기', goPending);
        }
        if (r.decidedBy === S.me.name && r.empId !== S.me.id && Date.now() - (r.decidedAt || 0) < 120000 && window.sendPortalPush) {
          const to = empEmails(S.emps[r.empId] || {});
          if (to.length) window.sendPortalPush({
            to, title: ok ? '결재가 승인됐어요' : '결재가 반려됐어요',
            body: `${kind} · ${reqSummary(r)}${!ok && r.decisionNote ? ' · ' + r.decisionNote : ''}`,
            link: '?tab=pending', tag: 'req-' + r.id
          }).catch(() => {});
        }
      }
    });
  }

  // 푸시 알림 켜기 (기기별 알림 주소는 pushTokens에 저장, 직원 id로 연결)
  const VAPID = String(window.FCM_VAPID_KEY || '');
  const pushReady = () => !!(VAPID && window.MAIL_WEBAPP_URL && firebase.messaging && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
  async function saveToken() {
    const reg = await navigator.serviceWorker.ready;
    const token = await firebase.messaging().getToken({ vapidKey: VAPID, serviceWorkerRegistration: reg });
    if (!token) throw new Error('no token');
    await db.doc('pushTokens/' + token).set({ empId: S.me ? S.me.id : '', updatedAt: Date.now() });
    return token;
  }
  async function refreshPushToken() {
    try { if (pushReady() && S.me && Notification.permission === 'granted') await saveToken(); } catch (e) { console.warn('push token', e); }
    render();
  }
  window.enablePush = async () => {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { toast('알림이 꺼져 있어요. 폰 설정에서 이 앱의 알림을 허용해주세요.'); render(); return; }
      await saveToken(); toast('이 기기에서 결재 알림을 받아요'); render();
    } catch (e) { console.warn(e); toast('알림을 켜지 못했어요 (' + ((e && (e.code || e.message)) || '오류') + ')'); }
  };
  window.sendPortalPush = async ({ to, title, body, link, tag }) => {
    if (!window.MAIL_WEBAPP_URL) return;
    const idToken = await auth.currentUser.getIdToken();
    const r = await fetch(window.MAIL_WEBAPP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'push', idToken, to, title, body, link, tag }) });
    return r.json();
  };

  // 화면 위 "알림 받기" 안내 + 맨 아래 알림 상태
  const _render = render;
  render = function () {
    _render();
    if (S.auth !== 'ready' || !S.me || !pushReady()) return;
    const wrap = document.querySelector('.wrap'); if (!wrap) return;
    const perm = Notification.permission;
    let dismissed = false; try { dismissed = localStorage.getItem('ktm_push_dismiss') === '1'; } catch (e) {}
    if (perm === 'default' && !dismissed && !wrap.querySelector('.push-banner')) {
      const b = document.createElement('div'); b.className = 'push-banner';
      b.innerHTML = `<span>이 기기에서 결재 알림 받기</span><span class="row"><button class="btn text small" data-pd>나중에</button><button class="btn primary small" data-pe>켜기</button></span>`;
      const tabs = wrap.querySelector('.tabs'); tabs ? tabs.after(b) : wrap.prepend(b);
      b.querySelector('[data-pe]').onclick = () => window.enablePush();
      b.querySelector('[data-pd]').onclick = () => { try { localStorage.setItem('ktm_push_dismiss', '1'); } catch (e) {} b.remove(); render(); };
    }
    const foot = wrap.lastElementChild;
    if (foot && /로그인:/.test(foot.textContent) && !foot.querySelector('[data-pstat]')) {
      const sp = document.createElement('span'); sp.dataset.pstat = '1';
      if (perm === 'granted') sp.textContent = ' · 알림 켜짐';
      else if (perm === 'denied') sp.textContent = ' · 알림 꺼짐 (폰 설정에서 허용)';
      else { sp.innerHTML = ' · <a href="#" style="color:inherit">알림 켜기</a>'; sp.querySelector('a').onclick = ev => { ev.preventDefault(); window.enablePush(); }; }
      foot.appendChild(sp);
    }
  };

  /* ---------- 화면 ---------- */
  const errMsg = e => {
    const c = (e && e.code) || '';
    return ({
      'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않아요.',
      'auth/wrong-password': '이메일 또는 비밀번호가 맞지 않아요.',
      'auth/user-not-found': '이메일 또는 비밀번호가 맞지 않아요.',
      'auth/invalid-email': '이메일 형식을 확인하세요.',
      'auth/email-already-in-use': '이미 가입된 이메일이에요. 로그인하거나 비밀번호를 재설정하세요.',
      'auth/weak-password': '비밀번호는 6자 이상으로 해주세요.',
      'auth/too-many-requests': '시도가 너무 많아요. 잠시 뒤 다시 해주세요.',
      'auth/network-request-failed': '인터넷 연결을 확인하세요.',
      'auth/popup-blocked': '팝업이 차단됐어요. 팝업을 허용하거나 이메일로 로그인하세요.',
      'auth/popup-closed-by-user': '',
      'auth/unauthorized-domain': '이 사이트 주소가 Firebase 승인 도메인에 없어요. (Authentication → 설정 → 승인된 도메인)',
      'auth/operation-not-allowed': 'Firebase 콘솔에서 이 로그인 방식을 켜주세요.'
    })[c] ?? `문제가 생겼어요 (${c || (e && e.message) || '오류'})`;
  };
  const card = inner => `<div class="login"><div class="login-card">${logoHTML('logo-img')}<h1>Employee Time &amp; Leave Portal</h1>${inner}</div></div>`;
  const msg = t => { const m = $('#amsg'); if (m) m.textContent = t; };
  const busy = (b, on) => { if (b) { b.disabled = on; } };

  window.renderAuth = function () {
    const app = $('#app');
    if (S.auth === 'loading') { app.innerHTML = `<div class="center muted">불러오는 중…</div>`; return; }

    if (S.auth === 'unverified') {
      app.innerHTML = card(`<p class="muted">${h(S.user.email)}로 인증 메일을 보냈어요.<br>메일의 링크를 누른 뒤 아래 버튼을 눌러주세요.</p>
        <button class="btn primary" id="a-chk" style="width:100%;margin-top:8px">인증 완료했어요</button>
        <div class="row" style="justify-content:center;margin-top:10px"><button class="btn text" id="a-resend">메일 다시 보내기</button><button class="btn text" id="a-out">로그아웃</button></div>
        <p class="small muted">메일이 안 보이면 스팸함도 확인해주세요.</p><p class="login-msg" id="amsg"></p>`);
      $('#a-chk').onclick = async () => { await S.user.reload(); if (auth.currentUser.emailVerified) { await auth.currentUser.getIdToken(true); location.reload(); } else msg('아직 인증이 확인되지 않았어요.'); };
      $('#a-resend').onclick = async () => { try { await S.user.sendEmailVerification({ url: location.href }); msg('다시 보냈어요.'); } catch (e) { msg(errMsg(e)); } };
      $('#a-out').onclick = () => auth.signOut();
      return;
    }

    if (S.auth === 'serverErr') {
      app.innerHTML = card(`<p class="muted">지금 서버에 연결이 잘 안 돼요. 잠시 후 다시 시도해주세요.</p>
        <p class="small muted">${h(S.authErr || '')}</p>
        <button class="btn" id="a-retry" style="width:100%;margin-top:8px">다시 시도</button>`);
      $('#a-retry').onclick = () => location.reload();
      return;
    }

    if (S.auth === 'notMember') {
      app.innerHTML = card(`<p class="muted">${h(S.user.email)}은(는) 포털에 등록된 직원 이메일이 아니에요.</p>
        <p class="small muted">관리자에게 직원 정보의 이메일에 이 주소를 넣어달라고 요청하세요. 등록 후 관리자가 포털에 한 번 접속하면 로그인할 수 있어요.</p>
        <button class="btn" id="a-retry" style="width:100%;margin-top:8px">다시 확인</button>
        <button class="btn text" id="a-out" style="margin-top:6px">다른 계정으로 로그인</button>`);
      $('#a-retry').onclick = () => location.reload();
      $('#a-out').onclick = () => auth.signOut();
      return;
    }

    // 로그인 / 가입 / 비밀번호 재설정
    const mode = S.authMode;
    const google = !isIOS() && !isInApp() && window.ENABLE_GOOGLE_LOGIN !== false;
    const title = mode === 'signup' ? '처음 사용하시나요? 회사 이메일로 계정을 만드세요.' : mode === 'reset' ? '비밀번호 재설정 메일을 보내드려요.' : '회사 이메일로 로그인하세요.';
    const inAppTip = isInApp() ? `<div class="notice" style="text-align:left;margin-bottom:14px"><div class="notice-h">앱 안의 브라우저로 열려 있어요</div><div class="small">여기서는 이메일로 로그인하세요. 홈 화면에 설치하려면 ${isKakao() ? '아래 버튼으로' : '오른쪽 위 메뉴 → "다른 브라우저로 열기"로'} Safari·Chrome에서 열어주세요.</div>${isKakao() ? `<a class="btn" style="margin-top:10px;display:inline-block;text-decoration:none;color:inherit" href="kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}">Safari·Chrome으로 열기</a>` : ''}</div>` : '';
    app.innerHTML = card(`${inAppTip}<p class="muted">${title}</p>
      <form id="a-form" style="text-align:left" novalidate>
        <div class="f"><label>이메일</label><input id="a-email" type="email" autocomplete="username" inputmode="email" required></div>
        ${mode !== 'reset' ? `<div class="f"><label>비밀번호${mode === 'signup' ? ' (6자 이상)' : ''}</label><input id="a-pw" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required></div>` : ''}
        ${mode === 'signup' ? `<div class="f"><label>비밀번호 확인</label><input id="a-pw2" type="password" autocomplete="new-password" required></div>` : ''}
        <button class="btn primary" id="a-go" type="submit" style="width:100%">${mode === 'signup' ? '계정 만들기' : mode === 'reset' ? '재설정 메일 보내기' : '로그인'}</button>
      </form>
      ${google && mode === 'login' ? `<button class="btn" id="a-google" style="width:100%;margin-top:8px">Google 계정으로 로그인</button>` : ''}
      <p class="login-msg" id="amsg"></p>
      <div class="row" style="justify-content:center;flex-wrap:wrap;margin-top:6px">
        ${mode !== 'login' ? `<button class="btn text" data-mode="login">로그인으로 돌아가기</button>` : `<button class="btn text" data-mode="signup">처음이에요 (계정 만들기)</button><button class="btn text" data-mode="reset">비밀번호를 잊었어요</button>`}
      </div>`);
    document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.authMode = b.dataset.mode; renderAuth(); });
    // 지난번에 쓴 이메일 미리 채우기
    { const ei = $('#a-email'), le = lastEmail(); if (ei && le && !ei.value) { ei.value = le; const p = $('#a-pw'); if (p && mode === 'login') setTimeout(() => p.focus(), 50); } }
    const g = $('#a-google');
    if (g) g.onclick = async () => { msg(''); try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); } catch (e) { msg(errMsg(e)); } };
    $('#a-form').onsubmit = async ev => {
      ev.preventDefault(); msg('');
      const email = lower($('#a-email').value), pw = ($('#a-pw') || {}).value || '', btn = $('#a-go');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return msg('이메일 형식을 확인하세요.');
      busy(btn, true);
      try {
        if (mode === 'reset') { await auth.sendPasswordResetEmail(email, { url: location.href }); msg('메일을 보냈어요. 메일의 링크로 새 비밀번호를 정한 뒤 로그인하세요.'); }
        else if (mode === 'signup') {
          if (pw.length < 6) throw { code: 'auth/weak-password' };
          if (pw !== $('#a-pw2').value) throw { code: 'x', message: '비밀번호 두 개가 서로 달라요.' };
          const c = await auth.createUserWithEmailAndPassword(email, pw);
          await c.user.sendEmailVerification({ url: location.href });
        } else await auth.signInWithEmailAndPassword(email, pw);
      } catch (e) {
        const c = e && e.code;
        if (mode === 'signup' && c === 'auth/email-already-in-use') {
          // PC에서 Google로 먼저 가입한 사람: 같은 계정에 비밀번호를 만들 수 있게 메일을 바로 보내줌
          try { await auth.sendPasswordResetEmail(email, { url: location.href }); } catch (e2) {}
          msg('이미 가입된 이메일이에요 (PC에서 Google로 로그인한 적이 있으면 이렇게 떠요). ' + email + '으로 "비밀번호 만들기" 메일을 보냈어요. 메일의 링크로 비밀번호를 정한 뒤, 로그인 화면에서 이메일 + 그 비밀번호로 들어오세요. 기존 기록은 그대로 연결돼요.');
        } else if (mode === 'login' && /invalid-credential|wrong-password|user-not-found|invalid-login/.test(c || '')) {
          msg(errMsg(e) + ' 예전에 Google 버튼으로만 로그인했었다면 아직 비밀번호가 없어요. 아래 버튼으로 비밀번호를 만드세요 (기록은 그대로예요).');
          const m = $('#amsg');
          if (m && !$('#a-mkpw')) {
            const b = document.createElement('button'); b.className = 'btn'; b.id = 'a-mkpw'; b.type = 'button'; b.style.cssText = 'width:100%;margin-top:8px';
            b.textContent = '비밀번호 만들기 메일 받기';
            b.onclick = async () => { try { await auth.sendPasswordResetEmail(email, { url: location.href }); msg(email + '으로 메일을 보냈어요. 링크로 비밀번호를 정한 뒤 다시 로그인하세요.'); b.remove(); } catch (e3) { msg(errMsg(e3)); } };
            m.after(b);
          }
        } else msg(c === 'x' ? e.message : errMsg(e));
      }
      busy(btn, false);
    };
  };

  window.renderNoLink = function () {
    $('#app').innerHTML = card(`<p class="muted">${h(S.user.email)}과(와) 연결된 직원 정보가 없어요.</p>
      ${S.isOwner ? `<p class="small muted">관리자 계정이에요. Firebase와 GitHub 관리용이라 근태 화면은 직원 계정으로 로그인해서 보세요.</p>` : `<p class="small muted">관리자에게 직원 정보의 이메일을 확인해달라고 요청하세요.</p>`}
      <button class="btn text" id="a-out" style="margin-top:8px">로그아웃</button>`);
    $('#a-out').onclick = () => auth.signOut().then(() => location.reload());
  };
})();
