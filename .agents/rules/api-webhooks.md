---
trigger: glob
globs: "app/api/**, lib/**"
description: "Auth JWT, Bookshelf API, and Kindle email delivery guards."
---

- Validate payloads with Zod, enforce JWT auth checks on protected routes, and log failures via Pino.
