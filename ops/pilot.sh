#!/usr/bin/env bash
# Run on the target Linux machine. Never export credentials or source site.env.
set -Eeuo pipefail
umask 077
cd "$(dirname -- "$0")/.."
die() { printf '%s\n' "$*" >&2; exit 1; }
state=${LEMMAS_HOME:-"$HOME/.local/state/lemmas"}
[[ $state = /* && ! -L $state ]] || die "Use an absolute private state directory."
file="$state/site.env"
cmd=${1:-help}
if [[ $cmd == help ]]; then
  echo 'bash ops/pilot.sh init HOSTNAME nginx|caddy [lean]'
  echo 'bash ops/pilot.sh check|up|start|local|smoke|nginx|backup|restore FILE|rollback|audit|logs|stop'
  exit
fi
unset LEMMAS_DOMAIN LEMMAS_VOLUME ADMIN_INVITE INVITE PAUSED COMPOSE_PROFILES COMPOSE_PROJECT_NAME
for c in docker openssl awk flock stat ss; do command -v "$c" >/dev/null || die "Missing $c"; done
docker compose version >/dev/null
docker info >/dev/null
[[ -e $state ]] || mkdir -m 700 -p -- "$state"
[[ -O $state && $(stat -c %a -- "$state") == 700 ]] || die "State directory must be owned by this user with mode 700."
exec 9>"$state/lock"
flock -n 9 || die "Another Lemmas operation is active."
valid_domain() {
  [[ ${#1} -le 253 && $1 =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$ ]]
}
if [[ $cmd == init ]]; then
  domain=${2:-}
  edge=${3:-}
  valid_domain "$domain" || die "Supply a lowercase DNS hostname without a scheme or port."
  [[ $edge == nginx || $edge == caddy ]] || die "Choose nginx (existing) or caddy (unused public ports)."
  [[ -z ${4:-} || ${4:-} == lean ]] || die "Only lean is an optional fourth argument."
  [[ ! -e $file && ! -L $file ]] || die "Existing site settings will not be replaced."
  [[ -z $(docker ps -aq --filter label=com.docker.compose.project=lemmas) ]] || die "Lemmas project already present. Locate its existing state."
  if docker image inspect lemmas-local-app:current >/dev/null 2>&1; then die "Local Lemmas image already exists. Check for a prior installation."; fi
  cfg=$(mktemp "$state/.init.XXXXXXXX")
  {
    echo "LEMMAS_DOMAIN=$domain"
    echo "LEMMAS_EDGE=$edge"
    echo "LEMMAS_REPLAY=${4:-off}"
    echo "LEMMAS_VOLUME=lemmas_db_$(openssl rand -hex 8)"
    echo "ADMIN_INVITE=$(openssl rand -hex 32)"
    echo "INVITE=$(openssl rand -hex 32)"
    echo 'PAUSED=0'
  } >"$cfg"
  grep -Eq '^ADMIN_INVITE=[a-f0-9]{64}$' "$cfg" && grep -Eq '^INVITE=[a-f0-9]{64}$' "$cfg" || die "Could not generate invites."
  mv -n -- "$cfg" "$file"
  echo "Private settings created in $file. No containers started."
  exit
fi
[[ -f $file && -O $file && ! -L $file && $(stat -c %a -- "$file") == 600 ]] || die "Missing or unsafe $file. Run init once."
setting() { awk -F= -v key="$1" '$1==key {print $2}' "$file"; }
domain=$(setting LEMMAS_DOMAIN)
edge=$(setting LEMMAS_EDGE)
worker=$(setting LEMMAS_REPLAY)
volume=$(setting LEMMAS_VOLUME)
valid_domain "$domain" || die "Invalid hostname."
[[ $edge == nginx || $edge == caddy ]] || die "Invalid proxy mode."
[[ $volume =~ ^lemmas_db_[a-f0-9]{16}$ ]] || die "Unexpected volume name."
[[ $worker == lean || $worker == off ]] || die "Invalid worker mode."
[[ $(setting PAUSED) =~ ^[01]$ ]] || die "Set PAUSED to 0 or 1."
declare -a args=(--project-name lemmas --env-file "$file" -f compose.yml)
if [[ $edge == caddy ]]; then args+=(-f ops/caddy.yml); fi
if [[ $worker == lean ]]; then args+=(-f lean/compose.yml); fi
dc() { docker compose "${args[@]}" "$@"; }
dc config --quiet
capacity() {
  local need=2097152 mem=786432 root free_kb p
  if [[ $worker == lean ]]; then need=8388608; mem=2097152; fi
  root=$(docker info --format '{{.DockerRootDir}}')
  for p in "$root" "$state"; do
    free_kb=$(df -Pk "$p" | awk 'END {print $4}')
    [[ $free_kb =~ ^[0-9]+$ && $free_kb -ge $need ]] || die "Insufficient capacity or unreadable filesystem at $p. Need $need KiB free."
  done
  [[ $(awk '/^MemAvailable:/ {print $2}' /proc/meminfo) -ge $mem ]] || die "Not enough available memory for this mode ($mem KiB)."
}
free_port() {
  local listeners
  listeners=$(ss -H -ltn "sport = :$1")
  [[ -z $listeners ]] || die "TCP port $1 is in use. Do not stop other applications."
}
check() {
  capacity
  if [[ -z $(dc ps -q app) ]]; then free_port 31786; fi
  if [[ $edge == caddy && -z $(dc ps -q caddy) ]]; then free_port 80; free_port 443; fi
  echo "$domain / proxy $edge / Lean $worker. Local capacity and port checks passed. Confirm DNS separately."
}
local_check() { dc exec -T app node ops/smoke.mjs; }
audit() {
  [[ $worker == lean ]] || die "No Lean worker configured."
  dc exec -T lean node lean/worker.mjs --audit-service
  dc exec -T lean cat /opt/lean/release.json
}
current_image() {
  local id
  id=$(dc ps -q app)
  [[ -n $id ]] || die "App must be running."
  docker inspect -f '{{.Image}}' "$id"
}
snapshot() {
  local img dest tmp
  img=$(current_image)
  mkdir -p -m 700 -- "$state/backups"
  dest="$state/backups/lemmas-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
  tmp=$(mktemp "$state/backups/.partial.XXXXXXXX")
  dc exec -T app node ops/backup.mjs export >"$tmp"
  # Real restore to an anonymous disposable volume with no connectivity.
  docker run --rm -i --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    --volume /data --memory 256m --cpus 0.5 "$img" node ops/backup.mjs restore <"$tmp"
  [[ ! -e $dest ]] || die "Snapshot name conflict. Partial file retained at $tmp."
  mv -n -- "$tmp" "$dest"
  (cd "$state/backups"; sha256sum -- "${dest##*/}" >"${dest##*/}.sha256")
  echo "Snapshot restored and checked in isolation: $dest"
}
case "$cmd" in
  check) check ;;
  up)
    check
    if [[ -n $(dc ps -q app) ]]; then
      snapshot
      docker image tag "$(current_image)" lemmas-local-app:previous
      if [[ $worker == lean && -n $(dc ps -q lean) ]]; then
        docker image tag "$(docker inspect -f '{{.Image}}' "$(dc ps -q lean)")" lemmas-local-lean:previous
      fi
    fi
    dc build --pull
    if [[ $worker == lean ]]; then
      dc up -d --no-build --wait --wait-timeout 180 lean
      audit
    fi
    dc up -d --no-build --wait --wait-timeout 180
    local_check
    echo "App passed local checks. Verify https://$domain with bash ops/pilot.sh smoke after proxy setup."
    ;;
  local) local_check ;;
  audit) audit ;;
  smoke)
    # Check from the host, without giving an isolated application container internet access.
    docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges --memory 192m \
      "$(current_image)" node ops/smoke.mjs "https://$domain"
    ;;
  nginx)
    [[ $edge == nginx ]] || die "Not configured for an existing nginx."
    sed "s/__DOMAIN__/$domain/g" ops/nginx.conf.in
    ;;
  backup) snapshot ;;
  restore)
    [[ -z $(dc ps -q app) ]] || die "Stop the Lemmas app before switching data volumes."
    backup=${2:?Supply a trusted absolute snapshot path}
    [[ $backup = /* && -f $backup && ! -L $backup && -f $backup.sha256 ]] || die "Missing snapshot or checksum."
    [[ $(sha256sum -- "$backup" | awk '{print $1}') == "$(awk '{print $1}' "$backup.sha256")" ]] || die "Snapshot checksum mismatch."
    fresh=lemmas_db_$(openssl rand -hex 8)
    [[ $fresh =~ ^lemmas_db_[a-f0-9]{16}$ ]] || die "Could not generate fresh volume name."
    LEMMAS_VOLUME="$fresh" dc run --rm -T --no-deps app node ops/backup.mjs restore <"$backup"
    printf '%s %s\n' "$(date -u +%FT%TZ)" "$volume" >>"$state/prior-volumes"
    updated=$(mktemp "$state/.switch.XXXXXXXX")
    sed "s/^LEMMAS_VOLUME=.*/LEMMAS_VOLUME=$fresh/" "$file" >"$updated"
    mv -- "$updated" "$file"
    echo "Restored into $fresh. Previous data untouched at $volume. Use start after checking settings."
    ;;
  rollback)
    docker image inspect lemmas-local-app:previous >/dev/null
    if [[ $worker == lean ]]; then
      docker image inspect lemmas-local-lean:previous >/dev/null
      docker image tag lemmas-local-lean:previous lemmas-local-lean:current
    fi
    docker image tag lemmas-local-app:previous lemmas-local-app:current
    dc up -d --no-build --wait --wait-timeout 180
    local_check
    ;;
  start) dc up -d --no-build --wait --wait-timeout 180; local_check ;;
  logs) dc logs --tail 100 app ;;
  stop) dc stop ;;
  *) die "Unknown command. Try help." ;;
esac
