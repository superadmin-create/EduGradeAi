---
name: Dependency vulnerability fix approach
description: Durable lessons from resolving npm audit findings (not a changelog of specific versions)
---

`npm audit fix`/`--force` alone is unreliable here: it sometimes suggests downgrading a package (e.g. drizzle-kit) or jumping several majors on a package with many consumers (e.g. googleapis). Check each advisory's real fixed-version boundary and the app's actual usage of that API before deciding whether a bump is safe.

A package.json `overrides` entry is global across the whole tree. Before adding one for a deeply transitive vulnerable package, check `npm ls <pkg>` for every place it's pulled in — a version that's fine for one consumer's old major-version chain can silently downgrade or break a different consumer that needs a newer major (e.g. forcing an old `picomatch`/`brace-expansion` broke a newer `vite`/`minimatch` major that needed the new major line). After adding overrides, re-run `npm ls` on each overridden package to confirm every consumer still resolves a compatible version, not just that `npm audit` is clean.

When bumping a schema/validation library across a major version (e.g. zod v3→v4), check every adapter package that inspects its error shape (e.g. `@hookform/resolvers` reading `ZodError.errors` vs `.issues`) and bump those adapters too — `npm audit` passing doesn't mean the runtime behavior still matches.

`xlsx` (SheetJS) has no further fix on the npm registry for its known high-severity advisories; SheetJS publishes the fixed releases only via their own CDN. Install via `"xlsx": "https://cdn.sheetjs.com/xlsx-<version>/xlsx-<version>.tgz"` instead.

This sandbox's package firewall can outright block installing a specific version it flags as compromised/malicious (observed for a `vite` 5.x patch release), even when that version is the real latest fix upstream. Treat a blocked install as a signal to move to the next viable version/major line, not something to force through.
