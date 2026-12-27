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
var meta, bounds, stats, localCache = {};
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
  drawCover(); showResults(); setDl();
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
  setRegion({ level: level, id: f.properties.id, name: f.properties.name + (suffix || ''), geom: f.geometry, stats: st }, true);
}
function loadLocal(did) {
  if (!localCache[did]) { localCache[did] = getJSON('data/local/' + did + '.json'); localCache[did].catch(function () { delete localCache[did]; }); }
  return localCache[did];
}
function choose(level, id, did) {
  stopDraw();
  var old = $('level').querySelector('[value=aoi]'); if (old) old.remove();
  $('level').value = level;
  $('provinceField').hidden = level !== 'province';
  $('districtField').hidden = level !== 'district' && level !== 'local';
  $('localField').hidden = level !== 'local';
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
    S.district = k; fill($('district'), bounds.district, k); fill($('local'), [], '', 'Loading…');
    loadLocal(k).then(function (loc) {
      if ($('level').value !== 'local' || S.district !== k) return;
      var f = id && byId(loc.features, id);
      fill($('local'), loc.features, id, 'Choose a local level');
      showLines(level, loc.features, function (q) { choose('local', q, k); });
      if (f) pickFeature(level, f, loc.stats[id], ', ' + dd.properties.name);
      else pickFeature('district', dd, stats[k], ' District');
    }).catch(function () { fill($('local'), [], '', 'Could not load. Choose the district again.'); });
  }
}
$('level').onchange = function () { if (this.value !== 'aoi') choose(this.value); };
$('province').onchange = function () { choose('province', this.value); };
$('district').onchange = function () { $('level').value === 'local' ? choose('local', '', this.value) : choose('district', this.value); };
$('local').onchange = function () { choose('local', this.value, S.district); };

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
function nameDrawn(r, shape, ring) {
  var holds = function (f) { return overlap(ring, f) === 2; }, n = overlap(ring, bounds.nepal[0]);
  var d = bounds.district.find(holds), p = !d && bounds.province.find(holds);
  r.name = shape + (d ? ' within ' + d.properties.name + ' District' : p ? ' within ' + p.properties.name + ' Province' : n === 2 ? ' within Nepal' : n ? ' partly within Nepal' : ' outside Nepal');
  // Local levels load on demand. Downloads wait for this, so files get the final name.
  r.named = !d ? Promise.resolve() : loadLocal(d.properties.id).then(function (loc) {
    var f = loc.features.find(holds); if (!f) return;
    r.name = shape + ' within ' + f.properties.name + ', ' + d.properties.name + ' District';
    if (S.region === r) $('resultTitle').textContent = r.name;
  }).catch(function (e) { console.warn('Local level names', e); });
}
function finishDraw(pts) {
  var xs = pts.map(function (p) { return p.lng; }), ys = pts.map(function (p) { return p.lat; });
  var shape = draw.kind === 'rect' ? 'Rectangle' : 'Polygon'; stopDraw(); drewAt = Date.now();
  if (Math.min.apply(null, xs) < 78 || Math.max.apply(null, xs) > 90 || Math.min.apply(null, ys) < 24 || Math.max.apply(null, ys) > 32) {
    hint('Draw inside or close to Nepal.'); return;
  }
  var ring = pts.map(function (p) { return [p.lng, p.lat]; }); ring.push(ring[0]);
  if (!$('level').querySelector('[value=aoi]')) $('level').add(new Option('Drawn area', 'aoi'));
  $('level').value = 'aoi'; $('provinceField').hidden = $('districtField').hidden = $('localField').hidden = true;
  var r = { level: 'aoi', geom: { type: 'Polygon', coordinates: [ring] }, sampled: {} };
  nameDrawn(r, shape, ring); setRegion(r, true);
}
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
// [[from, to, km2], ...] largest first
function changeOf(r, a, b) {
  var sort = function (l) { return l.sort(function (p, q) { return q[2] - p[2]; }); };
  if (r.stats) {
    var v = r.stats.change[Math.min(a, b) + '-' + Math.max(a, b)] || [], out = [];
    for (var i = 0; i < v.length; i += 3) out.push(a < b ? [v[i], v[i + 1], v[i + 2] / 100] : [v[i + 1], v[i], v[i + 2] / 100]);
    return Promise.resolve(sort(out));
  }
  return Promise.all([sampledYear(r, a), sampledYear(r, b)]).then(function (g) {
    var n = new Float64Array(256), k = r.grid.res * r.grid.res / 1e6, out = [];
    for (var i = 0; i < g[0].length; i++) if (g[0][i] !== g[1][i] && g[0][i] && g[1][i]) n[g[0][i] * 16 + g[1][i]]++;
    for (var c = 0; c < 256; c++) if (n[c]) out.push([c >> 4, c & 15, n[c] * k]);
    return sort(out);
  });
}
function total(o) { return Object.keys(o).reduce(function (s, k) { return s + o[k]; }, 0); }
function km(v) {
  var a = Math.abs(v), d = a >= 1000 ? 0 : a >= 10 ? 1 : 2;
  return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function signed(v) { return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + km(Math.abs(v)); }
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
    var sum = total(o), top = Math.max.apply(null, ORDER.map(function (c) { return o[c] || 0; })) || 1;
    var rows = ORDER.filter(function (c) { return o[c] > 0; }).sort(function (a, b) { return o[b] - o[a]; });
    return '<table><thead><tr><th>' + S.year + '</th><th class="num">km²</th><th class="num">Share</th></tr></thead><tbody>' + rows.map(function (c) {
      return '<tr><td>' + chip(c) + '<div class="bar"><i style="width:' + 100 * o[c] / top + '%;background:' + CLASSES[c][1] + '"></i></div></td><td class="num">' +
        km(o[c]) + '</td><td class="num">' + pct(100 * o[c] / sum) + '</td></tr>';
    }).join('') + '<tr><td>Total</td><td class="num">' + km(sum) + '</td><td></td></tr></tbody></table>';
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
  $('trendRead').textContent = i < 0 ? '' : trend.years[i] + ': ' + km(trend.vals[i]);
  if (i < 0) return;
  var q = trend.p[i], tip = $('trendTip');
  $('trendLine').setAttribute('x1', q[0]); $('trendLine').setAttribute('x2', q[0]);
  $('trendDot').setAttribute('cx', q[0]); $('trendDot').setAttribute('cy', q[1]);
  tip.textContent = km(trend.vals[i]); tip.setAttribute('y', q[1] - 11);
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
    trend = { p: p, vals: vals, years: Y, i: -1, w: W, h: H };
    var svg = '<svg id="trendChart" tabindex="0" viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' + CLASSES[c][0] + ' area by year. Use the left and right arrow keys to read each year.">' +
      '<line id="trendLine" y1="16" y2="' + (H - 18) + '" hidden/>' +
      '<polyline fill="none" stroke="' + CLASSES[c][1] + '" stroke-width="2.5" points="' + p.map(function (q) { return q.join(); }).join(' ') + '"/>' +
      p.map(function (q, i) {
        return '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="4" fill="' + CLASSES[c][1] + '" stroke="#fff"></circle>' +
          '<text x="' + q[0] + '" y="' + (H - 4) + '" text-anchor="middle">\u2019' + String(Y[i]).slice(2) + '</text>' +
          (i === hi || i === lo ? '<text class="ends" x="' + q[0] + '" y="' + (i === hi ? q[1] - 9 : q[1] + 17) + '" text-anchor="' + (i === 0 ? 'start' : i === Y.length - 1 ? 'end' : 'middle') + '">' + km(vals[i]) + '</text>' : '');
      }).join('') + '<circle id="trendDot" r="6.5" fill="' + CLASSES[c][1] + '" hidden/><text id="trendTip" hidden></text></svg>';
    return '<p class="sub trend-head"><span>' + chip(c) + ', km²</span><span id="trendRead" aria-live="polite"></span></p>' + svg + '<table><thead><tr><th>Choose a class</th><th></th><th class="num">' + Y[0] + '</th><th class="num">' +
      Y[Y.length - 1] + '</th></tr></thead><tbody>' + has.map(function (k) {
        var w = v(k), s = line(w, 54, 18, [3, 2, 3, 2]);
        return '<tr class="' + (k === c ? 'on' : '') + '"><td><button type="button" class="pick" data-class="' + k + '">' + chip(k) + '</button></td><td><svg width="54" height="18" aria-hidden="true"><polyline fill="none" stroke="#4f5b53" stroke-width="1.5" points="' +
          s.map(function (q) { return q.join(); }).join(' ') + '"/></svg></td><td class="num">' + km(w[0]) + '</td><td class="num">' + km(w[w.length - 1]) + '</td></tr>';
      }).join('') + '</tbody></table><p class="hint">Each line uses its own scale, which does not start at zero. Small yearly changes can be mapping error.</p>';
  });
}
function changeTab(r) {
  if (S.from === S.to) return areaOf(r, S.to).then(function () { return '<p class="hint">Choose two different years.</p>'; });
  return Promise.all([areaOf(r, S.from), areaOf(r, S.to), changeOf(r, S.from, S.to)]).then(function (x) {
    var moved = x[2].reduce(function (s, m) { return s + m[2]; }, 0);
    var net = ORDER.map(function (c) { return [c, (x[1][c] || 0) - (x[0][c] || 0)]; }).filter(function (n) { return x[0][n[0]] || x[1][n[0]]; });
    var big = Math.max.apply(null, net.map(function (n) { return Math.abs(n[1]); })) || 1;
    return '<p class="sub">Net change, ' + S.from + ' to ' + S.to + '</p><table><tbody>' + net.map(function (n) {
      return '<tr><td>' + chip(n[0]) + '<div class="bar"><i style="width:' + 100 * Math.abs(n[1]) / big + '%;background:' + (n[1] < 0 ? '#b4532a' : '#2f7a4f') +
        '"></i></div></td><td class="num">' + signed(n[1]) + ' km²</td></tr>';
    }).join('') + '</tbody></table><p class="sub">Largest conversions</p><table><thead><tr><th>From</th><th>To</th><th class="num">km²</th></tr></thead><tbody>' +
      x[2].slice(0, 10).map(function (m) { return '<tr><td>' + chip(m[0]) + '</td><td>' + chip(m[1]) + '</td><td class="num">' + km(m[2]) + '</td></tr>'; }).join('') +
      '</tbody></table><p class="hint">' + km(moved) + ' km² (' + pct(100 * moved / total(x[0])) + ') changed class. Part of this is mapping error, not real change on the ground.</p>';
  });
}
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
function setDl(t, err) { $('dlStatus').textContent = t || 'Made in your browser for the selected region and year.'; $('dlStatus').className = 'hint' + (err ? ' error' : ''); }
function save(blob, name) {
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
}
function slug(s) { return s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, ''); }
function nice(x) { var p = Math.pow(10, Math.floor(Math.log10(x))); return [5, 2, 1].map(function (s) { return s * p; }).find(function (s) { return s <= x; }) || p; }

function makeMap(r, year, fmt) {
  var W = 2000, pad = 60, top = 200, a = merc(r.box[0], r.box[1]), b = merc(r.box[2], r.box[3]);
  var res = Math.max((b[0] - a[0]) / (W - 2 * pad), (b[1] - a[1]) / 2200), w = Math.ceil((b[0] - a[0]) / res), h = Math.ceil((b[1] - a[1]) / res);
  var quick = res >= 2 * WORLD / (256 * Math.pow(2, meta.tileMaxZoom)) * .95 && r.stats;
  var N = 1000, q = new Queue(3), jobs = [], done = 0, body = document.createElement('canvas'); body.width = w; body.height = h;
  var bg = body.getContext('2d');
  for (var y = 0; y < h; y += N) for (var x = 0; x < w; x += N) jobs.push([x, y, Math.min(N, w - x), Math.min(N, h - y)]);
  return Promise.all([areaOf(r, year)].concat(jobs.map(function (j) {
    return q.add(function () {
      return (quick ? quickGrid(year, a[0] + j[0] * res, b[1] - j[1] * res, res, j[2], j[3])
        : sampleGrid(year, 'merc', a[0] + j[0] * res, b[1] - j[1] * res, res, j[2], j[3])).then(function (g) {
        var im = bg.createImageData(j[2], j[3]);
        for (var i = 0; i < g.length; i++) { var c = RGB[g[i]]; if (c) { im.data.set(c, i * 4); im.data[i * 4 + 3] = 255; } }
        bg.putImageData(im, j[0], j[1]); setDl('Making the map… ' + Math.round(100 * ++done / jobs.length) + '%');
      });
    });
  }))).then(function (o) {
    var area = o[0], sum = total(area);
    bg.globalCompositeOperation = 'destination-in'; tracePath(bg, r.rings, a[0], b[1], res); bg.fill('evenodd');
    var present = ORDER.filter(function (c) { return area[c] > sum * .0001; }), cols = present.length > 5 ? 2 : 1, rows = Math.ceil(present.length / cols);
    var ly = top + h + 60, H = ly + Math.max(60 + rows * 46, 190) + 110;
    var c = document.createElement('canvas'); c.width = W; c.height = H; var g = c.getContext('2d'), F = 'px Inter, "Segoe UI", Arial, sans-serif';
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    var mx = (W - w) / 2; g.drawImage(body, mx, top);
    // inner boundaries, then the outline
    g.save(); g.translate(mx, top); g.lineJoin = 'round';
    var inner = r.level === 'nepal' ? bounds.province : r.level === 'province' ? bounds.district.filter(function (f) { return f.properties.parent === r.id; }) : [];
    g.strokeStyle = '#26352c'; g.lineWidth = 1.5;
    inner.forEach(function (f) { tracePath(g, projectRings(f.geometry, merc), a[0], b[1], res); g.stroke(); });
    g.strokeStyle = '#c62839'; g.lineWidth = 3; tracePath(g, r.rings, a[0], b[1], res); g.stroke(); g.restore();
    // title and source
    var fit = function (t, size, weight, x, y, max) {
      do { g.font = weight + ' ' + size + F; size -= 2; } while (g.measureText(t).width > max && size > 14); g.fillText(t, x, y);
    };
    g.fillStyle = '#16211b'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fit('Land Cover Map of ' + (r.id ? r.name : 'a ' + r.name) + ' ' + year, 52, 700, W / 2, 70, 1560);
    fit('Source: ' + SOURCE, 28, 400, W / 2, 130, 1560);
    // north arrow
    var ax = W - 120; g.beginPath();
    [[0, 20], [46, 100], [18, 100], [18, 150], [-18, 150], [-18, 100], [-46, 100]].forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](ax + p[0], p[1]); });
    g.closePath(); g.lineWidth = 4; g.strokeStyle = '#16211b'; g.stroke(); fit('N', 34, 700, ax, 176, 60);
    // legend
    g.textAlign = 'left'; fit('Legend', 32, 700, pad, ly, 400); g.lineWidth = 1;
    present.forEach(function (k, i) {
      var x = pad + Math.floor(i / rows) * 360, y = ly + 36 + (i % rows) * 46;
      g.fillStyle = CLASSES[k][1]; g.fillRect(x, y, 46, 32); g.strokeStyle = '#555'; g.strokeRect(x, y, 46, 32);
      g.fillStyle = '#16211b'; fit(CLASSES[k][0], 26, 400, x + 60, y + 17, 290);
    });
    // scale
    var ground = res * Math.cos(mercLat((a[1] + b[1]) / 2) * Math.PI / 180), bar = nice(520 * ground / 1000), bw = bar * 1000 / ground, bx = W * .7 - bw / 2, by = ly + 70;
    g.textAlign = 'center';
    var den = ground / (.0254 / 300); den = Math.round(den / 1000) * 1000 || 1000;
    fit('1 : ' + den.toLocaleString('en-US') + ' when printed at 300 dpi', 26, 400, W * .7, ly + 25, 700);
    for (var i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#fff' : '#16211b'; g.fillRect(bx + i * bw / 4, by, bw / 4, 18); }
    g.strokeStyle = '#16211b'; g.lineWidth = 2; g.strokeRect(bx, by, bw, 18); g.fillStyle = '#16211b';
    var u = bar < 1 ? [1000, ' m'] : [1, ' km'];
    fit('0', 24, 400, bx, by + 44, 80); fit(String(+(bar * u[0] / 2).toFixed(2)), 24, 400, bx + bw / 2, by + 44, 90); fit(+(bar * u[0]).toFixed(2) + u[1], 24, 400, bx + bw, by + 44, 140);
    fit('Downloaded from ' + APP.name + ', available at ' + APP.url, 26, 400, W / 2, H - 70, 1800);
    fit('Land cover \u00a9 Impact Observatory and Esri, CC BY 4.0. Boundaries: Survey Department of Nepal and UN RCO via HDX, CC BY-IGO; Limpiyadhura area: nepali-geo-pro-max, MIT.', 20, 400, W / 2, H - 32, 1800);
    return new Promise(function (ok, no) { c.toBlob(function (b) { b ? ok(b) : no(new Error('The image could not be made.')); }, fmt === 'png' ? 'image/png' : 'image/jpeg', .93); });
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
  var table = [], parts = [], dir = [], pos = 0, size = 0, d = new Date();
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c; }
  var time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
  list.forEach(function (f) {
    var name = new TextEncoder().encode(f[0]), u = f[1], crc = -1;
    for (var i = 0; i < u.length; i++) crc = table[(crc ^ u[i]) & 255] ^ (crc >>> 8);
    var same = function (v, o) { [[0, 20], [2, 0x800], [4, 0], [6, time], [8, date]].forEach(function (x) { v.setUint16(o + x[0], x[1], true); }); v.setUint32(o + 10, ~crc >>> 0, true); v.setUint32(o + 14, u.length, true); v.setUint32(o + 18, u.length, true); v.setUint16(o + 22, name.length, true); };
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
    return readRegion(G, year, function (f) { setDl('Reading ' + G.res + ' m data… ' + Math.round(f * 100) + '%'); }).then(function (d) {
      var rows = classRows(d, G.res), names = ORDER.slice().sort(function (a, b) { return a - b; }).map(function (c) { return c + '=' + CLASSES[c][0]; }).join('; ');
      return writeTiff(d, G, 'Land cover ' + year + ', ' + r.name + '. Classes: 0=No data; ' + names + '. Source: Impact Observatory and Esri, CC BY 4.0. Clipped by ' + APP.name + '.', ratXml(rows)).then(function (b) { return b.arrayBuffer(); }).then(function (b) {
        var file = base + '_' + G.res + 'm', enc = new TextEncoder();
        return { res: G.res, name: file + '.zip', blob: zip([[file + '.tif', new Uint8Array(b)], [file + '.tif.aux.xml', enc.encode(auxXml(rows))], [file + '.tif.vat.dbf', dbf(rows)], [file + '.qml', enc.encode(qml(rows))]]) };
      });
    });
  });
}
function makeCsv(r) {
  var Y = meta.years;
  return Promise.all(Y.map(function (y) { return areaOf(r, y); })).then(function (all) {
    var rows = [['Region', 'Class'].concat(Y.map(function (y) { return y + ' (km2)'; }))];
    ORDER.forEach(function (c) {
      if (all.some(function (o) { return o[c] > 0; })) rows.push(['"' + r.name + '"', CLASSES[c][0]].concat(all.map(function (o) { return (o[c] || 0).toFixed(3); })));
    });
    return new Blob(['\ufeff' + rows.map(function (q) { return q.join(','); }).join('\r\n')], { type: 'text/csv' });
  });
}
function download(kind) {
  var r = S.region, y = S.year, base, btns = document.querySelectorAll('[data-dl]');
  btns.forEach(function (b) { b.disabled = true; }); setDl('Preparing…');
  var job = Promise.resolve(r.named).then(function () {
    base = 'landcover_' + slug(r.name) + '_' + y;
    return kind === 'csv' ? makeCsv(r).then(function (b) { save(b, 'landcover_' + slug(r.name) + '_' + meta.years[0] + '-' + meta.years[meta.years.length - 1] + '.csv'); return 'CSV saved, all years.'; })
    : kind === 'tif' ? makeTiff(r, y, base).then(function (t) {
      save(t.blob, t.name);
      return 'GeoTIFF saved for ' + y + ' at ' + t.res + ' m (' + (t.blob.size < 1e6 ? Math.ceil(t.blob.size / 1e3) + ' KB' : (t.blob.size / 1e6).toFixed(1) + ' MB') + ' ZIP). Unzip it first and keep its files together, so your GIS shows the class names.' + (t.res > 10 ? ' Choose a smaller region for 10 m.' : '');
    }) : makeMap(r, y, kind).then(function (b) { save(b, base + '.' + kind); return kind.toUpperCase() + ' map saved for ' + y + '.'; });
  });
  return job.then(function (m) { setDl(m); }, function (e) { console.error(e); setDl('Download failed: ' + e.message + '. Please try again.', true); })
    .then(function () { btns.forEach(function (b) { b.disabled = false; }); });
}
document.querySelectorAll('[data-dl]').forEach(function (b) { b.onclick = function () { download(b.dataset.dl); }; });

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
  var h = /^#(province|district|local)=([\w.]+)$/.exec(location.hash);
  if (h && h[1] === 'local') choose('local', h[2], h[2].slice(0, 6)); else if (h) choose(h[1], h[2]); else choose('nepal');
}).catch(function (e) { console.error(e); $('results').innerHTML = '<p class="hint error">The map data could not be loaded. Refresh the page to try again.</p>'; });

window.LCX = { S: S, map: map, choose: choose, makeMap: makeMap, makeTiff: makeTiff, areaOf: areaOf, setRegion: setRegion, download: download, sampleGrid: sampleGrid };
})();
