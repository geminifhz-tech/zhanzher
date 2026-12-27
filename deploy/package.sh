#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Check the source before packaging. Only the deployable files below leave this tree.
node scripts/check-secrets.mjs >&2
node scripts/setup-pose.mjs >&2
# Use a positive list to exclude the developer's credentials, SSH control socket and TLS keys.
dest="${1:-../spotkit-mobile.tar.gz}"
extra=''
if tar --version 2>/dev/null | grep -qi 'bsdtar'; then extra='--no-xattrs --no-mac-metadata'; fi
COPYFILE_DISABLE=1 tar $extra -czf "$dest" server.mjs host.mjs request-body.mjs access.mjs providers.mjs core.js coach.mjs realtime.mjs spatial.mjs area.mjs qianyu.mjs quota.mjs local-map.mjs check-hosted.mjs \
  index.html public/camera.css public/discover.css public/entry.css public/mobile.css public/polish.css public/timing.css \
  public/crowds.mjs public/discover.mjs public/feedback.mjs public/geometry.mjs public/light.mjs public/live.mjs \
  public/main.mjs public/map.mjs public/markers.mjs public/motion.mjs public/pair.mjs public/pose.mjs public/shoot.mjs \
  public/timing.mjs public/ui.mjs public/viewfinder.mjs public/manifest.webmanifest public/spot.svg \
  public/photos/atlas.jpg public/photos/camera.jpg public/photos/hero.jpg public/photos/daybreak.webp public/photos/daybreak-portrait.webp public/photos/meili.webp public/photos/meili-portrait.webp public/photos/westlake.webp public/photos/westlake-portrait.webp public/models/pose.task package-lock.json package.json \
  deploy/enter.html deploy/Caddyfile deploy/nginx-ip.conf.example deploy/cloud.env.example \
  deploy/spotkit.service deploy/README.md deploy/spotkit-renew.service deploy/spotkit-renew.timer deploy/https.conf.example
echo "$dest"
