# Native single-host deploy (systemd + host Caddy)

This is a no-Docker topology for a small Ubuntu 24.04 box that already runs Caddy and other
sites. Kismet runs as native services: PostgreSQL, Redis, the API (Fastify + Socket.IO),
static member and admin bundles served by the host Caddy, and coturn for relay-only calls.
The API, web and admin bundles are built off-host (CI or a dev machine) so the small server
never runs a full monorepo build.

## Layout

| Path                             | Contents                                                          |
| -------------------------------- | ----------------------------------------------------------------- |
| `/opt/kismet`                    | API bundle (`dist/`), SQL migrations, production `node_modules`   |
| `/var/www/kismet/web`            | Member app static build                                           |
| `/var/www/kismet/web/admin`      | Admin console build (Vite `base: /admin/`)                        |
| `/etc/kismet/kismet.env`         | Root-only (`0600`) production environment                         |
| `/var/lib/kismet/uploads`        | Avatar uploads (owned by user `kismet`)                           |
| `/etc/turnserver.conf`           | coturn config, from `turnserver.conf.example`                     |
| `/etc/caddy/Caddyfile`           | Host Caddy; add the block from `kismet.caddy`                     |
| `/opt/kismet/seed-interests.sql` | Interest catalogue rows (subset of `db:seed` safe for production) |

## Steps

1. DNS: add an A record for the Kismet hostname pointing at the server. Open
   `22/tcp`, `80/tcp`, `443/tcp` (and `443/udp` if HTTP/3 is used), `3478/tcp`,
   `3478/udp`, `49160:49200/udp` and, if TURN over TLS is enabled, `8443/tcp` in the host
   firewall and any provider firewall.
2. Packages:

   ```bash
   apt-get update
   apt-get install -y postgresql redis-server coturn curl ca-certificates gnupg
   curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
   apt-get install -y nodejs
   ```

3. Users and directories:

   ```bash
   useradd --system --home-dir /opt/kismet --shell /usr/sbin/nologin --no-create-home kismet
   install -d -m 700 /etc/kismet
   install -d -m 755 /opt/kismet
   install -d -m 750 -o kismet -g kismet /var/lib/kismet /var/lib/kismet/uploads
   ```

4. Database and Redis: create the `kismet` role and database with a generated password, set
   `requirepass` in `/etc/redis/redis.conf` (loopback only, the default bind is fine), restart
   Redis, and point `DATABASE_URL` / `REDIS_URL` at `127.0.0.1`.
5. Environment: start from `.env.production.example`, write
   `/etc/kismet/kismet.env` (`chmod 600`, owner root), and set at least:
   `NODE_ENV=production`, `API_HOST=127.0.0.1`, `APP_PUBLIC_URL=https://<host>`,
   `CORS_ORIGINS=https://<host>`, `TRUST_PROXY=true`,
   `MIGRATIONS_FOLDER=/opt/kismet/migrations`, `UPLOAD_DIR=/var/lib/kismet/uploads`,
   `DB_POOL_MAX=5`, `EMAIL_TRANSPORT=smtp` with `EMAIL_FROM` and `EMAIL_SMTP_URL`,
   `ICE_TRANSPORT_POLICY=relay` with `STUN_URLS`, `TURN_URLS`, `TURN_STATIC_AUTH_SECRET`,
   `LIVEKIT_ENABLED=false`, and fresh random values for `POSTGRES_PASSWORD`,
   `REDIS_PASSWORD`, `IP_HASH_SECRET` (32+ bytes), `METRICS_TOKEN`,
   `TURN_STATIC_AUTH_SECRET`. Secret values never go in git or logs.
   Quote values that contain spaces (`RATE_LIMIT_WINDOW="1 minute"`,
   `AUTH_RATE_LIMIT_WINDOW="15 minutes"`, `EMAIL_FROM="Kismet <hello@example.com>"`) so
   both systemd and shell sourcing parse them.
6. SMTP notes: a verified Resend sender works with `EMAIL_SMTP_URL` set to
   `smtp://resend:<url-encoded-api-key>@smtp.resend.com:2587` (STARTTLS) or
   `smtps://resend:<url-encoded-api-key>@smtp.resend.com:465` when port 465 is reachable.
   Some hosts block 25/465/587; Resend's 2465/2587 ports still work. URL-encode the key.
7. Build off-host:

   ```bash
   npm ci
   npm run build -w @kismet/api
   VITE_API_URL='' VITE_WS_URL='/socket.io' VITE_APP_VERSION=0.10.0 npm run build -w @kismet/web
   VITE_API_URL='' VITE_WS_URL='/socket.io' VITE_APP_VERSION=0.10.0 npm run build -w @kismet/admin
   ```

   The API bundle externalizes its third-party dependencies. Stage a small runtime
   `package.json` with the third-party dependencies from `apps/api/package.json` plus
   `@node-rs/argon2` (used through `@kismet/auth`), run `npm install --omit=dev`, then ship
   `dist/`, `migrations/`, `package.json` and `node_modules/` to `/opt/kismet`. Ship
   `apps/web/dist/*` to `/var/www/kismet/web/` and `apps/admin/dist/*` to
   `/var/www/kismet/web/admin/`.

8. Migrate once with the environment loaded, seed the interest catalogue, then install the
   units. Onboarding requires at least one interest, and an empty `interests` table blocks
   every new account; ship `infra/native/seed-interests.sql` to `/opt/kismet/` and load it.
   Do not run the repo's demo seed (`db:seed`) in production: it also creates demo member and
   staff accounts.

   ```bash
   set -a; . /etc/kismet/kismet.env; set +a
   runuser -m -u kismet -- node /opt/kismet/dist/migrate-cli.js
   psql "$DATABASE_URL" -f /opt/kismet/seed-interests.sql
   cp infra/native/kismet-api.service infra/native/kismet-cleanup.service \
      infra/native/kismet-cleanup.timer /etc/systemd/system/
   systemctl daemon-reload
   systemctl enable --now kismet-api.service kismet-cleanup.timer
   ```

9. TURN: copy `turnserver.conf.example` to `/etc/turnserver.conf`, fill the realm, public IP
   and the same secret as `TURN_STATIC_AUTH_SECRET`, then
   `chown root:turnserver /etc/turnserver.conf && chmod 640 /etc/turnserver.conf &&
   systemctl restart coturn`. `TURN_URLS` should list the public IP or hostname on port 3478
   over `udp` and `tcp`. If some clients sit on networks that block 3478, also enable TURN
   over TLS on 8443: copy the certificate for the TURN hostname to `/etc/turn-tls/` (owned by
   `root:turnserver`, mode 750 for the directory and 640 for the key), uncomment
   `tls-listening-port`, `cert` and `pkey` in `/etc/turnserver.conf`, open `8443/tcp`, and add
   `turns:<host>:8443?transport=tcp` to `TURN_URLS`.
10. Caddy: back up `/etc/caddy/Caddyfile`, append the block from `kismet.caddy`, run
    `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`, then
    `systemctl reload caddy` (never restart unless needed). Caddy obtains the certificate on
    the first request after DNS resolves; reload again after DNS changes. Confirm existing
    sites still answer after every change.
11. Verify:

    ```bash
    curl -fsS https://<host>/healthz
    curl -fsS https://<host>/readyz
    curl -fsS https://<host>/api/v1/health
    curl -fsS -o /dev/null -w '%{http_code}\n' https://<host>/admin/
    systemctl is-enabled kismet-api kismet-cleanup.timer postgresql redis-server caddy coturn
    ```

    Service restarts (`systemctl restart kismet-api`) and a reboot bring everything back
    because every unit is enabled for `multi-user.target` / `timers.target`.

## Security notes

- Keep `/etc/kismet/kismet.env` and `/etc/turnserver.conf` at `0600`/`0640`; never commit
  secret values, SSH keys or `.env` files.
- PostgreSQL and Redis listen on loopback only; the API binds `127.0.0.1:4000` and Caddy is
  the only public entry point.
- `/metrics` is not routed by the public Caddy block; scrape it on loopback with
  `METRICS_TOKEN`.
- Admin console is served under `/admin/` on the same hostname; restrict it at the edge or
  with an identity-aware proxy for a public launch.
