// Экран доски работает через сервер: страница, контент (методика, задачи, дебюты) и записанный голос приходят только с сервера
// по токену доски и на планшете не хранятся. Кешируются лишь открытые движки (chess.js, Stockfish, Maia) — чтобы не качать их каждый раз.
// Новая версия кеша удаляет прежние (в старых лежали пакеты задач и голос).
var V = 'doska-v3', CORE = ['engine/chess.min.js', 'engine/stockfish-18-lite-single.js', 'engine/stockfish-18-lite-single.wasm', 'engine/maia.js'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(V).then(function (c) { return c.addAll(CORE) }).then(function () { return self.skipWaiting() })) });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (x) { return x.indexOf('doska-') == 0 && x != V }).map(function (x) { return caches.delete(x) })) }).then(function () { return self.clients.claim() })) });
self.addEventListener('fetch', function (e) {
  var r = e.request, u = new URL(r.url); if (r.method != 'GET' || u.origin != location.origin || u.pathname.indexOf('/engine/') < 0) return;   // всё, кроме движков, — только сеть
  e.respondWith(caches.open(V).then(function (c) { return c.match(r).then(function (hit) { return hit || fetch(r).then(function (res) { if (res.status == 200) c.put(r, res.clone()); return res }) }) }));
});
