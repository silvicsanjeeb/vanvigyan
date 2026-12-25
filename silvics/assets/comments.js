// Loads the comment thread for this page (Disqus or giscus), as chosen in config.js.
(function () {
  var C = window.SILVICS_CONFIG || {};
  var box = document.getElementById('comments-body');
  if (!box) return;
  var id = box.dataset.pageId, title = box.dataset.pageTitle, path = box.dataset.pagePath;
  var base = (C.siteUrl || '').replace(/\/$/, '');
  var url = base ? base + '/' + path : location.origin + location.pathname;

  if (C.provider === 'disqus' && C.disqusShortname) {
    window.disqus_config = function () {
      this.page.url = url;
      this.page.identifier = id;
      this.page.title = title;
    };
    box.innerHTML = '<div id="disqus_thread"></div>';
    var s = document.createElement('script');
    s.src = 'https://' + C.disqusShortname + '.disqus.com/embed.js';
    s.setAttribute('data-timestamp', +new Date());
    document.body.appendChild(s);
    return;
  }

  var g = C.giscus || {};
  if (C.provider === 'giscus' && g.repo && g.repoId && g.categoryId) {
    var t = document.createElement('script');
    var attrs = {
      'src': 'https://giscus.app/client.js', 'data-repo': g.repo, 'data-repo-id': g.repoId,
      'data-category': g.category, 'data-category-id': g.categoryId,
      'data-mapping': 'specific', 'data-term': id, 'data-strict': '1',
      'data-reactions-enabled': '1', 'data-emit-metadata': '0', 'data-input-position': 'top',
      'data-theme': (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'), 'data-lang': 'en', 'crossorigin': 'anonymous'
    };
    Object.keys(attrs).forEach(function (k) { t.setAttribute(k, attrs[k]); });
    t.async = true;
    box.appendChild(t);
    return;
  }

  box.innerHTML = '<div class="setup"><b>Comments are not switched on yet.</b> ' +
    'The site owner needs to add a Disqus shortname (Google, Facebook and X sign-in) or giscus settings ' +
    '(GitHub sign-in) in <code>assets/config.js</code>. See README.md.</div>';
})();
