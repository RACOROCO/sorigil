// 소리길 SORIGIL — service worker (홈 화면 설치 + 오프라인 실행)
// 파일을 바꿀 때마다 VERSION 을 올려야 휴대폰이 새 버전을 받습니다.
const VERSION = 'sorigil-1.1.0-a';
const CORE = ['./', './index.html', './manifest.json', './css/style.css',
  './js/dsp.js', './js/audio.js', './js/register.js', './js/coach.js', './js/anatomy.js', './js/views.js', './js/trivia.js', './js/app.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// HTML·스크립트·스타일: 네트워크 우선(최신), 실패 시 캐시. 나머지(이미지): 캐시 우선.
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;
  const fresh = /\.(html|js|json|css)$|\/$/.test(new URL(req.url).pathname);
  const save = (r) => { if (r && r.ok && r.status === 200) { const c = r.clone(); caches.open(VERSION).then((ca) => ca.put(req, c)); } return r; };
  e.respondWith(fresh ? fetch(req).then(save).catch(() => caches.match(req, { ignoreSearch: true }))
                      : caches.match(req).then((h) => h || fetch(req).then(save)));
});
