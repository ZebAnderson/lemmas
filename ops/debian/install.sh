#!/bin/bash
# Fresh Debian installation. Never modifies the system Node version or web proxy.
set -Eeuo pipefail
umask 027
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
cd "$(dirname -- "$0")/../.."
die(){ echo "$*" >&2; exit 1; }
test "$EUID" = 0 || die 'Run as server administrator.'
test "$(uname -m)" = x86_64 || die 'This release is for Linux x86_64.'
for tool in getent sha256sum df awk openssl curl tar xz install runuser systemctl systemd-analyze ss useradd groupadd; do
  command -v "$tool" >/dev/null || die "Missing $tool"
done
domain=${1:?Pass the public DNS hostname}
[[ $domain =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$ && ${#domain} -le 253 ]] || die 'Invalid hostname.'
sha256sum --check --quiet SHA256SUMS
for path in /opt/lemmas /var/lib/lemmas /var/backups/lemmas /etc/lemmas /run/lemmas-lean /etc/systemd/system/lemmas-*; do
  [[ ! -e $path && ! -L $path ]] || die "Existing path $path. Use an upgrade procedure."
done
for account in lemmas-web lemmas-check lemmas-ipc; do
  if getent passwd "$account" >/dev/null || getent group "$account" >/dev/null; then die 'Existing Lemmas account.'; fi
done
listeners=$(ss -H -ltn 'sport = :31786')
test -z "$listeners" || die 'Loopback service port in use.'
test "$(df -Pk /opt | awk 'END{print $4}')" -ge 4194304 || die 'Allow 4 GiB for the build and headroom.'
if [[ ${2:-} == check ]]; then echo 'Preflight succeeded.'; exit 0; fi
[[ ${2:-} == install ]] || die 'Pass check or install as the second argument.'
install -d -m 0755 /opt/lemmas /opt/lemmas/app
install -d -m 0700 /etc/lemmas
install -d -m 0755 /opt/lemmas/compiler
release=node-v24.24.0-linux-x64
curl -fSsL --proto '=https' --proto-redir '=https' --max-time 300 "https://nodejs.org/dist/v24.24.0/$release.tar.xz" -o /opt/lemmas/node.tar.xz
echo 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17  /opt/lemmas/node.tar.xz' | sha256sum -c -
tar -xJOf /opt/lemmas/node.tar.xz "$release/bin/node" >/opt/lemmas/node
chmod 0755 /opt/lemmas/node
tar -xJOf /opt/lemmas/node.tar.xz "$release/LICENSE" >/opt/lemmas/Node-LICENSE
rm -- /opt/lemmas/node.tar.xz
groupadd --system lemmas-ipc
useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin lemmas-web
useradd --system --gid lemmas-ipc --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin lemmas-check
install -d -o lemmas-web -g lemmas-web -m 0700 /var/lib/lemmas /var/backups/lemmas
for item in server.mjs package.json public/* lib/*.mjs lean/*.mjs lean/lean-toolchain ops/backup.mjs ops/prepare-lean.mjs ops/smoke.mjs ops/replay.mjs ops/verify-receipt.mjs ops/acceptance.mjs ops/debian/daily.mjs; do
  [[ -f $item && ! -L $item ]] || die "Invalid release file: $item"
  install -D -m 0644 "$item" "/opt/lemmas/app/$item"
done
find /opt/lemmas/app -type d -exec chmod 0755 {} +
chown lemmas-check:lemmas-ipc /opt/lemmas/compiler
(
  cd /opt/lemmas/app
  runuser -u lemmas-check -- /opt/lemmas/node ops/prepare-lean.mjs /opt/lemmas/compiler
  chown -R root:lemmas-ipc /opt/lemmas/compiler
  chmod -R g+rX,o-rwx /opt/lemmas/compiler
  runuser -u lemmas-check -- env LEMMAS_NATIVE=1 /opt/lemmas/node lean/worker.mjs --audit
)
(
  umask 077
  openssl rand -hex 32 > /etc/lemmas/steward.code
  openssl rand -hex 32 > /etc/lemmas/member.code
  hash_code(){ tr -d '\n' < "$1" | sha256sum | cut -d' ' -f1; }
  echo "ORIGIN=https://$domain"
  echo "ADMIN_INVITE=sha256:$(hash_code /etc/lemmas/steward.code)"
  echo "INVITE=sha256:$(hash_code /etc/lemmas/member.code)"
) > /etc/lemmas/site.env
chmod 0600 /etc/lemmas/site.env
for unit in ops/debian/lemmas-*.service ops/debian/lemmas-backup.timer; do
  install -m 0644 "$unit" /etc/systemd/system/
done
systemd-analyze verify --man=no /etc/systemd/system/lemmas-*.service /etc/systemd/system/lemmas-backup.timer
systemctl daemon-reload
systemctl enable --now lemmas-lean.service
cd /opt/lemmas/app
for attempt in {1..30}; do [[ -S /run/lemmas-lean/replay.sock ]] && break; sleep 1; done
runuser -u lemmas-web -G lemmas-ipc -- env LEAN_SOCKET=/run/lemmas-lean/replay.sock /opt/lemmas/node ops/acceptance.mjs
systemctl enable --now lemmas-web.service
for attempt in {1..30}; do curl -sf http://127.0.0.1:31786/healthz >/dev/null && break; sleep 1; done
ORIGIN="https://$domain" PORT=31786 /opt/lemmas/node ops/smoke.mjs
systemctl start lemmas-backup.service
systemctl enable --now lemmas-backup.timer
echo 'Local checks and first backup passed. Configure the dedicated Nginx route and test public HTTPS.'
