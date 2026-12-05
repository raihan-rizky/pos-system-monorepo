# Public Dev on Coolify Implementation Plan

> **For agentic workers** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Track steps with the checkboxes.

**Goal** Serve POS dev through a new public hostname on Coolify at `pos-vps-new`, with its dev datastore restored and CI responsible for subsequent dev releases.

**Architecture** Run separate app and data Compose resources on a private dev network. The Coolify proxy terminates HTTPS at the dev gateway. GitHub Actions supplies an immutable image for the web and import worker. A scheduled maintenance window transfers write authority and the final dev data.

**Tech stack** Coolify 4.7.10, Traefik, Docker Compose on Linux amd64, Node 22, pnpm 10.24.0, GitHub Actions, GHCR, Envoy, Supabase PostgreSQL 17.6, Cloudflare DNS.

**Spec** [Approved migration design](../specs/2026-12-05-pos-coolify-dev-migration-design.md)

## Global constraints

- The current dev URL on Dahono remains the legacy origin. Register a new HTTPS hostname in a zone the user can manage and configure its full browser-facing `/supabase` URL through `POS_COOLIFY_DEV_PUBLIC_AUTH_URL`. Users establish a new session after first sign-in. Preserve dev accounts, existing access controls, the 50 MB request limit, and unbuffered responses.
- Source services belong to the `posdev` project on `pos-vps`. Two dev host timers run at 00:05 Asia/Jakarta and two active database jobs use GMT. Keep the existing dev R2 bucket and public URL for canonical. Use an isolated bucket or prefix with its own scoped credentials in rehearsal.
- Restore the complete dev PostgreSQL cluster, including `postgres` and `_supabase`, its custom configuration, and the Supabase file mount. Use `supabase/postgres:17.6.1.136` on amd64. Require clean shutdown before a physical copy and verify the new endpoint separately from the copied schema fingerprint.
- Route `main` through the existing production workflow. Scope Coolify resource IDs, mounts, and credentials to dev. Store secrets outside Git and test logs. Build release artifacts in CI.
- Run GitNexus upstream impact analysis before editing existing symbols. Check the staged scope with `gitnexus detect-changes --scope staged` before each implementation commit.

## Review focus

| Failure mode | Owning check |
| --- | --- |
| Proxy translation changes HTTPS, Realtime, or a protected route | Task 1 gateway matrix |
| A digest belongs to the wrong origin or an obsolete dev commit | Tasks 2 and 3 variant and promotion tests |
| Retry or legacy SSH dispatch starts another dev deployment | Tasks 3 and 5 queue and trigger checks |
| Restore loses files or sessions, or starts a second writer | Tasks 4 and 5 restore and job checks |
| Rollback points dev to data older than the latest accepted write | Tasks 4 and 6 authority drills |

## Repository file map

| Path | Responsibility |
| --- | --- |
| `deploy/coolify/dev/app.compose.yaml`, `deploy/coolify/dev/nginx.conf` | App and worker, gateway routing, and maintenance controls |
| `deploy/coolify/dev/supabase.compose.yaml`, `deploy/coolify/dev/envoy/` | Pinned data services, config references, and persistent mounts |
| `deploy/coolify/dev/Dockerfile` | Package the verified Linux runtime |
| `.github/workflows/ci.yml`, `.github/workflows/coolify-dev.yml` | Reuse CI, publish dev images, and hand off dev release triggers |
| `scripts/deploy/coolify_dev.py`, `scripts/tests/test_coolify_dev.py` | Dev promotion and mocked API regression tests |
| `deploy/coolify/dev/systemd/` | Dev timer units and adapters |
| `markdown-files/pos-coolify-dev-deployment-<WIB cutover date>.md` | Operator record with checks, backups, and rollback |

## Task 1 — Verify topology and ingress

**Consumes** The source Compose pair at `/srv/pos-system/supabase/dev/docker-compose.yml` and `docker-compose.pos-dev.yml`, plus `/etc/nginx/sites-enabled/pos-system-dev`.

**Produces** The app Compose resource with `gateway`, `web`, and `worker` and the data resource with Envoy, Auth, PostgREST, Storage, Realtime, imgproxy, and PostgreSQL.

- [ ] Inventory the live dev service versions, internal ports, config mounts, and required environment keys. Confirm the source project is `posdev`. Capture config templates with secret values removed.
- [ ] Record expected anonymous status and upstream path for root, Auth, the admin route, the `pos_users` and `pos_role_permissions` REST paths, and the remaining `/supabase/` routes. Include an HTTPS redirect and a Realtime WebSocket case.
- [ ] Define both resources on a dedicated dev Docker network. Route only the gateway publicly. Preserve the original host and HTTPS scheme from trusted Traefik, WebSocket upgrades, the upload limit, and streaming. Mount PostgreSQL and the file directory outside containers. Give imgproxy the existing shared read access.
- [ ] Persist a gateway maintenance switch in a dev-only bind-mounted directory. It must fence public writes through the app and Supabase routes, including requests that use GET. Configure the worker to start in a paused state unless `POS_DEV_WORKER_ENABLED=true`. Verify the paused service has no job-processing process and the controls survive an app redeploy.
- [ ] Run `docker compose --env-file <fixture-env> -f deploy/coolify/dev/app.compose.yaml config --quiet` and the equivalent for `supabase.compose.yaml`. Use dummy upstreams to check the route matrix, rejection behavior, and maintenance response. Commit the verified configuration.

## Task 2 — Build a verified dev image

**Consumes** `scripts/build-vps-runtime.sh`, its three-file artifact, and the existing `POS CI` verification job.

**Produces** `ghcr.io/raihan-rizky/pos-system-monorepo-dev@sha256:<digest>` and a release manifest with `repository`, `ref`, `commit`, `image`, `variant`, `auth_url`, and `build_id`. Variants are `rehearsal` and `canonical`. The image serves its build ID and commit via `/.well-known/pos-dev-release.json` for post-deploy verification.

- [ ] Define assertions for the expected SHA, Next.js `BUILD_ID`, compiled Supabase URL and anon key, and a runtime containing the web and worker entrypoints and Prisma. Verify the archive excludes env files.
- [ ] Add `POS Dev Coolify` in `.github/workflows/coolify-dev.yml` for pushes to `dev`. Make the verification job in `ci.yml` callable with a boolean that skips its VPS packaging path when invoked by Coolify CI. Scope the CI concurrency group to workflow and ref so the new workflow and original dev CI can both run during rehearsal. Verify the reusable call reports under `POS Dev Coolify`. Preserve the standalone legacy CI until Task 5. [GitHub reusable workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)
- [ ] Build each variant in CI from the same verified commit, in separate jobs or clean build directories. Use `POS_COOLIFY_DEV_PUBLIC_AUTH_URL` for the canonical image and leave the original CI configuration available for the legacy deployment during rehearsal. Run `sha256sum -c sha256sums.txt` before extracting `pos-web-runtime-<commit>.tar.gz`. Build from the verified `runtime/` with Ubuntu 24.04 amd64 and Node 22. Publish the digest and release manifest to the private registry and workflow artifact store. Give only the image publish job `packages: write`.
- [ ] Use `node apps/web/node_modules/next/dist/bin/next start apps/web -H 0.0.0.0 -p 3000` from `/opt/pos/runtime` and `node --import tsx src/index.ts` from `/opt/pos/runtime/packages/product-import-worker`. Inject the runtime environment. Confirm worker SIGTERM drain with an in-flight import before setting its stop grace period.
- [ ] Smoke-test both variants against isolated fixtures in CI. Verify web startup, Prisma connectivity, a `--once` worker run, the build ID, and the pulled digest. Commit the verified packaging and CI changes. [GitHub Actions and Coolify](https://coolify.io/docs/applications/sources/github/actions)

## Task 3 — Gate promotion and prepare the SSH handoff

**Consumes** The manifest, current dev HEAD, and explicit dev app UUID. **Produces** A Coolify deployment UUID and a verified running digest. Keep the previous digest available.

- [ ] Add `test_reject_non_dev_stale_sha_and_wrong_origin` and `test_poll_exact_deployment_and_report_terminal_failure`. Mock the API and assert no writes for an unexpected repository or ref, stale SHA, tag, or wrong auth URL. Assert the exact resource and deployment UUID are used and timeout leaves the release unverified. Run `python -m unittest discover -s scripts/tests -p test_coolify_dev.py` and confirm the new tests fail first.
- [ ] Implement `validate_release(release, expected_sha, expected_variant, expected_auth_url) -> str` and `promote_dev_release(release, app_uuid, expected_sha) -> str`. Validate the manifest against the current `refs/heads/dev` SHA and `raihan-rizky/pos-system-monorepo` before any resource update. Pin `git_commit_sha` to the manifest commit and `POS_DEV_IMAGE` to the manifest digest. Keep direct Git auto-deploy disabled. Deploy the exact resource UUID and poll the returned deployment UUID. Verify web and Auth health and match the served release metadata. Confirm the pulled digest and Compose revision on the running resource during activation. Serialize promotions and resolve a timed-out deployment before retrying or restoring the previous verified configuration. [Coolify application API](https://coolify.io/docs/api/endpoints/applications/update-application-by-uuid) · [Coolify environment API](https://coolify.io/docs/api/endpoints/applications/update-envs-by-application-uuid) · [Coolify deploy API](https://coolify.io/docs/api/endpoints/deployments/deploy-by-tag-or-uuid)
- [ ] Add the canonical promotion job after verification and publish. Default it to disabled via the dev-only `COOLIFY_DEV_PROMOTION_ENABLED` repository variable. Run the promoted and paused cases against test resources, then run the unit tests and commit the verified change.
- [ ] Prepare a cutover commit restricting direct `POS CI` push runs to `main` while keeping both PR branches and the reusable CI input. The default-branch SSH workflow listens for `POS CI` from `.github/workflows/ci.yml`. Verify the new workflow name and path cannot match it. Apply the trigger change during Task 5. [GitHub workflow events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)
- [ ] Prepare a reversible fence for legacy manual dev operations. Verify the distinct `pos-release ssh dev` forced-command entry in `/var/lib/pos-deploy-ssh/.ssh/authorized_keys` on the source. Back up the exact file and validate an edit that removes that entry alone. Record how to restore it. Check for in-flight dev release and recovery operations before activating the fence.

## Task 4 — Rehearse data restore and job ownership

**Consumes** Approved dev infrastructure, verified images, and an isolated fixture or dev backup. **Produces** Timed restore evidence, a verified recovery copy, and a maintenance window and abort deadline.

- [ ] Configure the dev Compose resources and the temporary HTTPS hostname. On a shared IPv4 address, register the exact hostname in the VPS provider's ingress or use a verified tunnel for a zone we can manage. Check its DNS and browser-trusted HTTPS from an external connection. Repeat for the new canonical hostname with the gateway kept in maintenance. Record who can edit the dev records and who renews certificates. [Coolify DNS](https://coolify.io/docs/core/networking/dns)
- [ ] Boot the isolated rehearsal with gateway maintenance, worker paused, host timers disabled, and `cron.launch_active_jobs=off`. Confirm none of the restored jobs processes live dev work.
- [ ] Create `pos-coolify-dev-giro.{service,timer}` and `pos-coolify-dev-month-close.{service,timer}` under `deploy/coolify/dev/systemd/`. Run Giro's `apps/web/features/keuangan/run-giro-due.ts` against the dev runtime and port the inventory watcher invocation from `/usr/local/lib/pos-inventory-month-close/watch.sh` after verifying its SQL inputs. Preserve 00:05 WIB and persistent catch-up without running a completed slot twice. Check the database job schedules in GMT. Test each adapter on fixtures and verify one owner during restart.
- [ ] Rehearse transferring the complete cleanly stopped PGDATA and the matching file tree into fresh target volumes. Use a Linux SSH session, preserve numeric ownership and permissions, and include external configuration, WAL, and symlink targets where applicable. Compare archive SHA256 on both hosts and check clean shutdown with `pg_controldata`. Restore PostgreSQL and files with their services stopped, then verify both databases, extensions, publications, schema fingerprint, Prisma migration history, and object metadata and bytes. Time the procedure. [PostgreSQL 17 filesystem backups](https://www.postgresql.org/docs/17/backup-file.html)
- [ ] Verify external HTTPS and Auth, role enforcement, one upload/download including R2, one import, and protected-route behavior. Verify a Realtime event privately where the existing public policy blocks direct access. Check target egress and applicable 9router calls with scoped dev test settings. Verify persistence through app redeploy. Test sign-in and refresh at the configured hostname.
- [ ] Drill restoration of the old test authority before writes. Repeat with one target-side test write and roll back the image while keeping the target datastore authoritative. Confirm the write survives. Agree on the canonical maintenance window and abort deadline using measured restore, validation, and previous DNS TTL.

## Task 5 — Cut over public dev

**Consumes** Approved maintenance timing, verified recovery copy, canonical digest and TLS, DNS access, and passing rehearsal evidence. **Produces** One authoritative dev stack on Coolify.

- [ ] Freeze dev releases while the canonical image still matches dev HEAD. Confirm the legacy dev deploy and recovery queue is empty and apply the dev-only SSH fence. Verify the archived source revision and rollback DNS values. Record source service and timer states. Keep canonical automatic promotion paused.
- [ ] Put the old dev hostname into maintenance for the app and all Supabase routes. Drain `posdev-import-worker.service` to an empty cgroup, stop `posdev-web.service` and dev timer instances, and isolate dev Auth, REST, Storage, and remaining writers. Stop `posdev-db` cleanly after draining. Keep the source fenced through DNS propagation.
- [ ] Transfer the final cluster and files and restore them using the rehearsed procedure. Boot target PostgreSQL and Storage with jobs paused and public writes fenced. Verify the new database endpoint and cluster identity. Compare the output of the existing `scripts/deploy/probe-db.cjs` against the cutover baseline. Verify restored file bytes and metadata and the running canonical digest and build ID.
- [ ] With the target still fenced, confirm the new hostname resolves and returns the planned maintenance response over trusted HTTPS from an external connection. Confirm it reaches the target gateway and uses the approved Auth origin. Abort before authorizing target writes if a prerequisite fails or the deadline is reached.
- [ ] Record the target as authoritative before opening any write path. Activate the gateway, worker, and dev timers once. Reconcile missed slots before enabling the database jobs. Verify fresh sign-in and session refresh on the new origin, the actual dev R2 bucket, and a synthetic import processing once. Keep the old dev writer fenced and publish the new dev URL to the user.
- [ ] Enable canonical Coolify promotion and land the prepared CI trigger change for dev with the source still fenced. Observe the verified SHA from that run reach Coolify. Verify that the old workflow enqueues no dev deployment and that the running image and build ID match the release manifest.

## Task 6 — Recover or hand off

**Consumes** The authority record, last source backup, prior image digest, and cutover evidence.

- [ ] If aborting before the target accepts writes, keep the new hostname in maintenance, restore dev-only SSH authorization, and restore the old source service and job ownership. Verify HTTPS at the old Dahono hostname and verify the worker. Reconcile missed work once.
- [ ] If rolling back after target writes begin, use a schema-compatible prior image against the authoritative target datastore. If returning to the old host is necessary, fence both sides, transfer the latest target database and files back, and verify the old runtime can serve them before restoring public ingress and writers.
- [ ] Configure a protected off-host backup of both databases, globals, and the matching file tree. Verify isolated recovery. Record the authoritative host, revision, digest, DNS/TLS checks, scheduler ownership, backups, and rollback evidence in the operator handoff. Check the staged scope and commit the handoff.
