#!/bin/sh
set -e

# Fix permissions on config directory (mounted volume) as root
echo "Fixing config directory permissions..."
chown -R nextjs:nodejs /app/config

# Keep the supplementary groups Docker grants via `group_add` (e.g. read access
# to a 640/660 eBook library for Send to Kindle). `gosu nextjs` rebuilds the
# group list from /etc/group, so a gid that only exists through `group_add` is
# dropped. Make nextjs a real member of each such gid so gosu keeps it.
for gid in $(id -G); do
  [ "$gid" -eq 0 ] && continue
  group_name=$(getent group "$gid" | cut -d: -f1)
  if [ -z "$group_name" ]; then
    group_name="hostgid$gid"
    addgroup --system --gid "$gid" "$group_name" >/dev/null
  fi
  adduser nextjs "$group_name" >/dev/null
  echo "Granted nextjs supplementary group $group_name ($gid)"
done

# Switch to nextjs user and sync database schema
echo "Syncing database schema as nextjs user..."
gosu nextjs ./node_modules/.bin/tsx lib/db/migrate-startup.ts || {
  echo "Error: Database schema migration failed."
  exit 1
}

echo "Starting application as nextjs user..."
exec gosu nextjs node server.js
