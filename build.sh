#!/usr/bin/env bash
# =====================================================================
#  Build script for vanvigyan.com  (Cloudflare Workers)
#    Cloudflare -> Workers & Pages -> vanvigyan -> Settings -> Build:
#      Build command:     bash build.sh
#      Deploy command:    npx wrangler deploy   (publishes public/, see wrangler.jsonc)
#      Build variable:    HUGO_VERSION = 0.165.0
#  Steps: Hugo site -> two apps from GitHub (shown in frames on /apps/...)
#         -> tools/postbuild.py (Silvics header/footer, backup search index)
#         -> Pagefind search index.
# =====================================================================
set -euo pipefail

SITE_URL="https://vanvigyan.com"
TMP="$(mktemp -d)"

# Apps pulled in at build time: name | repository | branch | sub-folder served by GitHub Pages ("" = root)
APPS=(
  "kankali|https://github.com/vanvigyan/kankali.git|main|"
  "iofhc-map|https://github.com/iofhc/iofhc.github.io.git|iofhc.github.io|"
)

echo "==> 1/4  Hugo site"
hugo --gc --minify --baseURL "$SITE_URL/"

echo "==> 2/4  Apps from GitHub -> public/embed/<name>/"
for entry in "${APPS[@]}"; do
  IFS="|" read -r name repo branch dir <<< "$entry"
  echo "    $name  ($repo, $branch)"
  if git clone --quiet --depth 1 --branch "$branch" "$repo" "$TMP/$name"; then
    rm -rf "public/embed/$name" && mkdir -p "public/embed/$name"
    cp -R "$TMP/$name/$dir/." "public/embed/$name/"
    rm -rf "public/embed/$name/.git" "public/embed/$name/.github" "public/embed/$name/CNAME"
  else
    echo "    !! could not download $name - its page will show an empty frame" >&2
  fi
done

echo "==> 3/4  Silvics header/footer + backup search index"
python3 tools/postbuild.py public

echo "==> 4/4  Search index (Pagefind)"
npx -y pagefind@1 --site public || echo "Pagefind skipped (the backup search still works)"

echo "==> Done: public/ is ready."
