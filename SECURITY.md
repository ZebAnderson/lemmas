# Reporting a security or correctness issue

A proof accepted for the wrong target, a private submission becoming public, and an incorrectly awarded score all deserve investigation.

Use GitHub's **Report a vulnerability** option if available. Otherwise open a minimal issue requesting a private contact channel. Leave exploit details, personal information, production records, and credentials out of public issues.

For maintainers, pause submissions with `PAUSED=1` and restart the service if a checker or authorization issue is suspected. Preserve the affected records and review the scope before resuming. Test fixes with a disposable database. Do not use the live instance to reproduce a report.

## Deployment boundary

The development server is for local use. Deploy behind HTTPS with an exact origin, dedicated storage, healthy backups, and separately provisioned invitations. Keep the compiler on a restricted local socket. The practice grammar accepts a fixed set of operations. Running general user-supplied code requires a separate security design.

Run `npm test` and an isolated service audit on the target host before inviting users. Independent review of the execution and incentive boundaries is required before offering a public research competition.
