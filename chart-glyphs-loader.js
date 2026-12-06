(function () {
  'use strict';

  window.CHART_SHARDS = [
    ['0', '153647', 'chart-glyphs-0.js?v=170'],
    ['153648', '173182', 'chart-glyphs-1.js?v=170'],
    ['173183', '2096', 'chart-glyphs-2.js?v=170'],
    ['20960', '25689', 'chart-glyphs-3.js?v=170'],
    ['256890', '33230', 'chart-glyphs-4.js?v=170'],
    ['33231', '7479', 'chart-glyphs-5.js?v=170'],
    ['74790', '99999', 'chart-glyphs-6.js?v=170']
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

  function loadShardFile(file) {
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
  }

  window.chartShardFile = findShard;
  window.chartShardReady = function (cp) {
    var file = findShard(cp);
    return !file || !!ready[file];
  };
  window.loadChartShard = function (cp) {
    return loadShardFile(findShard(cp));
  };
  window.prefetchChartShards = function (cps) {
    var files = [];
    var seen = Object.create(null);
    for (var i = 0; i < cps.length; i++) {
      var file = findShard(cps[i]);
      if (file && !seen[file]) {
        seen[file] = true;
        files.push(file);
      }
    }
    return Promise.all(files.map(loadShardFile));
  };
})();
