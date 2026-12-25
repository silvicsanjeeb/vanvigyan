"""Section builders for the silvics site (imported by build.py). Each build_* function renders one section body."""
import html, os, shutil, collections, json
from data import FAMILY, SPECIES, SILVICS, USES, NAMENOTES, CODES, CODE_KEY, USE_GROUPS, HOOKS

OUT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "static", "silvics"))  # Hugo publishes static/silvics at /silvics/
SITE_TITLE = "Silvics of syllabus species"
COURSE = "SFB 111 Forest Resources and Silvics &middot; Units 4&ndash;5"

NAV = [("index.html", "Dashboard"), ("classification.html", "Classification"),
       ("taxonomy.html", "Taxonomy"), ("silvics.html", "Silvics"), ("memorize.html", "Memorize"),
       ("index.html#species", "Species"), ("references.html", "References")]


def page(path, title, body, page_id, desc="", depth=0):
    pre = "../" * depth
    nav = "".join(f'<a href="{pre}{h}"{" class=\"on\"" if h == os.path.basename(path) and depth == 0 else ""}>{t}</a>' for h, t in NAV)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} &middot; {SITE_TITLE}</title>
<meta name="description" content="{html.escape(desc or title)}">
<link rel="stylesheet" href="{pre}assets/style.css">
<script src="{pre}assets/config.js"></script>
<script>(function(){{try{{var t=localStorage.getItem('theme');}}catch(e){{}}if(!t)t=(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light';document.documentElement.setAttribute('data-theme',t);}})();</script>
</head>
<body>
<header class="top">
  <div class="wrap top-inner">
    <a class="brand" href="{pre}index.html"><span class="leaf" aria-hidden="true"></span><span><b>{SITE_TITLE}</b><small>{COURSE}</small></span></a>
    <nav class="nav">{nav}<button class="theme-btn" id="theme-btn" type="button" aria-label="Switch between light and dark mode" title="Switch between light and dark mode">&#9790; Dark</button></nav>
  </div>
  <div class="credit"><div class="wrap">Developed by <a href="/about/">Sanjeeb Bhattarai</a> on behalf of <a href="https://iof.tu.edu.np/">IoF/TU</a></div></div>
</header>
<main class="wrap">
{body}
<section class="comments" id="comments">
  <h2>Comments and suggestions</h2>
  <p class="muted">Spotted an error or have a better source? Sign in and leave a comment. Please cite your source for any correction.</p>
  <div id="comments-body" data-page-id="{page_id}" data-page-path="{path}" data-page-title="{html.escape(title)}"></div>
</section>
</main>
<footer class="foot"><div class="wrap">
  <p>Teaching material for forestry undergraduates, Institute of Forestry, Tribhuvan University. Altitudes and timings are approximate teaching values to be verified against the references.</p>
  <p><a href="{pre}references.html">References</a> &middot; <a href="{pre}index.html#species">All species</a></p>
</div></footer>
<script src="{pre}assets/site.js"></script>
<script src="{pre}assets/comments.js"></script>
</body>
</html>
"""


def write(path, text):
    full = os.path.join(OUT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w", encoding="utf-8") as f:
        f.write(text)


def links_for(q):
    p = q.replace(" ", "%20"); plus = q.replace(" ", "+")
    return [("Photos and Nepal records", f"https://www.inaturalist.org/taxa/search?q={plus}", "iNaturalist"),
            ("Accepted name, synonyms, range map", f"https://powo.science.kew.org/results?q={p}", "POWO (Kew)"),
            ("Agroforestree, CABI, wood density and allometry", f"https://apps.worldagroforestry.org/products/switchboard/index.php/name_like/{p}", "ICRAF switchboard"),
            ("Family accounts and keys", "http://www.floraofnepal.org/", "Flora of Nepal"),
            ("Conservation status", f"https://www.iucnredlist.org/search?query={plus}", "IUCN Red List")]


GROUP_CLASS = {"Timber (native)": "g-timber", "Timber (introduced)": "g-intro", "Timber and NTFP": "g-timber",
               "Fodder": "g-fodder", "NTFP": "g-ntfp"}

# ---------------- diagrams (static SVG) ----------------
INK, QUIET, EDGE, ACC, ACCBG = "#1f2a24", "#5b6b62", "#9aa89f", "#2f6b4f", "#e3efe8"

def svg_classification():
    rows = [
        ("Conifers", 64, 84, ["Pinales · Pinaceae: Chir pine, Blue pine, Spruce, Fir, Deodar", "Cupressales · Taxaceae: Lauth salla (Taxus)"]),
        ("Magnoliids", 164, 84, ["Magnoliales · Magnoliaceae: Chanp", "Laurales · Lauraceae: Tejpat, Kapur, Kutmero"]),
        ("Monocots", 264, 102, ["Asparagales · Asparagaceae: Kurilo", "Arecales · Arecaceae: Rattan (Calamus)", "Poales · Poaceae: Bamboos"]),
        ("Eudicots: rosids", 382, 210, ["Fabales · Fabaceae: Khair, Sissoo, Satisal, Bijaysal, Koiralo", "Rosales · Moraceae: Badahar, Kavro, Khanyu",
            "Fagales · Fagaceae: Katus, Oak; Betulaceae: Utis, Bhojpatra", "Fagales · Juglandaceae: Okhar", "Malpighiales · Phyllanthaceae: Amla",
            "Myrtales · Combretaceae: Asna, Harro, Barro; Myrtaceae: Masala", "Sapindales · Sapindaceae: Ritha",
            "Malvales · Dipterocarpaceae: Sal; Malvaceae: Bhimal", "Malvales · Thymelaeaceae: Lokta, Argeli"]),
        ("Eudicots: asterids", 608, 120, ["Ericales · Theaceae: Chilaune; Ericaceae: Dhasingare", "Gentianales · Rubiaceae: Karma; Gentianaceae: Chirayito",
            "Gentianales · Apocynaceae: Sarpagandha", "Lamiales · Lamiaceae: Teak"]),
    ]
    s = [f'<svg viewBox="0 0 760 752" role="img" aria-label="The syllabus species span 17 orders and 25 families of seed plants" font-family="inherit" font-size="12">',
         f'<defs><marker id="a1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="{EDGE}"/></marker></defs>',
         f'<text x="24" y="28" font-size="15" font-weight="600" fill="{INK}">The syllabus species span 17 orders and 25 families of seed plants</text>',
         f'<text x="24" y="48" font-size="11.5" fill="{QUIET}">Order · family: local names. Angiosperms after APG IV (2016); gymnosperms after Christenhusz et al. (2011)</text>',
         f'<g fill="none" stroke="{EDGE}" stroke-width="1.25"><path d="M164 106H198" marker-end="url(#a1)"/><path d="M164 437H182M182 206V668"/>'
         + "".join(f'<path d="M182 {y}H198" marker-end="url(#a1)"/>' for y in (206, 315, 487, 668)) + '</g>']
    for label, y, note in ((f"Gymnosperms", 80, "naked seeds in cones"), ("Angiosperms", 411, "seeds inside fruits")):
        s.append(f'<rect x="24" y="{y}" width="140" height="52" rx="8" fill="{ACCBG}" stroke="{ACC}" stroke-width="2"/>'
                 f'<text x="94" y="{y+22}" text-anchor="middle" font-size="13" font-weight="600" fill="{INK}">{label}</text>'
                 f'<text x="94" y="{y+40}" text-anchor="middle" font-size="11.5" fill="{QUIET}">{note}</text>')
    for name, y, h, lines in rows:
        s.append(f'<rect x="200" y="{y}" width="536" height="{h}" rx="8" fill="#fff" stroke="{EDGE}" stroke-width="1.25"/>'
                 f'<text x="216" y="{y+22}" font-size="13" font-weight="600" fill="{INK}">{name}</text>')
        for i, ln in enumerate(lines):
            s.append(f'<text x="216" y="{y+44+18*i}" fill="{INK}">{html.escape(ln)}</text>')
    s.append("</svg>")
    return "".join(s)


def svg_framework():
    left = [("Distribution", "range, altitude, associates"), ("Climate and site", "rainfall, frost, soil, drainage"),
            ("Phenology and seed", "flowering, fruiting, seed viability"), ("Regeneration", "seed, coppice, root suckers"),
            ("Tolerance", "light, frost, drought, fire"), ("Growth", "growth rate, form, rotation"), ("Damaging agents", "pests, diseases, browsing")]
    right = [("Species–site matching", "which species on which site"), ("Silvicultural system", "felling and regeneration method"),
             ("Nursery and planting", "seed timing, storage, stock"), ("Tending", "weeding, thinning, fire control"),
             ("Harvest and rotation", "when and how much to cut")]
    s = [f'<svg viewBox="0 0 760 560" role="img" aria-label="Silvics describes the species; silviculture uses it to decide" font-size="13">',
         f'<defs><marker id="a2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="{EDGE}"/></marker></defs>',
         f'<text x="24" y="28" font-size="15" font-weight="600" fill="{INK}">Silvics describes the species; silviculture uses it to decide</text>',
         f'<text x="24" y="48" font-size="11.5" fill="{QUIET}">Left: the components of a silvics profile (Unit 4.2). Right: the decisions they inform (Unit 4.3)</text>',
         f'<g fill="none" stroke="{EDGE}" stroke-width="1.25">'
         + "".join(f'<path d="M244 {100+68*i}H272"/>' for i in range(7))
         + '<path d="M272 100V508"/><path d="M272 304H298" marker-end="url(#a2)"/><path d="M460 304H488M488 100V508"/>'
         + "".join(f'<path d="M488 {100+102*j}H514" marker-end="url(#a2)"/>' for j in range(5)) + '</g>']
    def box(x, y, w, a, b, main=False):
        fill, st, sw = (ACCBG, ACC, 2) if main else ("#fff", EDGE, 1.25)
        return (f'<rect x="{x}" y="{y}" width="{w}" height="56" rx="8" fill="{fill}" stroke="{st}" stroke-width="{sw}"/>'
                f'<text x="{x+w/2}" y="{y+24}" text-anchor="middle" font-weight="600" fill="{INK}">{html.escape(a)}</text>'
                f'<text x="{x+w/2}" y="{y+42}" text-anchor="middle" font-size="11.5" fill="{INK if main else QUIET}">{html.escape(b)}</text>')
    for i, (a, b) in enumerate(left):
        s.append(box(24, 72 + 68 * i, 220, a, b))
    s.append(box(300, 276, 160, "Silvics profile", "of one species", True))
    for j, (a, b) in enumerate(right):
        s.append(box(516, 72 + 102 * j, 220, a, b))
    s.append("</svg>")
    return "".join(s)


def sp_link(slug, text, depth=0):
    return f'<a href="{"../" * depth}species/{slug}.html">{text}</a>'


def badge(group):
    return f'<span class="badge {GROUP_CLASS[group]}">{group}</span>'


def fmt_code(c):
    return f"{c[0:3]}-{c[3:6]}-{c[6:9]}"


def decode(c):
    out = []
    for d, (name, vals) in zip(c, CODE_KEY):
        n = int(d)
        out.append((name, vals[n - 1] if 0 < n <= len(vals) else "Not applicable"))
    return out


def build_memorize():
    keyrows = "".join(f'<tr><th>{i+1} {n}</th>' + "".join(f"<td>{v}</td>" for v in vals) + "<td></td>" * (5 - len(vals)) + "</tr>" for i, (n, vals) in enumerate(CODE_KEY))
    half = (len(SPECIES) + 1) // 2
    def cells(s):
        c, a, new = CODES[s[0]]
        return f'<td>{sp_link(s[0], s[1])}{"*" if new else ""}</td><td class="code">{fmt_code(c)}</td><td>{a}</td>'
    crow = ""
    for i in range(half):
        right = cells(SPECIES[i + half]) if i + half < len(SPECIES) else "<td></td><td></td><td></td>"
        crow += f"<tr>{cells(SPECIES[i])}" + right.replace("<td>", '<td class="sep">', 1) + "</tr>"
    uses = "".join(f"<tr><th>{a}</th><td>{b}</td></tr>" for a, b in USE_GROUPS)
    hooks = "".join(f"<li>{h}</li>" for h in HOOKS)
    opts = "".join(f'<option value="{CODES[s[0]][0]}">{s[1]}</option>' for s in SPECIES)
    body = f"""
<h1>Memorize: species codes and uses</h1>
<p class="lead">Every species gets a 9-digit &ldquo;mobile number&rdquo;: each digit codes one silvicultural character. Learn the key once, then dial the species. Page 2 of the cheat sheet groups the species by use.</p>
<p><a class="btn" href="assets/SFB111_silvics_cheat_sheet.pdf" download>Download the two-page cheat sheet (PDF, A4)</a></p>
<section class="panel">
<h2>The code key</h2>
<p class="muted small">Read each digit left to right and look up its column. 0 = not applicable (herbs, climbers, palms).</p>
<div class="tablewrap"><table class="key"><thead><tr><th>Digit</th><th>1</th><th>2</th><th>3</th><th>4</th><th>5</th></tr></thead><tbody>{keyrows}</tbody></table></div>
<div class="note" style="margin-top:12px"><b>Example &mdash; Khair 111-113-241:</b> light demander, frost hardy, drought hardy, fire resistant, coppices well, browsing sensitive, deciduous, alluvial soil, taproot; associate Sissoo. Dial it in three blocks: <i>climate</i> (light, frost, drought) &middot; <i>damage and recovery</i> (fire, coppice, browsing) &middot; <i>plant and soil</i> (leaf habit, soil, root).</div>
</section>
<section class="panel">
<h2>Practise: decode a number</h2>
<div class="decoder">
  <label>Type a 9-digit code <input id="codein" inputmode="numeric" maxlength="11" placeholder="e.g. 111113241"></label>
  <label>or pick a species <select id="codesel"><option value="">&mdash; choose &mdash;</option>{opts}</select></label>
</div>
<div id="decoded" class="muted">The meaning of each digit appears here.</div>
<p class="muted small">Self-test: cover the code column below, pick a species, say its number, then check.</p>
</section>
<section class="panel">
<h2>Species codes</h2>
<p class="muted small">* = new code added for this course sheet; verify against Jackson (1994), Kayastha (1985) and Flora of Nepal. Names link to each species page.</p>
<div class="tablewrap"><table class="codes"><thead><tr><th>Species</th><th>Code</th><th>Associate</th><th class="sep">Species</th><th>Code</th><th>Associate</th></tr></thead><tbody>{crow}</tbody></table></div>
</section>
<section class="panel">
<h2>Uses at a glance</h2>
<p class="muted small">Remember each species by its one signature product first, then the extras.</p>
<div class="tablewrap"><table class="uses"><tbody>{uses}</tbody></table></div>
</section>
<section class="panel">
<h2>Memory hooks</h2>
<ul class="hooks">{hooks}</ul>
<p class="muted small"><b>Sources.</b> The coding scheme and the codes without an asterisk follow the &ldquo;Silvicultural Characteristics&rdquo; mobile-number sheet prepared by Deepak Gautam (Faculty, IoF Pokhara). Codes marked * were added for this course from the species tables on this site. Uses follow the species pages.</p>
</section>
<script>window.CODE_KEY = {json.dumps([[n, v] for n, v in CODE_KEY])};</script>
"""
    write("memorize.html", page("memorize.html", "Memorize", body, "memorize", "Phone-number codes for silvicultural characters, and uses"))


# ---------------- pages ----------------
def build_index():
    fams = collections.Counter(s[5] for s in SPECIES)
    groups = collections.Counter(s[6] for s in SPECIES)
    orders = {FAMILY[f][0] for f in fams}
    gmax = max(groups.values()); fmax = max(fams.values())
    gbars = "".join(f'<div class="bar"><span class="bl">{g}</span><span class="bt"><span class="bf {GROUP_CLASS[g]}" style="width:{100*n/gmax:.0f}%"></span></span><span class="bn">{n}</span></div>' for g, n in groups.most_common())
    fbars = "".join(f'<div class="bar"><span class="bl">{f}</span><span class="bt"><span class="bf g-timber" style="width:{100*n/fmax:.0f}%"></span></span><span class="bn">{n}</span></div>' for f, n in fams.most_common(8))
    cards = "".join(
        f'<a class="card" href="species/{s[0]}.html" data-group="{s[6]}" data-text="{html.escape((s[1]+" "+s[2]+" "+s[4]+" "+s[5]).lower())}">'
        f'<span class="card-name">{s[1]}</span><span class="card-sci"><i>{s[4]}</i></span>'
        f'<span class="card-meta">{s[5]}</span>{badge(s[6])}</a>' for s in SPECIES)
    gbtns = '<button class="chip on" data-filter="all">All</button>' + "".join(f'<button class="chip" data-filter="{g}">{g}</button>' for g in groups)
    body = f"""
<section class="hero">
  <h1>Silvics of the syllabus tree species</h1>
  <p class="lead">A flipped-classroom reference for Units 4 (Introduction to silvics) and 5 (Silvics of important plant species): where each species sits in plant classification, how it is named and identified, how it lives and regenerates, and why it matters to Nepal.</p>
  <div class="stats">
    <div class="stat"><b>{len(SPECIES)}</b><span>species entries</span></div>
    <div class="stat"><b>{len(fams)}</b><span>families</span></div>
    <div class="stat"><b>{len(orders)}</b><span>orders</span></div>
    <div class="stat"><b>6</b><span>orientation sessions</span></div>
  </div>
</section>

<section class="grid2">
  <div class="panel"><h2>Species by syllabus group</h2>{gbars}</div>
  <div class="panel"><h2>Largest families in the list</h2>{fbars}<p class="muted small">Full placement of every species: <a href="classification.html">Classification</a>.</p></div>
</section>

<section class="panel">
  <h2>Orientation sequence</h2>
  <p>Six sessions (O1&ndash;O6) sit inside the Unit 4 slots T20&ndash;T25; Unit 5 sessions T26&ndash;T33 then use the species pages as the class reference.</p>
  <div class="tablewrap"><table>
  <thead><tr><th>Session</th><th>Slot</th><th>Focus</th><th>Pre-class (individual, 30&ndash;40 min)</th><th>In class (base groups)</th><th>Output</th></tr></thead>
  <tbody>
  <tr><td>O1</td><td>T20</td><td><a href="classification.html">General classification</a></td><td>Read the Classification page and the APG IV abstract</td><td>Place 42 species cards on the classification diagram; check against the key</td><td>Completed classification wall</td></tr>
  <tr><td>O2</td><td>T21</td><td><a href="taxonomy.html">Introductory taxonomy</a></td><td>Read the Taxonomy page; look up 3 of the group's species on POWO</td><td>Name-and-synonym quiz; specimen ID with the family key; start a herbarium sheet</td><td>Family key used on 10 specimens</td></tr>
  <tr><td>O3</td><td>T22</td><td><a href="silvics.html">Silvics framework</a></td><td>Read the Silvics page and glossary</td><td>Campus walk: score 10 species for light demand, sprouting and regeneration</td><td>Ranked species list with evidence</td></tr>
  <tr><td>O4</td><td>T23</td><td>Silvicultural characteristics</td><td>Read the silvics section of the group's species pages</td><td>Build the phenology and seed calendar; tag a campus tree on iNaturalist</td><td>Class calendar; tagged trees</td></tr>
  <tr><td>O5</td><td>T24</td><td>Importance and uses</td><td>Read the uses section of the group's species pages; one source on trade or law</td><td>Value-chain sketch for one product; match species to silvicultural systems</td><td>Value chain; species&ndash;system matrix</td></tr>
  <tr><td>O6</td><td>T25</td><td>Dossier sprint</td><td>Draft one species dossier and verify its page against the references</td><td>Peer review; post corrections as comments on the species page</td><td>Reviewed dossier; verified page</td></tr>
  </tbody></table></div>
</section>

<section class="panel" id="species">
  <h2>All species</h2>
  <div class="filters">
    <input type="search" id="q" placeholder="Search local, English or scientific name, or family" aria-label="Search species">
    <div class="chips">{gbtns}</div>
  </div>
  <p class="muted small" id="count"></p>
  <div class="cards" id="cards">{cards}</div>
</section>
"""
    write("index.html", page("index.html", "Dashboard", body, "home", "Silvics of SFB 111 syllabus tree species, Units 4-5"))


def build_classification():
    tree = collections.OrderedDict()
    for s in SPECIES:
        order, clade = FAMILY[s[5]]
        tree.setdefault(clade, collections.OrderedDict()).setdefault(order, collections.OrderedDict()).setdefault(s[5], []).append(s)
    order_clades = ["Gymnosperms: conifers", "Angiosperms: magnoliids", "Angiosperms: monocots", "Angiosperms: eudicots, rosids", "Angiosperms: eudicots, asterids"]
    lst = ""
    for c in order_clades:
        lst += f'<div class="clade"><h3>{c}</h3><ul>'
        for o, fams in tree[c].items():
            for f, sps in fams.items():
                lst += f'<li><b>{o}</b> &middot; {f}: ' + ", ".join(sp_link(x[0], x[1]) for x in sps) + "</li>"
        lst += "</ul></div>"
    body = f"""
<h1>General classification</h1>
<p class="lead">All 41 syllabus items are seed plants: six are conifers (gymnosperms) and the rest flowering plants (angiosperms), spread over 17 orders and 25 families.</p>
<section class="panel">
<h2>Ranks and an example</h2>
<p>Plants are classified in nested ranks: kingdom &rarr; (clades) &rarr; order &rarr; family &rarr; genus &rarr; species. Modern classification groups plants by shared ancestry from DNA evidence. Orders and families of flowering plants follow the Angiosperm Phylogeny Group system, APG IV, which recognises 64 orders and 416 families (<a href="https://doi.org/10.1111/boj.12385">APG IV 2016</a>); gymnosperm families and orders follow <a href="https://doi.org/10.11646/phytotaxa.19.1.3">Christenhusz et al. (2011)</a>. Older Nepali textbooks use Bentham &amp; Hooker or Engler &amp; Prantl, so students will meet different family names (e.g. Leguminosae = Fabaceae; Tiliaceae now inside Malvaceae).</p>
<div class="tablewrap"><table><thead><tr><th>Rank</th><th>{sp_link("sal","Sal")}</th><th>{sp_link("chir-pine","Chir pine")}</th></tr></thead><tbody>
<tr><td>Kingdom</td><td>Plantae</td><td>Plantae</td></tr>
<tr><td>Major group</td><td>Angiosperms &rarr; eudicots &rarr; rosids (malvids)</td><td>Gymnosperms &rarr; conifers</td></tr>
<tr><td>Order</td><td>Malvales</td><td>Pinales</td></tr>
<tr><td>Family</td><td>Dipterocarpaceae</td><td>Pinaceae</td></tr>
<tr><td>Genus</td><td><i>Shorea</i></td><td><i>Pinus</i></td></tr>
<tr><td>Species</td><td><i>Shorea robusta</i> C.F.Gaertn.</td><td><i>Pinus roxburghii</i> Sarg.</td></tr>
</tbody></table></div>
</section>
<section class="panel">
<h2>Gymnosperms vs angiosperms</h2>
<div class="tablewrap"><table><thead><tr><th>Character</th><th>Gymnosperms (conifers in the list)</th><th>Angiosperms (all others)</th></tr></thead><tbody>
<tr><td>Seed</td><td>Naked, on cone scales</td><td>Enclosed in an ovary that becomes the fruit</td></tr>
<tr><td>Reproductive structure</td><td>Male and female cones (strobili)</td><td>Flowers</td></tr>
<tr><td>Leaves</td><td>Mostly needles or scales, evergreen</td><td>Broad leaves (eudicots, magnoliids) or parallel-veined (monocots)</td></tr>
<tr><td>Wood</td><td>Softwood: tracheids, no vessels</td><td>Hardwood: vessels present (monocots have no true wood)</td></tr>
<tr><td>Examples</td><td>Chir pine, Blue pine, Spruce, Fir, Deodar, Lauth salla</td><td>Sal, Utis, Bamboo, Ritha, Chirayito</td></tr>
</tbody></table></div>
<p>Monocots in the list (Bamboo, Rattan, Kurilo) have parallel-veined leaves, scattered vascular bundles and no secondary thickening, which is why bamboo culms do not form growth rings.</p>
</section>
<section class="panel">
<h2>Where each species sits</h2>
<figure class="fig">{svg_classification()}<figcaption>Rosids hold more than half the list (23 of 42 entries); Fabaceae is the largest family. Original diagram, free to project or print.</figcaption></figure>
<h3>The same tree, with links to every species page</h3>
<div class="clades">{lst}</div>
</section>
"""
    write("classification.html", page("classification.html", "General classification", body, "classification"))


def build_taxonomy():
    notes = "".join(
        f'<tr><td>{sp_link(k, next(s[1] for s in SPECIES if s[0]==k))}</td><td>{v[0]}</td><td>{f"<a href={chr(34)}{v[1]}{chr(34)}>{v[2]}</a>" if v[1] else "&mdash;"}</td></tr>'
        for k, v in NAMENOTES.items())
    body = f"""
<h1>Introductory plant taxonomy</h1>
<p class="lead">Taxonomy gives each species one correct name and a way to recognise it. After O2 students can write a name correctly, explain why a syllabus name differs from a database name, and key a specimen to family.</p>
<section class="panel">
<h2>Naming rules (ICN)</h2>
<p>Names follow the International Code of Nomenclature for algae, fungi, and plants (<a href="https://www.iapt-taxon.org/nomen/main.php">IAPT</a>).</p>
<ol>
<li>A species name is a binomial: genus (capitalised) + specific epithet (lower case), both in italics: <i>Shorea robusta</i>.</li>
<li>The author abbreviation follows and is not italicised: <i>Bauhinia variegata</i> L. (L. = Linnaeus); a name in brackets is the original author when the species moved genus: <i>Senegalia catechu</i> (L.f.) P.J.H.Hurter &amp; Mabb.</li>
<li>sp. = one unnamed species; spp. = several species (<i>Quercus</i> spp.); var. and subsp. mark ranks below species.</li>
<li>Priority: the earliest validly published name for a taxon is the correct one, so names change when older names are found or when DNA shows a species belongs in another genus. The superseded name becomes a synonym.</li>
<li>Local names are useful but not unique: &ldquo;Chanp&rdquo; covers more than one species, and &ldquo;Katus&rdquo; covers several <i>Castanopsis</i> species.</li>
</ol>
<p>Check accepted names on <a href="https://powo.science.kew.org/">Plants of the World Online</a> or <a href="https://www.worldfloraonline.org/">World Flora Online</a>; use <a href="http://www.floraofnepal.org/">Flora of Nepal</a> and Press, Shrestha &amp; Sutton (2000) for Nepal records.</p>
</section>
<section class="panel">
<h2>Names in the syllabus that differ from current databases</h2>
<div class="tablewrap"><table><thead><tr><th>Species</th><th>Note</th><th>Check</th></tr></thead><tbody>{notes}</tbody></table></div>
</section>
<section class="panel">
<h2>Field identification characters</h2>
<div class="tablewrap"><table><thead><tr><th>Character</th><th>What to look for</th><th>Syllabus examples</th></tr></thead><tbody>
<tr><td>Leaf arrangement</td><td>Alternate vs opposite vs whorled</td><td>Opposite: Karma, Teak, Chirayito; whorled: Sarpagandha; alternate: most others</td></tr>
<tr><td>Leaf type</td><td>Simple vs pinnate vs bipinnate</td><td>Bipinnate: Khair; pinnate: Sissoo, Satisal, Bijaysal, Okhar, Ritha; bilobed simple: Koiralo</td></tr>
<tr><td>Venation</td><td>Three main veins from base</td><td>Tejpat and Kapur (Lauraceae)</td></tr>
<tr><td>Latex</td><td>Milky sap from a broken petiole</td><td>Badahar, Kavro, Khanyu (Moraceae); Sarpagandha (Apocynaceae)</td></tr>
<tr><td>Stipules</td><td>Ring scar round the twig; stipules between opposite petioles</td><td>Ring: <i>Ficus</i>; interpetiolar: Karma</td></tr>
<tr><td>Smell of crushed leaf</td><td>Aromatic oils</td><td>Tejpat, Kapur, Kutmero, Masala, Dhasingare (wintergreen)</td></tr>
<tr><td>Bark</td><td>Texture, peeling, fibre</td><td>Papery peeling: Bhojpatra; plated: Chir pine; tough fibre strips: Lokta, Argeli, Bhimal</td></tr>
<tr><td>Fruit</td><td>Type and wings</td><td>5-winged: Asna; wings from sepals: Sal; round winged pod: Bijaysal; spiny cupule: Katus; acorn: Oak; woody catkin &ldquo;cones&rdquo;: Utis</td></tr>
<tr><td>Conifer needles</td><td>Number per bundle; cone position</td><td>3 needles: Chir pine; 5: Blue pine; erect cones: Fir, Deodar; hanging cones: Spruce</td></tr>
</tbody></table></div>
</section>
<section class="panel">
<h2>Classroom key to the families in the syllabus list</h2>
<p class="muted">Covers only the syllabus species; a teaching aid, not a key to the flora.</p>
<ol class="key">
<li>Leaves needle-like or linear; no flowers &rarr; 2. Leaves broad or grass-like; flowers present &rarr; 4.</li>
<li>Seed in a red fleshy cup (aril); no woody cone &rarr; <b>Taxaceae</b> ({sp_link("lauth-salla","Lauth salla")}). Seeds in woody cones &rarr; 3.</li>
<li>Needles in bundles of 3 or 5 &rarr; <b>Pinaceae</b>, <i>Pinus</i>. Needles single or in tufts on short shoots &rarr; <b>Pinaceae</b>: <i>Abies</i> (flat needles, erect cones), <i>Picea</i> (4-angled needles, hanging cones), <i>Cedrus</i> (tufts, erect barrel cones).</li>
<li>Parallel veins, no wood &rarr; 5. Net veins &rarr; 6.</li>
<li>Hollow jointed woody culms &rarr; <b>Poaceae</b> (bamboo). Spiny climbing palm &rarr; <b>Arecaceae</b> (rattan). Spiny climber with tuberous roots and needle-like cladodes &rarr; <b>Asparagaceae</b> (Kurilo).</li>
<li>Milky latex &rarr; 7. No latex &rarr; 8.</li>
<li>Alternate leaves, stipule ring scar, figs or fleshy compound fruit &rarr; <b>Moraceae</b>. Whorled leaves, small shrub, bitter roots &rarr; <b>Apocynaceae</b> (Sarpagandha).</li>
<li>Leaves compound &rarr; 9. Leaves simple &rarr; 10.</li>
<li>Fruit a pod &rarr; <b>Fabaceae</b> (Koiralo is the simple-leaved exception). Large aromatic nut in a husk &rarr; <b>Juglandaceae</b> (Okhar). Soapy berry-like fruit &rarr; <b>Sapindaceae</b> (Ritha).</li>
<li>Leaves opposite &rarr; <b>Rubiaceae</b> (Karma), <b>Lamiaceae</b> (Teak), <b>Gentianaceae</b> (Chirayito, herb). Leaves alternate &rarr; use fruit and smell (table above) for Dipterocarpaceae, Combretaceae, Lauraceae, Fagaceae, Betulaceae, Theaceae, Ericaceae, Malvaceae, Thymelaeaceae, Phyllanthaceae, Magnoliaceae, Myrtaceae.</li>
</ol>
<p><b>Class practice (O2):</b> each group mounts one herbarium sheet per species (pressed twig; label with collector, date, GPS, local name, scientific name with author, family) and keys 10 mixed specimens.</p>
</section>
"""
    write("taxonomy.html", page("taxonomy.html", "Introductory plant taxonomy", body, "taxonomy"))


def build_silvics():
    rows = "".join(
        f'<tr><td>{sp_link(s[0], s[1])}</td><td>{SILVICS[s[0]][0]}</td><td>{SILVICS[s[0]][2]}</td><td>{SILVICS[s[0]][3]}</td><td>{s[6]}</td></tr>'
        for s in SPECIES)
    body = f"""
<h1>Silvics framework</h1>
<p class="lead">Silvics is the study of how a tree species lives, grows and reproduces in relation to its environment; silviculture applies that knowledge to establish and tend forests. Every species page uses the same components, so students compare like with like.</p>
<section class="panel">
<figure class="fig">{svg_framework()}<figcaption>Example: Sal's short-lived seed (phenology and seed) dictates sowing fresh seed as soon as it falls at the start of the monsoon (nursery and planting). Original diagram.</figcaption></figure>
</section>
<section class="panel">
<h2>Glossary</h2>
<div class="tablewrap"><table><thead><tr><th>Term</th><th>Meaning</th><th>Syllabus example</th></tr></thead><tbody>
<tr><td>Light demander</td><td>Needs full overhead light to establish and grow</td><td>Chir pine, Sissoo, Khair, Utis</td></tr>
<tr><td>Shade bearer (tolerant)</td><td>Seedlings survive and grow under canopy</td><td>Fir, Lauth salla, Tejpat</td></tr>
<tr><td>Pioneer</td><td>First woody colonist of bare ground</td><td>Khair&ndash;Sissoo on new river alluvium; Utis on landslides</td></tr>
<tr><td>Climax species</td><td>Dominates the stable late stage of succession</td><td>Sal in the Terai; oaks in the mid-hills</td></tr>
<tr><td>Coppice</td><td>Regrowth from a cut stump</td><td>Sal, Asna, Eucalyptus, Chilaune</td></tr>
<tr><td>Root sucker</td><td>Shoot arising from a lateral root</td><td>Sissoo, Satisal</td></tr>
<tr><td>Lopping / pollarding</td><td>Cutting branches for fodder or fuel, tree left standing</td><td>Fodder trees, oaks</td></tr>
<tr><td>Recalcitrant seed</td><td>Dies if dried or stored; sow fresh</td><td>Sal, oaks</td></tr>
<tr><td>Orthodox seed</td><td>Survives drying and cold storage</td><td>Pines, Eucalyptus</td></tr>
<tr><td>Seed year (mast)</td><td>Year of heavy seed crop, irregular in many species</td><td>Sal, oaks, conifers</td></tr>
<tr><td>Gregarious flowering</td><td>Whole populations flower at once, then die</td><td>Many bamboos</td></tr>
<tr><td>Dioecious</td><td>Male and female flowers on separate trees</td><td>Lauth salla, Kutmero</td></tr>
<tr><td>Nitrogen fixation</td><td>Root symbionts fix atmospheric nitrogen</td><td>Utis (<i>Frankia</i>), Sissoo and Khair (rhizobia)</td></tr>
<tr><td>Rotation</td><td>Planned age at final harvest</td><td>Short for Eucalyptus; long for Sal and conifers</td></tr>
</tbody></table></div>
</section>
<section class="panel">
<h2>Compare all species</h2>
<p class="muted small">Click a column heading to sort. Altitudes are approximate teaching values; verify against Jackson (1994), Kayastha (1985) and Flora of Nepal.</p>
<div class="tablewrap"><table class="sortable"><thead><tr><th>Species</th><th>Altitude in Nepal (m, approx.)</th><th>Light</th><th>Regeneration</th><th>Group</th></tr></thead><tbody>{rows}</tbody></table></div>
</section>
"""
    write("silvics.html", page("silvics.html", "Silvics framework", body, "silvics"))


def build_references():
    body = """
<h1>References</h1>
<p class="lead">Items marked (library) are print references held at IoF; the rest are free online. Links were current on 14 December 2026.</p>
<section class="panel refs"><h2>Classification and taxonomy</h2><ul>
<li>Angiosperm Phylogeny Group. (2016). An update of the Angiosperm Phylogeny Group classification for the orders and families of flowering plants: APG IV. <i>Botanical Journal of the Linnean Society, 181</i>(1), 1&ndash;20. <a href="https://doi.org/10.1111/boj.12385">https://doi.org/10.1111/boj.12385</a></li>
<li>Chakrabarty, T., &amp; Kumar, V. S. (2017). <i>Terminalia elliptica</i> (Combretaceae) is not conspecific with <i>T. arjuna</i>. <i>Phytotaxa, 295</i>(3), 297&ndash;300. <a href="https://doi.org/10.11646/phytotaxa.295.3.12">https://doi.org/10.11646/phytotaxa.295.3.12</a></li>
<li>Christenhusz, M. J. M., Reveal, J. L., Farjon, A., Gardner, M. F., Mill, R. R., &amp; Chase, M. W. (2011). A new classification and linear sequence of extant gymnosperms. <i>Phytotaxa, 19</i>, 55&ndash;70. <a href="https://doi.org/10.11646/phytotaxa.19.1.3">https://doi.org/10.11646/phytotaxa.19.1.3</a></li>
<li>International Association for Plant Taxonomy. (n.d.). <i>International Code of Nomenclature for algae, fungi, and plants</i>. <a href="https://www.iapt-taxon.org/nomen/main.php">https://www.iapt-taxon.org/nomen/main.php</a></li>
<li>Press, J. R., Shrestha, K. K., &amp; Sutton, D. A. (2000). <i>Annotated checklist of the flowering plants of Nepal</i>. The Natural History Museum. ISBN 978-0-565-09154-5 (<a href="https://lib.icimod.org/records/21j3f-10f43">ICIMOD library record</a>) (library)</li>
<li>Royal Botanic Gardens, Kew. (2026). <i>Plants of the World Online</i>. <a href="https://powo.science.kew.org/">https://powo.science.kew.org/</a></li>
<li>Watson, M. F., Akiyama, S., Ikeda, H., Pendry, C. A., Rajbhandari, K. R., &amp; Shrestha, K. K. (Eds.). (2011&ndash;). <i>Flora of Nepal</i>. Royal Botanic Garden Edinburgh. <a href="http://www.floraofnepal.org/">http://www.floraofnepal.org/</a></li>
<li>World Flora Online. (2025). <i>WFO Plant List</i>. <a href="https://wfoplantlist.org/">https://wfoplantlist.org/</a></li>
</ul></section>
<section class="panel refs"><h2>Silvics and species information: general</h2><ul>
<li>Jackson, J. K. (1994). <i>Manual of afforestation in Nepal</i> (2nd ed., Vol. 2). Forest Research and Survey Centre. <a href="assets/docs/Jackson_1994_Manual_of_Afforestation_in_Nepal_Vol2.pdf" download>Download Vol. 2 (PDF, 8.8 MB)</a> &middot; Vols. 1 and 2 on the <a href="https://frtc.gov.np/en/sources/21/25542290">FRTC E-Library</a></li>
<li>Thakur, R. B. (2003). <i>A compendium of tree species of Nepal</i>. <a href="https://www.researchgate.net/profile/Ram-Thakur-3/publication/340455802_A_Compendium_of_Tree_Species_of_Nepal/links/5e8b184f4585150839c4511a/A-Compendium-of-Tree-Species-of-Nepal.pdf">PDF (ResearchGate)</a></li>
<li>National Herbarium and Plant Laboratories (KATH). (n.d.). <i>Herbarium plant database</i>. Department of Plant Resources. <a href="http://plantdatabase.kath.gov.np/plants/search">Online</a></li>
<li>Orwa, C., Mutua, A., Kindt, R., Jamnadass, R., &amp; Simons, A. (2009). <i>Agroforestree database: A tree reference and selection guide</i> (Version 4.0). World Agroforestry Centre. <a href="https://apps.worldagroforestry.org/treedb2/">Online</a> (e.g. <a href="https://apps.worldagroforestry.org/treedb2/speciesprofile.php?Spid=1525">Sal profile</a>)</li>
<li>Troup, R. S. (1921). <i>The silviculture of Indian trees</i> (Vols. 1&ndash;3). Clarendon Press.
  <ul class="sub">
  <li><a href="https://prod-qt-images.s3.amazonaws.com/indiawaterportal/import/sites/default/files/iwp2/silviculture_of_indian_trees_rstroup_vol_1.pdf">Vol. I</a>: Dilleniaceae to Leguminosae (part I), pp. 1&ndash;336
    <details><summary>Families</summary>Introduction; 1. Dilleniaceae, 2. Magnoliaceae, 3. Anonaceae, 4. Capparidaceae, 5. Bixaceae, 6. Tamaricaceae, 7. Guttiferae, 8. Ternstroemiaceae, 9. Dipterocarpaceae, 10. Malvaceae, 11. Sterculiaceae, 12. Tiliaceae, 13. Rutaceae, 14. Simarubaceae, 15. Burseraceae, 16. Meliaceae, 17. Ilicineae, 18. Celastraceae, 19. Rhamnaceae, 20. Sapindaceae, 21. Anacardiaceae, 22. Moringaceae, 23. Leguminosae (up to Papilionaceae); index to scientific names, Vol. I.</details></li>
  <li><a href="https://prod-qt-images.s3.amazonaws.com/indiawaterportal/import/sites/default/files/iwp2/silviculture_of_indian_trees_rstroup_vol_2.pdf">Vol. II</a>: Leguminosae (part II) to Verbenaceae, pp. 337&ndash;784
    <details><summary>Families</summary>23. Leguminosae (contd.), 24. Rosaceae, 25. Hamamelidaceae, 26. Rhizophoraceae, 27. Combretaceae, 28. Myrtaceae, 29. Lythraceae, 30. Samydaceae, 31. Datiscaceae, 32. Cactaceae, 33. Rubiaceae, 34. Ericaceae, 35. Myrsinaceae, 36. Sapotaceae, 37. Ebenaceae, 38. Oleaceae, 39. Salvadoraceae, 40. Apocynaceae, 41. Asclepiadaceae, 42. Loganiaceae, 43. Boraginaceae, 44. Bignoniaceae, 45. Acanthaceae, 46. Verbenaceae; index to scientific names, Vol. II.</details></li>
  <li><a href="https://prod-qt-images.s3.amazonaws.com/indiawaterportal/import/sites/default/files/iwp2/silviculture_of_indian_trees_rstroup_vol_3.pdf">Vol. III</a>: Lauraceae to Coniferae, pp. 785&ndash;1172
    <details><summary>Families</summary>47. Lauraceae, 48. Proteaceae, 49. Thymelaeaceae, 50. Loranthaceae, 51. Santalaceae, 52. Euphorbiaceae, 53. Ulmaceae, 54. Moraceae, 55. Platanaceae, 56. Juglandaceae, 57. Casuarinaceae, 58. Betulaceae, 59. Fagaceae, 60. Salicaceae, 61. Palmae, 62. Gramineae, 63. Coniferae; indexes to vernacular, English and scientific names.</details></li>
  </ul></li>
<li>Forest Research and Training Centre. (2021). <i>Vegetation types of Nepal</i> (EFTMP Technical Working Document No. 2). Ministry of Forests and Environment. <a href="https://frtc.gov.np/uploads/files/Vegetation%20Types%20of%20Nepal1.pdf">PDF</a></li>
<li>Jha, P. K., Karmacharya, S. B., Chettri, M. K., Thapa, C. B., &amp; Shrestha, B. B. (2008). <i>Medicinal plants in Nepal</i>. Ecological Society. (library)</li>
<li>Kayastha, B. P. (1985). <i>Silvics of the trees of Nepal</i>. (library)</li>
</ul></section>
<section class="panel refs"><h2>Silvics and species information: species-specific</h2>
<p class="muted small">Conservation action plans of the Department of Forests and Soil Conservation (in Nepali). Each is also linked from its species page.</p><ul>
<li><a href="species/chanp.html">Chanp</a>: Department of Forests and Soil Conservation. (2080 BS/2023). <i>चाँप संरक्षण कार्ययोजना (२०८०&ndash;२०९०)</i> [Chanp conservation action plan 2080&ndash;2090]. Ministry of Forests and Environment. <a href="assets/docs/Chanp_Conservation_Action_Plan_2080-2090.pdf" download>Download (PDF, 2.8 MB)</a></li>
<li><a href="species/satisal.html">Satisal</a>: Department of Forests and Soil Conservation. (2080 BS/2023). <i>सतिसाल संरक्षण कार्ययोजना (२०८०&ndash;२०९०)</i> [Satisal conservation action plan 2080&ndash;2090]. Ministry of Forests and Environment. <a href="assets/docs/Satisal_Conservation_Action_Plan_2080-2090.pdf" download>Download (PDF, 2.4 MB)</a></li>
<li><a href="species/bijaysal.html">Bijaysal</a>: Department of Forests and Soil Conservation. (2082 BS/2025). <i>बिजयसाल संरक्षण कार्ययोजना (२०८२&ndash;२०९१)</i> [Bijaysal conservation action plan 2082&ndash;2091]. Ministry of Forests and Environment. <a href="assets/docs/Bijaysal_Conservation_Action_Plan_2082-2091.pdf" download>Download (PDF, 12.6 MB)</a></li>
<li><a href="species/okhar.html">Okhar</a>: Department of Forests and Soil Conservation. (2080 BS/2023). <i>ओखर संरक्षण कार्ययोजना (२०८०&ndash;२०९०)</i> [Okhar conservation action plan 2080&ndash;2090]. Ministry of Forests and Environment. <a href="assets/docs/Okhar_Conservation_Action_Plan_2080-2090.pdf" download>Download (PDF, 1.8 MB)</a></li>
</ul></section>
<section class="panel refs"><h2>Conservation, law and trade</h2><ul>
<li>Royal Botanic Garden Edinburgh. (n.d.). Threatened Conifers of the World: <a href="https://threatenedconifers.rbge.org.uk/conifers/taxus-wallichiana"><i>Taxus wallichiana</i></a>; <a href="https://threatenedconifers.rbge.org.uk/conifers/taxus-contorta"><i>Taxus contorta</i></a>.</li>
<li>Thomas, P., &amp; Farjon, A. (2011). <i>Taxus wallichiana</i>. <i>The IUCN Red List of Threatened Species 2011</i>: e.T46171879A9730085. <a href="https://doi.org/10.2305/IUCN.UK.2011-2.RLTS.T46171879A9730085.en">https://doi.org/10.2305/IUCN.UK.2011-2.RLTS.T46171879A9730085.en</a></li>
<li>World Trade Organization. (n.d.). <i>Nepal: Export prohibition of forest products related to biodiversity and environment protection</i> (QR notification 9028). <a href="https://qr.wto.org/en/qrs/9028">https://qr.wto.org/en/qrs/9028</a></li>
<li>Government of Nepal. (2022). <i>Forest Rules, 2079</i>. (<a href="https://faolex.fao.org/en/documents/LEX-FAOC234777/forest-rules-2079-2022-npl-2022">FAOLEX record</a>)</li>
<li>CITES Secretariat. (n.d.). <i>Checklist of CITES species</i>. <a href="https://checklist.cites.org/">https://checklist.cites.org/</a></li>
</ul></section>
<section class="panel refs"><h2>Figures</h2><ul>
<li>Soltis Lab, Florida Museum. (2016). <a href="https://www.floridamuseum.ufl.edu/soltis-lab/2016/04/18/an-update-of-the-angiosperm-phylogeny-group-classification-for-the-orders-and-families-of-flowering-plants-apg-iv">APG IV summary with Figure 1</a>.</li>
<li>Diagrams on the Classification and Silvics pages: original to this site.</li>
</ul></section>
"""
    write("references.html", page("references.html", "References", body, "references"))


def build_species():
    for i, s in enumerate(SPECIES):
        slug, local, eng, sci, q, fam, grp, habit = s
        order, clade = FAMILY[fam]
        alt, hab, light, regen, seed, notes = SILVICS[slug]
        prod, wider, legal = USES[slug]
        prev_s, next_s = SPECIES[i - 1], SPECIES[(i + 1) % len(SPECIES)]
        path = " &rsaquo; ".join(["Seed plants"] + clade.split(": ") + [order, fam])
        nn = NAMENOTES.get(slug)
        name_html = ""
        if nn:
            src = f' (<a href="{nn[1]}">{nn[2]}</a>)' if nn[1] else ""
            name_html = f'<div class="note"><b>Name note.</b> {nn[0]}{src}</div>'
        c, assoc, new = CODES[slug]
        dec = "".join(f'<li><span class="dg">{d}</span> <b>{n}:</b> {v}</li>' for d, (n, v) in zip(c, decode(c)))
        flag = '<span class="muted small"> * new code, verify</span>' if new else ""
        code_html = (f'<section class="panel codebox"><h2>Memory code <span class="code big">{fmt_code(c)}</span>{flag}</h2>'
                     f'<ol class="decode">{dec}</ol><p class="muted small">Main associate: {assoc}. Key and practice: <a href="../memorize.html">Memorize</a>.</p></section>')
        cap = {"chanp": ("Chanp_Conservation_Action_Plan_2080-2090.pdf", "2080&ndash;2090"), "satisal": ("Satisal_Conservation_Action_Plan_2080-2090.pdf", "2080&ndash;2090"),
               "bijaysal": ("Bijaysal_Conservation_Action_Plan_2082-2091.pdf", "2082&ndash;2091"), "okhar": ("Okhar_Conservation_Action_Plan_2080-2090.pdf", "2080&ndash;2090")}.get(slug)
        cap_html = f'<li><a href="../assets/docs/{cap[0]}" download>Conservation action plan {cap[1]}</a> <span class="muted">&mdash; Department of Forests and Soil Conservation (PDF, Nepali)</span></li>' if cap else ""
        links = cap_html + "".join(f'<li><a href="{u}">{n}</a> <span class="muted">&mdash; {d}</span></li>' for d, u, n in links_for(q))
        body = f"""
<p class="crumbs"><a href="../index.html#species">All species</a> &rsaquo; {local}</p>
<section class="sp-head">
  <div>
    <h1>{local}</h1>
    <p class="sci">{sci}</p>
    <p class="muted">{eng if eng != "&mdash;" else ""}{" &middot; " if eng != "&mdash;" else ""}{habit}</p>
  </div>
  <div class="sp-badges">{badge(grp)}<span class="badge g-fam">{fam}</span></div>
</section>
<p class="path">{path}</p>
{name_html}
{code_html}
<section class="grid2">
  <div class="panel">
    <h2>Identity and classification</h2>
    <dl>
      <dt>Local name</dt><dd>{local}</dd>
      <dt>English name</dt><dd>{eng}</dd>
      <dt>Scientific name</dt><dd>{sci}</dd>
      <dt>Family</dt><dd>{fam}</dd>
      <dt>Order</dt><dd>{order}</dd>
      <dt>Major group</dt><dd>{clade}</dd>
      <dt>Syllabus group</dt><dd>{grp}</dd>
      <dt>Habit</dt><dd>{habit}</dd>
    </dl>
  </div>
  <div class="panel">
    <h2>Importance and uses</h2>
    <dl>
      <dt>Main products</dt><dd>{prod}</dd>
      <dt>Wider importance</dt><dd>{wider}</dd>
      <dt>Legal or conservation note</dt><dd>{legal or "No restriction checked here; look up the IUCN Red List, CITES Checklist and Forest Rules, 2079."}</dd>
    </dl>
  </div>
</section>
<section class="panel">
  <h2>Silvicultural characteristics</h2>
  <dl class="wide">
    <dt>Altitude in Nepal (m, approx.)</dt><dd>{alt}</dd>
    <dt>Habitat and associates</dt><dd>{hab}</dd>
    <dt>Light</dt><dd>{light}</dd>
    <dt>Regeneration</dt><dd>{regen}</dd>
    <dt>Seed and phenology</dt><dd>{seed}</dd>
    <dt>Key silvical notes</dt><dd>{notes}</dd>
  </dl>
  <p class="muted small">Altitudes and timings are approximate teaching values. In O6 the expert group verifies them against Jackson (1994), Kayastha (1985), Flora of Nepal and the Agroforestree profile, then posts corrections with the source in the comments below.</p>
</section>
<section class="grid2">
  <div class="panel">
    <h2>Photos, maps and profiles</h2>
    <ul class="links">{links}</ul>
    <p class="muted small">Photos on iNaturalist carry their own licences; link to them rather than copying images into slides.</p>
  </div>
  <div class="panel task">
    <h2>Student tasks</h2>
    <ol>
      <li>Key a fresh specimen to family with the <a href="../taxonomy.html">classroom key</a>; note the two characters that decided it.</li>
      <li>Check the accepted name on POWO and record any synonym.</li>
      <li>Verify the altitude range and seed timing against two references; comment below with page numbers.</li>
      <li>Photograph the species on campus or in the field and add it to the class iNaturalist project.</li>
      <li>Name one silvicultural decision this species' silvics would change, using the <a href="../silvics.html">framework</a>.</li>
    </ol>
  </div>
</section>
<nav class="pager">
  <a href="{prev_s[0]}.html">&larr; {prev_s[1]}</a>
  <a href="{next_s[0]}.html">{next_s[1]} &rarr;</a>
</nav>
"""
        write(f"species/{slug}.html", page(f"species/{slug}.html", local, body, f"species-{slug}",
                                            f"Silvics of {local} ({q}) for SFB 111", depth=1))


def copy_assets():
    src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets")
    dst = os.path.join(OUT, "assets")
    os.makedirs(dst, exist_ok=True)
    for f in os.listdir(src):
        # never overwrite the owner's comment settings on rebuild
        if f == "config.js" and os.path.exists(os.path.join(dst, f)):
            continue
        shutil.copy(os.path.join(src, f), os.path.join(dst, f))
    open(os.path.join(OUT, ".nojekyll"), "a").close()


if __name__ == "__main__":
    build_index(); build_classification(); build_taxonomy(); build_silvics(); build_references(); build_memorize(); build_species()
    copy_assets()
    print("built", len(SPECIES), "species pages")
