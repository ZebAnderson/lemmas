#!/bin/bash
# Entrypoint for either a transferred source tree or a checksummed release bundle.
set -Eeuo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
cd "$(dirname -- "$0")/../.."
domain=${1:?Provide the DNS hostname}
mode=${2:-check}
[[ $mode == check || $mode == deploy || $mode == publish ]] || { echo 'Use check, deploy or publish.' >&2; exit 1; }
[[ $EUID == 0 && -e /etc/debian_version ]] || { echo 'Requires a Debian administrator.' >&2; exit 1; }
sha256sum --quiet -c SHA256SUMS
exec 9>/run/lock/lemmas-deployment.lock
flock -n 9 || { echo 'Another Lemmas deployment is in progress.' >&2; exit 1; }
baseline=()
for unit in nginx.service postgresql.service ; do
  if systemctl is-active --quiet "$unit"; then baseline+=("$unit"); fi
done
check_baseline(){
  local result=$?
  trap - EXIT
  for unit in "${baseline[@]}"; do
    if ! systemctl is-active --quiet "$unit"; then
      echo "$unit needs immediate attention." >&2
      result=1
    else echo "$unit stayed active."; fi
  done
  df -h /
  exit "$result"
}
trap check_baseline EXIT
if [[ $mode != publish ]]; then
  bash ops/debian/install.sh "$domain" check
fi
bash ops/debian/publish.sh "$domain" check
if [[ $mode == check ]]; then exit 0; fi
if [[ $mode == deploy ]]; then
  bash ops/debian/install.sh "$domain" install
fi
bash ops/debian/publish.sh "$domain" publish
systemctl is-active lemmas-lean.service lemmas-web.service lemmas-backup.timer
echo 'Review server-only steward and member codes under /etc/lemmas.'
