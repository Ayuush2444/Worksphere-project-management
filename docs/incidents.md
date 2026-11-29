# Incident drills

| Drill | Detection | Recovery and verification |
| --- | --- | --- |
| Database latency or timeout | Readiness returns 503. Request logs retain a correlation ID and omit database details from the response. | Confirm connection reachability, utilization, and blocked queries. Remove the injected latency, check readiness and repeat a task read. The API suite injects SQLSTATE 57014 and checks both response and request ID. |
| Redis outage | Worker health fails and relay logs a dependency failure. Pending outbox entries remain in PostgreSQL. | Bring Redis up and restart the worker if needed. Run the container drill in `tests/queue-incident.sh` and verify one inbox row for its event key. |
| Duplicate job | Multiple executions try the same job ID and recovery number. | The database locks the outbox row, records one notification, and marks completion in the same transaction. The API suite repeats each of two notification jobs eight times. |
| External mail failure | Worker logs a failed delivery and records a recoverable failed job. | Check provider delivery logs for the stable Message-ID, fix the provider configuration, then retry as owner if the email was not accepted. The API suite verifies retry authorization and reconciling the new job generation. |
| Stale task updates | One editor receives 409 and can reload the latest version. | Reload, compare, and re-apply any intended change. The native PostgreSQL suite races 20 updates and verifies one committed version and one matching audit entry. |
| Cross-tenant access | API returns 404 for a tenant and IDs outside the actor's membership; constraint checks reject incorrect links. | Compare request IDs and access context, confirm tenant predicates and composite constraints, and rerun the boundary tests. |

The automated drills exercise application failure handling using synthetic data. The container drill, staging/production monitoring, backup/restore timing, and live provider delivery evidence are tracked in the assessment evidence status.
