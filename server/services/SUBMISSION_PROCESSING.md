# Public submission durability

The upload handler validates access and file metadata, then commits the original
bytes and pending processing state together. A 201 confirms this commit, not
successful extraction, grading, or confirmation-email delivery. Retrying the same
assignment and normalized email cannot insert another row; historical duplicates
are left untouched.

The database is the queue. Workers claim one row with `FOR UPDATE SKIP LOCKED`,
a random ownership token, and a ten-minute lease. Extraction has a five-minute
deadline and grading a ninety-second deadline. Every write checks ownership and
lease expiry. A timed-out AI call may continue remotely, but cannot write a late
result. A killed process leaves a lease that another instance can reclaim.

Extracted content is checkpointed before grading. Retrying grading does not
extract the file again. Original bytes are never removed on success or failure.
Grading result, quota increment, and completion state commit atomically.
Temporary failures back off and stop after five attempts; failed rows retain an
explicit processing error and their downloadable original for instructor review.
Quota exhaustion defers grading without exhausting the failure budget.
Legacy Vision work and readable ungraded submissions are also claimed through
this queue, rather than processed by competing timer loops.

## Autoscale lifecycle

The existing deployment is Autoscale. Replit documents that it can scale to zero
when idle; timers and work launched after a response do **not** keep it alive.
Startup and periodic scans resume saved work whenever an instance is active.
After an interrupted claim, recovery can take up to the remaining ten-minute
lease plus the next scan. An idle, scaled-to-zero deployment cannot guarantee
an elapsed-time deadline for grading. This design guarantees saved receipt and
resumability, not continuous execution while no instance is running.

If grading must progress during zero web traffic, configure an always-on worker
or scheduled execution separately; do not rely on a public unauthenticated
queue-drain endpoint. No deployment settings are changed by this implementation.
See https://docs.replit.com/features/publishing/deployment-types .

Schema changes are additive and defined in `shared/schema.ts`. The existing
post-merge script applies development schema changes; production schema follows
the project's normal release process. There is no startup DDL.
