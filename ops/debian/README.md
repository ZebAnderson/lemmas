# Lemmas on Debian 13

This installation targets a new pilot on an existing x86-64 server with systemd, Nginx, an active Certbot timer, and a registered production Let's Encrypt account. The installer does not accept new terms, install Docker, reset the OS, replace Node, change firewall policy or use PostgreSQL. It does not purchase a plan or a domain.

## First deployment

Keep a recent server recovery point. Confirm the host in the VPS dashboard, then use a trusted SSH connection. A known server host key should match the client's saved fingerprint. Never disable verification to resolve a changed host key.

Use a fresh, administrator-owned staging directory with mode 0700. Unpack the trusted release there. Run these commands in the folder containing server.mjs. Substitute the actual, unused DNS name. Every public A and AAAA address has to belong to this machine. Nginx should use the Debian conf.d layout and already serve both address families when both are published. Review regex and wildcard routes by hand if flagged.

```sh
sha256sum --quiet -c SHA256SUMS
bash ops/debian/launch.sh lemmas.example.org check
bash ops/debian/launch.sh lemmas.example.org deploy
```

The check command runs preflight without installing services. If interrupted, inspect what finished before repeating. The fresh installer refuses to overwrite existing users, directories or units. No automatic rollback of the entire VPS is appropriate on a shared machine.

## What runs

- The release pins private copies of Node 24.24.0 and Lean 4.36.0 under /opt/lemmas. Both downloads must pass SHA-256. Lean runs the packaged examples before the app can start.
- The proof worker runs as lemmas-check, has no network access, and listens only on a group-restricted Unix socket. The web service runs as lemmas-web on 127.0.0.1 port 31786. Its sole database is /var/lib/lemmas/lemmas.sqlite. Its effective CPU limit is 40% of one core. The worker is limited to 65% of one core and 1 GiB of RAM.
- The deployment exercises all lessons through an in-memory app with two test accounts and the actual worker socket before opening the production database. It checks proof files, one-time awards and independent review. These accounts disappear when the process exits.
- The dedicated Nginx include is /etc/nginx/conf.d/lemmas.conf. A webroot challenge obtains a certificate. Only that certificate triggers the new renewal hook. Nginx is tested before graceful reload. The public check must grade a valid guest proof, reject an invalid one and block a request from the wrong origin. On an ordinary publication failure the installer removes its new route and reloads the previous configuration. The local services, database and any issued certificate are preserved.
- The daily timer runs between 03:15 and 03:25 UTC. It verifies an isolated restore and checksum under /var/backups/lemmas before finishing. Backups remain on the same server. Monitor space, arrange encrypted off-host copies and define retention before expanding access. The installer never prunes backups.

## Access, checks and recovery

Practice is available to guests. Retrieve the one-use steward invitation from /etc/lemmas/steward.code privately in a trusted administrator terminal. Store the recovery code shown at account creation in a password manager. Remove the ADMIN_INVITE entry from /etc/lemmas/site.env after claiming the account and restart only lemmas-web. Ordinary invitees use the separate member.code. Keep secrets out of issue trackers, email and logs. The environment file stores only SHA-256 digests of the invitation values.

```sh
systemctl is-active lemmas-web lemmas-lean lemmas-backup.timer
systemctl list-timers lemmas-backup.timer
journalctl -u lemmas-backup.service -n 12 --no-pager
/opt/lemmas/node /opt/lemmas/app/ops/smoke.mjs https://lemmas.example.org
```

If the services passed and only publication failed, fix the reported prerequisite and use the publish mode in the same verified release. It does not rerun the installation.

```sh
bash ops/debian/launch.sh lemmas.example.org publish
```

To pause grading and contributions, add PAUSED=1 to the private site.env file and restart only lemmas-web. To withdraw the site, move only the Lemmas include outside conf.d, test Nginx and reload it. Then stop the two Lemmas services. Preserve the database and backups. For recovery, verify the selected digest, run ops/backup.mjs restore against an empty DATA_DIR owned by lemmas-web, and inspect the restored data. With the web service stopped, retain the complete current data directory and all SQLite sidecars before substituting the verified copy. Never overwrite a live SQLite file. Restart, confirm the service and smoke checks, then re-enable the route. Use whole-server restoration only as a separately approved disaster recovery decision.
