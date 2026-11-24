---
name: Submission processing and Autoscale lifecycle
description: Why receipt durability is separate from continuously running extraction and grading.
---

Keep receipt durability independent of running background work, and keep original
uploads after extraction and grading. An acknowledgement must mean the original
and recoverable work state have committed together.

**Why:** even small images can require slow external extraction. Autoscale can
stop an instance after the upload response or scale to zero while idle; in-memory
timers, locks, and post-response promises cannot guarantee completion. Deleting
originals after extraction also breaks instructor downloads.

**How to apply:** use database claims with expiring ownership and fenced writes,
checkpoint extraction separately from grading, and retain originals on errors.
Treat startup scans as recovery, not a guarantee of processing while scaled to
zero. A wall-clock grading deadline during zero web traffic requires a separate
always-on or scheduled execution decision; do not silently change deployment
type or claim an in-process timer provides that guarantee.
