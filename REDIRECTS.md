# Sending the old websites to vanvigyan.com

Paths inside vanvigyan.com (e.g. `/kankali/`, `/publications/…`) are already handled by `static/_redirects`.
The two old domains need one Cloudflare rule each (Cloudflare dashboard → the old domain → **Rules → Redirect Rules → Create rule**).
Keep both old domains' DNS "proxied" (orange cloud) and remove them from the old Pages projects' custom domains first.

## sbhattarai.com.np (and www.)
- If: *Hostname* `equals` `sbhattarai.com.np` **or** `www.sbhattarai.com.np`
- Then: **Dynamic** redirect, expression
  `concat("https://vanvigyan.com", http.request.uri.path)` · status **301** · Preserve query string ✔

  (`/silvics/…` stays the same; old `/about/` pages go to the author page; `/kankali/` goes to `/resources/kankali/` and `/iofhc-map/` to `/apps/iofhc-map/` (by `_redirects`).)

## sanjeeb.name.np (and www.)
Rule 1 — home page:
- If: Hostname is `sanjeeb.name.np` or `www.sanjeeb.name.np` **and** URI Path `equals` `/`
- Then: **Static** redirect to `https://vanvigyan.com/authors/sanjeeb-bhattarai/` · 301

Rule 2 — everything else:
- If: Hostname is `sanjeeb.name.np` or `www.sanjeeb.name.np`
- Then: **Dynamic** `concat("https://vanvigyan.com", http.request.uri.path)` · 301
  Then `static/_redirects` finishes the job:
  - list pages `/publication/`, `/publications/`, `/talk/`, `/talks/`, `/event/`, `/project/`, `/projects/` → the matching section of the profile (`/authors/sanjeeb-bhattarai/#publications`, `#talks`, `#projects`);
  - single pages such as `/publication/agee/` → the same item, e.g. `/authors/sanjeeb-bhattarai/publications/agee/`;
  - links to sections of the old home page (e.g. `sanjeeb.name.np/#publications`) keep their `#…` part, so they land on the same section of the profile.

The GitHub Pages copies (`vanvigyan.github.io/kankali`, `iofhc.github.io`) can stay as they are — the site loads them at build time.
