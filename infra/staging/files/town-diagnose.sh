#!/bin/sh
# Read-only health report of the staging droplet: containers, recent logs, first-boot log, memory
# and disk. Run by the "Diagnose staging" workflow (its SSH key can run nothing else) or by hand:
#   sudo town-diagnose
# The output can end up in public CI logs, so every value of /opt/town/.env (the secrets) and the
# database password are replaced with *** before anything is printed.
set -u
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

redact() {
  awk -v envfile=/opt/town/.env '
    BEGIN {
      q = sprintf("%c", 39)
      while ((getline line < envfile) > 0) {
        if (match(line, /^[A-Za-z_][A-Za-z0-9_]*=/) == 0) continue
        # Settings that are not secrets stay readable.
        if (line ~ /^(PUBLIC_HOST|S3_ENDPOINT_URL|S3_BUCKET_PREFIX|ART_BUCKET|WEB_BUILD_CONTEXT|PG_CA_HOST_FILE)=/) continue
        v = substr(line, RLENGTH + 1)
        if (substr(v, 1, 1) == q) v = substr(v, 2)
        if (substr(v, length(v), 1) == q) v = substr(v, 1, length(v) - 1)
        if (length(v) >= 8) s[++n] = v
        # The password inside postgresql://user:password@host:port
        if (line ~ /^POSTGRES_URL=/ && match(v, /:\/\/[^:@]*:[^@]*@/)) {
          up = substr(v, RSTART + 3, RLENGTH - 4)
          pw = substr(up, index(up, ":") + 1)
          if (length(pw) >= 8) s[++n] = pw
        }
      }
    }
    {
      for (i = 1; i <= n; i++)
        while ((p = index($0, s[i])) > 0)
          $0 = substr($0, 1, p - 1) "***" substr($0, p + length(s[i]))
      print
    }'
}

section() { printf '\n== %s\n' "$*"; }

{
  section "$(date -u '+%Y-%m-%d %H:%M:%S UTC') $(hostname), $(uptime -p)"
  section "first boot: $(cloud-init status 2>&1 | tr '\n' ' ')"
  grep -n 'town-bootstrap' /var/log/cloud-init-output.log 2>/dev/null | tail -n 5
  section "containers"
  town-compose ps -a 2>&1
  for s in backend web cloudflared; do
    section "logs: $s (last 40 lines)"
    town-compose logs --no-color --tail 40 "$s" 2>&1
  done
  section "spectator page updates (town-update-web, last 20 lines)"
  echo "last page built with the art pack: $(cat /opt/town/web-built 2> /dev/null || echo none)"
  journalctl -u town-update-web --no-pager -n 20 2>&1
  section "errors in the first-boot log (last 30)"
  grep -n -i -E 'error|failed|killed|denied' /var/log/cloud-init-output.log 2>/dev/null | tail -n 30
  section "first-boot log (last 30 lines)"
  tail -n 30 /var/log/cloud-init-output.log 2>/dev/null
  section "memory and disk"
  free -m
  df -h / 2>&1
} 2>&1 | redact
