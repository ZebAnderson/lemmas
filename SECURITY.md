# Reporting a security or correctness issue

A proof accepted for the wrong target, a private submission becoming public, and an incorrectly awarded score all deserve investigation.

Use [GitHub’s private vulnerability form](https://github.com/ZebAnderson/lemmas/security/advisories/new) when available. Otherwise open a minimal issue requesting a private contact channel. Leave exploit details, personal information, production records, and credentials out of public issues.

For maintainers, pause submissions with `PAUSED=1` and restart the service if a checker or authorization issue is suspected. Preserve the affected records and review the scope before resuming. Test fixes with a disposable database. Do not use the live instance to reproduce a report.

## Deployment boundary

The development server is for local use. Deploy behind HTTPS with an exact origin, dedicated storage, healthy backups, and separately provisioned invitations. Keep the compiler on a restricted local socket or behind the private Cloudflare container binding. Never publish its port. The practice grammar accepts a fixed set of operations. Running general user-supplied code requires a separate security design.

Pull requests run with read-only repository access. Production builds must come from trusted commits. Keep preview builds off, review changes to workflows and build scripts, and restrict the deployment token to the services needed for the build. Set up domains separately in the dashboard.

Run `npm test` and an isolated service audit on the target host before inviting users. Independent review of the execution and incentive boundaries is required before offering a public research competition.
