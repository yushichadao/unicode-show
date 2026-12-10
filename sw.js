/* Unicode atlas glyph cache: cache only shards the user actually loads. */
(function () {
  'use strict';

  var CACHE = 'unicode-show-glyphs-v71';
  var PREFIX = 'unicode-show-glyphs-';
  var SCOPE = new URL('./', self.location.href).pathname;

  function persist() {
    if (self.navigator && self.navigator.storage && self.navigator.storage.persist) {
      return self.navigator.storage.persist().catch(function () {});
    }
    return Promise.resolve(false);
  }

  function isCacheable(request) {
    if (request.method !== 'GET') return false;
    var url = new URL(request.url);
    if (url.origin !== self.location.origin || url.pathname.indexOf(SCOPE) !== 0) return false;
    return /\/(chart-glyphs-\d+|chart-glyphs|chart-glyphs-loader|chart-index|chart-notes|unicode-data|radical-data|atlas)\.js$/.test(url.pathname)
      || /\/(atlas\.css|PressStart2P\.woff2|pdf-(chart-notes|unihaninfo|cjkradicals|sealradicals)\.woff2)$/.test(url.pathname);
  }

  async function cacheFirst(request) {
    var cache = await caches.open(CACHE);
    var hit = await cache.match(request);
    if (hit) return hit;
    var response = await fetch(request);
    if (response && response.ok) {
      try { await cache.put(request, response.clone()); } catch (_) {}
      persist();
    }
    return response;
  }

  self.addEventListener('install', function (event) {
    event.waitUntil(self.skipWaiting());
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil((async function () {
      var keys = await caches.keys();
      await Promise.all(keys.filter(function (key) {
        return key.indexOf(PREFIX) === 0 && key !== CACHE;
      }).map(function (key) { return caches.delete(key); }));
      await self.clients.claim();
      await persist();
    })());
  });

  self.addEventListener('fetch', function (event) {
    if (!isCacheable(event.request)) return;
    event.respondWith(cacheFirst(event.request));
  });
})();
