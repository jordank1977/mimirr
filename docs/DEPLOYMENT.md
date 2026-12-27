# Mimirr Production Deployment Guide

This guide covers deploying Mimirr to production using Docker.

## Prerequisites

- Docker Engine 20.10+
- Docker Compose 2.0+ (optional, but recommended)
- 1GB+ RAM
- 10GB+ disk space for database and logs

## Quick Start (Docker Compose)

### 1. Prepare Environment

```bash
# Clone the repository
git clone <repository-url>
cd mimirr

# Copy environment template
cp .env.example .env

# Edit .env with your production values
nano .env
```

### 2. Optional Configuration

**All configuration is optional!** Mimirr uses sensible defaults.

### 3. Deploy

```bash
# Start the container
docker-compose up -d

# View logs
docker-compose logs -f

# Check health
curl http://localhost:8788/api/health
```

The application will be available at `http://localhost:8788`

### 4. First-Time Setup

1. Navigate to `http://localhost:8788`
2. Complete the setup wizard to create your administrator account
3. Configure Bookshelf integration in Settings → Bookshelf (eBooks) and/or Settings → Bookshelf (Audiobooks)

## Optional: Send to Kindle Setup

### 1. Read-Only eBook Library Mount (`:ro`) & Group Permissions

Bookshelf's API v1 does not expose an HTTP endpoint for downloading eBook files. Instead, Mimirr reads your eBook files directly from a strictly read-only (`:ro`) bind mount and executes all format conversions, EPUB repairs, cover injections, and image compression non-destructively in memory or ephemeral `/tmp` directories.

In `docker-compose.yml`, mount your Bookshelf eBook root directory as `:ro`:

```yaml
services:
  mimirr:
    volumes:
      - mimirr-data:/app/config
      - /path/to/ebooks:/books:ro
    # If Bookshelf writes files as 1000:1000 with umask 027 (chmod 640/750),
    # grant Mimirr's runtime user (nextjs, uid=1001) supplementary group read access:
    group_add:
      - "1000"
```

> **Note:** `scripts/docker-entrypoint.sh` only `chown`s `/app/config` and never modifies permissions on mounted media volumes, so `:ro` mounts remain untouched.
>
> The entrypoint switches to `nextjs` with `gosu`, which rebuilds the group list from the container's `/etc/group`. To keep the `group_add` gids, the entrypoint first adds `nextjs` to each of them (creating a `hostgid<gid>` group if the image has none). Verify with `docker exec mimirr grep Groups /proc/1/status`, which should list your gid.

Once running, open **Settings → Kindle** and configure **Bookshelf (eBooks) Path Prefix** (the path as seen inside Bookshelf) to map to **Mimirr Local Mount Path** (`/books`).

### 2. SMTP & Gmail `Sent Mail` Auto-Delete Filter

- **Gmail SMTP**: Requires 2-Step Verification and a 16-character App Password (`smtp.gmail.com`, port `587` with STARTTLS or `465` with implicit SSL/TLS).
- **SPF/DKIM Alignment & Amazon Whitelist**: Set **From Email** to match your authenticated SMTP identity, and add it to *Amazon → Manage Your Content and Devices → Preferences → Personal Document Settings → Approved Personal Document E-mail List* (supports both `@kindle.com` and `@free.kindle.com` recipient addresses).
- **Prevent Gmail Quota Exhaustion**: Gmail saves every outbound eBook attachment in `Sent Mail` against your 15 GB Google storage quota. Create a Gmail filter matching `from:me to:kindle.com has:attachment` (or `from:me has:attachment`) with the action **Delete it** so delivered attachments do not accumulate.

## Manual Docker Deployment

### Build Image

```bash
docker build -t mimirr:latest .
```

### Run Container

```bash
docker run -d \
  --name mimirr \
  -p 8788:8788 \
  -v mimirr-data:/app/config \
  --restart unless-stopped \
  mimirr:latest
```

**Note:** No environment variables required! Use the setup wizard on first access.

### Create Volume (if not auto-created)

```bash
docker volume create mimirr-data
```

## Reverse Proxy Setup

### Nginx

```nginx
server {
    listen 80;
    server_name mimirr.yourdomain.com;

    # Redirect to HTTPS
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name mimirr.yourdomain.com;

    # SSL certificates (use Let's Encrypt)
    ssl_certificate /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;

    location / {
        proxy_pass http://localhost:8788;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

### Traefik (docker-compose.yml)

```yaml
version: '3.8'

services:
  mimirr:
    build: .
    container_name: mimirr
    volumes:
      - mimirr-data:/app/config
    environment:
      - DEFAULT_ADMIN_USERNAME=${DEFAULT_ADMIN_USERNAME}
      - DEFAULT_ADMIN_PASSWORD=${DEFAULT_ADMIN_PASSWORD}
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.mimirr.rule=Host(`mimirr.yourdomain.com`)"
      - "traefik.http.routers.mimirr.entrypoints=websecure"
      - "traefik.http.routers.mimirr.tls.certresolver=letsencrypt"
      - "traefik.http.services.mimirr.loadbalancer.server.port=8788"
    networks:
      - traefik
    restart: unless-stopped

volumes:
  mimirr-data:

networks:
  traefik:
    external: true
```

### Caddy (Caddyfile)

```
mimirr.yourdomain.com {
    reverse_proxy localhost:8788
}
```

## Database Backup

Back up the whole `mimirr-data` volume, not only `db.sqlite`. Mimirr encrypts saved passwords and API keys with the key file `config/encryption.key`. A database restored without that file cannot read them, so you must re-enter the Bookshelf, Kindle, BookLore, and Audiobookshelf credentials.

### Backup SQLite Database

```bash
# Stop the container
docker-compose down

# Backup the volume
docker run --rm -v mimirr-data:/data -v $(pwd):/backup alpine tar czf /backup/mimirr-backup-$(date +%Y%m%d).tar.gz -C /data .

# Restart the container
docker-compose up -d
```

### Automated Backup Script

```bash
#!/bin/bash
# backup-mimirr.sh

BACKUP_DIR="/backups/mimirr"
DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="mimirr-backup-$DATE.tar.gz"

mkdir -p $BACKUP_DIR

docker run --rm \
  -v mimirr-data:/data \
  -v $BACKUP_DIR:/backup \
  alpine tar czf /backup/$BACKUP_FILE -C /data .

# Keep only last 7 backups
find $BACKUP_DIR -name "mimirr-backup-*.tar.gz" -mtime +7 -delete

echo "Backup completed: $BACKUP_FILE"
```

Add to crontab for daily backups:
```bash
0 2 * * * /path/to/backup-mimirr.sh
```

### Restore from Backup

```bash
# Stop the container
docker-compose down

# Restore the backup
docker run --rm \
  -v mimirr-data:/data \
  -v $(pwd):/backup \
  alpine sh -c "rm -rf /data/* && tar xzf /backup/mimirr-backup-YYYYMMDD.tar.gz -C /data"

# Restart the container
docker-compose up -d
```

## Updates

### Update to Latest Version

```bash
# Pull latest code
git pull

# Rebuild and restart
docker-compose down
docker-compose build --no-cache
docker-compose up -d

# Verify health
docker-compose logs -f
curl http://localhost:8788/api/health
```

### Rollback

```bash
# View previous images
docker images | grep mimirr

# Tag current as rollback
docker tag mimirr:latest mimirr:rollback

# Stop and use previous version
docker-compose down
docker tag mimirr:previous mimirr:latest
docker-compose up -d
```

Builds from 2026-12-26 onward store the Bookshelf API keys encrypted. If you roll back to an older build, it cannot read them and Bookshelf returns HTTP 401. Re-enter both API keys under **Settings → Bookshelf** after the rollback.

## Monitoring

### View Logs

```bash
# All logs
docker-compose logs -f

# Last 100 lines
docker-compose logs --tail=100

# Specific service
docker-compose logs -f mimirr
```

### Health Check

```bash
# HTTP health check
curl http://localhost:8788/api/health

# Container health
docker inspect --format='{{.State.Health.Status}}' mimirr
```

### Resource Usage

```bash
# Container stats
docker stats mimirr

# Disk usage
docker system df
```

## Troubleshooting

### Container Won't Start

```bash
# Check logs
docker-compose logs

# Common issues:
# 1. Port 8788 already in use
sudo lsof -i :8788
# Kill the process or change port in docker-compose.yml

# 2. Permission issues with volume
docker-compose down
docker volume rm mimirr-data
docker-compose up -d
```

### Database Corruption

```bash
# Stop container
docker-compose down

# Access volume
docker run --rm -it -v mimirr-data:/data alpine sh

# Check database integrity
cd /data
apk add sqlite
sqlite3 db.sqlite "PRAGMA integrity_check;"

# Exit and restart
exit
docker-compose up -d
```

### Performance Issues

```bash
# Increase container resources
docker update --memory=2g --cpus=2 mimirr

# Or in docker-compose.yml:
deploy:
  resources:
    limits:
      cpus: '2.0'
      memory: 2G
```

### Troubleshooting & Emergency Access

If you have lost access to your admin account and are unable to recover it through normal means, you can execute the emergency password reset utility directly in the container environment or on the host machine.

To reset the admin password, execute the following command:

```bash
ADMIN_PASSWORD=your_new_password npm run db:reset-admin
```

If your admin username is not `admin`, you can also pass `ADMIN_USERNAME` to specify the exact user account:

```bash
ADMIN_PASSWORD=your_new_password ADMIN_USERNAME=your_username npm run db:reset-admin
```

## Security Best Practices

1. **Change Default Credentials**: Immediately after first login
2. **Use HTTPS**: Always use reverse proxy with SSL/TLS
3. **Regular Updates**: Keep Docker and application updated
4. **Firewall**: Only expose port 8788 to reverse proxy
5. **Backups**: Automate daily database backups
6. **Environment Files**: Never commit `.env` to git
7. **User Permissions**: Run as non-root (already configured)
8. **Volume Permissions**: Ensure proper ownership
9. **Security Headers**: Configure in reverse proxy

## Production Checklist

- [ ] Updated DEFAULT_ADMIN_PASSWORD
- [ ] Configured reverse proxy with HTTPS
- [ ] Set up automated backups
- [ ] Configured Bookshelf integration
- [ ] Tested health endpoint
- [ ] Verified database persistence
- [ ] Set up monitoring/logs
- [ ] Documented admin credentials securely
- [ ] Configured firewall rules
- [ ] Set up automatic updates (optional)
- [ ] Created disaster recovery plan

## Support

For issues and questions:
- Check logs: `docker-compose logs -f`
- Health endpoint: `http://localhost:8788/api/health`
- Database location: Docker volume `mimirr-data`
- Configuration: `.env` file and docker-compose.yml
