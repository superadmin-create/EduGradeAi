---
name: Which database the app actually uses
description: DATABASE_URL is environment-bound (dev vs prod); the NEON_DATABASE_URL secret is a fixed pointer to the production database and is readable from development.
---

The server connects using `DATABASE_URL`. That variable is **environment-bound**: in the
workspace it resolves to the development database, and the published app resolves it to the
production database. `server/db.ts` is therefore correct as written and needs no change.

A second secret, `NEON_DATABASE_URL`, is **not** read anywhere in the application code. It is
a fixed pointer to the **production** database, and it is present in the development
environment too.

**Why this matters:** the two databases hold similar-looking but different data — production
carries roughly a thousand-plus extra submissions and a longer assignment list, and keeps
receiving writes while the dev copy goes stale for weeks. Diagnostic queries once run against
`NEON_DATABASE_URL` reported counts that disagreed with what the app saw, producing two wrong
diagnoses in a row: a feature was declared "not saving anything" when it was in fact writing
correctly to the dev database.

The deeper hazard is not the confusing read. Because this secret is a production pointer
exposed in development, any code that ever reads it would make development traffic read and
write **live production data**, with no environment guard to stop it.

**How to apply:**
- To verify data the app wrote, query through the app's own storage/db layer, or use the
  database tooling's explicit `environment: "development" | "production"` selector. Do not
  hand-roll a connection from whichever connection-string secret happens to be present.
- Never wire `NEON_DATABASE_URL` into application code. If a genuine need for direct
  production access appears, use the read-only production query path rather than this secret.
- Do not assume the dev and prod databases agree. Confirm which one a row count came from
  before drawing a conclusion from it.
