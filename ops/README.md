# Container operations

For a Debian host with existing Nginx and Certbot, use the [native deployment guide](debian/README.md). Use one installation method per server.

One Linux VPS runs one Node process with a local SQLite database. Each deployment owns the Compose project named `lemmas`, a randomly named data volume, private settings, and an optional isolated Lean worker. Keep one writer and local disk. Moving to multiple application replicas requires a database migration.

## Before installing

1. Confirm the server in your hosting dashboard against the intended subscription and verify which hostname is available. Use a dedicated DNS hostname resolving directly to this VPS. Check both IPv4 and any published IPv6 address. Leave existing records and sites alone.
2. Run as a trusted Docker operator on Linux with a current Docker Engine, Compose with BuildKit and wait support, Bash, OpenSSL, flock, GNU coreutils, and ss. Review disk, memory, and port usage. Never clear other projects' data or run a system-wide prune. The basic script checks for 2 GiB available on the Docker and state filesystems and 768 MiB of available memory. For the compact Lean build its estimates are 8 GiB free and 2 GiB of available memory. These include headroom for intermediate layers. Consider other projects, future growth and backup copies separately.
3. Extract into a new versioned release directory separate from every other application. Keep the prior directory for rollback, with a stable path to the active version for scheduled backups. Run the project's tests with Node 24 before installing. Use the same operator and state path on future releases.

```bash
df -h /
free -h
ss -ltn
docker compose version
docker system df
node --test --test-concurrency=1
bash -n ops/pilot.sh
```

## Set up once

Replace the example with a confirmed hostname. Use exactly one initial setup command. Select nginx if nginx runs directly on the host. Choose Caddy only on a server without existing listeners on TCP 80 or 443. For another existing proxy, choose nginx mode and configure the equivalent dedicated rule in that proxy. The script never changes the host proxy or firewall.

```bash
bash ops/pilot.sh init lemmas.example.org nginx
# Alternatively, only on unused ports 80 and 443
# bash ops/pilot.sh init lemmas.example.org caddy
# To also enable the pinned Lean worker at initialization
# bash ops/pilot.sh init lemmas.example.org nginx lean
bash ops/pilot.sh check
bash ops/pilot.sh up
```

The script retains private configuration under ~/.local/state/lemmas (override LEMMAS_HOME with an absolute directory outside the code tree). Keep site.env mode 0600 and its directory 0700. The initial file includes separate random codes for steward setup and ordinary invitations. Read the file only in a trusted operator session, never in shared logs. Use ADMIN_INVITE in the sign-up form once, save the recovery code privately and then clear ADMIN_INVITE in site.env. Apply configuration changes with the start command. INVITE gates new ordinary accounts. Guests can use practice checks. Rotate the invitation to close enrollment to previous invitees. An empty INVITE permits open registration. Keep an invitation in place during the pilot.

The app container listens on port 3000, published only on host loopback 31786. Keep that port inaccessible to other hosts. A reverse proxy must overwrite X-Real-IP using its actual client connection and pass the canonical Host. If another upstream proxy is involved, configure only its authenticated, trusted address ranges. Determine the real client address before enabling public traffic. Caddy obtains its own certificates and retains them in separate volumes. Public DNS, reachability and certificate issuance are external prerequisites.

For host nginx, generate and review a separate virtual host definition.

```bash
bash ops/pilot.sh nginx > lemmas-vhost.review
```

Check that no existing server block owns this hostname. Use the host's normal ACME process to issue a certificate for this name. The example assumes a Let's Encrypt certificate. For webroot validation install only the HTTP block initially and serve the challenge directory from /var/www/lemmas-acme. Verify the certificate paths, then put the full block in a new, uniquely named file in the host's existing include directory. Run nginx -t before each reload. Stop on conflicts or errors. Remove only this new route to revert it. Verify automatic certificate renewal.

## Verify each release

```bash
bash ops/pilot.sh local
bash ops/pilot.sh smoke
# Repeat independently outside the VPS with Node 24
node ops/smoke.mjs https://lemmas.example.org
```

The local check requires the index, database, lesson catalog, valid guest proof, rejected placeholder and rejection of a cross-origin submission. The public check requires valid TLS and the same behavior over the public origin. A paused release must reject practice checks. With Lean enabled, the image build and an internal socket audit must verify the entire example set before app startup, and the smoke test requires a real successful replay. Use the audit command to repeat the socket check off-peak. See lean/README.md for its exact evidence and limits.

Verify account registration, recovery-code custody, login, saved progress after browser refresh, proof bundle export, and one separate reviewer decision on a staging instance. Confirm the other hosted applications still work. Keep cash bounties disabled.

## Operations and recovery

- Check health at /healthz and review recent app logs with the logs command. Monitor availability, repeated failures, filesystem use, stale backups and certificate lifetime. A Docker health check alone does not alert an operator. Set PAUSED=1 and run the start command to suspend new practice and contribution actions. Existing public pages stay readable.
- On a new version run check, up and smoke. The up command snapshots any running instance and tags its images for rollback before rebuilding. Images use supported base tags, so record and archive the tested image IDs or immutable digests with the release. The rollback command restores prior app and worker image tags when the deployment mode and schema are compatible. Keep older proxy configs and release files for separate rollback. Take a fresh snapshot before reverting versions. Do not switch schemas blindly.
- Run backup daily and before changes. Each backup uses SQLite's online backup API, validates schema, foreign keys and integrity, performs a full restore into an isolated disposable volume, and writes a timestamped snapshot plus SHA-256 in the private backups directory. Snapshots contain confidential records. Store encrypted copies with their checksums in operator-approved off-host storage. Also protect site.env and release configuration separately. Local files alone cannot recover a lost VPS. Track retention and free space. The script never purges backups.
- Example daily schedule for the same operator, assuming the active project directory is /opt/lemmas/current. Verify paths, permissions and delivery of job errors first.

```cron
15 3 * * * cd /opt/lemmas/current && /bin/bash ops/pilot.sh backup
```

Restore only from a trusted, independently protected snapshot. Check its checksum against the archived value. A rollback in time loses later changes and may reinstate old account or API credentials. Coordinate a maintenance window and revoke affected sessions and keys before reopening. The restore command creates a fresh volume and records the prior volume name under prior-volumes.

```bash
bash ops/pilot.sh backup
bash ops/pilot.sh stop
bash ops/pilot.sh restore /absolute/path/to/lemmas-YYYYMMDDTHHMMSSZ.sqlite
bash ops/pilot.sh start
bash ops/pilot.sh smoke
```

To return to the prior volume, stop only Lemmas, set LEMMAS_VOLUME to the correct prior name in site.env, then run start and smoke. Never run down with the volume removal option. Practice recovery on a separate host and verify a known completion and exported bundle before relying on backups.

For an uncontainerized development copy, run node ops/backup.mjs save FILE and node ops/backup.mjs verify FILE. Restore with DATA_DIR pointing to a fresh directory and node ops/backup.mjs restore FILE. The command refuses to overwrite any existing database or WAL sidecars.
