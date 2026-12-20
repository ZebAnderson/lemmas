#!/bin/bash
# Dedicated Nginx site using an existing Let's Encrypt registration. No changes to other sites.
set -Eeuo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
umask 077
cd "$(dirname -- "$0")/../.."
die(){ echo "$*" >&2; exit 1; }
domain=${1:?Pass the public DNS hostname}
mode=${2:-check}
[[ $EUID == 0 && $domain =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$ && ${#domain} -le 253 ]] || die 'Use root and a DNS hostname.'
[[ $mode == check || $mode == publish ]] || die 'Use check or publish.'
sha256sum --quiet --check SHA256SUMS
for name in certbot nginx python3 curl systemctl ip openssl; do command -v "$name" >/dev/null || die "Missing $name"; done
for unit in nginx.service certbot.timer; do systemctl is-active --quiet "$unit" || die "$unit not active"; done
systemctl is-enabled --quiet certbot.timer || die 'Certbot renewal timer not enabled.'
compgen -G '/etc/letsencrypt/accounts/acme-v02.api.letsencrypt.org/directory/*/regr.json' >/dev/null || die "Existing Let's Encrypt production account required."
site=/etc/nginx/conf.d/lemmas.conf
root=/var/www/lemmas-acme
hook=/etc/letsencrypt/renewal-hooks/deploy/lemmas-nginx
for object in "$site" "$hook" "$root"; do
  [[ ! -e $object && ! -L $object ]] || die "Existing $object. Inspect before proceeding."
done
[[ -d /etc/nginx/conf.d && ! -L /etc/nginx/conf.d ]] || die 'Standard Nginx layout required.'
nginx -t -q
# Check the effective in-memory config without exporting any values from the server.
nginx -T -q | python3 -c '
import re,sys
host=sys.argv[1]
conf=re.sub(r"(?m)#.*$", "", sys.stdin.read()).lower()
if not re.search(r"\binclude\s+/etc/nginx/conf\.d/\*\.conf\s*;",conf): sys.exit("No conf.d include")
for group in re.findall(r"\bserver_name\s+([^;]+);",conf):
    for name in group.replace(chr(34),"").replace(chr(39),"").split():
        if name==host or name.startswith("~") or ("*" in name and re.fullmatch(re.escape(name).replace(r"\*",".*"),host)) or (name.startswith(".") and host.endswith(name)):
            sys.exit("Possible hostname conflict. Inspect Nginx first.")
' "$domain"
python3 - "$domain" <<'PY'
import sys,subprocess,socket,json,ipaddress
local={ipaddress.ip_address(a['local']) for link in json.loads(subprocess.check_output(['ip','-j','addr','show'])) for a in link.get('addr_info',[])}
dns={ipaddress.ip_address(e[4][0]) for e in socket.getaddrinfo(sys.argv[1],443,type=socket.SOCK_STREAM)}
if not dns or not dns <= local or not all(x.is_global for x in dns): sys.exit('DNS must point directly and exclusively to this machine')
print('DNS matches local public addresses.')
PY
if [[ $mode == check ]]; then echo 'HTTPS prerequisites passed.'; exit 0; fi
grep -Fqx "ORIGIN=https://$domain" /etc/lemmas/site.env || die 'Wrong site origin.'
systemctl is-active --quiet lemmas-backup.timer
for service in lemmas-web lemmas-lean; do systemctl is-active --quiet "$service"; done
ORIGIN="https://$domain" PORT=31786 /opt/lemmas/node ops/smoke.mjs
work=$(mktemp -d /etc/nginx/.lemmas.XXXXXXXX)
owns_site=0
owns_hook=0
verified=0
cleanup(){
  local code=$?
  trap - EXIT
  if [[ $verified != 1 ]]; then
    if [[ $owns_hook == 1 ]]; then rm -f -- "$hook"; fi
    if [[ $owns_site == 1 ]]; then
      rm -f -- "$site"
      nginx -t -q && systemctl reload nginx || echo 'Check Nginx reload manually.' >&2
    fi
  fi
  [[ ! -f $root/.well-known/acme-challenge/lemmas-readiness ]] || rm -f "$root/.well-known/acme-challenge/lemmas-readiness"
  if [[ $verified != 1 ]]; then rmdir "$root/.well-known/acme-challenge" "$root/.well-known" "$root" 2>/dev/null || true; fi
  rm -rf -- "$work"
  exit "$code"
}
trap cleanup EXIT
install -d -m 0755 "$root" "$root/.well-known" "$root/.well-known/acme-challenge"
echo 'lemmas-ready' > "$root/.well-known/acme-challenge/lemmas-readiness"
chmod 0644 "$root/.well-known/acme-challenge/lemmas-readiness"
sed "s/__DOMAIN__/$domain/g" ops/nginx.conf.in > "$work/site"
sed '/^}$/q' "$work/site" | sed 's|return 308 .*;|return 404;|' > "$work/http"
ln "$work/http" "$site"
owns_site=1
nginx -t -q
systemctl reload nginx
curl --retry 3 --retry-all-errors --retry-delay 1 --max-time 12 --fail -sS "http://$domain/.well-known/acme-challenge/lemmas-readiness" | grep -qx lemmas-ready
if [[ -e /etc/letsencrypt/live/$domain ]]; then
  test -s "/etc/letsencrypt/renewal/$domain.conf"
  openssl x509 -noout -checkend 86400 -in "/etc/letsencrypt/live/$domain/fullchain.pem"
else
  certbot certonly --non-interactive --quiet --webroot -w "$root" --cert-name "$domain" -d "$domain" --server https://acme-v02.api.letsencrypt.org/directory
fi
mv "$work/site" "$site"
nginx -t -q
systemctl reload nginx
curl --retry 3 --retry-all-errors --retry-delay 1 --max-time 12 -fsS "https://$domain/healthz" | grep -q '"leanConfigured":true'
/opt/lemmas/node ops/smoke.mjs "https://$domain"
echo '#!/bin/sh' > "$work/hook"
printf '[ "$RENEWED_LINEAGE" = "/etc/letsencrypt/live/%s" ] || exit 0\n' "$domain" >> "$work/hook"
echo '/usr/sbin/nginx -t -q && /usr/bin/systemctl reload nginx' >> "$work/hook"
mkdir -p "$(dirname "$hook")"
chmod 0750 "$work/hook"
ln "$work/hook" "$hook"
owns_hook=1
verified=1
echo "HTTPS and proof replay passed at https://$domain/"
