# Deployment and rollback

Deployment takes place after the local build review. Use separate staging and production databases, buckets, secrets, and domains.

1. Provision a Linux host or equivalent, assign DNS, and allow inbound 80 and 443 to the proxy. Keep PostgreSQL, Redis, the API container port, and FastAPI private. Restrict SSH to the deployment channel.
2. Put the Compose and Caddy files in `/opt/worksphere`. Supply an untracked `.env` with restrictive file permissions. Set production `WEB_ORIGIN` to the exact HTTPS URL and `SITE_DOMAIN` to its hostname. Use distinct high-entropy secrets. Configure SMTP with TLS and a private S3 bucket with least-privilege credentials and provider-side versioning.
3. Publish a new image tag with the Release workflow. It scans the built images, then publishes web, API/worker, and analytics to GHCR. Use an immutable tag by operational convention and record the image digests. Run the staging action first. Configure GitHub's `production` environment with required reviewers and allowed branches before dispatching the production job.
4. Give the host read access to the private registry and configure `DEPLOY_KEY`, `KNOWN_HOSTS`, and `DEPLOY_TARGET` in each GitHub environment. Run `deploy/deploy.sh` with the release image repository and tag. It pulls and waits for healthy services.
5. On a fresh database, pass `BOOTSTRAP_EMAIL`, `BOOTSTRAP_NAME`, `BOOTSTRAP_PASSWORD`, and `BOOTSTRAP_ORG` as runtime environment values to an isolated API invocation of `node apps/api/bootstrap.mjs`. Remove the one-time bootstrap password from the deployment environment afterwards.
6. Run `BASE_URL=https://your-domain bash deploy/smoke.sh`. Verify domain resolution, TLS and readiness from outside the host. Capture the serving version, request IDs and Compose status.

## Backup and monitoring

Run `bash deploy/backup.sh` through the host scheduler and copy encrypted backups with checksums to separate storage. Use `bash deploy/verify-restore.sh /path/to/archive.dump` to restore into a disposable database and record the reported counts. Run the restore drill periodically and before a disruptive migration. Back up the object store through provider versioning/replication and independently verify sample file restores. A database dump contains attachment metadata, so restore both stores to coordinated checkpoints.

Monitor proxy error rate and latency, the API's `/readyz`, worker health, outbox age and failed job count, PostgreSQL storage and backups, and provider delivery. API logs store correlation IDs, response codes, and response time. Keep `/metrics` private or scrape it from the internal network with `METRICS_TOKEN`. Avoid collecting session cookies, request bodies, and invitation links.

## Rollback

Record the previous known-good tag before deploying. Dispatch the production job again using that tag to roll back all three images together. Compare database migration compatibility before rolling back application code. If the release contains a breaking migration, use a forward fix or a controlled restore with explicit acceptance of the recovery point and subsequent data loss. Recheck readiness, authentication, a task read, worker backlog, and SMTP/S3 behavior after rollback.
