/* VanVigyan — the only script on the site (no libraries).
   Theme toggle · mobile menu · search · share buttons · app full screen ·
   About page extras (project filter, "show all", rotating words). */
(function () {
  "use strict";
  var doc = document, html = doc.documentElement;
  var T = (doc.getElementById("vv-i18n") || { dataset: {} }).dataset;

  /* ---------- where the site lives (works on the live site and in offline previews) ---------- */
  var iconLink = doc.querySelector('link[rel="icon"][href*="vanvigyan-icon"]');
  var BASE = iconLink ? new URL(iconLink.getAttribute("href").replace(/images\/logos\/.*$/, ""), location.href).href : location.origin + "/";
  var brand = doc.querySelector(".vv-brand");
  var PRETTY = !(brand && /index\.html$/.test(brand.getAttribute("href") || ""));
  function at(p) { return BASE + String(p).replace(/^\//, ""); }
  function pageURL(u) { u = String(u).replace(/^\//, ""); if (!PRETTY && (u === "" || /\/$/.test(u))) u += "index.html"; return BASE + u; }

  /* ---------- light / dark ---------- */
  function setTheme(t) {
    html.setAttribute("data-theme", t); html.style.colorScheme = t;
    try { localStorage.setItem("theme", t); } catch (e) {}
    if (window.DISQUS && window.disqus_config) { try { window.DISQUS.reset({ reload: true, config: window.disqus_config }); } catch (e) {} }
    var g = doc.querySelector("iframe.giscus-frame");
    if (g) g.contentWindow.postMessage({ giscus: { setConfig: { theme: t } } }, "https://giscus.app");
  }

  /* ---------- mobile menu ---------- */
  function toggleMenu(btn) {
    var m = doc.getElementById(btn.getAttribute("aria-controls") || "vv-menu");
    if (!m) return;
    var open = m.classList.toggle("is-open");
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  /* ---------- search: Pagefind first, small built-in index as a fallback ---------- */
  var box, last, mode, idx;
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function closeSearch() { if (box && box.classList.contains("is-open")) { box.classList.remove("is-open"); html.classList.remove("vv-noscroll"); if (last) last.focus(); } }
  function focusInput() { setTimeout(function () { var i = box.querySelector("input"); if (i) i.focus(); }, 60); }
  function loadPagefind(ok, fail) {
    if (window.PagefindUI) return ok();
    var done = false, c = doc.createElement("link");
    c.rel = "stylesheet"; c.href = at("pagefind/pagefind-ui.css"); doc.head.appendChild(c);
    var s = doc.createElement("script"); s.src = at("pagefind/pagefind-ui.js");
    s.onload = function () { if (!done) { done = true; ok(); } };
    s.onerror = function () { if (!done) { done = true; fail(); } };
    doc.head.appendChild(s);
    setTimeout(function () { if (!done) { done = true; fail(); } }, 5000);
  }
  function simpleSearch() {
    mode = "simple";
    var el = box.querySelector(".vv-search__ui");
    el.innerHTML = '<input class="vv-search__q" type="search" placeholder="' + esc(T.placeholder || "Search…") + '" aria-label="' + esc(T.placeholder || "Search") + '" autocomplete="off"><p class="vv-search__msg" aria-live="polite"></p><ol class="vv-search__res"></ol>';
    var q = el.querySelector("input"), msg = el.querySelector(".vv-search__msg"), res = el.querySelector(".vv-search__res");
    var lang = T.lang || "en";
    function run() {
      var v = q.value.trim().toLowerCase(); res.innerHTML = "";
      if (!v) { msg.textContent = ""; return; }
      if (!idx) { msg.textContent = T.loading || "Loading…"; return; }
      var terms = v.split(/\s+/), hits = [];
      idx.forEach(function (d) {
        if (lang === "en" && d.l === "ne") return;
        var tl = d.t.toLowerCase(), bl = d.x.toLowerCase(), sc = 0;
        for (var i = 0; i < terms.length; i++) { var a = tl.indexOf(terms[i]), b = bl.indexOf(terms[i]); if (a < 0 && b < 0) return; sc += (a >= 0 ? 10 : 0) + (b >= 0 ? 1 : 0); }
        if (d.l === lang) sc += 0.5;
        hits.push([sc, d]);
      });
      hits.sort(function (a, b) { return b[0] - a[0]; });
      msg.textContent = hits.length + " " + (T.results || "results for") + " “" + q.value.trim() + "”";
      hits.slice(0, 30).forEach(function (h) {
        var d = h[1], bl = d.x.toLowerCase(), i = bl.indexOf(terms[0]), a = Math.max(0, i - 70);
        var snip = esc((a ? "…" : "") + d.x.slice(a, a + 200) + "…");
        terms.forEach(function (t) { if (t.length > 1) snip = snip.replace(new RegExp("(" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig"), "<mark>$1</mark>"); });
        var li = doc.createElement("li");
        li.innerHTML = '<a href="' + pageURL(d.u) + '">' + esc(d.t) + "</a><p>" + snip + "</p>";
        res.appendChild(li);
      });
    }
    q.addEventListener("input", run);
    fetch(at("search-index.json")).then(function (r) { return r.json(); })
      .then(function (j) { idx = j; run(); })
      .catch(function () { msg.textContent = T.unavailable || "Search is not available right now."; });
    focusInput();
  }
  function openSearch(btn) {
    last = btn;
    if (!box) {
      box = doc.createElement("div");
      box.className = "vv-search vv-chrome";
      box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", T.searchTitle || "Search");
      box.innerHTML = '<div class="vv-search__box"><div class="vv-search__top"><p class="vv-eyebrow">' + esc(T.searchTitle || "Search") +
        '</p><button class="vv-iconbtn vv-search__close" type="button" aria-label="' + esc(T.close || "Close") + '"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="vv-search__ui" id="vv-search-ui"><p class="vv-search__msg">' + esc(T.loading || "Loading…") + "</p></div></div>";
      doc.body.appendChild(box);
      box.addEventListener("click", function (e) { if (e.target === box || e.target.closest(".vv-search__close")) closeSearch(); });
    }
    box.classList.add("is-open"); html.classList.add("vv-noscroll");
    if (mode) { focusInput(); return; }
    mode = "loading";
    loadPagefind(function () {
      try {
        box.querySelector(".vv-search__ui").innerHTML = "";
        new window.PagefindUI({ element: "#vv-search-ui", showSubResults: true, showImages: false, resetStyles: false, bundlePath: at("pagefind/"),
          translations: { placeholder: T.placeholder } });
        mode = "pagefind";
        setTimeout(function () { if (!box.querySelector("input")) simpleSearch(); else focusInput(); }, 400);
      } catch (e) { simpleSearch(); }
    }, simpleSearch);
  }

  /* ---------- share ---------- */
  function copyLink(btn) {
    var url = btn.getAttribute("data-url") || location.href, label = btn.querySelector("span"), old = label ? label.textContent : "";
    function done() { if (label) { label.textContent = btn.getAttribute("data-done") || "Copied"; btn.classList.add("is-done"); setTimeout(function () { label.textContent = old; btn.classList.remove("is-done"); }, 2000); } }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(done, function () { window.prompt("", url); });
    else { var t = doc.createElement("textarea"); t.value = url; doc.body.appendChild(t); t.select(); try { doc.execCommand("copy"); done(); } catch (e) { window.prompt("", url); } t.remove(); }
  }
  if (navigator.share) doc.querySelectorAll('[data-vv="native-share"]').forEach(function (b) { b.hidden = false; });
  /* small pop-up window for Facebook / LinkedIn instead of leaving the page */
  function sharePopup(a, e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || window.innerWidth < 700) return;
    var w = window.open(a.href, "vvshare", "width=620,height=640,noopener");
    if (w) e.preventDefault();
  }

  /* ---------- app embeds: full screen ---------- */
  function fullScreen(btn) {
    var el = btn.closest(".vv-app"); if (!el) return;
    if (doc.fullscreenElement) doc.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen();
  }

  /* ---------- one click handler for everything ---------- */
  doc.addEventListener("click", function (e) {
    var a = e.target.closest("[data-vv-share]");
    if (a) return sharePopup(a, e);
    var b = e.target.closest("[data-vv]"); if (!b) return;
    var k = b.getAttribute("data-vv");
    if (k === "theme") setTheme(html.getAttribute("data-theme") === "dark" ? "light" : "dark");
    else if (k === "search") openSearch(b);
    else if (k === "menu") toggleMenu(b);
    else if (k === "copy") copyLink(b);
    else if (k === "native-share") navigator.share({ title: b.getAttribute("data-title"), url: b.getAttribute("data-url") }).catch(function () {});
    else if (k === "fullscreen") fullScreen(b);
  });
  doc.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeSearch();
    if ((e.key === "/" || (e.key === "k" && (e.ctrlKey || e.metaKey))) && !/INPUT|TEXTAREA|SELECT/.test((e.target.tagName || "")) && !e.target.isContentEditable) {
      var s = doc.querySelector('[data-vv="search"]'); if (s) { e.preventDefault(); openSearch(s); }
    }
  });

  /* ---------- Silvics pages: show the small tool set in Silvics' own bar only
     while the VanVigyan header is scrolled away, so each button appears once ---------- */
  var chromeHeader = doc.querySelector(".vv-header.vv-chrome");
  if (chromeHeader && "IntersectionObserver" in window) {
    new IntersectionObserver(function (en) { html.classList.toggle("vv-header-gone", !en[0].isIntersecting); }).observe(chromeHeader);
  }

  /* ---------- About sub-menu: highlight the section being read ---------- */
  var spyLinks = doc.querySelectorAll(".vv-subnav [data-spy^='#']");
  var subnav = doc.querySelector(".vv-subnav");
  if (spyLinks.length && subnav && !subnav.querySelector("[aria-current]")) {
    var pairs = [];
    spyLinks.forEach(function (a) { var el = doc.getElementById(a.getAttribute("data-spy").slice(1)); if (el) pairs.push([el, a]); });
    var lastOn = null, ticking = false;
    var spy = function () {
      ticking = false;
      var line = subnav.getBoundingClientRect().bottom + 40, on = null;
      pairs.forEach(function (p) { if (p[0].getBoundingClientRect().top <= line) on = p[1]; });
      if ((window.innerHeight + window.scrollY) >= doc.documentElement.scrollHeight - 4 && pairs.length) on = pairs[pairs.length - 1][1];
      if (on === lastOn) return; lastOn = on;
      spyLinks.forEach(function (a) { if (a === on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
      var box = on && on.parentNode;
      if (box && box.scrollWidth > box.clientWidth) box.scrollLeft = on.offsetLeft - 24;
    };
    window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(spy); } }, { passive: true });
    spy();
  }

  /* ---------- About: project filter ---------- */
  var chips = doc.querySelectorAll("[data-filter]");
  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      var tag = chip.getAttribute("data-filter");
      chips.forEach(function (c) { c.setAttribute("aria-current", c === chip ? "true" : "false"); });
      doc.querySelectorAll("[data-tags]").forEach(function (card) {
        card.hidden = !(tag === "*" || (card.getAttribute("data-tags") || "").split(",").indexOf(tag) !== -1);
      });
    });
  });
  /* ---------- About: "Show all" ---------- */
  doc.querySelectorAll("[data-show-all]").forEach(function (b) {
    var label = b.querySelector("span"), txt = label.textContent;
    b.addEventListener("click", function () {
      var sec = doc.querySelector(b.getAttribute("data-show-all")), open = sec.classList.toggle("is-expanded");
      b.setAttribute("aria-expanded", open ? "true" : "false");
      label.textContent = open ? (b.getAttribute("data-less") || "Show fewer") : txt;
    });
  });

  /* ---------- About hero: growth rings + rotating word ---------- */
  var rings = doc.getElementById("vv-rings");
  if (rings) {
    var seed = 7, K = 6, base = [], k, ns = "http://www.w3.org/2000/svg", r = 9, n = 0;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (k = 1; k <= K; k++) base.push({ a: (rnd() - 0.5) * 0.06 / k, p: rnd() * 6.283 });
    var ringPath = function (R, cx, cy, wob) {
      var pts = [], steps = 160, t, rr, j;
      for (j = 0; j < steps; j++) {
        t = j / steps * 6.283185; rr = 1;
        for (k = 0; k < K; k++) rr += base[k].a * Math.sin((k + 1) * t + base[k].p) + wob[k] * Math.sin((k + 2) * t + wob[k + K]);
        pts.push([cx + R * rr * Math.cos(t), cy + R * rr * Math.sin(t)]);
      }
      var d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
      for (j = 1; j <= steps; j++) {
        var p0 = pts[(j - 2 + steps) % steps], p1 = pts[(j - 1) % steps], p2 = pts[j % steps], p3 = pts[(j + 1) % steps];
        d += "C" + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + " " + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + " " + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + " " + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + " " + p2[0].toFixed(1) + " " + p2[1].toFixed(1);
      }
      return d + "Z";
    };
    while (r < 470) {
      n++; r += 7 + rnd() * 13 + (n % 9 === 0 ? 10 : 0);
      var wob = []; for (k = 0; k < 2 * K; k++) wob.push(k < K ? (rnd() - 0.5) * 0.012 : rnd() * 6.283);
      var p = doc.createElementNS(ns, "path"), late = rnd() < 0.35;
      p.setAttribute("d", ringPath(r, -0.05 * r, 0.035 * r, wob));
      p.setAttribute("class", late ? "late" : "early");
      rings.appendChild(p);
    }
  }
  var rot = doc.getElementById("vv-rotate");
  if (rot) {
    var words = rot.querySelectorAll(".vv-rotate__word"), cur = 0;
    var fit = function () { rot.style.width = Math.ceil(words[cur].getBoundingClientRect().width) + "px"; };
    fit(); if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(fit);
    window.addEventListener("resize", fit);
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (words.length > 1 && !reduce) {
      setInterval(function () {
        if (doc.hidden) return;
        var prev = words[cur]; cur = (cur + 1) % words.length;
        prev.classList.remove("is-on"); prev.classList.add("is-out");
        words[cur].classList.remove("is-out"); words[cur].classList.add("is-on"); fit();
        setTimeout(function () { prev.classList.remove("is-out"); }, 650);
      }, parseInt(rot.getAttribute("data-interval"), 10) || 2400);
    }
  }
})();
