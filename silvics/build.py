"""Build the SFB 111 silvics site as ONE scrolling page for GitHub Pages.

Run from this folder (silvics/ in the Hugo repo):   python3 build.py

Writes to ../static/silvics/ (Hugo copies it to https://vanvigyan.com/silvics/):
  index.html                    the whole site on one page, with anchor links (#section-id)
  classification.html, ...      tiny redirect pages so old links still work
  species/<slug>.html           tiny redirects to index.html#sp-<slug>
  assets/                       style, scripts, PDFs (assets/config.js is never overwritten)
  assets/silvics-offline.zip    offline copy for students (one self-contained index.html)
"""
import os, re, io, html, shutil, zipfile
import pages as P

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = P.OUT
SRC_ASSETS = os.path.join(HERE, "assets")
OFFLINE_ZIP = "assets/silvics-offline.zip"


def site_url():
    """Published address, read from the owner's assets/config.js."""
    for p in (os.path.join(ROOT, "assets", "config.js"), os.path.join(SRC_ASSETS, "config.js")):
        if os.path.exists(p):
            m = re.search(r'siteUrl:\s*"([^"]*)"', open(p, encoding="utf-8").read())
            if m and m.group(1):
                return m.group(1).rstrip("/") + "/"
    return "https://vanvigyan.com/silvics/"


# ---------- collect the section bodies from pages.py ----------
bodies = {}
P.page = lambda path, title, body, page_id, desc="", depth=0: (path, title, body)
P.write = lambda path, res: bodies.__setitem__(path, res)
for f in (P.build_index, P.build_classification, P.build_taxonomy, P.build_silvics,
          P.build_references, P.build_memorize, P.build_species):
    f()

SECTIONS = [("index.html", "home", "Dashboard"), ("classification.html", "classification", "Classification"),
            ("taxonomy.html", "taxonomy", "Taxonomy"), ("silvics.html", "silvics", "Silvics"),
            ("memorize.html", "memorize", "Memorize")]
PAGE_ID = {p: i for p, i, _ in SECTIONS}
PAGE_ID["references.html"] = "references"
SLUGS = [s[0] for s in P.SPECIES]


def relink(body, asset_base=""):
    """Turn links between the old pages into in-page anchors."""
    for sid in list(PAGE_ID.values())[1:]:
        body = body.replace(f' id="{sid}"', "")
    def fix(m):
        attr, url = m.group(1), m.group(2)
        if re.match(r"^(https?:|mailto:|#)", url):
            return m.group(0)
        u = url[3:] if url.startswith("../") else url
        if u.startswith("species/"):
            u = u[len("species/"):]
        frag = ""
        if "#" in u:
            u, frag = u.split("#", 1)
        if u in PAGE_ID:
            return f'{attr}="#{frag or PAGE_ID[u]}"'
        if u.endswith(".html") and u[:-5] in SLUGS:
            return f'{attr}="#sp-{u[:-5]}"'
        if u.startswith("assets/"):
            return f'{attr}="{asset_base}{u}"'
        return m.group(0)
    return re.sub(r'(href|src)="([^"]+)"', fix, body)


def species_body(slug, asset_base, online):
    b = bodies[f"species/{slug}.html"][2]
    b = re.sub(r'<p class="crumbs">.*?</p>', "", b, flags=re.S)
    b = re.sub(r'<nav class="pager">.*?</nav>', "", b, flags=re.S)
    if online:
        b = b.replace("in the comments below", "in the comments at the end of this page").replace("comment below", "comment at the end of this page")
    else:
        b = b.replace("in the comments below", "to your teacher").replace("comment below", "send to your teacher")
    b = b.replace("<h1>", '<h2 class="sp-title">').replace("</h1>", "</h2>")
    return relink(b, asset_base)


def main_html(asset_base, online):
    parts = [f'<section class="page" id="{sid}">{relink(bodies[p][2], asset_base)}</section>' for p, sid, _ in SECTIONS]
    jump = " ".join(f'<a href="#sp-{s[0]}">{s[1]}</a>' for s in sorted(P.SPECIES, key=lambda x: x[1].lower()))
    sp = "".join(f'<section class="page species" id="sp-{s[0]}">{species_body(s[0], asset_base, online)}'
                 f'<p class="totop"><a href="#species">&uarr; All species</a> &middot; <a href="#top">Top</a></p></section>'
                 for s in P.SPECIES)
    parts.append(f'<section class="page" id="species-pages"><div class="panel"><h2>Species pages, A&ndash;Z</h2><p class="jump">{jump}</p></div>{sp}</section>')
    parts.append(f'<section class="page" id="references">{relink(bodies["references.html"][2], asset_base)}</section>')
    return "".join(parts)


THEME_JS = "<script>(function(){try{var t=localStorage.getItem('theme');}catch(e){}if(!t)t=(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light';document.documentElement.setAttribute('data-theme',t);})();</script>"
NAV = "".join(f'<a href="#{sid}">{t}</a>' for _, sid, t in SECTIONS) + '<a href="#species">Species</a><a href="#references">References</a>'


def document(online, url):
    if online:
        head = ('<link rel="stylesheet" href="assets/style.css"><link rel="stylesheet" href="assets/onepage.css">'
                '<script src="assets/config.js"></script>')
        notice = (f'<p class="notice muted">Poor connection? <a class="dl-btn" href="{OFFLINE_ZIP}" download>&darr; Download the offline copy (zip)</a> '
                  '&mdash; unzip it and open <code>index.html</code> in any browser, no internet needed.</p>')
        comments = ('<section class="comments" id="comments"><h2>Comments and suggestions</h2>'
                    '<p class="muted">Spotted an error or have a better source? Sign in and leave a comment. Name the section or species, and cite your source for any correction.</p>'
                    '<div id="comments-body" data-page-id="home" data-page-path="index.html" data-page-title="Silvics of syllabus species"></div></section>')
        scripts = '<script src="assets/site.js"></script><script src="assets/onepage.js"></script><script src="assets/comments.js"></script>'
        body = main_html("", True)
        foot_link = '<a href="#comments">Comments</a>'
    else:
        read = lambda n: open(os.path.join(SRC_ASSETS, n), encoding="utf-8").read()
        head = f"<style>{read('style.css')}{read('onepage.css')}</style>"
        notice = (f'<p class="notice muted">Offline edition: everything here works without internet. The PDFs, external links '
                  f'(photos, databases) and comments need a connection; comments are on the <a href="{url}">online site</a>.</p>')
        comments = ""
        scripts = f"<script>{read('site.js')}{read('onepage.js')}</script>"
        body = main_html(url, False)
        foot_link = f'<a href="{url}">Online site with comments</a>'
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{P.SITE_TITLE} &middot; SFB 111</title>
<meta name="description" content="Silvics of SFB 111 syllabus tree species, Units 4-5: classification, taxonomy, silvics, memory codes and 42 species profiles">
{head}
{THEME_JS}
</head>
<body id="top">
<header class="top">
  <div class="wrap top-inner">
    <a class="brand" href="#top"><span class="leaf" aria-hidden="true"></span><span><b>{P.SITE_TITLE}</b><small>{P.COURSE}</small></span></a>
    <nav class="nav">{NAV}<button class="theme-btn" id="theme-btn" type="button" aria-label="Switch between light and dark mode" title="Switch between light and dark mode">&#9790; Dark</button></nav>
  </div>
  <div class="credit"><div class="wrap">Developed by <a href="/about/">Sanjeeb Bhattarai</a> on behalf of <a href="https://iof.tu.edu.np/">IoF/TU</a></div></div>
</header>
<main class="wrap">
{notice}
{body}
{comments}
</main>
<footer class="foot"><div class="wrap">
  <p>Teaching material for forestry undergraduates, Institute of Forestry, Tribhuvan University. Altitudes and timings are approximate teaching values to be verified against the references.</p>
  <p><a href="#references">References</a> &middot; <a href="#species">All species</a> &middot; {foot_link}</p>
</div></footer>
<button id="topbtn" type="button" aria-label="Back to top">&uarr; Top</button>
{scripts}
</body>
</html>
"""


def redirect(target, depth=0):
    t = "../" * depth + target
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Moved</title>'
            f'<meta http-equiv="refresh" content="0; url={t}"><link rel="canonical" href="{t}">'
            f'<script>location.replace("{t}");</script></head>'
            f'<body><p>This page is now part of the single-page site: <a href="{t}">continue</a>.</p></body></html>')


OFFLINE_README = """Silvics of syllabus species - SFB 111 (offline edition)
Developed by Sanjeeb Bhattarai on behalf of IoF/TU

HOW TO USE
1. Unzip this folder anywhere (laptop, phone, USB stick).
2. Open index.html in any web browser (Chrome, Firefox, Edge).
3. Use the menu at the top to jump between sections. Every species has its
   own section, reached from the species cards or the A-Z list.

Everything works without internet except the PDF downloads (cheat sheet,
Jackson Vol. 2, conservation action plans), external links and comments,
which open from the website: {url}
"""


def write(rel, text):
    full = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w", encoding="utf-8") as f:
        f.write(text)


if __name__ == "__main__":
    P.copy_assets()                      # assets/ (keeps your config.js)
    url = site_url()
    write("index.html", document(True, url))
    for p, sid in PAGE_ID.items():       # old addresses -> anchors
        if p != "index.html":
            write(p, redirect(f"index.html#{sid}"))
    for s in SLUGS:
        write(f"species/{s}.html", redirect(f"index.html#sp-{s}", depth=1))
    buf = io.BytesIO()                   # offline copy for students
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("silvics-offline/index.html", document(False, url))
        z.writestr("silvics-offline/README.txt", OFFLINE_README.format(url=url))
    with open(os.path.join(ROOT, OFFLINE_ZIP), "wb") as f:
        f.write(buf.getvalue())
    print(f"built index.html ({len(SLUGS)} species), {len(PAGE_ID) - 1 + len(SLUGS)} redirects, "
          f"{OFFLINE_ZIP} ({len(buf.getvalue()) // 1024} KB)")
