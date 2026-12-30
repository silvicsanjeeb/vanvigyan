/* Nepal Land Cover Explorer Lite. Static app, no build step, no server.
 *
 * Wide views use small tiles in data/tiles. Close-up views, drawn areas and
 * downloads read the original 10 m files (Cloud-Optimized GeoTIFFs) from the
 * public AWS bucket, fetching only the part that is needed.
 */
(function () {
'use strict';

/* ------------------------------- settings -------------------------------- */
var APP = { name: 'Nepal Land Cover Explorer', url: 'www.vanvigyan.com' };
var SOURCE = 'Impact Observatory / Esri 10 m Annual Land Cover (Sentinel-2)';
var COG = 'https://io-10m-annual-lulc.s3.us-west-2.amazonaws.com/{zone}R_{year}.tif';
var CLASSES = {
  2: ['Trees', '#2e7d46'], 11: ['Rangeland', '#dcc96a'], 5: ['Crops', '#e8a33d'],
  7: ['Built area', '#c8372d'], 1: ['Water', '#3b8fd0'], 8: ['Bare ground', '#a89b8c'],
  9: ['Snow and ice', '#cfe6f5'], 4: ['Flooded vegetation', '#7a87c6'], 10: ['Clouds (no data)', '#8a8f94']
};
var ORDER = [2, 11, 5, 7, 1, 8, 9, 4, 10];
var TILE = 512, COG_Z = 14;          // deepest zoom worth reading from the 10 m files
var MAX_PIXELS = 60e6;               // largest GeoTIFF made in the browser
var AOI_PIXELS = 4e6;                // detail used for drawn-area figures

var $ = function (id) { return document.getElementById(id); };
var WORLD = 20037508.342789244, R = 6378137;
var RGB = {};
Object.keys(CLASSES).forEach(function (c) {
  var h = CLASSES[c][1]; RGB[c] = [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); });
});
function merc(lon, lat) {
  return [R * lon * Math.PI / 180, R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))];
}
function mercLat(y) { return (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI; }
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

/* --------------------------------- state --------------------------------- */
var meta, bounds, stats, localCache = {}, wardCache = {};
var S = { region: null, year: 0, from: 0, to: 0, tab: 'area', mode: 'cover', trendClass: 2, opacity: 0.9 };

/* ----------------------------- small utilities --------------------------- */
function LRU(max) { this.max = max; this.m = new Map(); }
LRU.prototype.get = function (k) {
  var v = this.m.get(k); if (v !== undefined) { this.m.delete(k); this.m.set(k, v); } return v;
};
LRU.prototype.set = function (k, v) {
  this.m.set(k, v); if (this.m.size > this.max) this.m.delete(this.m.keys().next().value);
};
// Remember promises, but forget failures so they can be retried.
function cached(lru, key, make) {
  var p = lru.get(key);
  if (!p) { p = make(); lru.set(key, p); p.catch(function () { lru.m.delete(key); }); }
  return p;
}
// Run jobs a few at a time; `wanted` lets a queued job be dropped.
function Queue(n) { this.n = n; this.q = []; }
Queue.prototype.add = function (job, wanted) {
  var me = this;
  return new Promise(function (ok, no) { me.q.push({ job: job, wanted: wanted, ok: ok, no: no }); me.next(); });
};
Queue.prototype.next = function () {
  var me = this;
  while (this.n > 0 && this.q.length) {
    var t = this.q.shift();
    if (t.wanted && !t.wanted()) { t.ok(null); continue; }
    this.n--;
    (function (t) {
      t.job().then(t.ok, t.no).then(function () { me.n++; me.next(); });
    })(t);
  }
};
function loadScript(src) {
  return new Promise(function (ok, no) {
    var s = document.createElement('script'); s.src = src; s.onload = ok;
    s.onerror = function () { no(new Error('Could not load ' + src)); }; document.head.appendChild(s);
  });
}
function getJSON(u) {
  return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + ' (' + r.status + ')'); return r.json(); });
}
function eachRing(geom, fn) {
  (geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates]).forEach(function (p) { p.forEach(fn); });
}
function geomBox(geom) {
  var b = [180, 90, -180, -90];
  eachRing(geom, function (r) {
    r.forEach(function (p) {
      b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]);
    });
  });
  return b;
}
function projectRings(geom, fn) {
  var out = []; eachRing(geom, function (r) { out.push(r.map(function (p) { return fn(p[0], p[1]); })); }); return out;
}
function tracePath(ctx, rings, x0, yTop, res) {
  ctx.beginPath();
  rings.forEach(function (r) {
    r.forEach(function (p, i) { ctx[i ? 'lineTo' : 'moveTo']((p[0] - x0) / res, (yTop - p[1]) / res); });
    ctx.closePath();
  });
}

/* ------------------------- quick tiles (same site) ----------------------- */
var tileCache = new LRU(160);
function localTile(year, z, x, y) {
  if (meta.tiles.indexOf(z + '/' + x + '/' + y) < 0) return Promise.resolve(null);
  return cached(tileCache, [year, z, x, y].join('/'), function () {
    return fetch('data/tiles/' + year + '/' + z + '/' + x + '/' + y + '.png').then(function (r) {
      // Missing tiles are simply outside Nepal. Some hosts answer with a page instead of a 404.
      if (!r.ok || !/png/.test(r.headers.get('content-type') || '')) return null;
      return r.blob().then(function (b) { return createImageBitmap(b, { colorSpaceConversion: 'none' }); }).then(function (im) {
        var c = document.createElement('canvas'); c.width = c.height = TILE;
        var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
        var d = g.getImageData(0, 0, TILE, TILE).data, out = new Uint8Array(TILE * TILE);
        for (var i = 0; i < out.length; i++) out[i] = Math.round(d[i * 4] / 20);
        return out;
      });
    });
  });
}
// Enlarge one part of a parent tile to a full tile.
function cropTile(a, d, x, y) {
  if (!a || !d) return a;
  var n = 1 << d, s = TILE / n, ox = (x % n) * s, oy = (y % n) * s, out = new Uint8Array(TILE * TILE);
  for (var r = 0, i = 0; r < TILE; r++) {
    var row = Math.floor(oy + r / n) * TILE;
    for (var c = 0; c < TILE; c++) out[i++] = a[row + Math.floor(ox + c / n)];
  }
  return out;
}

/* ------------------------- 10 m files (public bucket) -------------------- */
var libs, files = {}, gridCache = new LRU(90), netQueue = new Queue(5);
var UTM = { 44: '+proj=utm +zone=44 +datum=WGS84 +units=m +no_defs', 45: '+proj=utm +zone=45 +datum=WGS84 +units=m +no_defs' };
function needLibs() {
  if (!libs) {
    libs = Promise.all([loadScript('lib/geotiff.js'), loadScript('lib/proj4.js')]);
    libs.catch(function () { libs = null; });
  }
  return libs;
}
function openFile(zone, year) {
  var k = zone + '_' + year;
  if (!files[k]) {
    files[k] = needLibs().then(function () {
      return GeoTIFF.fromUrl(COG.replace('{zone}', zone).replace('{year}', year), { blockSize: 262144, cacheSize: 80 });
    }).then(function (t) {
      return t.getImageCount().then(function (n) {
        var ps = []; for (var i = 0; i < n; i++) ps.push(t.getImage(i)); return Promise.all(ps);
      });
    }).then(function (ims) {
      var bb = ims[0].getBoundingBox();
      return ims.map(function (im) {
        return { im: im, w: im.getWidth(), h: im.getHeight(), x: bb[0], y: bb[3], res: (bb[2] - bb[0]) / im.getWidth() };
      });
    });
    files[k].catch(function () { delete files[k]; });
  }
  return files[k];
}
/* Land-cover codes on any grid: top-left corner (x0, yTop), pixel size `res`,
 * w by h pixels. `crs` is 'merc', 44 or 45. The two source files meet at 84 E. */
function sampleGrid(year, crs, x0, yTop, res, w, h) {
  return needLibs().then(function () {
    var STEP = 64, nx = Math.ceil(w / STEP) + 1, ny = Math.ceil(h / STEP) + 1;
    var def = crs === 'merc' ? 'EPSG:3857' : UTM[crs];
    var toLL = proj4(def, 'WGS84'), lon = new Float64Array(nx * ny), ll = [], i, j;
    for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) {
      var p = toLL.forward([x0 + i * STEP * res, yTop - j * STEP * res]); ll.push(p); lon[j * nx + i] = p[0];
    }
    var ground = crs === 'merc' ? res * Math.cos(ll[ll.length >> 1][1] * Math.PI / 180) : res;
    var out = new Uint8Array(w * h);
    return Promise.all([44, 45].map(function (zone) {
      var inZone = function (v) { return zone === 44 ? v < 84 : v >= 84; };
      if (!Array.prototype.some.call(lon, inZone)) return null;
      return openFile(zone, year).then(function (levels) {
        var L = levels[0];
        levels.forEach(function (q) { if (q.res <= ground * 1.25 && q.res > L.res) L = q; });
        var fwd = proj4('WGS84', UTM[zone]), sx = new Float64Array(nx * ny), sy = new Float64Array(nx * ny);
        var a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
        for (var k = 0; k < sx.length; k++) {
          var q = fwd.forward(ll[k]); sx[k] = (q[0] - L.x) / L.res; sy[k] = (L.y - q[1]) / L.res;
        }
        for (var cj = 0; cj < ny - 1; cj++) for (var ci = 0; ci < nx - 1; ci++) {
          var n = cj * nx + ci, four = [n, n + 1, n + nx, n + nx + 1];
          if (!four.some(function (m) { return inZone(lon[m]); })) continue;
          four.forEach(function (m) { a = Math.min(a, sx[m]); c = Math.max(c, sx[m]); b = Math.min(b, sy[m]); d = Math.max(d, sy[m]); });
        }
        a = Math.max(0, Math.floor(a) - 2); b = Math.max(0, Math.floor(b) - 2);
        c = Math.min(L.w, Math.ceil(c) + 2); d = Math.min(L.h, Math.ceil(d) + 2);
        if (c <= a || d <= b) return null;
        return L.im.readRasters({ window: [a, b, c, d], samples: [0], interleave: true }).then(function (src) {
          var sw = c - a, sh = d - b;
          for (var r = 0; r < h; r++) {
            var gy = (r + .5) / STEP, j0 = Math.floor(gy), fy = gy - j0;
            for (var t = 0; t < nx - 1; t++) {
              var n = j0 * nx + t, m = n + nx;
              var mix = function (A, e) { return A[n + e] * (1 - fy) + A[m + e] * fy; };
              var l0 = mix(lon, 0), l1 = mix(lon, 1);
              if (!inZone(l0) && !inZone(l1)) continue;
              var X0 = mix(sx, 0), X1 = mix(sx, 1), Y0 = mix(sy, 0), Y1 = mix(sy, 1);
              for (var e = t * STEP, end = Math.min(w, e + STEP); e < end; e++) {
                var f = (e + .5) / STEP - t;
                if (!inZone(l0 + (l1 - l0) * f)) continue;
                var px = Math.floor(X0 + (X1 - X0) * f) - a, py = Math.floor(Y0 + (Y1 - Y0) * f) - b;
                if (px >= 0 && py >= 0 && px < sw && py < sh) out[r * w + e] = src[py * sw + px];
              }
            }
          }
        });
      });
    })).then(function () {
      // Close the hairline gap where the two files meet at 84 E.
      for (var r = 0; r < h; r++) {
        var gy = (r + .5) / STEP, j0 = Math.floor(gy), fy = gy - j0;
        for (var t = 0; t < nx - 1; t++) {
          var n = j0 * nx + t, a = lon[n] * (1 - fy) + lon[n + nx] * fy, b = lon[n + 1] * (1 - fy) + lon[n + nx + 1] * fy;
          if (a >= 84 || b < 84) continue;
          var m = Math.round((t + (84 - a) / (b - a)) * STEP), reach = Math.ceil(30 / ground) + 2;
          for (var c = Math.max(0, m - reach); c < Math.min(w, m + reach); c++) {
            if (out[r * w + c]) continue;
            for (var d = 1; d <= 2 * reach; d++) {
              var v = (c - d >= 0 && out[r * w + c - d]) || (c + d < w && out[r * w + c + d]);
              if (v) { out[r * w + c] = v; break; }
            }
          }
        }
      }
      return out;
    });
  });
}
function cogTile(year, z, x, y, wanted) {
  var key = [year, z, x, y].join('/'), have = gridCache.get(key);
  if (have) return Promise.resolve(have);
  var res = 2 * WORLD / (256 * Math.pow(2, z));
  return netQueue.add(function () {
    return sampleGrid(year, 'merc', -WORLD + x * TILE * res, WORLD - y * TILE * res, res, TILE, TILE);
  }, wanted).then(function (a) { if (a) gridCache.set(key, a); return a; });
}
/* Mercator grid from the quick tiles, for wide maps. */
function quickGrid(year, x0, yTop, res, w, h) {
  var z = meta.tileMaxZoom;
  while (z > meta.tileMinZoom && 2 * WORLD / (256 * Math.pow(2, z - 1)) <= res * 1.05) z--;
  var tr = 2 * WORLD / (256 * Math.pow(2, z)), out = new Uint8Array(w * h);
  var px = function (c) { return Math.floor((x0 + (c + .5) * res + WORLD) / tr); };
  var py = function (r) { return Math.floor((WORLD - yTop + (r + .5) * res) / tr); };
  var jobs = [], tx0 = px(0) >> 9, tx1 = px(w - 1) >> 9, ty0 = py(0) >> 9, ty1 = py(h - 1) >> 9, got = {};
  for (var x = tx0; x <= tx1; x++) for (var y = ty0; y <= ty1; y++) (function (x, y) {
    jobs.push(localTile(year, z, x, y).then(function (a) { got[x + '/' + y] = a; }));
  })(x, y);
  return Promise.all(jobs).then(function () {
    for (var r = 0; r < h; r++) {
      var Y = py(r);
      for (var c = 0; c < w; c++) {
        var X = px(c), a = got[(X >> 9) + '/' + (Y >> 9)];
        if (a) out[r * w + c] = a[(Y & 511) * TILE + (X & 511)];
      }
    }
    return out;
  });
}

/* --------------------------------- map ----------------------------------- */
var map = L.map('map', { minZoom: 6, maxZoom: 17, zoomControl: true, attributionControl: true }).setView([28.35, 84.1], 7);
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
var BASES = {
  terrain: L.tileLayer(ESRI + 'Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 15, maxZoom: 17, attribution: 'Terrain &copy; Esri' }),
  satellite: L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' })
};
BASES.terrain.addTo(map);
['lcA', 'lcB'].forEach(function (p) { map.createPane(p).style.zIndex = 250; map.getPane(p).style.pointerEvents = 'none'; });

var CoverLayer = L.GridLayer.extend({
  options: { tileSize: TILE, minZoom: 6, maxZoom: 17, updateWhenZooming: false, keepBuffer: 1 },
  // opts.years: [year] for land cover, or [from, to] to show changed pixels only
  initialize: function (opts) { L.setOptions(this, opts); },
  createTile: function (co, done) {
    var me = this, cv = document.createElement('canvas'); cv.width = cv.height = TILE;
    var years = this.options.years, z = co.z, qz = Math.min(z, meta.tileMaxZoom), d = z - qz;
    var n = Math.pow(2, z - 1);
    var span = 2 * WORLD / n, b = S.region.box, p = merc(b[0], b[1]), q = merc(b[2], b[3]);
    // Nothing to load where the tile does not touch the region.
    if (-WORLD + co.x * span > q[0] || -WORLD + (co.x + 1) * span < p[0] || WORLD - co.y * span < p[1] || WORLD - (co.y + 1) * span > q[1]) { setTimeout(function () { done(null, cv); }); return cv; }
    Promise.all(years.map(function (y) {
      return localTile(y, qz, co.x >> d, co.y >> d).then(function (a) { return cropTile(a, d, co.x, co.y); });
    })).then(function (a) { me._paint(cv, co, a); done(null, cv); }, function (e) { done(e, cv); });
    if (z > meta.tileMaxZoom) {
      // Sharpen from the 10 m files once the view settles.
      var nz = Math.min(z, COG_Z), k = z - nz;
      var wanted = function () { return me._map && me._tiles[me._tileCoordsToKey(co)] && me._tiles[me._tileCoordsToKey(co)].el === cv; };
      setTimeout(function () {
        if (!wanted()) return;
        busy(1);
        Promise.all(years.map(function (y) { return cogTile(y, nz, co.x >> k, co.y >> k, wanted); })).then(function (a) {
          if (wanted() && a.every(Boolean)) me._paint(cv, co, a.map(function (t) { return cropTile(t, k, co.x, co.y); }));
        }).catch(function (e) { console.warn('Detail tile', e); note('Full detail is unavailable right now. Showing the overview map.', 5000); })
          .then(function () { busy(-1); });
      }, 350);
    }
    return cv;
  },
  _paint: function (cv, co, a) {
    var g = cv.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, TILE, TILE);
    var last = a[a.length - 1]; if (!last || !a[0]) return;
    var im = g.createImageData(TILE, TILE), px = im.data, change = a.length > 1;
    for (var i = 0, j = 0; i < last.length; i++, j += 4) {
      var c = RGB[last[i]];
      if (!c || (change && (a[0][i] === last[i] || !a[0][i]))) continue;
      px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]; px[j + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    var res = 2 * WORLD / (256 * Math.pow(2, co.z));
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = '#000';
    tracePath(g, S.region.rings, -WORLD + co.x * TILE * res, WORLD - co.y * TILE * res, res);
    g.fill('evenodd');
  }
});

var pending = 0, noteTimer;
function busy(n) { pending += n; if (pending > 0) note('Loading 10 m detail…'); else if ($('mapNote').textContent.indexOf('Loading') === 0) $('mapNote').hidden = true; }
function note(t, ms) {
  clearTimeout(noteTimer); $('mapNote').textContent = t; $('mapNote').hidden = false;
  if (ms) noteTimer = setTimeout(function () { $('mapNote').hidden = true; }, ms);
}

var layers = { A: null, B: null };
function drawCover() {
  ['A', 'B'].forEach(function (k) { if (layers[k]) { map.removeLayer(layers[k]); layers[k] = null; } });
  var swipe = S.mode === 'swipe';
  var add = function (k, years) { layers[k] = new CoverLayer({ years: years, pane: 'lc' + k, opacity: S.opacity }).addTo(map); };
  if (S.mode === 'cover') add('A', [S.year]);
  if (S.mode === 'change') add('A', [S.from, S.to]);
  if (swipe) {
    if ($('lcL').checked) add('A', [S.from]);
    if ($('lcR').checked) add('B', [S.to]);
    $('yearL').textContent = S.from; $('yearR').textContent = S.to;
  }
  $('swipe').hidden = !swipe;
  $('showChange').setAttribute('aria-pressed', S.mode === 'change');
  $('showSwipe').setAttribute('aria-pressed', swipe);
  Array.prototype.forEach.call($('years').children, function (b) {
    b.setAttribute('aria-pressed', S.mode === 'cover' && +b.textContent === S.year);
  });
  clipSwipe();
}
var swipeAt = 0.5;
function clipSwipe() {
  var A = map.getPane('lcA').style, B = map.getPane('lcB').style;
  if (S.mode !== 'swipe') { A.clip = B.clip = ''; return; }
  var s = map.getSize(), nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(s), x = nw.x + s.x * swipeAt;
  A.clip = 'rect(' + [nw.y, x, se.y, nw.x].join('px,') + 'px)';
  B.clip = 'rect(' + [nw.y, se.x, se.y, x].join('px,') + 'px)';
  $('divider').style.left = swipeAt * 100 + '%'; $('divider').setAttribute('aria-valuenow', Math.round(swipeAt * 100));
}
map.on('move zoomend resize viewreset', clipSwipe);
$('divider').addEventListener('pointerdown', function (e) {
  var el = this; el.setPointerCapture(e.pointerId); e.preventDefault();
  el.onpointermove = function (m) {
    var b = $('mapWrap').getBoundingClientRect(); swipeAt = Math.max(.02, Math.min(.98, (m.clientX - b.left) / b.width)); clipSwipe();
  };
  el.onpointerup = el.onpointercancel = function () { el.onpointermove = null; };
});
$('divider').addEventListener('keydown', function (e) {
  var d = { ArrowLeft: -.03, ArrowRight: .03 }[e.key]; if (!d) return;
  e.preventDefault(); swipeAt = Math.max(.02, Math.min(.98, swipeAt + d)); clipSwipe();
});
$('lcL').onchange = $('lcR').onchange = drawCover;

/* -------------------------------- regions -------------------------------- */
var lines, outline;
function setRegion(r, fit) {
  r.rings = projectRings(r.geom, merc); r.box = r.box || geomBox(r.geom); S.region = r;
  if (outline) map.removeLayer(outline);
  outline = L.geoJSON(r.geom, { interactive: false, style: { color: '#c62839', weight: 2, fill: false } }).addTo(map);
  if (fit) map.fitBounds([[r.box[1], r.box[0]], [r.box[3], r.box[2]]], { padding: [20, 20] });
  $('resultTitle').textContent = r.name;
  drawCover(); showResults();
  history.replaceState(null, '', r.id ? '#' + r.level + '=' + r.id : location.pathname + location.search);
}
function showLines(level, feats, onPick) {
  if (lines) map.removeLayer(lines);
  lines = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    style: { color: '#26352c', weight: 1, opacity: .75, fillOpacity: 0 },
    onEachFeature: function (f, l) {
      l.bindTooltip(esc(f.properties.name), { sticky: true });
      l.on('click', function () { if (!draw && Date.now() - drewAt > 400) onPick(f.properties.id); });
      l.on('mouseover', function () { l.setStyle({ weight: 2.5 }); }); l.on('mouseout', function () { l.setStyle({ weight: 1 }); });
    }
  }).addTo(map);
}
function fill(sel, feats, value, prompt) {
  sel.innerHTML = (prompt ? '<option value="">' + prompt + '</option>' : '') + feats.map(function (f) {
    return '<option value="' + esc(f.properties.id) + '">' + esc(f.properties.name) + '</option>';
  }).join('');
  sel.value = value || '';
}
function byId(list, id) { return list.find(function (f) { return f.properties.id === id; }); }
function pickFeature(level, f, st, suffix) {
  setRegion({ level: level, id: f.properties.id, name: f.properties.name + (suffix || ''), geom: f.geometry, stats: st, sampled: {} }, true);
}
function loadLocal(did) {
  if (!localCache[did]) { localCache[did] = getJSON('data/local/' + did + '.json'); localCache[did].catch(function () { delete localCache[did]; }); }
  return localCache[did];
}
// Wards of one local level. Their figures are counted live from the 10 m files.
function loadWards(lid) {
  var k = lid.slice(0, 6);
  if (!wardCache[k]) { wardCache[k] = getJSON('data/ward/' + k + '.json'); wardCache[k].catch(function () { delete wardCache[k]; }); }
  return wardCache[k].then(function (w) { return w.features.filter(function (f) { return f.properties.parent === lid; }); });
}
var pick = 0;   // drops answers that arrive after another region was chosen
function choose(level, id, did, lid) {
  var me = ++pick; $('regionNote').hidden = $('placeField').hidden = true;
  stopDraw();
  var old = $('level').querySelector('[value=aoi]'); if (old) old.remove();
  $('level').value = level;
  $('provinceField').hidden = level !== 'province';
  $('districtField').hidden = level === 'nepal' || level === 'province';
  $('localField').hidden = level !== 'local' && level !== 'ward'; $('wardField').hidden = level !== 'ward';
  if (level === 'nepal') {
    showLines(level, bounds.province, function (p) { choose('province', p); });
    pickFeature('nepal', bounds.nepal[0], stats.NP);
  } else if (level === 'province') {
    var p = byId(bounds.province, id) || bounds.province[0];
    fill($('province'), bounds.province, p.properties.id);
    showLines(level, bounds.province, function (q) { choose('province', q); });
    pickFeature(level, p, stats[p.properties.id], ' Province');
  } else if (level === 'district') {
    var d = byId(bounds.district, id) || byId(bounds.district, S.district) || bounds.district[0];
    S.district = d.properties.id;
    fill($('district'), bounds.district, d.properties.id);
    showLines(level, bounds.district, function (q) { choose('district', q); });
    pickFeature(level, d, stats[d.properties.id], ' District');
  } else {
    var dd = byId(bounds.district, did || S.district) || bounds.district[0], k = dd.properties.id;
    if (level === 'ward' && !lid && S.local && S.local.indexOf(k) === 0) lid = S.local;
    if (level === 'local') lid = id;
    S.district = k; S.local = lid; fill($('district'), bounds.district, k); fill($('local'), [], '', 'Loading…'); fill($('ward'), [], '', 'Choose a local level first');
    loadLocal(k).then(function (loc) {
      if (me !== pick) return;
      var f = lid && byId(loc.features, lid);
      fill($('local'), loc.features, lid, 'Choose a local level');
      if (level === 'local' || !f) {
        showLines(level, loc.features, function (q) { level === 'ward' ? choose('ward', '', k, q) : choose('local', q, k); });
        if (f) pickFeature('local', f, loc.stats[lid], ', ' + dd.properties.name); else pickFeature('district', dd, stats[k], ' District');
        return;
      }
      fill($('ward'), [], '', 'Loading…');
      return loadWards(lid).then(function (wards) {
        if (me !== pick) return;
        var w = id && byId(wards, id);
        fill($('ward'), wards, id, wards.length ? 'Choose a ward' : 'No wards here');
        showLines(level, wards, function (q) { choose('ward', q, k, lid); });
        if (w) pickFeature('ward', w, null, ', ' + f.properties.name + ', ' + dd.properties.name);
        else pickFeature('local', f, loc.stats[lid], ', ' + dd.properties.name);
        var t = !wards.length ? 'This is a protected area. It has no wards.' : lid === 'NP0775401' ? 'Ward 1 includes Limpiyadhura, Kalapani and Lipulekh. The ward source leaves most of that area out, so it was added here.' : '';
        $('regionNote').textContent = t; $('regionNote').hidden = !t;
      });
    }).catch(function (e) { console.warn(e); if (me === pick) { $('regionNote').textContent = 'The boundaries could not be loaded. Choose the district again.'; $('regionNote').hidden = false; } });
  }
}
$('level').onchange = function () { if (this.value !== 'aoi') choose(this.value, this.value === 'local' ? S.local : ''); };
$('province').onchange = function () { choose('province', this.value); };
$('district').onchange = function () { $('level').value === 'district' ? choose('district', this.value) : choose($('level').value, '', this.value); };
$('local').onchange = function () { S.local = ''; $('level').value === 'ward' ? choose('ward', '', S.district, this.value) : choose('local', this.value, S.district); };
$('ward').onchange = function () { choose('ward', this.value, S.district, S.local); };

/* -------------------------------- drawing -------------------------------- */
var draw = null, drewAt = 0;   // drewAt: the click that ends a drawing must not also pick a region
function hint(t) { $('drawHint').textContent = t || ''; $('drawHint').hidden = !t; }
function stopDraw() {
  if (!draw) return;
  if (draw.shape) map.removeLayer(draw.shape);
  if (draw.kind === 'rect') ['down', 'move', 'up'].forEach(function (k) { $('map').removeEventListener('pointer' + k, draw[k], true); });
  else map.off('mousemove', draw.move).off('click', draw.click).off('dblclick', draw.dbl);
  map.dragging.enable(); setTimeout(function () { map.doubleClickZoom.enable(); }, 300);
  $('map').classList.remove('drawing', 'drawing-rect'); draw = null; hint();
  $('drawRect').setAttribute('aria-pressed', false); $('drawPoly').setAttribute('aria-pressed', false);
}
/* Smallest unit that holds the whole drawing: local level, district, province, Nepal. */
function inRings(p, rings) {
  var on = false;
  rings.forEach(function (r) {
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) on = !on;
    }
  });
  return on;
}
function crosses(a, b, c, d) {
  var side = function (p, q, r) { return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0; };
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}
// 2: the ring is completely inside the feature, 1: they overlap, 0: apart
function overlap(ring, f) {
  var rings = [], b = geomBox({ type: 'Polygon', coordinates: [ring] }), cut = false;
  eachRing(f.geometry, function (r) { rings.push(r); });
  rings.forEach(function (r) {
    for (var i = 1; i < r.length && !cut; i++) {
      var p = r[i - 1], q = r[i];
      if (Math.max(p[0], q[0]) < b[0] || Math.min(p[0], q[0]) > b[2] || Math.max(p[1], q[1]) < b[1] || Math.min(p[1], q[1]) > b[3]) continue;
      if (inRings(p, [ring])) cut = true;
      for (var k = 1; k < ring.length && !cut; k++) cut = crosses(ring[k - 1], ring[k], p, q);
    }
  });
  return cut ? 1 : inRings(ring[0], rings) ? 2 : 0;
}
// "Selected area within Bhanu, Tanahu District", or "Bhanu bazaar within Bhanu, Tanahu District" once the user names it
function drawnName(r) {
  r.name = (r.place || 'Selected area') + (r.where ? (r.part ? ' partly within ' : ' within ') + r.where : r.place ? '' : ' outside Nepal');
  if (S.region === r) $('resultTitle').textContent = r.name;
}
function inTitle(r) { return r.level === 'aoi' && !r.place ? 'the s' + r.name.slice(1) : r.name; }
function nameDrawn(r, ring) {
  var holds = function (f) { return overlap(ring, f) === 2; }, n = overlap(ring, bounds.nepal[0]);
  var d = bounds.district.find(holds), p = !d && bounds.province.find(holds);
  r.part = n === 1 && !d && !p;
  r.where = d ? d.properties.name + ' District' : p ? p.properties.name + ' Province' : n ? 'Nepal' : '';
  drawnName(r);
  // Local levels and wards load on demand. Downloads wait for this, so files get the final name.
  r.named = !d ? Promise.resolve() : loadLocal(d.properties.id).then(function (loc) {
    var f = loc.features.find(holds); if (!f) return;
    r.where = f.properties.name + ', ' + r.where; drawnName(r);
    return loadWards(f.properties.id).then(function (w) {
      w = w.find(holds); if (w && w.properties.id.indexOf('-P') < 0) { r.where = w.properties.name + ', ' + r.where; drawnName(r); }
    });
  }).catch(function (e) { console.warn('Place names', e); });
}
$('place').oninput = function () { var r = S.region; if (r && r.level === 'aoi') { r.place = this.value.replace(/\s+/g, ' ').trim(); drawnName(r); } };
function finishDraw(pts) {
  var xs = pts.map(function (p) { return p.lng; }), ys = pts.map(function (p) { return p.lat; });
  stopDraw(); drewAt = Date.now();
  if (Math.min.apply(null, xs) < 78 || Math.max.apply(null, xs) > 90 || Math.min.apply(null, ys) < 24 || Math.max.apply(null, ys) > 32) {
    hint('Draw inside or close to Nepal.'); return;
  }
  var ring = pts.map(function (p) { return [p.lng, p.lat]; }); ring.push(ring[0]);
  if (!$('level').querySelector('[value=aoi]')) $('level').add(new Option('Drawn area', 'aoi'));
  $('level').value = 'aoi'; $('provinceField').hidden = $('districtField').hidden = $('localField').hidden = $('wardField').hidden = $('regionNote').hidden = true;
  pick++; $('place').value = ''; $('placeField').hidden = false;
  var r = { level: 'aoi', geom: { type: 'Polygon', coordinates: [ring] }, sampled: {} };
  nameDrawn(r, ring); setRegion(r, true);
  // Wait a moment, so that the click or tap that ended the drawing cannot press a button in the box.
  setTimeout(function () { if (S.region === r && !$('nameBox').open) { $('nameInput').value = ''; $('nameBox').showModal(); $('nameInput').focus(); } }, 300);
}
$('nameForm').onsubmit = function (e) { e.preventDefault(); $('place').value = $('nameInput').value; $('place').oninput(); $('nameBox').close(); };
$('nameSkip').onclick = function () { $('nameBox').close(); };
$('nameBox').addEventListener('keydown', function (e) { e.stopPropagation(); });   // Esc closes only the box, not full screen
function startDraw(kind) {
  var again = draw && draw.kind === kind; stopDraw(); if (again) return;
  var style = { color: '#c62839', weight: 2, fillOpacity: .1, interactive: false }, a, pts = [];
  draw = { kind: kind }; $('map').classList.add('drawing');
  $(kind === 'rect' ? 'drawRect' : 'drawPoly').setAttribute('aria-pressed', true);
  if (kind === 'rect') {
    hint('Drag across the map, or click two opposite corners. Click the button again to cancel.');
    map.dragging.disable(); $('map').classList.add('drawing-rect');
    // Pointer events cover mouse, pen and touch. Capture keeps the drag alive outside the map.
    var at;
    draw.down = function (e) {
      if (e.button || !e.isPrimary || e.target.closest('.leaflet-control')) return;
      e.stopPropagation(); $('map').setPointerCapture(e.pointerId);
      if (a) return;
      at = [e.clientX, e.clientY]; a = map.mouseEventToLatLng(e); draw.shape = L.rectangle([a, a], style).addTo(map);
    };
    draw.move = function (e) { if (a && e.isPrimary) draw.shape.setBounds([a, map.mouseEventToLatLng(e)]); };
    draw.up = function (e) {
      // A release close to the start is a click: wait for the second corner.
      if (!a || !e.isPrimary || Math.abs(e.clientX - at[0]) < 6 || Math.abs(e.clientY - at[1]) < 6) return;
      var b = L.latLngBounds(a, map.mouseEventToLatLng(e));
      finishDraw([b.getSouthWest(), b.getSouthEast(), b.getNorthEast(), b.getNorthWest()]);
    };
    ['down', 'move', 'up'].forEach(function (k) { $('map').addEventListener('pointer' + k, draw[k], true); });
  } else {
    hint('Click each corner. Double-click to finish.'); map.doubleClickZoom.disable();
    draw.shape = L.polygon([], style).addTo(map);
    draw.click = function (e) {
      var l = pts[pts.length - 1];
      if (l && map.latLngToContainerPoint(l).distanceTo(map.latLngToContainerPoint(e.latlng)) < 4) return;
      pts.push(e.latlng); draw.shape.setLatLngs(pts);
    };
    draw.move = function (e) { if (pts.length) draw.shape.setLatLngs(pts.concat(e.latlng)); };
    draw.dbl = function () { if (pts.length > 2) finishDraw(pts); };
    map.on('click', draw.click).on('mousemove', draw.move).on('dblclick', draw.dbl);
  }
}
$('drawRect').onclick = function () { startDraw('rect'); };
$('drawPoly').onclick = function () { startDraw('poly'); };

/* ------------------------------- statistics ------------------------------ */
// UTM grid that covers a region, on the source pixels.
function utmGrid(r, maxPixels) {
  var zone = (r.box[0] + r.box[2]) / 2 < 84 ? 44 : 45, f = proj4('WGS84', UTM[zone]);
  var rings = projectRings(r.geom, function (x, y) { return f.forward([x, y]); });
  var b = [Infinity, Infinity, -Infinity, -Infinity];
  rings.forEach(function (q) { q.forEach(function (p) { b = [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]; }); });
  var res = 10; while ((b[2] - b[0]) * (b[3] - b[1]) / (res * res) > maxPixels) res += res < 40 ? 10 : 20;
  var x0 = Math.floor(b[0] / res) * res, yTop = Math.ceil(b[3] / res) * res;
  return { zone: zone, rings: rings, res: res, x0: x0, yTop: yTop, w: Math.ceil((b[2] - x0) / res), h: Math.ceil((yTop - b[1]) / res) };
}
// Read a UTM grid block by block, blank outside the region.
function readRegion(G, year, progress) {
  var N = 1024, out = new Uint8Array(G.w * G.h), jobs = [], q = new Queue(3), done = 0;
  for (var y = 0; y < G.h; y += N) for (var x = 0; x < G.w; x += N) jobs.push([x, y, Math.min(N, G.w - x), Math.min(N, G.h - y)]);
  return Promise.all(jobs.map(function (j) {
    return q.add(function () {
      var x0 = G.x0 + j[0] * G.res, yT = G.yTop - j[1] * G.res, c = document.createElement('canvas'); c.width = j[2]; c.height = j[3];
      var g = c.getContext('2d', { willReadFrequently: true }); tracePath(g, G.rings, x0, yT, G.res); g.fill('evenodd');
      var m = g.getImageData(0, 0, j[2], j[3]).data, any = false;
      for (var i = 3; i < m.length; i += 4) if (m[i] > 127) { any = true; break; }
      return (any ? sampleGrid(year, G.zone, x0, yT, G.res, j[2], j[3]) : Promise.resolve(null)).then(function (a) {
        if (a) for (var r = 0, k = 0; r < j[3]; r++) {
          var o = (j[1] + r) * G.w + j[0];
          for (var i = 0; i < j[2]; i++, k++) if (m[k * 4 + 3] > 127) out[o + i] = a[k];
        }
        if (progress) progress(++done / jobs.length);
      });
    });
  })).then(function () { return out; });
}
function sampledYear(r, y) {
  if (!r.sampled[y]) {
    r.sampled[y] = needLibs().then(function () { r.grid = r.grid || utmGrid(r, AOI_PIXELS); return readRegion(r.grid, y); });
    r.sampled[y].catch(function () { delete r.sampled[y]; });
  }
  return r.sampled[y];
}
// { class code: km2 } for one year
function areaOf(r, y) {
  if (r.stats) {
    var o = {}; r.stats.area[meta.years.indexOf(y)].forEach(function (v, i) { o[meta.codes[i]] = v / 100; }); return Promise.resolve(o);
  }
  return sampledYear(r, y).then(function (a) {
    var o = {}, k = r.grid.res * r.grid.res / 1e6, n = new Float64Array(256);
    for (var i = 0; i < a.length; i++) n[a[i]]++;
    ORDER.forEach(function (c) { o[c] = n[c] * k; }); return o;
  });
}
/* Transition matrix between two years, in km2:
   { codes, cell[from][to], from: { class: total }, to: { class: total }, sum, moved, moves: [[from, to, km2], ...] largest first }
   Totals are summed from the cells, so the table always adds up. */
function matrixOf(r, a, b) {
  var cell = {}, add = function (f, t, v) { if (a > b) { var k = f; f = t; t = k; } (cell[f] = cell[f] || {})[t] = v; }, lo = Math.min(a, b), hi = Math.max(a, b), ready;
  if (r.stats) {   // ready-made figures: whole hectares, changes only, so unchanged = area of the earlier year - what left the class
    var v = r.stats.change[lo + '-' + hi] || [], out = {};
    for (var i = 0; i < v.length; i += 3) { add(v[i], v[i + 1], v[i + 2] / 100); out[v[i]] = (out[v[i]] || 0) + v[i + 2]; }
    r.stats.area[meta.years.indexOf(lo)].forEach(function (h, i) { var c = meta.codes[i]; add(c, c, Math.max(0, Math.round(h - (out[c] || 0))) / 100); });
    ready = Promise.resolve();
  } else ready = Promise.all([sampledYear(r, lo), sampledYear(r, hi)]).then(function (g) {
    var n = new Float64Array(256), k = r.grid.res * r.grid.res / 1e6;
    for (var i = 0; i < g[0].length; i++) if (g[0][i] && g[1][i]) n[g[0][i] * 16 + g[1][i]]++;
    for (var c = 0; c < 256; c++) if (n[c]) add(c >> 4, c & 15, n[c] * k);
  });
  return ready.then(function () {
    var m = { cell: {}, from: {}, to: {}, sum: 0, moved: 0, moves: [] };
    ORDER.forEach(function (f) { m.cell[f] = {}; m.from[f] = m.from[f] || 0; ORDER.forEach(function (t) {
      var v = cell[f] && cell[f][t] || 0; m.cell[f][t] = v; m.from[f] += v; m.to[t] = (m.to[t] || 0) + v; m.sum += v;
      if (f !== t && v) { m.moved += v; m.moves.push([f, t, v]); }
    }); });
    m.moves.sort(function (p, q) { return q[2] - p[2]; });
    m.codes = ORDER.filter(function (c) { return m.from[c] || m.to[c]; });
    return m;
  });
}
function total(o) { return Object.keys(o).reduce(function (s, k) { return s + o[k]; }, 0); }
// One unit for a whole table, chosen from its largest value. Areas are kept in km2 inside the app.
// k: units in a km2, d: decimals in CSV and Excel (exact to one 10 m pixel)
var UNITS = { km2: { t: 'km²', h: 'km2', k: 1, d: 4 }, ha: { t: 'ha', h: 'ha', k: 100, d: 2 }, m2: { t: 'm²', h: 'm2', k: 1e6, d: 0, whole: true },
  ha40: { t: 'ha', h: 'ha', k: 100, d: 0, whole: true } };   // ready-made figures are stored in whole hectares
function unitFor(r, big) { return big >= 10 ? UNITS.km2 : r.stats ? UNITS.ha40 : big >= .01 ? UNITS.ha : UNITS.m2; }
function num(v, u) {
  var a = +(Math.abs(v) * u.k).toFixed(6), d = u.whole || a >= 1000 ? 0 : a >= 10 ? 1 : 2, least = Math.pow(10, -d);
  if (!a) return '0';
  return a < least / 2 ? '<' + least : a.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
// Same decimals in a whole table, at most 2
function fixed(v, u) {
  var d = Math.min(u.d, 2), least = Math.pow(10, -d), a = v * u.k;
  return a > 0 && a < least / 2 ? '<' + least : a.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function signed(v, u) { return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + num(v, u); }
// { class code: '30.1%' }, rounded so that the printed shares add up to exactly 100%
function shares(o) {
  var sum = total(o), out = {}, left = 1000;
  var l = ORDER.filter(function (c) { return o[c] > 0; }).map(function (c) { var t = 1000 * o[c] / sum, n = Math.floor(t); left -= n; return { c: c, n: n, rest: t - n }; });
  l.sort(function (a, b) { return b.rest - a.rest; }).forEach(function (e, i) { var n = e.n + (i < left ? 1 : 0); out[e.c] = n ? (n / 10).toFixed(1) + '%' : '<0.1%'; });
  return out;
}
// { class code: 43.52 }, percent with two decimals that add up to exactly 100
function shares2(o) {
  var sum = total(o), out = {}, left = 10000;
  var l = Object.keys(o).map(function (c) { var t = 10000 * o[c] / sum, n = Math.floor(t); left -= n; return { c: c, n: n, rest: t - n }; });
  l.sort(function (a, b) { return b.rest - a.rest; }).forEach(function (e, i) { out[e.c] = (e.n + (i < left ? 1 : 0)) / 100; });
  return out;
}
function pct(v) { return v >= 9.95 ? v.toFixed(0) + '%' : v >= .05 ? v.toFixed(1) + '%' : v > 0 ? '<0.1%' : '0%'; }
function chip(c) { return '<span class="sw" style="background:' + CLASSES[c][1] + '"></span>' + CLASSES[c][0]; }

/* --------------------------------- results ------------------------------- */
var ticket = 0;
function showResults() {
  var t = ++ticket, r = S.region, box = $('results');
  document.querySelectorAll('.tabs button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === S.tab); });
  $('changeControls').hidden = S.tab !== 'change';
  if (!r.stats) box.innerHTML = '<p class="hint">Calculating from the 10 m files…</p>';
  ({ area: areaTab, trend: trendTab, change: changeTab })[S.tab](r).then(function (html) {
    if (t !== ticket) return;
    box.innerHTML = html + '<p class="hint">' + (r.stats ? 'Areas counted at 40 m.' : 'Areas counted at ' + r.grid.res + ' m.') +
      ' Rangeland includes grass and shrub.</p>';
  }).catch(function (e) {
    console.error(e); if (t !== ticket) return;
    box.innerHTML = '<p class="hint error">Could not read the land-cover files. Check your connection.</p><button type="button" class="btn" id="retry">Try again</button>';
    $('retry').onclick = showResults;
  });
}
function areaTab(r) {
  return areaOf(r, S.year).then(function (o) {
    var sum = total(o), u = unitFor(r, sum), sh = shares(o), top = Math.max.apply(null, ORDER.map(function (c) { return o[c] || 0; })) || 1;
    var rows = ORDER.filter(function (c) { return o[c] > 0; }).sort(function (a, b) { return o[b] - o[a]; });
    return '<table><thead><tr><th>' + S.year + '</th><th class="num">' + u.t + '</th><th class="num">Share</th></tr></thead><tbody>' + rows.map(function (c) {
      return '<tr><td>' + chip(c) + '<div class="bar"><i style="width:' + 100 * o[c] / top + '%;background:' + CLASSES[c][1] + '"></i></div></td><td class="num">' +
        num(o[c], u) + '</td><td class="num">' + sh[c] + '</td></tr>';
    }).join('') + '<tr><td>Total</td><td class="num">' + num(sum, u) + '</td><td class="num">100%</td></tr></tbody></table>';
  });
}
function line(vals, w, h, pad) {
  var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals); if (hi === lo) { hi += 1; lo -= 1; }
  return vals.map(function (v, i) {
    return [pad[3] + i * (w - pad[1] - pad[3]) / Math.max(1, vals.length - 1), pad[0] + (hi - v) / (hi - lo) * (h - pad[0] - pad[2])];
  });
}
var trend = null;
// Show the value of one year on the trend chart, or none when i is -1.
function trendAt(i) {
  var svg = $('trendChart'); if (!svg || !trend || i === trend.i) return;
  trend.i = i; svg.classList.toggle('reading', i >= 0);
  ['trendLine', 'trendDot', 'trendTip'].forEach(function (k) { $(k).toggleAttribute('hidden', i < 0); });
  $('trendRead').textContent = i < 0 ? '' : trend.years[i] + ': ' + num(trend.vals[i], trend.u) + ' ' + trend.u.t;
  if (i < 0) return;
  var q = trend.p[i], tip = $('trendTip');
  $('trendLine').setAttribute('x1', q[0]); $('trendLine').setAttribute('x2', q[0]);
  $('trendDot').setAttribute('cx', q[0]); $('trendDot').setAttribute('cy', q[1]);
  tip.textContent = num(trend.vals[i], trend.u); tip.setAttribute('y', q[1] - 11);
  tip.setAttribute('x', q[0]); tip.setAttribute('text-anchor', i === 0 ? 'start' : i === trend.p.length - 1 ? 'end' : 'middle');
  if (i === 0) tip.setAttribute('x', 2); if (i === trend.p.length - 1) tip.setAttribute('x', trend.w - 2);
}
function trendMove(e) {
  var svg = e.target.closest('#trendChart'); if (!svg) { trendAt(-1); return; }
  var b = svg.getBoundingClientRect(), x = (e.clientX - b.left) * trend.w / b.width, best = 0;
  trend.p.forEach(function (q, i) { if (Math.abs(q[0] - x) < Math.abs(trend.p[best][0] - x)) best = i; });
  trendAt(best);
}
function trendTab(r) {
  var Y = meta.years;
  return Promise.all(Y.map(function (y) { return areaOf(r, y); })).then(function (all) {
    var has = ORDER.filter(function (c) { return c !== 10 && all.some(function (o) { return o[c] > 0; }); });
    var c = has.indexOf(S.trendClass) < 0 ? has[0] : S.trendClass, v = function (k) { return all.map(function (o) { return o[k] || 0; }); };
    var vals = v(c), W = 312, H = 150, p = line(vals, W, H, [22, 14, 40, 14]), hi = vals.indexOf(Math.max.apply(null, vals)), lo = vals.indexOf(Math.min.apply(null, vals));
    var u = unitFor(r, total(all[0]));
    trend = { p: p, u: u, vals: vals, years: Y, i: -1, w: W, h: H };
    var svg = '<svg id="trendChart" tabindex="0" viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' + CLASSES[c][0] + ' area by year. Use the left and right arrow keys to read each year.">' +
      '<line id="trendLine" y1="16" y2="' + (H - 18) + '" hidden/>' +
      '<polyline fill="none" stroke="' + CLASSES[c][1] + '" stroke-width="2.5" points="' + p.map(function (q) { return q.join(); }).join(' ') + '"/>' +
      p.map(function (q, i) {
        return '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="4" fill="' + CLASSES[c][1] + '" stroke="#fff"></circle>' +
          '<text x="' + q[0] + '" y="' + (H - 4) + '" text-anchor="middle">\u2019' + String(Y[i]).slice(2) + '</text>' +
          (i === hi || i === lo ? '<text class="ends" x="' + q[0] + '" y="' + (i === hi ? q[1] - 9 : q[1] + 17) + '" text-anchor="' + (i === 0 ? 'start' : i === Y.length - 1 ? 'end' : 'middle') + '">' + num(vals[i], u) + '</text>' : '');
      }).join('') + '<circle id="trendDot" r="6.5" fill="' + CLASSES[c][1] + '" hidden/><text id="trendTip" hidden></text></svg>';
    return '<p class="sub trend-head"><span>' + chip(c) + ', ' + u.t + '</span><span id="trendRead" aria-live="polite"></span></p>' + svg + '<table><thead><tr><th>Choose a class</th><th></th><th class="num">' + Y[0] + '</th><th class="num">' +
      Y[Y.length - 1] + '</th></tr></thead><tbody>' + has.map(function (k) {
        var w = v(k), s = line(w, 54, 18, [3, 2, 3, 2]);
        return '<tr class="' + (k === c ? 'on' : '') + '"><td><button type="button" class="pick" data-class="' + k + '">' + chip(k) + '</button></td><td><svg width="54" height="18" aria-hidden="true"><polyline fill="none" stroke="#4f5b53" stroke-width="1.5" points="' +
          s.map(function (q) { return q.join(); }).join(' ') + '"/></svg></td><td class="num">' + num(w[0], u) + '</td><td class="num">' + num(w[w.length - 1], u) + '</td></tr>';
      }).join('') + '</tbody></table><p class="hint">Each line uses its own scale, which does not start at zero. Small yearly changes can be mapping error.</p>';
  });
}
// One unit for the net change, area and matrix tables, from the size of the region. Ready-made km2 are exact to 0.01 (1 ha).
function changeUnit(r, m) { var u = unitFor(r, m.sum); return u === UNITS.km2 && r.stats ? { t: u.t, h: u.h, k: 1, d: 2 } : u; }
// Area and share in both years, and net change, as text: [name, area, %, area, %, net]
function areaRows(m, u) {
  var a = shares2(m.from), b = shares2(m.to), net = function (v) { return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + fixed(Math.abs(v), u); };
  return m.codes.map(function (c) { return [CLASSES[c][0], fixed(m.from[c], u), a[c].toFixed(2), fixed(m.to[c], u), b[c].toFixed(2), net(+(m.to[c] - m.from[c]).toFixed(9))]; })
    .concat([['Total', fixed(m.sum, u), '100', fixed(m.sum, u), '100', '']]);
}
function areaHtml(m, u) {
  return '<div class="matrix areas"><table><thead><tr><td></td><th colspan="2">Area (' + S.from + ')</th><th colspan="2">Area (' + S.to + ')</th><th>Net change</th></tr><tr><th>Land cover</th><th>' + u.t + '</th><th>%</th><th>' + u.t + '</th><th>%</th><th>' + u.t + '</th></tr></thead><tbody>' +
    areaRows(m, u).map(function (q) { return '<tr><th scope="row" class="lab">' + q[0] + '</th>' + q.slice(1).map(function (v) { return '<td>' + v + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
}
function matrixHtml(m, u) {
  var n = m.codes.length, name = function (c) { return CLASSES[c][0]; };
  return '<div class="matrix"><table><thead><tr><td colspan="2"></td><th scope="colgroup" colspan="' + n + '">' + S.to + ' (' + u.t + ')</th><td></td></tr><tr><td></td><th class="lab">Land cover</th>' +
    m.codes.map(function (c) { return '<th scope="col"><span>' + name(c) + '</span></th>'; }).join('') + '<th scope="col"><span>Total</span></th></tr></thead><tbody>' +
    m.codes.map(function (f, i) {
      return '<tr>' + (i ? '' : '<th scope="rowgroup" rowspan="' + (n + 1) + '"><span>' + S.from + ' (' + u.t + ')</span></th>') + '<th scope="row" class="lab">' + name(f) + '</th>' +
        m.codes.map(function (t) { return '<td' + (f === t ? ' class="same"' : '') + '>' + fixed(m.cell[f][t], u) + '</td>'; }).join('') + '<td>' + fixed(m.from[f], u) + '</td></tr>';
    }).join('') + '<tr class="sum"><th scope="row" class="lab">Total</th>' + m.codes.map(function (t) { return '<td>' + fixed(m.to[t], u) + '</td>'; }).join('') + '<td class="same">' + fixed(m.sum, u) + '</td></tr></tbody></table></div>';
}
function changeTab(r) {
  if (S.from === S.to) return areaOf(r, S.to).then(function () { return '<p class="hint">Choose two different years.</p>'; });
  return matrixOf(r, S.from, S.to).then(function (m) {
    var net = m.codes.map(function (c) { return [c, m.to[c] - m.from[c]]; });
    var big = Math.max.apply(null, net.map(function (n) { return Math.abs(n[1]); })) || 1, u = changeUnit(r, m);
    return '<div class="only-panel"><p class="sub">Net change, ' + S.from + ' to ' + S.to + '</p><table><tbody>' + net.map(function (n) {
      return '<tr><td>' + chip(n[0]) + '<div class="bar"><i style="width:' + 100 * Math.abs(n[1]) / big + '%;background:' + (n[1] < 0 ? '#b4532a' : '#2f7a4f') +
        '"></i></div></td><td class="num">' + signed(n[1], u) + ' ' + u.t + '</td></tr>';
    }).join('') + '</tbody></table><p class="sub">Largest conversions</p><table><thead><tr><th>From</th><th>To</th><th class="num">' + u.t + '</th></tr></thead><tbody>' +
      m.moves.slice(0, 10).map(function (q) { return '<tr><td>' + chip(q[0]) + '</td><td>' + chip(q[1]) + '</td><td class="num">' + num(q[2], u) + '</td></tr>'; }).join('') +
      '</tbody></table><p class="hint">For every conversion, open or download the transition matrix from the \u2630 menu above.</p></div>' +
      '<div class="only-full"><p class="sub">Area and net change, ' + S.from + ' to ' + S.to + '</p>' + areaHtml(m, u) + '<p class="sub">Transition matrix</p>' + matrixHtml(m, u) + '<p class="hint">' + matrixNote() + '</p></div>' +
      '<p class="hint">' + num(m.moved, u) + ' ' + u.t + ' (' + pct(100 * m.moved / m.sum) + ') changed class. Part of this is mapping error, not real change on the ground.</p>';
  });
}
function matrixNote() { return 'Read across a row to see what each ' + S.from + ' class had become by ' + S.to + '. Shaded cells did not change.'; }
$('results').addEventListener('pointermove', trendMove);
$('results').addEventListener('pointerdown', trendMove);
$('results').addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') trendAt(-1); });
$('results').addEventListener('focusout', function () { trendAt(-1); });
$('results').addEventListener('keydown', function (e) {
  var d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d || e.target.id !== 'trendChart') return;
  e.preventDefault(); var n = trend.p.length; trendAt(trend.i < 0 ? (d > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, trend.i + d)));
});
$('results').addEventListener('click', function (e) {
  var b = e.target.closest('[data-class]'); if (b) { S.trendClass = +b.dataset.class; showResults(); }
});
document.querySelectorAll('.tabs button').forEach(function (b) { b.onclick = function () { S.tab = b.dataset.tab; showResults(); }; });
$('from').onchange = $('to').onchange = function () {
  S.from = +$('from').value; S.to = +$('to').value; showResults(); if (S.mode !== 'cover') drawCover();
};
$('showChange').onclick = function () { S.mode = S.mode === 'change' ? 'cover' : 'change'; drawCover(); };
$('showSwipe').onclick = function () { S.mode = S.mode === 'swipe' ? 'cover' : 'swipe'; drawCover(); };

/* -------------------------------- downloads ------------------------------ */
var toastTimer;
function setDl(t, state) {   // state: 'work' stays until the next message
  var e = $('toast'); clearTimeout(toastTimer); e.textContent = t || ''; e.hidden = !t; e.className = state === true ? 'error' : '';
  if (t && state !== 'work') toastTimer = setTimeout(function () { e.hidden = true; }, state === true ? 12000 : 8000);
}
function save(blob, name) {
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
}
function slug(s) { return s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, ''); }
function nice(x) { var p = Math.pow(10, Math.floor(Math.log10(x))); return [5, 2, 1].map(function (s) { return s * p; }).find(function (s) { return s <= x; }) || p; }

/* Printable map on an A4 page at 300 dpi. */
var FONT = 'px Inter, "Segoe UI", Arial, sans-serif', DPI = 300;
var BOUNDARY_CREDIT = 'Boundaries: Survey Department of Nepal and UN RCO via HDX, CC BY-IGO; Limpiyadhura area: nepali-geo-pro-max, MIT';
function writer(g) {   // one line of text, made smaller when it would be wider than `max`
  return function (t, size, weight, x, y, max) {
    do { g.font = weight + ' ' + size + FONT; size -= 2; } while (g.measureText(t).width > max && size > 14); g.fillText(t, x, y);
  };
}
function wrap(g, t, max) {
  var fit = function (max) {
    var out = [''];
    t.split(' ').forEach(function (w) { var n = out[out.length - 1]; if (n && g.measureText(n + ' ' + w).width > max) out.push(w); else out[out.length - 1] = n ? n + ' ' + w : w; });
    return out;
  };
  // Even out the lines, so that no single word is left on the last one
  var lines = fit(max), even = fit(Math.min(max, g.measureText(t).width / lines.length * 1.1));
  return even.length === lines.length ? even : lines;
}
function dms(v, ax) {
  var s = Math.round(Math.abs(v) * 3600), two = function (n) { return (n < 10 ? '0' : '') + n; };
  return Math.floor(s / 3600) + '\u00b0' + two(Math.floor(s / 60) % 60) + "'" + two(s % 60) + '"' + (v < 0 ? ax[1] : ax[0]);
}
// Round positions between lo and hi, about `n` of them, in whole seconds of arc
function gridSteps(lo, hi, n) {
  var steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 18000], out = [];
  var st = steps.find(function (s) { return (hi - lo) * 3600 / s <= n; }) || 36000;
  for (var k = Math.ceil(lo * 3600 / st); k * st <= hi * 3600; k++) out.push(k * st / 3600);
  return out;
}
// Where the selected area is in Nepal
function drawInset(g, r, cx, top, w, maxH) {
  var nb = geomBox(bounds.nepal[0].geometry), p = merc(nb[0], nb[1]), q = merc(nb[2], nb[3]);
  var pad = 22, res = Math.max((q[0] - p[0]) / (w - 2 * pad), (q[1] - p[1]) / (maxH - 2 * pad)), h = Math.round((q[1] - p[1]) / res) + 2 * pad;
  g.save(); g.translate(cx - w / 2, top); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.strokeStyle = '#16211b'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
  g.translate(w / 2 - (q[0] - p[0]) / res / 2, pad); g.lineJoin = 'round';
  bounds.province.forEach(function (f) { tracePath(g, projectRings(f.geometry, merc), p[0], q[1], res); g.fillStyle = '#f3f3ee'; g.fill('evenodd'); g.strokeStyle = '#7d857f'; g.lineWidth = 2; g.stroke(); });
  tracePath(g, r.rings, p[0], q[1], res); g.fillStyle = '#e01b1b'; g.fill('evenodd'); g.strokeStyle = '#8f1010'; g.lineWidth = 2; g.stroke();
  // Ring a place that would be too small to notice.
  var a = merc(r.box[0], r.box[1]), b = merc(r.box[2], r.box[3]), size = Math.max(b[0] - a[0], b[1] - a[1]) / res;
  if (size < 40) { g.beginPath(); g.arc(((a[0] + b[0]) / 2 - p[0]) / res, (q[1] - (a[1] + b[1]) / 2) / res, Math.max(20, size * .75 + 8), 0, 7); g.strokeStyle = '#e01b1b'; g.lineWidth = 4; g.stroke(); }
  g.restore(); return h;
}
function makeMap(r, year) { return areaOf(r, year).then(function (area) { return drawMap(r, year, area); }); }
function drawMap(r, year, area) {
  var a = merc(r.box[0], r.box[1]), b = merc(r.box[2], r.box[3]), tall = (b[1] - a[1]) / (b[0] - a[0]) > 1.05;
  var W = tall ? 2480 : 3508, H = tall ? 3508 : 2480, fx = 210, fy = 340, fw = W - 420;
  // Legend: each class with area and share, then the total. A tall page gives up map height for long legends.
  var sum = total(area), present = ORDER.filter(function (c) { return area[c] > 0; }), rows = tall ? 99 : 5, fh = H - fy - 730 - (tall ? Math.max(0, present.length - 4) * 64 : 0);
  var res = Math.max((b[0] - a[0]) / (fw * .92), (b[1] - a[1]) / (fh * .92)), w = Math.ceil((b[0] - a[0]) / res), h = Math.ceil((b[1] - a[1]) / res);
  var ox = fx + Math.round((fw - w) / 2), oy = fy + Math.round((fh - h) / 2), left = a[0] - (ox - fx) * res, topY = b[1] + (oy - fy) * res;
  var quick = res >= 2 * WORLD / (256 * Math.pow(2, meta.tileMaxZoom)) * .95 && r.stats;
  var N = 1000, q = new Queue(3), jobs = [], done = 0, body = document.createElement('canvas'); body.width = w; body.height = h;
  var bg = body.getContext('2d');
  for (var y = 0; y < h; y += N) for (var x = 0; x < w; x += N) jobs.push([x, y, Math.min(N, w - x), Math.min(N, h - y)]);
  return Promise.all(jobs.map(function (j) {
    return q.add(function () {
      return (quick ? quickGrid(year, a[0] + j[0] * res, b[1] - j[1] * res, res, j[2], j[3])
        : sampleGrid(year, 'merc', a[0] + j[0] * res, b[1] - j[1] * res, res, j[2], j[3])).then(function (g) {
        var im = bg.createImageData(j[2], j[3]);
        for (var i = 0; i < g.length; i++) { var c = RGB[g[i]]; if (c) { im.data.set(c, i * 4); im.data[i * 4 + 3] = 255; } }
        bg.putImageData(im, j[0], j[1]); setDl('Making the map… ' + Math.round(100 * ++done / jobs.length) + '%', 'work');
      });
    });
  })).then(function () {
    bg.globalCompositeOperation = 'destination-in'; tracePath(bg, r.rings, a[0], b[1], res); bg.fill('evenodd');
    var c = document.createElement('canvas'); c.width = W; c.height = H; var g = c.getContext('2d'), fit = writer(g), ink = '#16211b';
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(body, ox, oy);
    // inner boundaries, then the outline
    g.save(); g.translate(ox, oy); g.lineJoin = 'round';
    var inner = r.level === 'nepal' ? bounds.province : r.level === 'province' ? bounds.district.filter(function (f) { return f.properties.parent === r.id; }) : [];
    g.strokeStyle = '#26352c'; g.lineWidth = 2.5;
    inner.forEach(function (f) { tracePath(g, projectRings(f.geometry, merc), a[0], b[1], res); g.stroke(); });
    g.strokeStyle = '#c62839'; g.lineWidth = 5; tracePath(g, r.rings, a[0], b[1], res); g.stroke(); g.restore();
    // coordinate grid: faint lines, ticks and labels on all four sides
    var lon = function (px) { return (left + (px - fx) * res) / R * 180 / Math.PI; }, lat = function (py) { return mercLat(topY - (py - fy) * res); };
    g.textAlign = 'center'; g.textBaseline = 'middle';
    var rule = function (x1, y1, x2, y2, faint) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.strokeStyle = faint ? 'rgba(22,33,27,.2)' : ink; g.lineWidth = faint ? 2 : 3; g.stroke(); };
    g.fillStyle = ink;
    gridSteps(lon(fx), lon(fx + fw), tall ? 5 : 6).forEach(function (v) {
      var X = fx + (merc(v, 0)[0] - left) / res, t = dms(v, 'EW'); rule(X, fy, X, fy + fh, true); rule(X, fy - 14, X, fy); rule(X, fy + fh, X, fy + fh + 14);
      if (X > fx + 40 && X < fx + fw - 40) { fit(t, 32, 400, X, fy - 36, 400); fit(t, 32, 400, X, fy + fh + 38, 400); }
    });
    gridSteps(lat(fy + fh), lat(fy), tall ? 6 : 4).forEach(function (v) {
      var Y = fy + (topY - merc(0, v)[1]) / res, t = dms(v, 'NS'); rule(fx, Y, fx + fw, Y, true); rule(fx - 14, Y, fx, Y); rule(fx + fw, Y, fx + fw + 14, Y);
      if (Y > fy + 90 && Y < fy + fh - 90) [fx - 38, fx + fw + 38].forEach(function (X) { g.save(); g.translate(X, Y); g.rotate(-Math.PI / 2); fit(t, 32, 400, 0, 0, 400); g.restore(); });
    });
    g.strokeStyle = ink; g.lineWidth = 4; g.strokeRect(fx, fy, fw, fh);
    // title, source and north arrow
    fit('Land Cover Map of ' + inTitle(r) + ' ' + year, 84, 700, W / 2, 120, W - 700);
    fit('Source: ' + SOURCE, 44, 400, W / 2, 218, W - 700);
    var ax = W - 210; g.beginPath();
    [[0, 45], [52, 135], [20, 135], [20, 190], [-20, 190], [-20, 135], [-52, 135]].forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](ax + p[0], p[1]); });
    g.closePath(); g.lineWidth = 5; g.stroke(); fit('N', 48, 700, ax, 226, 80);
    // legend
    var ly = fy + fh + 118, u = unitFor(r, sum), sh = shares(area), wide = 0, end = fx;
    var items = present.map(function (k) { return [k, CLASSES[k][0] + ' (' + num(area[k], u) + ' ' + u.t + ' - ' + sh[k] + ')']; }).concat([[0, 'Total (' + num(sum, u) + ' ' + u.t + ' - 100%)']]);
    g.textAlign = 'left'; fit('Legend', 46, 700, fx, ly, 500); g.font = '400 38' + FONT;
    items.forEach(function (t) { wide = Math.max(wide, Math.min(840, 82 + g.measureText(t[1]).width)); });
    items.forEach(function (t, i) {
      var x = fx + Math.floor(i / rows) * (wide + 50), y = ly + 46 + (i % rows) * 64; end = x + wide;
      if (t[0]) { g.fillStyle = CLASSES[t[0]][1]; g.fillRect(x, y, 64, 44); g.strokeStyle = '#555'; g.lineWidth = 2; g.strokeRect(x, y, 64, 44); }
      g.fillStyle = ink; fit(t[1], 38, t[0] ? 400 : 700, x + 82, y + 24, wide - 82);
    });
    g.textAlign = 'center';
    // inset
    if (r.level !== 'nepal') { var ix = tall ? 1420 : Math.max(W / 2, (end + W - fx - 680) / 2), ih = drawInset(g, r, ix, ly - 26, tall ? 540 : 580, 390); g.fillStyle = ink; fit('Location in Nepal', 32, 400, ix, ly + ih + 4, 500); }
    // scale
    var ground = res * Math.cos(mercLat((a[1] + b[1]) / 2) * Math.PI / 180), bar = nice((tall ? 500 : 640) * ground / 1000), bw = bar * 1000 / ground, sx = W - fx - (tall ? 280 : 360), bx = sx - bw / 2, by = ly + 78;
    var den = ground / (.0254 / DPI), st = Math.pow(10, Math.floor(Math.log10(den)) - 2); den = Math.round(den / st) * st;
    fit('Scale 1 : ' + den.toLocaleString('en-US') + ' on A4 paper', 38, 400, sx, ly + 4, 560);
    for (var i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#fff' : ink; g.fillRect(bx + i * bw / 4, by, bw / 4, 26); }
    g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(bx, by, bw, 26); g.fillStyle = ink;
    var u = bar < 1 ? [1000, ' m'] : [1, ' km'];
    fit('0', 34, 400, bx, by + 62, 80); fit(String(+(bar * u[0] / 2).toFixed(2)), 34, 400, bx + bw / 2, by + 62, 120); fit(+(bar * u[0]).toFixed(2) + u[1], 34, 400, bx + bw, by + 62, 190);
    fit('Coordinates: WGS 84. Drawn in Web Mercator.', 28, 400, sx, by + 130, 560);
    // credits
    fit('Downloaded from ' + APP.name + ', available at ' + APP.url, 40, 700, W / 2, H - 172, W - 400);
    g.font = '400 30' + FONT;
    wrap(g, 'Land cover \u00a9 Impact Observatory and Esri, CC BY 4.0. ' + (r.level === 'ward' ? 'Wards: Survey Department of Nepal via onlinegistools.com. ' : '') + BOUNDARY_CREDIT + '.', W - 420).forEach(function (t, i) { g.fillText(t, W / 2, H - 118 + i * 38); });
    return c;
  });
}

/* Canvas to PNG, JPEG or PDF bytes. All carry 300 dpi, so the printed scale is right. */
var CRC = [];
for (var cn = 0; cn < 256; cn++) { var cc = cn; for (var ck = 0; ck < 8; ck++) cc = cc & 1 ? 0xEDB88320 ^ (cc >>> 1) : cc >>> 1; CRC[cn] = cc; }
function crc32(u) { var c = -1; for (var i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
function canvasBytes(c, type, quality) {
  return new Promise(function (ok, no) { c.toBlob(function (b) { b ? ok(b) : no(new Error('the image could not be made')); }, type, quality); })
    .then(function (b) { return b.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); });
}
function exportCanvas(c, fmt) {
  if (fmt === 'png') return canvasBytes(c, 'image/png').then(function (u) {
    var h = new Uint8Array(21), v = new DataView(h.buffer), ppm = Math.round(DPI / .0254);
    v.setUint32(0, 9); h.set([112, 72, 89, 115], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); h[16] = 1; v.setUint32(17, crc32(h.subarray(4, 17)));
    return new Blob([u.subarray(0, 33), h, u.subarray(33)], { type: 'image/png' });
  });
  return canvasBytes(c, 'image/jpeg', .93).then(function (u) {
    if (u[6] === 74 && u[7] === 70) u.set([1, DPI >> 8, DPI & 255, DPI >> 8, DPI & 255], 13);   // JFIF density
    if (fmt === 'jpg') return new Blob([u], { type: 'image/jpeg' });
    // One A4 page holding the image at 300 dpi, or smaller if it would not fit.
    var land = c.width > c.height, pw = land ? 841.89 : 595.28, ph = land ? 595.28 : 841.89, k = Math.min(72 / DPI, pw / c.width, ph / c.height), w = c.width * k, h = c.height * k;
    var y = Math.min(ph - h, Math.max((ph - h) / 2, ph - h - 36)), page = 'q ' + [w, 0, 0, h, (pw - w) / 2, y].map(function (n) { return n.toFixed(2); }).join(' ') + ' cm /I Do Q';
    var enc = new TextEncoder(), parts = [], at = 0, offs = [], add = function (p) { p = typeof p === 'string' ? enc.encode(p) : p; parts.push(p); at += p.length; };
    var obj = function (n, t) { offs[n] = at; add(n + ' 0 obj\n' + t); };
    add('%PDF-1.4\n');
    obj(1, '<</Type/Catalog/Pages 2 0 R>>\nendobj\n'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n');
    obj(3, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + pw + ' ' + ph + ']/Resources<</XObject<</I 5 0 R>>>>/Contents 4 0 R>>\nendobj\n');
    obj(4, '<</Length ' + page.length + '>>\nstream\n' + page + '\nendstream\nendobj\n');
    obj(5, '<</Type/XObject/Subtype/Image/Width ' + c.width + '/Height ' + c.height + '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ' + u.length + '>>\nstream\n'); add(u); add('\nendstream\nendobj\n');
    var xref = at; add('xref\n0 6\n0000000000 65535 f \n' + offs.slice(1).map(function (o) { return String(o).padStart(10, '0') + ' 00000 n \n'; }).join('') + 'trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  });
}

/* Class table (raster attribute table) for a thematic GeoTIFF. It is written inside
 * the file (GDAL 3.11+) and beside it for ArcGIS (.vat.dbf), older GDAL (.aux.xml)
 * and the QGIS legend (.qml). */
function classRows(data, res) {
  var n = new Float64Array(256), sum = 0;
  for (var i = 0; i < data.length; i++) n[data[i]]++;
  ORDER.forEach(function (c) { sum += n[c]; });
  return ORDER.filter(function (c) { return n[c]; }).sort(function (a, b) { return a - b; }).map(function (c) {
    return [c, n[c], CLASSES[c][0]].concat(RGB[c], +(n[c] * res * res / 1e6).toFixed(4), +(100 * n[c] / sum).toFixed(3));
  });
}
// name, GDAL type and usage, then dBASE type, width and decimals
var COLS = [['Value', 'Integer', 0, 'MinMax', 5, 'N', 9, 0], ['Count', 'Integer', 0, 'PixelCount', 1, 'N', 10, 0], ['Class', 'String', 2, 'Name', 2, 'C', 40, 0],
  ['Red', 'Integer', 0, 'Red', 6, 'N', 4, 0], ['Green', 'Integer', 0, 'Green', 7, 'N', 4, 0], ['Blue', 'Integer', 0, 'Blue', 8, 'N', 4, 0],
  ['Area_km2', 'Real', 1, 'Generic', 0, 'N', 16, 4], ['Percent', 'Real', 1, 'Generic', 0, 'N', 9, 3]];
function ratXml(rows) {
  return '<GDALRasterAttributeTable tableType="thematic">' + COLS.map(function (c, i) {
    return '<FieldDefn index="' + i + '"><Name>' + c[0] + '</Name><Type typeAsString="' + c[1] + '">' + c[2] + '</Type><Usage usageAsString="' + c[3] + '">' + c[4] + '</Usage></FieldDefn>';
  }).join('') + rows.map(function (r, i) {
    return '<Row index="' + i + '">' + r.map(function (v) { return '<F>' + esc(v) + '</F>'; }).join('') + '</Row>';
  }).join('') + '</GDALRasterAttributeTable>';
}
function auxXml(rows) {
  var names = []; for (var i = 0; i <= 11; i++) names.push('<Category>' + (i ? CLASSES[i] ? CLASSES[i][0] : '' : 'No data') + '</Category>');
  return '<PAMDataset><PAMRasterBand band="1"><CategoryNames>' + names.join('') + '</CategoryNames>' + ratXml(rows) + '</PAMRasterBand></PAMDataset>';
}
function qml(rows) {
  return '<!DOCTYPE qgis PUBLIC \'http://mrcc.com/qgis.dtd\' \'SYSTEM\'>\n<qgis version="3.28.0" styleCategories="Symbology"><pipe><rasterrenderer type="paletted" band="1" opacity="1" alphaBand="-1" nodataColor=""><colorPalette>' +
    rows.map(function (r) { return '<paletteEntry value="' + r[0] + '" label="' + esc(r[2]) + '" color="' + CLASSES[r[0]][1] + '" alpha="255"/>'; }).join('') + '</colorPalette></rasterrenderer></pipe></qgis>';
}
function dbf(rows) {
  var len = COLS.reduce(function (s, c) { return s + c[6]; }, 1), head = 32 + COLS.length * 32 + 1;
  var u = new Uint8Array(head + rows.length * len + 1).fill(32), v = new DataView(u.buffer), d = new Date();
  var text = function (at, s) { for (var i = 0; i < s.length; i++) u[at + i] = s.charCodeAt(i); };
  u.fill(0, 0, head); u.set([3, d.getFullYear() - 1900, d.getMonth() + 1, d.getDate()]);
  v.setUint32(4, rows.length, true); v.setUint16(8, head, true); v.setUint16(10, len, true);
  COLS.forEach(function (c, i) { var o = 32 + i * 32; text(o, c[0]); text(o + 11, c[5]); u[o + 16] = c[6]; u[o + 17] = c[7]; });
  u[head - 1] = 13; u[u.length - 1] = 26;
  rows.forEach(function (r, i) {
    var o = head + i * len + 1;
    COLS.forEach(function (c, k) { var t = c[5] === 'N' ? r[k].toFixed(c[7]).padStart(c[6]) : r[k]; text(o, t); o += c[6]; });
  });
  return u;
}
/* A plain ZIP without further compression; the GeoTIFF is already compressed. */
function zip(list) {
  var parts = [], dir = [], pos = 0, size = 0, d = new Date();
  var time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
  list.forEach(function (f) {
    var name = new TextEncoder().encode(f[0]), u = f[1], crc = crc32(u);
    var same = function (v, o) { [[0, 20], [2, 0x800], [4, 0], [6, time], [8, date]].forEach(function (x) { v.setUint16(o + x[0], x[1], true); }); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, u.length, true); v.setUint32(o + 18, u.length, true); v.setUint16(o + 22, name.length, true); };
    var h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); same(h, 4);
    var e = new DataView(new ArrayBuffer(46)); e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); same(e, 6); e.setUint32(42, pos, true);
    parts.push(h.buffer, name, u); dir.push(e.buffer, name); pos += 30 + name.length + u.length; size += 46 + name.length;
  });
  var z = new DataView(new ArrayBuffer(22)); z.setUint32(0, 0x06054b50, true); z.setUint16(8, list.length, true); z.setUint16(10, list.length, true); z.setUint32(12, size, true); z.setUint32(16, pos, true);
  return new Blob(parts.concat(dir, z.buffer), { type: 'application/zip' });
}
/* A small GeoTIFF writer: one 8-bit band, compressed, with class colours and class table. */
function deflate(u8) {
  if (!window.CompressionStream) return Promise.resolve(null);
  return new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer().then(function (b) { return new Uint8Array(b); });
}
function writeTiff(data, G, text, rat) {
  var RPS = 256, strips = [], packed = !!window.CompressionStream;
  for (var y = 0; y < G.h; y += RPS) strips.push(data.subarray(y * G.w, Math.min(G.h, y + RPS) * G.w));
  return Promise.all(strips.map(function (s) { return packed ? deflate(s) : s; })).then(function (st) {
    var cmap = new Array(768).fill(0);
    ORDER.forEach(function (c) { RGB[c].forEach(function (v, k) { cmap[k * 256 + c] = v * 257; }); });
    var pos = 8, off = st.map(function (s) { var o = pos; pos += s.length + (s.length & 1); return o; });
    var ascii = function (s) { return Array.from(new TextEncoder().encode(s + '\0')); };
    var tags = [[256, 4, [G.w]], [257, 4, [G.h]], [258, 3, [8]], [259, 3, [packed ? 8 : 1]], [262, 3, [3]], [270, 2, ascii(text)],
      [273, 4, off], [277, 3, [1]], [278, 4, [RPS]], [279, 4, st.map(function (s) { return s.length; })], [284, 3, [1]], [320, 3, cmap],
      [33550, 12, [G.res, G.res, 0]], [33922, 12, [0, 0, 0, G.x0, G.yTop, 0]],
      [34735, 3, [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 32600 + G.zone]], 
      [42112, 2, ascii('<GDALMetadata><Item name="DEFAULT_RASTER_ATTRIBUTE_TABLE" sample="0" role="rat">' + rat + '</Item></GDALMetadata>')], [42113, 2, ascii('0')]];
    var SZ = { 2: 1, 3: 2, 4: 4, 12: 8 }, ifd = pos, extra = ifd + 2 + tags.length * 12 + 4, end = extra;
    tags.forEach(function (t) { var n = t[2].length * SZ[t[1]]; if (n > 4) { end += end & 1; t.offset = end; end += n; } });
    var head = new Uint8Array([73, 73, 42, 0, 0, 0, 0, 0]); new DataView(head.buffer).setUint32(4, ifd, true);
    var tail = new DataView(new ArrayBuffer(end - ifd)), p = 2; tail.setUint16(0, tags.length, true);
    var put = function (type, at, v) { type === 2 ? tail.setUint8(at, v) : type === 3 ? tail.setUint16(at, v, true) : type === 4 ? tail.setUint32(at, v, true) : tail.setFloat64(at, v, true); };
    tags.forEach(function (t) {
      tail.setUint16(p, t[0], true); tail.setUint16(p + 2, t[1], true); tail.setUint32(p + 4, t[2].length, true);
      var at = p + 8; if (t.offset) { tail.setUint32(p + 8, t.offset, true); at = t.offset - ifd; }
      t[2].forEach(function (v, i) { put(t[1], at + i * SZ[t[1]], v); }); p += 12;
    });
    var parts = [head]; st.forEach(function (s) { parts.push(s); if (s.length & 1) parts.push(new Uint8Array(1)); }); parts.push(tail.buffer);
    return new Blob(parts, { type: 'image/tiff' });
  });
}
function makeTiff(r, year, base) {
  return needLibs().then(function () {
    var G = utmGrid(r, MAX_PIXELS);
    return readRegion(G, year, function (f) { setDl('Reading ' + G.res + ' m data… ' + Math.round(f * 100) + '%', 'work'); }).then(function (d) {
      var rows = classRows(d, G.res), names = ORDER.slice().sort(function (a, b) { return a - b; }).map(function (c) { return c + '=' + CLASSES[c][0]; }).join('; ');
      return writeTiff(d, G, 'Land cover ' + year + ', ' + r.name + '. Classes: 0=No data; ' + names + '. Source: Impact Observatory and Esri, CC BY 4.0. Clipped by ' + APP.name + '.', ratXml(rows)).then(function (b) { return b.arrayBuffer(); }).then(function (b) {
        var file = base + '_' + G.res + 'm', enc = new TextEncoder();
        return { res: G.res, name: file + '.zip', blob: zip([[file + '.tif', new Uint8Array(b)], [file + '.tif.aux.xml', enc.encode(auxXml(rows))], [file + '.tif.vat.dbf', dbf(rows)], [file + '.qml', enc.encode(qml(rows))]]) };
      });
    });
  });
}
/* What the open tab shows, as plain tables: { title, file, tables: [{ name, head, rows }] } */
function tabData(r) {
  var Y = meta.years, last = Y[Y.length - 1], label = function (c) { return CLASSES[c][0]; }, n = function (v, u) { return +((v || 0) * u.k).toFixed(u.d); };
  if (S.tab === 'area') return areaOf(r, S.year).then(function (o) {
    var sum = total(o), u = unitFor(r, sum), cs = ORDER.filter(function (c) { return o[c] > 0; }).sort(function (a, b) { return o[b] - o[a]; });
    return { kind: 'area', unit: u, title: 'Land cover of ' + inTitle(r) + ', ' + S.year, file: 'area_' + slug(r.name) + '_' + S.year, codes: cs, vals: o, sum: sum,
      tables: [{ name: 'Area ' + S.year, head: ['Class', 'Area (' + u.h + ')', 'Share (%)'], rows: cs.map(function (c) { return [label(c), n(o[c], u), +(100 * o[c] / sum).toFixed(2)]; }).concat([['Total', n(sum, u), 100]]) }] };
  });
  if (S.tab === 'trend') return Promise.all(Y.map(function (y) { return areaOf(r, y); })).then(function (all) {
    var cs = ORDER.filter(function (c) { return all.some(function (o) { return o[c] > 0; }); }), has = cs.filter(function (c) { return c !== 10; }), c = has.indexOf(S.trendClass) < 0 ? has[0] : S.trendClass;
    var u = unitFor(r, total(all[0]));
    return { kind: 'trend', unit: u, title: CLASSES[c][0] + ' in ' + inTitle(r) + ', ' + Y[0] + ' to ' + last, file: 'trend_' + slug(r.name) + '_' + Y[0] + '-' + last, code: c, codes: cs, all: all,
      tables: [{ name: 'Area by year (' + u.h + ')', head: ['Class, ' + u.h].concat(Y), rows: cs.map(function (k) { return [label(k)].concat(all.map(function (o) { return n(o[k], u); })); }) }] };
  });
  if (S.from === S.to) return Promise.reject(new Error('choose two different years'));
  return matrixOf(r, S.from, S.to).then(function (m) {
    var cs = m.codes, net = cs.map(function (c) { return m.to[c] - m.from[c]; }), u = changeUnit(r, m), t = ' (' + u.h + ')';
    var head = [S.from + ' (rows) to ' + S.to + ' (columns), ' + u.h].concat(cs.map(label), 'Total');
    var rows = cs.map(function (f) { return [label(f)].concat(cs.map(function (k) { return n(m.cell[f][k], u); }), n(m.from[f], u)); }).concat([['Total'].concat(cs.map(function (k) { return n(m.to[k], u); }), n(m.sum, u))]);
    var a = shares2(m.from), b = shares2(m.to), area = cs.map(function (c, i) { return [label(c), n(m.from[c], u), a[c], n(m.to[c], u), b[c], n(net[i], u)]; }).concat([['Total', n(m.sum, u), 100, n(m.sum, u), 100, 0]]);
    return { kind: 'change', unit: u, title: 'Land cover change in ' + inTitle(r) + ', ' + S.from + ' to ' + S.to, file: 'change_' + slug(r.name) + '_' + S.from + '-' + S.to, codes: cs, matrix: m,
      tables: [{ name: 'Area and net change', head: ['Class', S.from + t, S.from + ' (%)', S.to + t, S.to + ' (%)', 'Net change' + t], rows: area, sheet: areaSheet(area, u) },
        { name: 'Transition matrix', head: head, rows: rows, sheet: matrixSheet(rows, cs.map(label), S.from + t, S.to + t) }] };
  });
}
// Excel layout of the area table: shaded every other row, like a report
function areaSheet(rows, u) {
  var last = rows.length - 1;
  return {
    rows: [[['', 18], ['Area (' + S.from + ')', 18], ['', 18], ['Area (' + S.to + ')', 18], ['', 18], ['Net change', 18]], ['Land cover', u.h, '%', u.h, '%', u.h].map(function (v) { return [v, 2]; })]
      .concat(rows.map(function (q, i) { var st = i === last ? [19, 7, 14, 7, 14, 17] : i % 2 ? [9, 5, 12, 5, 12, 15] : [10, 11, 13, 11, 13, 16]; return q.map(function (v, k) { return [i === last && k === 5 ? '' : v, st[k]]; }); })),
    merges: ['B1:C1', 'D1:E1'], cols: '<col min="1" max="1" width="22" customWidth="1"/><col min="2" max="6" width="14" customWidth="1"/>'
  };
}
// The matrix as laid out in Excel: rows of [value, style] (styles are listed in makeXlsx), merged cells and column widths
function matrixSheet(rows, names, from, to) {
  var n = names.length, end = String.fromCharCode(66 + n);
  return {
    rows: [[['', 2], ['', 2]].concat(names.map(function (x, i) { return [i ? '' : to, 2]; }), [['', 2]]),
      [['', 2], ['Land cover', 4]].concat(names.map(function (x) { return [x, 3]; }), [['Total', 3]])]
      .concat(rows.map(function (q, i) {
        return [[i ? '' : from, 3]].concat(q.map(function (v, k) { return [v, !k ? 4 : i === n ? (k > n ? 8 : 7) : k === i + 1 ? 6 : 5]; }));
      })),
    merges: ['A1:B1', 'C1:' + end + '1', 'A3:A' + (n + 3)], tall: 2,
    cols: '<col min="1" max="1" width="6" customWidth="1"/><col min="2" max="2" width="20" customWidth="1"/><col min="3" max="' + (n + 3) + '" width="12" customWidth="1"/>'
  };
}
function countedAt(r) { return 'Areas counted at ' + (r.stats ? 40 : r.grid.res) + ' m. Rangeland includes grass and shrub.'; }
function makeCsv(r) {
  return tabData(r).then(function (d) {
    var cell = function (v) { return typeof v === 'string' ? '"' + v.replace(/"/g, '""') + '"' : v; }, line = function (q) { return q.map(cell).join(','); };
    return { file: d.file, blob: new Blob(['\ufeff' + d.tables.map(function (t) {
      return [line(['Region'].concat(t.head))].concat(t.rows.map(function (q) { return line([r.name].concat(q)); })).join('\r\n');
    }).join('\r\n\r\n')], { type: 'text/csv' }) };
  });
}
function makeXlsx(r) {
  return tabData(r).then(function (d) {
    var sheets = d.tables.concat([{ name: 'About', head: ['About', ''], rows: [['Title', d.title], ['Region', r.name], ['Source', SOURCE + ', CC BY 4.0'], ['Boundaries', BOUNDARY_CREDIT + (r.level === 'ward' ? '; wards: Survey Department of Nepal via onlinegistools.com' : '')], ['Counting', countedAt(r)], ['Downloaded from', APP.name + ', ' + APP.url]] }]);
    var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/', enc = new TextEncoder();
    var row = function (q, i) {
      return '<row r="' + (i + 1) + '">' + q.map(function (v, k) {
        var at = ' r="' + String.fromCharCode(65 + k) + (i + 1) + '"' + (i ? '' : ' s="1"');
        return typeof v === 'number' ? '<c' + at + '><v>' + v + '</v></c>' : '<c' + at + ' t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
      }).join('') + '</row>';
    };
    var laid = function (q, i, tall) {
      return '<row r="' + (i + 1) + '"' + (i + 1 === tall ? ' ht="105" customHeight="1"' : '') + '>' + q.map(function (e, k) {
        var at = ' r="' + String.fromCharCode(65 + k) + (i + 1) + '" s="' + e[1] + '"';
        return e[0] === '' ? '<c' + at + '/>' : typeof e[0] === 'number' ? '<c' + at + '><v>' + e[0] + '</v></c>' : '<c' + at + ' t="inlineStr"><is><t>' + esc(e[0]) + '</t></is></c>';
      }).join('') + '</row>';
    };
    // styles: 0 plain, 1 bold; for the matrix, all with borders: 2 centred, 3 turned, 4 row name, 5 number, 6 unchanged, 7 total, 8 grand total;
    // for the area table: 9 and 10 name (plain, shaded), 11 number shaded, 12 to 14 percent (plain, shaded, total), 15 to 17 net change (same), 18 shaded heading, 19 'Total'
    var box = function (font, fill, num, align) { return '<xf numFmtId="' + num + '" fontId="' + font + '" fillId="' + fill + '" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"' + (align ? ' applyAlignment="1"><alignment ' + align + '/></xf>' : '/>'); }, nf = d.unit.d ? 4 : 3;
    var side = ['left', 'right', 'top', 'bottom'].map(function (e) { return '<' + e + ' style="thin"><color rgb="FFBFBFBF"/></' + e + '>'; }).join('');
    var f = [['[Content_Types].xml', '<Types xmlns="' + NS + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (t, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>'],
      ['_rels/.rels', '<Relationships xmlns="' + NS + 'package/2006/relationships"><Relationship Id="rId1" Type="' + NS + 'officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<workbook xmlns="' + NS + 'spreadsheetml/2006/main" xmlns:r="' + NS + 'officeDocument/2006/relationships"><sheets>' + sheets.map(function (t, i) { return '<sheet name="' + esc(t.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<Relationships xmlns="' + NS + 'package/2006/relationships">' + sheets.map(function (t, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + NS + 'officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId99" Type="' + NS + 'officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', '<styleSheet xmlns="' + NS + 'spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="' + (d.unit.d ? '+#,##0.00;-#,##0.00;0.00' : '+#,##0;-#,##0;0') + '"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD0D0D0"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E7E8"/></patternFill></fill></fills><borders count="2"><border/><border>' + side + '</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="20"><xf fontId="0" xfId="0"/><xf fontId="1" xfId="0" applyFont="1"/>' +
        box(1, 0, 0, 'horizontal="center" vertical="center"') + box(1, 0, 0, 'horizontal="center" vertical="center" textRotation="90" wrapText="1"') + box(1, 0, 0, 'vertical="center"') + box(0, 0, nf) + box(0, 2, nf) + box(1, 0, nf) + box(1, 2, nf) +
        box(0, 0, 0) + box(0, 3, 0) + box(0, 3, nf) + box(0, 0, 2) + box(0, 3, 2) + box(1, 0, 1) + box(0, 0, 164) + box(0, 3, 164) + box(1, 0, 164) + box(1, 3, 0, 'horizontal="center" vertical="center"') + box(1, 0, 0, 'horizontal="right"') + '</cellXfs></styleSheet>']]
      .concat(sheets.map(function (t, i) {
        if (t.sheet) return ['xl/worksheets/sheet' + (i + 1) + '.xml', '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>' + t.sheet.cols + '</cols><sheetData>' + t.sheet.rows.map(function (q, k) { return laid(q, k, t.sheet.tall); }).join('') + '</sheetData><mergeCells count="' + t.sheet.merges.length + '">' +
          t.sheet.merges.map(function (e) { return '<mergeCell ref="' + e + '"/>'; }).join('') + '</mergeCells><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>'];
        return ['xl/worksheets/sheet' + (i + 1) + '.xml', '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="12" width="' + (t.name === 'About' ? 90 : 17) + '" customWidth="1"/></cols><sheetData>' + [t.head].concat(t.rows).map(row).join('') + '</sheetData></worksheet>'];
      }));
    return zip(f.map(function (e) { return [e[0], enc.encode(x + e[1])]; })).arrayBuffer().then(function (b) {
      return { file: d.file, blob: new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) };
    });
  });
}
// Draws the area table: two heading rows, one row per class and a total, 64 px each
function areaFigure(g, text, d, x, y, w) {
  var u = d.unit, rows = areaRows(d.matrix, u), RH = 64, at = [0, 500, 830, 1050, 1380, 1600, w], h = (rows.length + 2) * RH;
  g.fillStyle = '#e7e7e8'; g.fillRect(x, y, w, RH); rows.forEach(function (q, i) { if (i % 2 === 0 && i < rows.length - 1) g.fillRect(x, y + (i + 2) * RH, w, RH); });
  g.strokeStyle = '#a9aea9'; g.lineWidth = 2; g.strokeRect(x, y, w, h); g.fillStyle = '#c4c8c4';
  [1, 3, 5].forEach(function (k) { g.fillRect(x + at[k], y, 2, h); }); [2, 4].forEach(function (k) { g.fillRect(x + at[k], y + RH, 2, h - RH); }); g.fillRect(x, y + h - RH, w, 2);
  [['Area (' + S.from + ')', 1, 3], ['Area (' + S.to + ')', 3, 5], ['Net change', 5, 6]].forEach(function (e) { text(e[0], 34, 700, x + (at[e[1]] + at[e[2]]) / 2, y + RH / 2, 'center', 320); });
  ['Land cover', u.t, '%', u.t, '%', u.t].forEach(function (t, k) { text(t, 34, 700, x + (at[k] + at[k + 1]) / 2, y + RH * 1.5, 'center'); });
  rows.forEach(function (q, i) {
    var yy = y + (i + 2.5) * RH, end = i === rows.length - 1;
    q.forEach(function (v, k) { text(v, 34, end ? 700 : 400, k || end ? x + at[k + 1] - 24 : x + 14, yy, k || end ? 'right' : 'left', at[k + 1] - at[k] - 34); });
  });
}
// Draws the transition matrix: a 60 px heading, 230 px of turned class names, then rows of 70 px
function matrixFigure(g, text, d, x, y, w) {
  var m = d.matrix, u = d.unit, cs = d.codes, n = cs.length, RH = 70, x0 = x + 70, x1 = x0 + 330, last = 210, cw = (x + w - last - x1) / n, y0 = y + 290, bottom = y0 + (n + 1) * RH;
  var left = function (k) { return x1 + k * cw; }, wide = function (k) { return k < n ? cw : last; }, size = 32, box = function (a, b, p, q) { g.strokeRect(a, b, p, q); };
  var all = cs.map(function (f) { return cs.map(function (t) { return fixed(m.cell[f][t], u); }).concat(fixed(m.from[f], u)); }).concat([cs.map(function (t) { return fixed(m.to[t], u); }).concat(fixed(m.sum, u))]);
  // one text size for the whole table: the largest that fits every cell
  var fits = function () { return all.every(function (q, i) { return q.every(function (v, k) { g.font = (i === n ? '700 ' : '400 ') + size + FONT; return g.measureText(v).width <= wide(k) - 20; }); }); };
  while (size > 14 && !fits()) size--;
  var turned = function (t, cx, cy, max) { g.save(); g.translate(cx, cy); g.rotate(-Math.PI / 2); text(t, 30, 700, 0, 0, 'center', max); g.restore(); };
  g.fillStyle = '#d0d0d0'; cs.forEach(function (c, i) { g.fillRect(left(i), y0 + i * RH, cw, RH); }); g.fillRect(left(n), y0 + n * RH, last, RH);
  g.strokeStyle = '#a9aea9'; g.lineWidth = 2; box(x, y, w, bottom - y); box(x1, y, n * cw, 60); box(x, y0, 70, bottom - y0);
  for (var i = 0; i <= n; i++) {
    box(left(i), y + 60, wide(i), 230); box(x0, y0 + i * RH, 330, RH);
    for (var k = 0; k <= n; k++) box(left(k), y0 + i * RH, wide(k), RH);
  }
  text(S.to + ' (' + u.t + ')', 32, 700, x1 + n * cw / 2, y + 31, 'center'); text('Land cover', 30, 700, x0 + 14, y0 - 34, 'left', 300); turned(S.from + ' (' + u.t + ')', x + 35, (y0 + bottom) / 2, 400);
  cs.map(function (c) { return CLASSES[c][0]; }).concat('Total').forEach(function (t, i) {
    var cx = left(i) + wide(i) / 2, two = t.length > 13 && t.indexOf(' ') > 0 ? [t.slice(0, t.indexOf(' ')), t.slice(t.indexOf(' ') + 1)] : [t];
    two.forEach(function (e, k) { turned(e, cx + (two.length > 1 ? (k ? 18 : -18) : 0), y + 175, 210); }); text(t, 30, 700, x0 + 14, y0 + (i + .5) * RH, 'left', 305);
  });
  all.forEach(function (q, i) { q.forEach(function (v, k) { text(v, size, i === n ? 700 : 400, left(k) + wide(k) - 10, y0 + (i + .5) * RH, 'right'); }); });
}
/* The open tab as a picture: chart, table and source. */
function makeFigure(r) {
  return tabData(r).then(function (d) {
    var W = 2100, M = 110, c = document.createElement('canvas'), g = c.getContext('2d'), fit = writer(g), ink = '#16211b', soft = '#4f5b53', y = 0;
    var n = d.codes.length, u = d.unit;
    var H = d.kind === 'area' ? 330 + n * 116 + 250 : d.kind === 'trend' ? 1080 + n * 62 + 190 : 280 + (n + 3) * 64 + 460 + (n + 1) * 70 + 210;
    c.width = W; c.height = H; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'middle';
    var text = function (t, size, weight, x, yy, align, max, color) { g.textAlign = align || 'left'; g.fillStyle = color || ink; fit(String(t), size, weight, x, yy, max || W); };
    var swatch = function (k, x, yy) { g.fillStyle = CLASSES[k][1]; g.fillRect(x, yy - 17, 34, 34); g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 2; g.strokeRect(x, yy - 17, 34, 34); };
    var rule = function (yy) { g.fillStyle = '#d9d8cd'; g.fillRect(M, yy, W - 2 * M, 2); };
    text(d.title, 62, 700, W / 2, 100, 'center', W - 2 * M); text('Source: ' + SOURCE, 34, 400, W / 2, 172, 'center', W - 2 * M, soft);
    if (d.kind === 'area') {
      text(u.t, 34, 600, 1690, 260, 'right', 300, soft); text('Share', 34, 600, W - M, 260, 'right', 300, soft);
      var top = d.vals[d.codes[0]], sh = shares(d.vals); y = 330;
      d.codes.forEach(function (k) {
        text(CLASSES[k][0], 40, 400, M, y, 'left', 400); g.fillStyle = '#f0efe8'; g.fillRect(560, y - 32, 860, 64);
        g.fillStyle = CLASSES[k][1]; g.fillRect(560, y - 32, Math.max(3, 860 * d.vals[k] / top), 64);
        text(num(d.vals[k], u), 40, 400, 1690, y, 'right', 260); text(sh[k], 40, 400, W - M, y, 'right', 200); y += 116;
      });
      rule(y - 50); text('Total', 40, 700, M, y, 'left'); text(num(d.sum, u), 40, 700, 1690, y, 'right', 260); text('100%', 40, 700, W - M, y, 'right', 200);
    } else if (d.kind === 'trend') {
      var vals = d.all.map(function (o) { return o[d.code] || 0; }), p = line(vals, W - 2 * M, 640, [90, 90, 90, 90]).map(function (q) { return [q[0] + M, q[1] + 260]; });
      text(u.t, 34, 600, M, 260, 'left', 200, soft); rule(892);
      g.beginPath(); p.forEach(function (q, i) { g[i ? 'lineTo' : 'moveTo'](q[0], q[1]); }); g.strokeStyle = CLASSES[d.code][1]; g.lineWidth = 9; g.lineJoin = 'round'; g.stroke();
      p.forEach(function (q, i) {
        g.beginPath(); g.arc(q[0], q[1], 14, 0, 7); g.fillStyle = CLASSES[d.code][1]; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke();
        var low = i > 0 && i < p.length - 1 ? q[1] >= p[i - 1][1] && q[1] >= p[i + 1][1] : q[1] > p[i ? i - 1 : 1][1];
        g.font = '600 34' + FONT; g.textAlign = 'center'; g.strokeStyle = '#fff'; g.lineWidth = 12; g.strokeText(num(vals[i], u), q[0], q[1] + (low ? 44 : -44));
        text(num(vals[i], u), 34, 600, q[0], q[1] + (low ? 44 : -44), 'center', 210); text(meta.years[i], 34, 400, q[0], 930, 'center', 200, soft);
      });
      y = 1022; text('All classes, ' + u.t, 34, 700, M, y); var cw = 164, x0 = W - M - (vals.length - 1) * cw;
      meta.years.forEach(function (v, i) { text(v, 30, 600, x0 + i * cw, y, 'right', cw - 10, soft); }); y += 62;
      d.codes.forEach(function (k) {
        rule(y - 31); swatch(k, M, y); text(CLASSES[k][0], 34, k === d.code ? 700 : 400, M + 52, y, 'left', 350);
        d.all.forEach(function (o, i) { text(num(o[k] || 0, u), 32, k === d.code ? 700 : 400, x0 + i * cw, y, 'right', cw - 14); }); y += 62;
      });
    } else {
      text('Area and net change', 34, 700, M, 245); y = 280; areaFigure(g, text, d, M, y, W - 2 * M); y += (n + 3) * 64 + 70;
      text('Transition matrix', 34, 700, M, y); y += 40; matrixFigure(g, text, d, M, y, W - 2 * M);
      text(matrixNote(), 30, 400, W / 2, y + 340 + (n + 1) * 70, 'center', W - 2 * M, soft);
    }
    text(countedAt(r) + ' Part of any yearly change can be mapping error.', 30, 400, W / 2, H - 122, 'center', W - 2 * M, soft);
    text('Downloaded from ' + APP.name + ', available at ' + APP.url, 34, 700, W / 2, H - 66, 'center', W - 2 * M);
    return { canvas: c, file: d.file };
  });
}
function download(kind, what) {   // what: 'fig' for the chart and table, otherwise the map
  var r = S.region, y = S.year, btns = document.querySelectorAll('.menu [role=menuitem]');
  btns.forEach(function (b) { b.disabled = true; }); setDl('Preparing…', 'work');
  return Promise.resolve(r.named).then(function () {
    if (what === 'fig') return (kind === 'csv' ? makeCsv(r) : kind === 'xlsx' ? makeXlsx(r) : makeFigure(r).then(function (f) {
      return exportCanvas(f.canvas, kind).then(function (b) { return { file: f.file, blob: b }; });
    })).then(function (f) { save(f.blob, f.file + '.' + kind); return 'Saved ' + f.file + '.' + kind; });
    var base = 'landcover_' + slug(r.name) + '_' + y;
    if (kind !== 'tif') return makeMap(r, y).then(function (c) { return exportCanvas(c, kind); }).then(function (b) { save(b, base + '.' + kind); return 'Saved ' + base + '.' + kind; });
    return makeTiff(r, y, base).then(function (t) {
      save(t.blob, t.name);
      return 'GeoTIFF saved for ' + y + ' at ' + t.res + ' m (' + (t.blob.size < 1e6 ? Math.ceil(t.blob.size / 1e3) + ' KB' : (t.blob.size / 1e6).toFixed(1) + ' MB') + ' ZIP). Unzip it first and keep its files together, so your GIS shows the class names.' + (t.res > 10 ? ' Choose a smaller region for 10 m.' : '');
    });
  }).then(function (m) { setDl(m); }, function (e) { console.error(e); setDl('Download failed: ' + e.message + '. Please try again.', true); })
    .then(function () { btns.forEach(function (b) { b.disabled = false; }); });
}

/* --------------------------- menus and full screen ----------------------- */
function closeMenus(focus) {
  document.querySelectorAll('.menu-btn[aria-expanded=true]').forEach(function (b) { b.setAttribute('aria-expanded', false); b.nextElementSibling.hidden = true; if (focus) b.focus(); });
}
document.querySelectorAll('.menu').forEach(function (m) {
  var btn = m.querySelector('.menu-btn'), box = m.querySelector('[role=menu]'), items = Array.from(m.querySelectorAll('[role=menuitem]'));
  btn.onclick = function () {
    var open = box.hidden; closeMenus(); if (!open) return;
    $('mapMenuNote').textContent = 'Downloads show ' + S.region.name + ', ' + S.year + '.';
    box.hidden = false; btn.setAttribute('aria-expanded', true); items[0].focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest' });
  };
  m.addEventListener('keydown', function (e) {
    var i = items.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === 'Escape' && !box.hidden) { e.stopPropagation(); closeMenus(true); }
    if (d && !box.hidden) { e.preventDefault(); items[(i + d + items.length) % items.length].focus(); }
  });
  items.forEach(function (b) {
    b.onclick = function () {
      closeMenus(); var fig = b.dataset.fig, k = fig || b.dataset.map;
      if (k === 'full') setFull(document.body.classList.contains('full') ? '' : fig ? 'full-fig' : 'full-map'); else download(k, fig ? 'fig' : 'map');
    };
  });
});
document.addEventListener('pointerdown', function (e) { if (!e.target.closest('.menu')) closeMenus(); });
// Fills the window, and the whole screen where the browser allows it.
function setFull(mode) {
  var b = document.body.classList, fig = b.contains('full-fig'); b.remove('full', 'full-fig', 'full-map'); if (mode) b.add('full', mode);
  $('exitFull').hidden = !mode; document.querySelectorAll('[data-fig=full], [data-map=full]').forEach(function (x) { x.textContent = mode ? 'Exit full screen' : 'View in full screen'; });
  if (mode && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
  if (!mode && document.fullscreenElement) document.exitFullscreen();
  map.invalidateSize();
  if (mode === 'full-fig') $('panel').scrollTop = 0; else if (!mode && fig) $('figure').scrollIntoView({ block: 'nearest' });
}
$('exitFull').onclick = function () { setFull(''); };
document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && document.body.classList.contains('full')) setFull(''); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('full')) setFull(''); });
new ResizeObserver(function () { map.invalidateSize(); }).observe($('map'));

/* --------------------------------- start --------------------------------- */
$('opacity').oninput = function () { S.opacity = +this.value; ['A', 'B'].forEach(function (k) { if (layers[k]) layers[k].setOpacity(S.opacity); }); };
document.querySelectorAll('[data-base]').forEach(function (b) {
  b.onclick = function () {
    Object.keys(BASES).forEach(function (k) { k === b.dataset.base ? BASES[k].addTo(map) : map.removeLayer(BASES[k]); });
    document.querySelectorAll('[data-base]').forEach(function (o) { o.setAttribute('aria-pressed', o === b); });
  };
});
$('togglePanel').onclick = function () {
  var closed = document.body.classList.toggle('closed'); this.setAttribute('aria-expanded', !closed); map.invalidateSize();
};
Promise.all([getJSON('data/meta.json'), getJSON('data/boundaries.json'), getJSON('data/stats.json')]).then(function (d) {
  meta = d[0]; bounds = d[1]; stats = d[2];
  var Y = meta.years; S.year = S.to = Y[Y.length - 1]; S.from = Y[0];
  Y.forEach(function (y) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = y;
    b.onclick = function () { S.year = y; S.mode = 'cover'; drawCover(); if (S.tab === 'area') showResults(); }; $('years').appendChild(b);
    $('from').add(new Option(y, y)); $('to').add(new Option(y, y));
  });
  $('from').value = S.from; $('to').value = S.to;
  var h = /^#(province|district|local|ward)=([\w.-]+)$/.exec(location.hash);
  if (h && h[1] === 'ward') choose('ward', h[2], h[2].slice(0, 6), h[2].split('-')[0]); else if (h && h[1] === 'local') choose('local', h[2], h[2].slice(0, 6)); else if (h) choose(h[1], h[2]); else choose('nepal');
}).catch(function (e) { console.error(e); $('results').innerHTML = '<p class="hint error">The map data could not be loaded. Refresh the page to try again.</p>'; });

window.LCX = { S: S, map: map, choose: choose, makeMap: makeMap, makeFigure: makeFigure, tabData: tabData, makeTiff: makeTiff, areaOf: areaOf, setRegion: setRegion, download: download, sampleGrid: sampleGrid };
})();
