# VanVigyan — vanvigyan.com

One small Hugo site for everything: **Home · Articles · Resources · Apps · Authors · About**, in English (`/`) and Nepali (`/ne/`).
It is built from the VanVigyan design system: plain HTML + CSS components, one small script, no theme or framework to update.

## Where things are

| You want to change… | Edit |
| --- | --- |
| Articles (English) | `content/en/articles/<name>/index.md` (+ pictures in the same folder, `featured.jpg` = cover) |
| Articles (Nepali) | `content/ne/articles/<same-name>/index.md` — same folder name as the English one links the two |
| Home page text | `content/en/_index.md` and `content/ne/_index.md` |
| About VanVigyan page | `content/en/about/index.md` |
| Authors | one folder each in `content/en/authors/<name>/` (`_index.md` + square `avatar.jpg`) |
| Sanjeeb's full profile (banner, sub-menu, bio, links) | `content/en/authors/sanjeeb-bhattarai/_index.md` |
| Sanjeeb's experience, accomplishments, qualifications, contact | `data/cv/sanjeeb-bhattarai/*.yaml` |
| Sanjeeb's publications, talks, projects | `content/en/authors/sanjeeb-bhattarai/publications|talks|projects/` |
| Apps | `content/en/apps/<name>/index.md` (`embed:` shows an app in a frame, `link:` opens it, `developed_by:` replaces the author name in the heading) |
| IoF-HC forest dashboard | page: `content/en/resources/iofhc-forest-dashboard/index.md`; app: `static/embed/iofhc-forest-dashboard/` (`data/` holds published summaries only — never add tree records) |
| Resources (study guides, e.g. Silvics) | `content/en/resources/<name>/index.md` (same fields as Apps) |
| Facebook / YouTube / LinkedIn / TikTok links, Share buttons | `data/social.yaml` |
| Menu | `hugo.toml` (`[languages.en.menus]`, `[languages.ne.menus]`) |
| Interface words (buttons, labels) | `i18n/en.yaml`, `i18n/ne.yaml` |
| Colours, fonts, spacing | `assets/css/tokens.css` (design-system tokens) |
| Component styles | `assets/css/components.css` (design system), `assets/css/site.css` (layout) |
| Icons | `data/icons.yaml` |
| Silvics | `silvics/*.py` → run `python3 silvics/build.py` → commit `static/silvics/` |

Everything above can also be edited in the browser at **https://vanvigyan.com/admin/** (Sveltia CMS).

### Authors and keywords
Every article, resource and app names its authors and exactly three keywords in its front matter:

```yaml
authors:
  - sanjeeb-bhattarai          # folder name in content/en/authors/
keywords:
  - Geographic Information System (GIS)
  - IoF Hetauda Campus
  - Online Dynamic Map
```

The authors are linked on the page and shown as cards at the bottom; each author page lists everything they wrote. Keywords appear as #hashtags that link to all pages sharing them (`/keywords/`).
To add an author: create `content/en/authors/<first-last>/_index.md` with `title`, `role`, `affiliation`, `bio`, `weight` (and an `avatar.jpg`), or use **Authors** in the CMS.

### Nepali pages
Anything not yet in `content/ne/` is shown in English under `/ne/` with a short notice, and search engines are pointed to the English page. To translate a page, copy its file from `content/en/…` to the same place under `content/ne/…` and translate it.

### Shortcodes you can use in Markdown

```
{{< callout type="tip" title="Field tip" >}}Text{{< /callout >}}      type: note | tip | caution
{{< button href="/apps/" style="secondary" >}}Explore apps{{< /button >}}
{{< app src="/embed/kankali/" title="Kankali forest change" credit="Data: …" >}}
{{< figure-data title="Mean NDVI" src="ndvi.svg" caption="…" source="Sentinel-2" >}}
{{< stat value="+0.08" label="NDVI change" >}}
```

## Build

`build.sh` (used by Cloudflare) runs Hugo, downloads Kankali and the IOF-HC map from GitHub into `/embed/…`, adds the header/footer to Silvics (`tools/postbuild.py`) and makes the search index (Pagefind).

On your PC: `hugo server` (Kankali, the IOF-HC map and search only work after `bash build.sh`; the IoF-HC forest dashboard works straight away).

## Setting up (once)

1. **New GitHub repository** `sanjeebingit/vanvigyan` (or any name) — upload the contents of this folder.
2. **Cloudflare Workers** → Workers & Pages → Create application → connect the repository. Then Settings → Build:
   Build command `bash build.sh` · Deploy command `npx wrangler deploy` · Build variable `HUGO_VERSION` = `0.165.0`. The folder to publish is set in `wrangler.jsonc`.
3. **Custom domain**: the Worker → Settings → Domains & Routes → Add → Custom Domain → add `vanvigyan.com` and `www.vanvigyan.com`.
4. **CMS login**: on GitHub create a fine-grained access token for this repository only (Contents: Read and write), open https://vanvigyan.com/admin/ → **Sign In Using Access Token** and paste it. Never save the token in this repository. The repository name is set in `static/admin/config.yml` (`repo`).
5. **Old addresses → new**: see `REDIRECTS.md`.
6. **Silvics comments (Disqus)**: in Disqus → Settings → Advanced → Trusted domains, add `vanvigyan.com`.
7. **Kankali / IOF-HC map updates**: Cloudflare rebuilds when this repository changes. To rebuild when those apps change, add a Deploy hook (the Worker → Settings → Build) and call it from the apps' GitHub Actions (example in `extras/rebuild-vanvigyan.yml`).
