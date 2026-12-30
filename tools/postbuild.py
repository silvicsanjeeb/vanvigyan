#!/usr/bin/env python3
"""
Finishing touches after `hugo` has built the site (called by build.sh):

  1. Silvics (/silvics/, its own design): adds the VanVigyan header on top and the
     share band + footer at the bottom, copied from the freshly built home page, so
     the menu, follow links and share buttons are the same on every page. Silvics'
     own light/dark button is removed (the header's button switches both).
  2. Embedded apps (/embed/kankali/, /embed/iofhc-map/, /embed/iofhc-forest-dashboard/): removes the IOF-HC map's
     "Silvics" button and keeps search engines on the /apps/... or /resources/... pages.
  3. Writes search-index.json, a small backup index used when Pagefind can't load.

Usage:  python3 tools/postbuild.py public
Nothing here needs editing for normal content changes.
"""
import html, json, os, re, sys
from urllib.parse import quote

PUBLIC = sys.argv[1] if len(sys.argv) > 1 else "public"
SITE = "https://vanvigyan.com"


def read(p):
    with open(p, encoding="utf-8", errors="ignore") as fh:
        return fh.read()


def write(p, t):
    with open(p, "w", encoding="utf-8") as fh:
        fh.write(t)


def grab(pattern, text, what):
    m = re.search(pattern, text, re.S)
    if not m:
        sys.exit(f"postbuild: could not find the {what} in public/index.html")
    return m.group(0)


home = read(os.path.join(PUBLIC, "index.html"))
HEADER = grab(r'<header class="?vv-header"?.*?</header>', home, "site header")
SHARE = grab(r'<section class="?vv-share-band"?.*?</section>', home, "share band")
FOOTER = grab(r'<footer class="?vv-footer.*?</footer>', home, "site footer")
I18N = grab(r'<div id="?vv-i18n"?[^>]*>\s*</div>', home, "interface text")
SCRIPT = grab(r'<script src="?[^" >]*js/site[^" >]*\.js"?[^>]*></script>', home, "site script")
# Google tag (only present when google_analytics is set in hugo.toml and the build is production)
_ga = re.search(r'<script async src="?https://www\.googletagmanager\.com/gtag/js\?id=[^"> ]+"?></script>\s*<script>.*?</script>', home, re.S)
GTAG = _ga.group(0) if _ga else ""
FONTS = grab(r'<link rel="?stylesheet"? href="?https://fonts.googleapis.com[^>]*>', home, "font link")
THEME_JS = grab(r'<script>\(function\(\)\{var \w+;try\{\w+=localStorage\.getItem\("theme"\).*?</script>', home, "theme script")
CSS_LINK = grab(r'<link rel="?stylesheet"? href="?[^" >]*css/vanvigyan[^" >]*\.css"?[^>]*>', home, "site stylesheet")
m = re.search(r'<meta name="?vv-chrome-css"? content="?([^" >]+)', home)
CHROME_CSS = m.group(1) if m else None

HOME_URL = SITE + "/"


def chrome_class(fragment, cls):
    """add class="vv-chrome" to the outer element of a copied fragment"""
    return re.sub(r'class="?(vv-[a-z-]+)"?', lambda mm: f'class="{mm.group(1)} {cls}"', fragment, count=1)


def for_page(fragment, page_url):
    """point the share buttons at this page instead of the home page"""
    enc_home, enc_page = quote(HOME_URL, safe=""), quote(page_url, safe="")
    out = fragment.replace(enc_home, enc_page).replace(enc_home.lower(), enc_page)
    return re.sub(r'data-url="?' + re.escape(HOME_URL) + r'"?(?=[ >])', f'data-url="{page_url}"', out)


def set_current(header, href):
    header = re.sub(r'\s*aria-current="?page"?', "", header)
    return re.sub(r'(<a href="?' + re.escape(href) + r'"?)(>)', r'\1 aria-current="page"\2', header, count=1)


def set_lang_links(header, en_url, ne_url):
    header = re.sub(r'(<div class="?vv-lang"?[^>]*>\s*<a href=)"?[^" >]*"?', lambda mm: mm.group(1) + f'"{en_url}"', header, count=1)
    header = re.sub(r'(aria-current="?true"?\s+lang="?en"?>EN</a>\s*<a href=)"?[^" >]*"?', lambda mm: mm.group(1) + f'"{ne_url}"', header, count=1)
    return header


def crumb_bar(parts, extra=""):
    """breadcrumb like  vanvigyan / apps / kankali  (last part = this page)"""
    items = []
    for name, href in parts:
        if href:
            items.append(f'<li><a href="{href}">{html.escape(name)}</a></li>')
        else:
            items.append(f'<li><span aria-current="page">{html.escape(name)}</span></li>')
    return (f'<nav class="vv-crumbs {extra}" aria-label="Breadcrumb" data-pagefind-ignore="all"><div class="vv-container">'
            f'<ol>{"".join(items)}</ol></div></nav>')


# ---------------------------------------------------------------- 1. Silvics
SILVICS_CSS = """<style id="vv-silvics">
/* VanVigyan header above Silvics' own bar */
header.vv-header.vv-chrome{position:sticky;top:0;z-index:60}
@media (min-width:760px){
  header.top{top:73px}
  html{scroll-padding-top:calc(var(--hdr,120px) + 73px)!important}
}
@media (max-width:759px){
  header.vv-header.vv-chrome{position:relative}
  header.top{position:sticky}
  header.top .vv-alt-tools{position:absolute;top:8px;right:6px;z-index:2}
  html.vv-header-gone header.top .vv-alt-tools{display:inline-flex}
  html.vv-header-gone header.top .top-inner{padding-right:124px}
}
.vv-chrome.vv-share-band{margin-top:0}
</style>"""

def alt_tools():
    """Search / theme / home buttons for Silvics' bar (shown only when the main header is scrolled away)"""
    s = re.search(r'<button class="?vv-iconbtn"? type="?button"? data-vv="?search"?.*?</button>', HEADER, re.S).group(0)
    t = re.search(r'<button class="?vv-iconbtn vv-theme-btn"?.*?</button>', HEADER, re.S).group(0)
    home_icon = ('<a class="vv-iconbtn" href="/" aria-label="VanVigyan home" title="VanVigyan home"><svg class="vv-icon" width="20" height="20" '
                 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" '
                 'aria-hidden="true"><path d="M3 10.5L12 3l9 7.5M5 9.5V21h14V9.5M9.5 21v-6h5v6"/></svg></a>')
    return f'<span class="vv-alt-tools vv-chrome" data-pagefind-ignore="all">{s}{t}{home_icon}</span>'


def silvics_page(path):
    t = read(path)
    if "vv-chrome" in t or re.search(r'http-equiv=["\']?refresh', t, re.I) or "<body" not in t:
        return False
    rel = "/" + os.path.relpath(path, PUBLIC).replace(os.sep, "/")
    url_path = rel[:-len("index.html")] if rel.endswith("/index.html") else rel
    page_url = SITE + url_path
    # own light/dark button goes; the VanVigyan header's button switches both
    t = re.sub(r'<button[^>]*id="theme-btn"[^>]*>.*?</button>', "", t, flags=re.S)
    head_add = GTAG + FONTS + (f'<link rel="stylesheet" href="{CHROME_CSS}">' if CHROME_CSS else "") + SILVICS_CSS + THEME_JS
    t = re.sub(r"</head>", lambda _: head_add + "</head>", t, count=1, flags=re.I)
    header = set_current(chrome_class(HEADER, "vv-chrome"), "/resources/")
    header = set_lang_links(header, url_path, "/ne/resources/silvics/")
    crumbs = crumb_bar([("VanVigyan.com", "/"), ("resources", "/resources/"), ("silvics", None)], "vv-chrome")
    t = re.sub(r"(<body[^>]*>)", lambda mm: mm.group(1) + header + crumbs, t, count=1, flags=re.I)
    t = re.sub(r'(<header class="top"[^>]*>)', lambda mm: mm.group(1) + alt_tools(), t, count=1)
    t = re.sub(r"<main\b(?![^>]*data-pagefind-body)", "<main data-pagefind-body", t, count=1)
    tail = for_page(chrome_class(SHARE, "vv-chrome"), page_url) + chrome_class(FOOTER, "vv-chrome") + I18N + SCRIPT
    t = re.sub(r"</body>", lambda _: tail + "</body>", t, count=1, flags=re.I)
    write(path, t)
    return True


n_silvics = 0
for root, _, files in os.walk(os.path.join(PUBLIC, "silvics")):
    for f in files:
        if f.endswith(".html") and silvics_page(os.path.join(root, f)):
            n_silvics += 1

# ---------------------------------------------------------------- 2. Embedded apps
# Each app's own start page becomes app.html (shown in the frame on /apps/<name>/ or /resources/<name>/).
# Its index.html becomes a small page with the breadcrumb  vanvigyan / apps / <name>  on top and
# the app below it, for "open in a new tab". Opening app.html on its own goes to that page.
# An app kept in static/embed/<name>/ already has its app.html, which is then used as it is.
EMBED_REMOVE = {
    "iofhc-map": [r'<a class="site-link" href="https://iofhc.github.io/silvics/"[^>]*>.*?</a>'],   # "Silvics" button
}
NOT_FRAMED = '<script>if(window.top===window.self)location.replace("index.html");</script>'
n_embed = 0
embed_root = os.path.join(PUBLIC, "embed")
if os.path.isdir(embed_root):
    for app in sorted(os.listdir(embed_root)):
        folder = os.path.join(embed_root, app)
        start, inner = os.path.join(folder, "index.html"), os.path.join(folder, "app.html")
        if not os.path.isfile(start):
            continue
        t = read(start)
        if "vv-crumbs" in t:          # already done
            continue
        if os.path.isfile(inner):
            t = read(inner)
        for pat in EMBED_REMOVE.get(app, []):
            t = re.sub(pat, "", t, flags=re.S)
        if "noindex" not in t:
            t = re.sub(r"(<head[^>]*>)", lambda mm: mm.group(1) + '<meta name="robots" content="noindex">', t, count=1, flags=re.I)
        t = re.sub(r"(<head[^>]*>)", lambda mm: mm.group(1) + NOT_FRAMED, t, count=1, flags=re.I)
        write(inner, t)
        tm = re.search(r"(?is)<title>(.*?)</title>", t)
        title = html.unescape(re.sub(r"\s+", " ", tm.group(1))).strip() if tm else app
        page_tm = None
        # the page that shows this app: /apps/<name>/ or /resources/<name>/
        section = "resources" if os.path.isfile(os.path.join(PUBLIC, "resources", app, "index.html")) else "apps"
        app_page = os.path.join(PUBLIC, section, app, "index.html")
        if os.path.isfile(app_page):
            page_tm = re.search(r"(?is)<title>(.*?)</title>", read(app_page))
        if page_tm:
            title = html.unescape(page_tm.group(1)).split(" · ")[0].strip()
        wrapper = f"""<!DOCTYPE html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} · VanVigyan</title>
<link rel="canonical" href="{SITE}/{section}/{app}/">
<link rel="icon" href="/images/logos/vanvigyan-icon.svg" type="image/svg+xml">
{GTAG}{THEME_JS}{FONTS}{CSS_LINK}
<style>html,body{{height:100%;margin:0;overflow:hidden}}body{{display:flex;flex-direction:column}}
.vv-crumbs{{flex:none}}.vv-crumbs .vv-container{{max-width:none}}
#vv-app-frame{{flex:1;width:100%;border:0;display:block;background:#fff}}</style>
</head><body>
{crumb_bar([("VanVigyan.com", "/"), (section, "/" + section + "/"), (app, "/" + section + "/" + app + "/")])}
<iframe id="vv-app-frame" src="app.html" title="{html.escape(title)}" allow="fullscreen; geolocation"></iframe>
</body></html>"""
        write(start, wrapper)
        # other pages of the app (e.g. iofhc-map/graduate-conference) only lose the removed links
        for root, _, files in os.walk(folder):
            for f in files:
                p = os.path.join(root, f)
                if f.endswith(".html") and p not in (start, inner):
                    t2 = read(p)
                    t3 = t2
                    for pat in EMBED_REMOVE.get(app, []):
                        t3 = re.sub(pat, "", t3, flags=re.S)
                    if "noindex" not in t3:
                        t3 = re.sub(r"(<head[^>]*>)", lambda mm: mm.group(1) + '<meta name="robots" content="noindex">', t3, count=1, flags=re.I)
                    if t3 != t2:
                        write(p, t3)
        n_embed += 1

# ---------------------------------------------------------------- 3. backup search index
def page_text(t):
    t = re.sub(r'(?is)<(script|style|noscript|svg|nav|header|footer|template)\b.*?</\1>', " ", t)
    t = re.sub(r'(?is)<section class="?vv-share-band.*?</section>', " ", t)
    t = re.sub(r"<[^>]+>", " ", t)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


docs = []
for root, _, files in os.walk(PUBLIC):
    relroot = os.path.relpath(root, PUBLIC).replace(os.sep, "/")
    if relroot.split("/")[0] in ("pagefind", "admin", "embed", "css", "js", "images") or "topics" in relroot.split("/"):
        continue
    for f in files:
        if not f.endswith(".html") or f == "404.html":
            continue
        p = os.path.join(root, f)
        t = read(p)
        if re.search(r'http-equiv=["\']?refresh', t, re.I) or 'name="vv-fallback"' in t or "name=vv-fallback" in t or len(t) < 400:
            continue
        rel = "/" + os.path.relpath(p, PUBLIC).replace(os.sep, "/")
        url = rel[:-len("index.html")] if rel.endswith("/index.html") else rel
        tm = re.search(r"(?is)<title>(.*?)</title>", t)
        title = html.unescape(re.sub(r"\s+", " ", tm.group(1))).split(" · ")[0].strip() if tm else url
        lm = re.search(r'<html[^>]*\blang="?([a-z]+)', t)
        main = re.search(r"(?is)<main\b.*?</main>", t)
        docs.append({"t": title, "u": url, "l": lm.group(1) if lm else "en", "x": page_text(main.group(0) if main else t)[:60000]})

write(os.path.join(PUBLIC, "search-index.json"), json.dumps(docs, ensure_ascii=False, separators=(",", ":")))
print(f"postbuild: Silvics pages framed: {n_silvics}; apps given a breadcrumb page: {n_embed}; backup search index: {len(docs)} pages")
