/* 오프라인에서도 앱 화면이 열리도록 앱 파일을 저장해 두는 서비스 워커.
 * 파일을 고쳐서 다시 올릴 때는 아래 VERSION 숫자를 하나 올리면 직원 폰에도 새 버전이 반영돼요. */
const VERSION = 'ktm-v6';
const SHELL = ['./', 'index.html', 'auth.js', 'firebase-config.js', 'manifest.webmanifest',
  'fonts/freesentation-400.woff2', 'fonts/freesentation-500.woff2', 'fonts/freesentation-600.woff2',
  'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  const firebaseSdk = url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
  if (url.origin !== location.origin && !firebaseSdk) return; // Firebase 데이터·로그인 요청은 건드리지 않음
  if (url.origin === location.origin && url.pathname.endsWith('migrate.html')) return;
  // 화면 파일: 인터넷 우선, 안 되면 저장본 / 글꼴·아이콘·SDK: 저장본 우선
  const networkFirst = req.mode === 'navigate' || /\.(html|js|webmanifest)$/.test(url.pathname) && !firebaseSdk;
  if (networkFirst) {
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then(x => x.put(req, c)); } return r; })
      .catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
  } else {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(n => { if (n.ok) { const c = n.clone(); caches.open(VERSION).then(x => x.put(req, c)); } return n; })));
  }
});
