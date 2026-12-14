---
trigger: glob
globs: "lib/db/**, drizzle*, **/*.sql"
description: "Drizzle SQLite migration and query safety."
---

- Write additive Drizzle migrations only; use parameterized queries and preserve existing SQLite data.
