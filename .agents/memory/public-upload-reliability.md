---
name: Public upload retry safety
description: Why public upload retries use transactional locking and saved-receipt checks instead of a new unique constraint.
---

Preserve historical submissions when strengthening retry safety; serialize public inserts per assignment and normalized email rather than adding a unique constraint without an approved data-cleanup policy.

**Why:** historical duplicate assignment/email pairs already exist. Adding a unique index would require deciding which student records to remove or change. Retrying an upload after a lost response must not create more duplicates, but the existing records must remain intact.

**How to apply:** keep retries assignment-specific, confirm receipt from saved data after uncertain responses, and test simultaneous requests. Do not infer success from a failed status check or interpret every browser fetch failure as lost internet. A mobile document-provider file can also be unreadable.
