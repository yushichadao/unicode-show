(function () {
  'use strict';

  window.CHART_SHARDS = [
    ['0', '153647', 'chart-glyphs-0.js?v=160'],
    ['153648', '173182', 'chart-glyphs-1.js?v=160'],
    ['173183', '2096', 'chart-glyphs-2.js?v=160'],
    ['20960', '25689', 'chart-glyphs-3.js?v=160'],
    ['256890', '33230', 'chart-glyphs-4.js?v=160'],
    ['33231', '7479', 'chart-glyphs-5.js?v=160'],
    ['74790', '99999', 'chart-glyphs-6.js?v=160']
  ];

  var pending = Object.create(null);
  var ready = Object.create(null);

  function findShard(cp) {
    var key = String(cp);
    for (var i = 0; i < window.CHART_SHARDS.length; i++) {
      var shard = window.CHART_SHARDS[i];
      if (key >= shard[0] && key <= shard[1]) return shard[2];
    }
    return null;
  }

  window.chartShardReady = function (cp) {
    var file = findShard(cp);
    return !file || !!ready[file];
  };

  window.loadChartShard = function (cp) {
    var file = findShard(cp);
    if (!file) return Promise.resolve(false);
    if (ready[file]) return Promise.resolve(true);
    if (pending[file]) return pending[file];
    pending[file] = new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = file;
      script.onload = function () {
        ready[file] = true;
        delete pending[file];
        resolve(true);
      };
      script.onerror = function () {
        delete pending[file];
        resolve(false);
      };
      document.head.appendChild(script);
    });
    return pending[file];
  };
})();
