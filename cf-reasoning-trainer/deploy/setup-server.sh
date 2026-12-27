#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 VPS for mycpteam. Run as root; safe to re-run.
#   ssh root@SERVER 'bash -s' < deploy/setup-server.sh
# It installs Node 24, the sample-runner toolchain (g++, bubblewrap, prlimit) and Caddy, creates the
# unprivileged "cpteam" user with a lingering systemd user session (the runner needs `systemd-run --user`),
# clones the private repository with a read-only deploy key and installs the app's user service. It does
# not write app secrets: deploy.sh copies .env.production separately.
# First run: it prints the server's deploy key and stops. Add that key to the repository (read-only), then
# run it again.
set -euo pipefail

APP_USER=cpteam
REPO=git@github.com:p1ll3chan/cf-reasoning-trainer.git
APP_HOME=/home/$APP_USER
CHECKOUT=$APP_HOME/app

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
. /etc/os-release
[ "${ID:-}" = ubuntu ] || echo "Warning: written for Ubuntu 24.04; found ${PRETTY_NAME:-unknown}." >&2

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq ca-certificates curl gnupg git openssh-client python3 g++ bubblewrap util-linux ufw debian-keyring debian-archive-keyring apt-transport-https

# Node 24 (NodeSource).
if ! node --version 2>/dev/null | grep -q '^v24\.'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -yq nodejs
fi

# Caddy (official repository) for HTTPS with automatic certificates.
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q && apt-get install -yq caddy
fi

# Ubuntu 24.04 blocks unprivileged user namespaces unless an AppArmor profile allows them.
# Allow them for bubblewrap only (the same profile Ubuntu documents for sandboxing tools).
if [ -d /etc/apparmor.d ]; then
  cat > /etc/apparmor.d/bwrap <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>
profile bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
  include if exists <local/bwrap>
}
PROFILE
  apparmor_parser -r /etc/apparmor.d/bwrap
fi

# 2 GB of swap: compiling a sample run can take over 1 GB, and without swap Linux would kill a process instead,
# possibly the site. It is used only under pressure.
if ! swapon --show --noheadings | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/60-cpteam.conf && sysctl -q -p /etc/sysctl.d/60-cpteam.conf
fi

# App user with a lingering systemd user manager.
id -u $APP_USER >/dev/null 2>&1 || useradd --create-home --shell /bin/bash $APP_USER
loginctl enable-linger $APP_USER

# Read-only deploy key for the private repository, and GitHub's host keys taken from its API over HTTPS
# (no trust-on-first-use prompt).
SSH_DIR=$APP_HOME/.ssh
KEY=$SSH_DIR/cpteam_deploy
sudo -u $APP_USER mkdir -p -m 700 "$SSH_DIR"
[ -f "$KEY" ] || sudo -u $APP_USER ssh-keygen -q -t ed25519 -N "" -C "cpteam-server-$(hostname)" -f "$KEY"
curl -fsSL https://api.github.com/meta | python3 -c 'import json,sys; print("\n".join("github.com " + k for k in json.load(sys.stdin)["ssh_keys"]))' > "$SSH_DIR/known_hosts.new"
install -o $APP_USER -g $APP_USER -m 644 "$SSH_DIR/known_hosts.new" "$SSH_DIR/known_hosts" && rm "$SSH_DIR/known_hosts.new"
printf 'Host github.com\n  IdentityFile %s\n  IdentitiesOnly yes\n' "$KEY" > "$SSH_DIR/config"
chown $APP_USER:$APP_USER "$SSH_DIR/config" && chmod 600 "$SSH_DIR/config"

if ! sudo -u $APP_USER git ls-remote -q "$REPO" HEAD >/dev/null 2>&1; then
  echo
  echo "This server can't read the repository yet. Add its key as a READ-ONLY deploy key, then run this script again."
  echo "From your machine:  gh repo deploy-key add KEY.pub --repo p1ll3chan/cf-reasoning-trainer --title cpteam-server"
  echo "(or GitHub > repository Settings > Deploy keys > Add deploy key; leave 'Allow write access' off)"
  echo
  echo "Key to add:"
  cat "$KEY.pub"
  exit 2
fi

# Checkout (main) owned by the app user.
if [ ! -d "$CHECKOUT/.git" ]; then
  sudo -u $APP_USER git clone --branch main "$REPO" "$CHECKOUT"
else
  sudo -u $APP_USER git -C "$CHECKOUT" remote set-url origin "$REPO"
fi

# User service.
UNIT_DIR=$APP_HOME/.config/systemd/user
sudo -u $APP_USER mkdir -p "$UNIT_DIR"
install -o $APP_USER -g $APP_USER -m 644 "$CHECKOUT/cf-reasoning-trainer/deploy/cpteam.service" "$UNIT_DIR/cpteam.service"
sudo -u $APP_USER XDG_RUNTIME_DIR=/run/user/$(id -u $APP_USER) systemctl --user daemon-reload

# Firewall: SSH and web only. The app listens on 127.0.0.1:5000 behind Caddy.
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo "Server ready. Next, from your machine: deploy/deploy.sh root@SERVER"
