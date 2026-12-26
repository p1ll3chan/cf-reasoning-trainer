#!/usr/bin/env bash
# Deploy main to the VPS: copy .env.production, pull, install, build, migrate, restart, check.
#   deploy/deploy.sh root@SERVER
# Run from cf-reasoning-trainer/. setup-server.sh must have run on SERVER once.
# The site name is the server's IP as a free sslip.io host (1.2.3.4 -> 1-2-3-4.sslip.io) unless
# SITE=your.domain is set. APP_ORIGIN in .env.production must match https://SITE, unless PROXY_SECRET is set there:
# then APP_ORIGIN is the Vercel address that forwards to SITE (deploy/README.md, "A Vercel address").
# Without a local .env.production (the GitHub Actions deploy), the server keeps the copy it already has.
set -euo pipefail

TARGET=${1:?usage: deploy/deploy.sh root@SERVER}
cd "$(dirname "$0")/.."
LOCAL_ENV=0; [ -f .env.production ] && LOCAL_ENV=1

HOST=${TARGET#*@}
if [ -z "${SITE:-}" ]; then
  if [[ $HOST =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then SITE="${HOST//./-}.sslip.io"
  else echo "Set SITE=your.domain when the target is not an IP address." >&2; exit 1; fi
fi
SERVER_ENV=/home/cpteam/app/cf-reasoning-trainer/.env.production
if [ "$LOCAL_ENV" = 1 ]; then
  ORIGIN=$(grep -E '^APP_ORIGIN=' .env.production | cut -d= -f2-)
  [ "$ORIGIN" = "https://$SITE" ] || grep -qE '^PROXY_SECRET=.' .env.production || { echo "APP_ORIGIN in .env.production is $ORIGIN; it must be https://$SITE." >&2; exit 1; }
  echo "== Copying production config (private)"
  scp -q .env.production "$TARGET:/tmp/cpteam.env"
  ssh "$TARGET" "install -o cpteam -g cpteam -m 600 /tmp/cpteam.env $SERVER_ENV && rm /tmp/cpteam.env"
else
  echo "== No local .env.production: using the server's copy"
  ORIGIN=$(ssh "$TARGET" "grep -E '^APP_ORIGIN=' $SERVER_ENV | cut -d= -f2-") || { echo "The server has no $SERVER_ENV. Run the first deploy from a machine that has .env.production." >&2; exit 1; }
  [ "$ORIGIN" = "https://$SITE" ] || ssh "$TARGET" "grep -qE '^PROXY_SECRET=.' $SERVER_ENV" || { echo "APP_ORIGIN on the server is $ORIGIN; it must be https://$SITE." >&2; exit 1; }
fi

echo "== Caddy site $SITE"
ssh "$TARGET" "cat > /etc/caddy/Caddyfile" <<CADDY
$SITE {
	encode zstd gzip
	reverse_proxy 127.0.0.1:5000
}
CADDY
ssh "$TARGET" 'systemctl reload caddy || systemctl restart caddy'

echo "== Pull, install, build, migrate, restart"
ssh "$TARGET" 'sudo -iu cpteam bash -se' <<'REMOTE'
set -euo pipefail
cd ~/app && git fetch -q origin main && git checkout -q main && git reset -q --hard origin/main
cd cf-reasoning-trainer
npm ci --no-audit --no-fund --loglevel=error
npm run build >/dev/null
DOTENV_CONFIG_PATH=.env.production npx tsx script/migrate.ts
install -m 644 deploy/cpteam.service ~/.config/systemd/user/cpteam.service
export XDG_RUNTIME_DIR=/run/user/$(id -u)
systemctl --user daemon-reload
systemctl --user enable -q cpteam
systemctl --user restart cpteam
sleep 4
systemctl --user is-active cpteam
git -C ~/app log --oneline -1
REMOTE

echo "== Checking https://$SITE"
for i in 1 2 3 4 5 6; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "https://$SITE/api/csrf" || true)
  [ "$code" = 200 ] && { echo "Live: https://$SITE"; exit 0; }
  sleep 5
done
echo "Not answering yet (last status $code). On the server: sudo -iu cpteam journalctl --user -u cpteam -n 50" >&2
exit 1
