/* Unicode atlas glyph cache: first visit downloads, later visits read locally. */
(function () {
  'use strict';

  var CACHE = 'unicode-show-glyphs-v1';
  var PREFIX = 'unicode-show-glyphs-';
  var ASSETS = [
    'chart-glyphs-0.js?v=158',
    'chart-glyphs-1.js?v=158',
    'chart-glyphs-2.js?v=158',
    'chart-glyphs-3.js?v=158',
    'chart-glyphs-4.js?v=158',
    'chart-glyphs-5.js?v=158',
    'chart-glyphs-6.js?v=158',
    'pdf-unihaninfo.woff2',
    'pdf-cjkradicals.woff2',
    'pdf-sealradicals.woff2'
  ];
  var SCOPE = new URL('./', self.location.href).pathname;

  function persist() {
    if (self.navigator && self.navigator.storage && self.navigator.storage.persist) {
      return self.navigator.storage.persist().catch(function () {});
    }
    return Promise.resolve(false);
  }

  function isGlyph(request) {
    if (request.method !== 'GET') return false;
    var url = new URL(request.url);
    if (url.origin !== self.location.origin || url.pathname.indexOf(SCOPE) !== 0) return false;
    return /\/chart-glyphs-\d+\.js$/.test(url.pathname) || /\/pdf-(unihaninfo|cjkradicals|sealradicals)\.woff2$/.test(url.pathname);
  }

  async function precache() {
    var cache = await caches.open(CACHE);
    await Promise.all(ASSETS.map(async function (asset) {
      var url = new URL(asset, self.location.href).href;
      try {
        if (await cache.match(url)) return;
        var response = await fetch(url);
        if (response && response.ok) await cache.put(url, response.clone());
      } catch (_) {}
    }));
    await persist();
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

  self.addEventListener('message', function (event) {
    if (event.data && event.data.type === 'PRECACHE') event.waitUntil(precache());
  });

  self.addEventListener('fetch', function (event) {
    if (!isGlyph(event.request)) return;
    event.respondWith(cacheFirst(event.request));
  });
})();
