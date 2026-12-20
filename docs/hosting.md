# Hosting the pilot

## Choose an edition

For self-contained practice, run `npm run offline` and publish only `dist/index.html` to a static host. External services cannot see proofs or synchronize progress in this mode. Test a new deployment at its actual origin because local storage belongs to a browser and origin.

For a shared installation on Cloudflare, follow the [Workers guide](../cloudflare/README.md). It uses SQLite-backed Durable Objects and a private Lean container. No separate server is required.

For self-hosting on Linux, use a persistent host. This release expects one Node 24 process, one SQLite database on local disk, and an optional isolated Lean 4 process. Do not place the database or backup folder inside the web root. Do not serve the source tree as static files.

## Run the Linux edition

1. Choose a dedicated hostname. Configure DNS to point to the VPS. With [Cloudflare DNS](https://developers.cloudflare.com/dns/proxy-status/), start with **DNS only**. The supplied Debian preflight compares the published addresses with the host's interfaces.
2. Verify a recent recovery point, free disk space, and service ownership before installation. The packaged Debian installer checks for 4 GiB of working space on the target filesystem. Plan additional space for growth and backups.
3. From a trusted checkout, run `npm test`, then `npm run release`. Transfer the newly printed release directory over an authenticated channel. Check the manifest against your trusted copy. Do not deploy the mutable working directory.
4. Follow the [Debian guide](../ops/debian/README.md) or the [container guide](../ops/README.md). Use a new hostname, separate service accounts, and independent storage. Confirm that the proxy passes the expected host and overwrites forwarding headers.
5. Test the live origin with `node ops/smoke.mjs https://your-hostname`. Check guest success and failure, an invited account, Lean replay, publication, dispute resolution, and a full backup restore before inviting a cohort.

[Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) is an alternative ingress for an existing server. It needs its own route and client-IP configuration. Keep the application bound to loopback. Do not enable both the direct-DNS installer and a tunnel on the same hostname without changing the preflight and proxy configuration. Never cache private API responses.

## Operational limits

The daily timer verifies a local restore. Add encrypted off-host backup copies, monitoring, a retention plan, and a tested rollback before a public launch. On Windows volumes that forbid hard links, the development backup tool reserves an exclusive filename and verifies the completed copy. A process interruption can leave an incomplete copy. Run `node ops/backup.mjs verify FILE` before use.

The Linux production check must use the real worker socket. A test double, a matching file checksum, or a practice score cannot certify deployment readiness.
