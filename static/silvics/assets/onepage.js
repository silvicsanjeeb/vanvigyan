// Single-page helpers: header offset, active section in the menu, back-to-top button.
(function () {
  var hdr = document.querySelector('header.top');
  function setH() { if (hdr) document.documentElement.style.setProperty('--hdr', (hdr.offsetHeight + 8) + 'px'); }
  setH(); window.addEventListener('resize', setH);
  var links = {};
  document.querySelectorAll('.nav a[href^="#"]').forEach(function (a) { links[a.getAttribute('href').slice(1)] = a; });
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        var id = e.target.id;
        if (id.indexOf('sp-') === 0 || id === 'species-pages') id = 'species';
        Object.keys(links).forEach(function (k) { links[k].classList.toggle('on', k === id); });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    document.querySelectorAll('section.page, #species').forEach(function (s) { io.observe(s); });
  }
  var b = document.getElementById('topbtn');
  if (b) {
    window.addEventListener('scroll', function () { b.style.display = window.scrollY > 600 ? 'block' : 'none'; }, { passive: true });
    b.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
  }
})();
