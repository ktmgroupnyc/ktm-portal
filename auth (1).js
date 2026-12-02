/* KTM GROUP Portal — Firebase 로그인 · 데이터 연결
 * index.html의 기존 화면 코드(S, render, h, $, logoHTML 등)를 그대로 쓰고,
 * 데이터 저장소만 Firebase Firestore로, PIN 로그인만 Firebase 로그인으로 바꿉니다. */
(function () {
  const cfg = window.FIREBASE_CONFIG;
  if (!window.firebase || !cfg || !cfg.apiKey || /여기에/.test(cfg.apiKey)) { S.noDb = true; render(); return; }

  firebase.initializeApp(cfg);
  const auth = firebase.auth();
  auth.languageCode = 'ko';
  const db = firebase.firestore();
  db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); // 오프라인·빠른 로딩용 (안 되면 그냥 넘어감)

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
    S.isOwner = !!OWNER && em === OWNER;
    let mem = null;
    try { const d = await db.doc('members/' + em).get(); mem = d.exists ? d.data() : null; } catch (e) { console.warn('member check', e); }
    if (!S.isOwner && !(mem && mem.active !== false)) { S.auth = 'notMember'; render(); return; }
    S.member = mem; S.canWrite = true; S.auth = 'ready';
    render();
    startListeners(em, mem);
  });

  /* ---------- 데이터 실시간 연결 ---------- */
  function startListeners(em, mem) {
    const role = S.isOwner ? 'director' : (mem && mem.role) || 'staff';
    const isAdmin = S.isOwner || role === 'director';
    const isManager = isAdmin || role === 'lead' || role === 'exec';
    const on = (q, next, err) => unsubs.push(q.onSnapshot(next, err || (e => console.warn(e))));
    const denied = e => { if (e && e.code === 'permission-denied') { S.auth = 'notMember'; render(); } };

    on(db.collection('employees'), s => {
      S.emps = {}; s.docs.forEach(d => { S.emps[d.id] = { id: d.id, ...d.data() }; });
      if (!S.me) { const mine = Object.values(S.emps).find(e => e.active !== false && empEmails(e).includes(em)); if (mine) { S.me = mine; S.tab = 'mine'; } }
      S.loaded.e = 1; if (S.onMe) S.onMe(S.me); render(); autoApproveRun(); scheduleSync();
    }, e => { S.loaded.e = 1; denied(e); render(); });
    on(db.collection('entries'), s => { S.entries = s.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.n = 1; render(); autoApproveRun(); }, e => { S.loaded.n = 1; render(); });
    on(db.collection('requests'), s => { S.reqs = s.docs.map(d => ({ id: d.id, ...d.data() })); S.loaded.r = 1; render(); autoApproveRun(); }, e => { S.loaded.r = 1; render(); });
    // 출퇴근 기록: 일반 직원은 본인 것만 불러옴 (읽기 횟수 절약 + 보안 규칙과 일치)
    let fullClock = false, unClock = null;
    const subClock = full => {
      if (unClock) { unClock(); unClock = null; }
      fullClock = full;
      const q = full ? db.collection('timeclock') : db.collection('timeclock').where('empId', '==', mem.empId);
      unClock = q.onSnapshot(s => { S.clock = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, e => console.warn(e));
      unsubs.push(() => unClock && unClock());
      if (full) on(db.collection('clockfiles'), s => { S.cfiles = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); });
    };
    subClock(isManager || !mem || !mem.empId);
    // 시트 업로드 권한(canImport)이 있는 직원은 전체 출퇴근 기록이 필요함
    S.onMe = me => { if (!fullClock && me && me.canImport) subClock(true); };
    on(db.collection('settings'), s => { const d = s.docs.find(x => x.id === 'eventCats'); S.ecats = d ? (d.data().cats || null) : null; render(); });
    on(db.collection('events'), s => { S.events = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); });
    on(db.collection('clocknotes'), s => { S.cnotes = {}; s.docs.forEach(d => { S.cnotes[d.id] = d.data(); }); render(); });
    if (isAdmin) on(db.collection('members'), s => { memDocs = {}; s.docs.forEach(d => { memDocs[d.id] = d.data(); }); scheduleSync(); });
  }

  /* ---------- 로그인 허용 목록(members) 자동 동기화: 실장/관리자가 접속해 있을 때 ---------- */
  let memDocs = null, syncT = null;
  function scheduleSync() { clearTimeout(syncT); syncT = setTimeout(syncMembers, 1500); }
  async function syncMembers() {
    if (!memDocs || !S.loaded.e) return;
    if (!(S.isOwner || (S.me && S.me.role === 'director'))) return;
    const want = {};
    Object.values(S.emps).forEach(e => empEmails(e).forEach(x => {
      want[x] = { empId: e.id, role: e.role || 'staff', active: e.active !== false, name: e.name || '' };
    }));
    const batch = db.batch(); let n = 0;
    for (const [k, v] of Object.entries(want)) {
      const c = memDocs[k];
      if (!c || c.empId !== v.empId || c.role !== v.role || c.active !== v.active || c.name !== v.name) { batch.set(db.doc('members/' + k), { ...v, updatedAt: Date.now() }); n++; }
    }
    for (const k of Object.keys(memDocs)) if (!want[k]) { batch.delete(db.doc('members/' + k)); n++; }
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

    if (S.auth === 'notMember') {
      app.innerHTML = card(`<p class="muted">${h(S.user.email)}은(는) 포털에 등록된 직원 이메일이 아니에요.</p>
        <p class="small muted">실장에게 직원 정보의 이메일에 이 주소를 넣어달라고 요청하세요. 등록 후 실장이 포털에 한 번 접속하면 로그인할 수 있어요.</p>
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
      } catch (e) { msg(e && e.code === 'x' ? e.message : errMsg(e)); }
      busy(btn, false);
    };
  };

  window.renderNoLink = function () {
    $('#app').innerHTML = card(`<p class="muted">${h(S.user.email)}과(와) 연결된 직원 정보가 없어요.</p>
      ${S.isOwner ? `<p class="small muted">관리자 계정이에요. 기존 데이터를 옮기려면 <a href="migrate.html">데이터 가져오기</a>로 가세요. 이미 옮겼다면 본인 직원 정보의 이메일이 이 주소와 같은지 확인하세요.</p>` : `<p class="small muted">실장에게 직원 정보의 이메일을 확인해달라고 요청하세요.</p>`}
      <button class="btn text" id="a-out" style="margin-top:8px">로그아웃</button>`);
    $('#a-out').onclick = () => auth.signOut().then(() => location.reload());
  };
})();
