# Lean 4 replay

The optional second check compiles the exact practice artifact with Lean 4.36.0 and its bundled Std library. A passing receipt records the source SHA-256, the compiler version, and the printed axiom set. The app withholds credit if a configured worker rejects a proof, times out, is busy, returns inconsistent evidence, or goes offline.

This service supports the learning track. It trusts the bundled Lean distribution, standard library and curriculum compiler. It does not run a separate kernel, compare an arbitrary submitted package against an external challenge, or check whether the formalization captures the intended mathematical claim. Keep open research submissions and monetary awards disabled.

## Build and test before enabling

The build checks an official Lean archive and extracts the compiler, runtime, licenses, Init and Std. The tested Linux x86-64 installation uses about 911 MiB excluding container overhead. The worker has a limit of one CPU and 1 GiB of memory. It accepts one request at a time. Lean has a 10-second wall-clock budget with a 12-second client limit.

To run the direct audit without Docker on Linux, use `node lean/worker.mjs --audit /absolute/path/to/bin/lean` with the pinned version. The container uses /opt/lean/bin/lean and the Debian service uses /opt/lemmas/compiler/bin/lean. A direct audit checks the compiler and proof exports. Confirm transport separately with the service audit.

Use the same Compose project name, environment, and proxy overlays as the rest of the deployment. Add `-f lean/compose.yml` last on each command. The examples below assume the base Compose file and an existing reverse proxy.

```sh
docker compose -f compose.yml -f lean/compose.yml config --quiet
docker compose --progress plain -f compose.yml -f lean/compose.yml build lean
docker compose -f compose.yml -f lean/compose.yml up -d --wait lean
docker compose -f compose.yml -f lean/compose.yml exec -T lean node lean/worker.mjs --audit-service
docker compose -f compose.yml -f lean/compose.yml exec -T lean cat /opt/lean/release.json
```

The image build checks each canonical example with networking disabled. The service audit repeats those checks through the socket. Stop on any failure. Record the image ID and release digest for each deployed build. The digest comes from the [published GitHub release metadata](https://docs.github.com/en/rest/releases/releases#get-a-release-by-tag-name) and is checked against the downloaded archive. This is a version pin with an upstream checksum. For a reproducible redeployment, retain the tested image by digest.

Enable only after those checks pass.

```sh
docker compose -f compose.yml -f lean/compose.yml up -d --build --wait app
docker compose -f compose.yml -f lean/compose.yml exec -T app node --input-type=module -e "import {replay} from './lib/lean.mjs'; const receipt=await replay('one-plus-one','rfl'); console.log(receipt); if(receipt.status!=='passed')process.exit(1)"
```

Use a guest proof in the deployed interface to confirm the integration. Run the full audit off-peak because concurrent users may see a temporary busy response.

## Boundaries and operations

The worker has no network, host directory mount, application database, login secrets or container engine access. Its only shared volume contains a Unix socket. Both services run as UID 1000. The app mounts this volume read-only. The worker reconstructs the Lean declaration from the approved lesson and bounded tactic grammar. It never accepts an uploaded Lean file. Each compile runs in a fresh process with a fixed command, a small environment, a hard output limit, a memory cap and a timeout. The container persists across requests. This setup is inappropriate for unrestricted Lean or native plugins.

The worker appends an axiom query for the exact theorem and requires a successful exit with one recognizable response and no diagnostics. Only the standard `propext`, `Classical.choice` and `Quot.sound` axioms are permitted. See Lean's [validation guide](https://lean-lang.org/doc/reference/latest/ValidatingProofs/) for the scope of that check.

If a previously configured worker fails, keep the app in its fail-closed mode while restoring the last tested worker and matching curriculum image. Restoring a practice-only deployment is an explicit change in verification policy. Deploy the base Compose files without the Lean overlay and disclose the change. Existing historical receipts keep their original status.

## Local evidence review

Install [Elan](https://lean-lang.org/install/manual/). Extract the UTF-8 Lean source from the downloaded artifact without changing line endings. Compare its SHA-256 with the receipt, then run the pinned toolchain on that file. Only run code from a trusted bundle in an appropriate environment.

```sh
sha256sum Proof.lean
lean +leanprover/lean4:v4.36.0 Proof.lean
```

To inspect dependencies, append `#print axioms Lemmas.one_plus_one` to a copy, substituting the declaration's actual name, and compile that copy. The original file's hash excludes this audit command.
