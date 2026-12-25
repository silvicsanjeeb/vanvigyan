// Species filter on the dashboard and sortable tables.
(function () {
  var q = document.getElementById('q');
  var cards = document.querySelectorAll('#cards .card');
  var chips = document.querySelectorAll('.chip');
  var count = document.getElementById('count');
  var group = 'all';
  function apply() {
    var t = (q && q.value || '').trim().toLowerCase(), n = 0;
    cards.forEach(function (c) {
      var ok = (group === 'all' || c.dataset.group === group) && (!t || c.dataset.text.indexOf(t) > -1);
      c.style.display = ok ? '' : 'none';
      if (ok) n++;
    });
    if (count) count.textContent = n + ' of ' + cards.length + ' species shown';
  }
  if (q) q.addEventListener('input', apply);
  chips.forEach(function (b) {
    b.addEventListener('click', function () {
      chips.forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); group = b.dataset.filter; apply();
    });
  });
  if (cards.length) apply();

  document.querySelectorAll('table.sortable').forEach(function (tbl) {
    tbl.querySelectorAll('th').forEach(function (th, i) {
      var asc = true;
      th.addEventListener('click', function () {
        var body = tbl.tBodies[0];
        var rows = Array.prototype.slice.call(body.rows);
        var num = function (s) { var m = s.replace(/,/g, '').match(/\d+/); return m ? parseFloat(m[0]) : NaN; };
        rows.sort(function (a, b) {
          var x = a.cells[i].textContent.trim(), y = b.cells[i].textContent.trim();
          var nx = num(x), ny = num(y);
          var r = (!isNaN(nx) && !isNaN(ny)) ? nx - ny : x.localeCompare(y);
          return asc ? r : -r;
        });
        asc = !asc;
        rows.forEach(function (r) { body.appendChild(r); });
      });
    });
  });
})();

// Memorize page: decode a 9-digit code.
(function () {
  var inp = document.getElementById('codein'), sel = document.getElementById('codesel'), out = document.getElementById('decoded');
  if (!inp || !window.CODE_KEY) return;
  function show(raw) {
    var c = (raw || '').replace(/\D/g, '');
    if (c.length !== 9) { out.className = 'muted'; out.textContent = c.length ? 'Enter all 9 digits (' + c.length + ' so far).' : 'The meaning of each digit appears here.'; return; }
    var html = '<ol class="decode">';
    for (var i = 0; i < 9; i++) {
      var n = +c[i], k = window.CODE_KEY[i], v = (n > 0 && n <= k[1].length) ? k[1][n - 1] : (n === 0 ? 'Not applicable' : 'No such value');
      html += '<li><span class="dg">' + c[i] + '</span> <b>' + k[0] + ':</b> ' + v + '</li>';
    }
    out.className = ''; out.innerHTML = html + '</ol>';
  }
  inp.addEventListener('input', function () { sel.value = ''; show(inp.value); });
  sel.addEventListener('change', function () { inp.value = sel.value ? sel.value.replace(/(\d{3})(\d{3})(\d{3})/, '$1-$2-$3') : ''; show(sel.value); });
})();

// Light / dark mode switch, remembered across pages.
(function () {
  var root = document.documentElement, btn = document.getElementById('theme-btn');
  function label() {
    if (!btn) return;
    var dark = root.getAttribute('data-theme') === 'dark';
    btn.innerHTML = dark ? '&#9728; Light' : '&#9790; Dark';
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
  }
  function apply(t) {
    root.setAttribute('data-theme', t);
    try { localStorage.setItem('theme', t); } catch (e) {}
    label();
    // Let the comment widget follow the new colours.
    if (window.DISQUS && window.disqus_config) {
      window.DISQUS.reset({ reload: true, config: window.disqus_config });
    }
    var g = document.querySelector('iframe.giscus-frame');
    if (g) g.contentWindow.postMessage({ giscus: { setConfig: { theme: t === 'dark' ? 'dark' : 'light' } } }, 'https://giscus.app');
  }
  if (btn) btn.addEventListener('click', function () {
    apply(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
  label();
})();
