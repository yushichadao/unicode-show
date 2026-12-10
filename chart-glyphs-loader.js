(function () {
  'use strict';
  // Numeric shard bounds: chunks are sorted by code point, not by string text.
  window.CHART_SHARDS = [[0,24296,"chart-glyphs-0.js?v=182"],[24297,33944,"chart-glyphs-1.js?v=182"],[33945,63800,"chart-glyphs-2.js?v=182"],[63801,129359,"chart-glyphs-3.js?v=182"],[129360,151617,"chart-glyphs-4.js?v=182"],[151618,168644,"chart-glyphs-5.js?v=182"],[168645,192006,"chart-glyphs-6.js?v=182"],[192007,253270,"chart-glyphs-7.js?v=182"],[253271,260420,"chart-glyphs-8.js?v=182"],[260421,1114111,"chart-glyphs-9.js?v=182"]];
  var pending = Object.create(null);
  var ready = Object.create(null);
  var lowMemory = false;
  try {
    lowMemory = new URLSearchParams(location.search).get('lowmem') === '1' ||
      localStorage.getItem('unicode.lowmem') === '1';
  } catch (_) { /* storage may be unavailable for file:// */ }
  window.unicodeLowMemory = lowMemory;

  function inRange(cp, shard) {
    var value = Number(cp);
    return Number.isFinite(value) && value >= shard[0] && value <= shard[1];
  }
  function rangeOf(file) {
    for (var i = 0; i < window.CHART_SHARDS.length; i++) {
      if (window.CHART_SHARDS[i][2] === file) return window.CHART_SHARDS[i];
    }
    return null;
  }
  function findShard(cp) {
    for (var i = 0; i < window.CHART_SHARDS.length; i++) {
      if (inRange(cp, window.CHART_SHARDS[i])) return window.CHART_SHARDS[i][2];
    }
    return null;
  }
  function evictOtherShards(activeFile) {
    if (!lowMemory || !window.CHART_GLYPHS) return;
    var active = rangeOf(activeFile);
    if (!active) return;
    for (var i = 0; i < window.CHART_SHARDS.length; i++) {
      if (window.CHART_SHARDS[i][2] !== activeFile) delete ready[window.CHART_SHARDS[i][2]];
    }
    for (var key in window.CHART_GLYPHS) {
      if (!inRange(key, active)) delete window.CHART_GLYPHS[key];
    }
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
        evictOtherShards(file);
        delete pending[file];
        resolve(true);
      };
      script.onerror = function () { delete pending[file]; resolve(false); };
      document.head.appendChild(script);
    });
    return pending[file];
  }
  window.chartShardFile = findShard;
  window.chartShardReady = function (cp) {
    var file = findShard(cp);
    return !file || !!ready[file];
  };
  window.loadChartShard = function (cp) { return loadShardFile(findShard(cp)); };
  window.prefetchChartShards = function (cps) {
    if (lowMemory) return Promise.resolve(false);
    var files = [];
    var seen = Object.create(null);
    for (var i = 0; i < cps.length; i++) {
      var file = findShard(cps[i]);
      if (file && !seen[file]) { seen[file] = true; files.push(file); }
    }
    var index = 0;
    function step() {
      if (index >= files.length) return Promise.resolve(files.length > 0);
      return loadShardFile(files[index++]).then(step);
    }
    return step();
  };
})();
