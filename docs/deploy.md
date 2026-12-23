# Running RM Live in production

This is how live.axti.me is set up and moved over from the old site (L10). Files referred to are in [`deploy/`](../deploy).

## What it needs
- **A Linux server** (Ubuntu 24.04 LTS or similar) with Node 26. One small machine is enough: the load test in [load-test.md](load-test.md) shows the headroom.
- **A way in from the internet**, one of:
  - **Cloudflare Tunnel** (how live.axti.me runs): `cloudflared` on the server opens an outbound link to Cloudflare, which serves HTTPS for `axti.me` and `*.axti.me` with its free certificate. The server opens no web ports. Needs the domain's DNS on Cloudflare. See [Behind Cloudflare](#behind-cloudflare).
  - **Caddy** built with the DNS module for wherever `axti.me`'s DNS is hosted, for a wildcard Let's Encrypt certificate. The Caddyfile assumes Cloudflare (`caddy-dns/cloudflare`); get a build from Caddy's download page with that module ticked, or use `xcaddy`. See [Behind Caddy](#behind-caddy).
- **A private bucket** for files: Cloudflare R2 or AWS S3. Posted results, cloud backups, the nightly database copies and photo backups from RM (originals, L21; 100 GB per club by default, `RMLIVE_PHOTO_BACKUP_QUOTA_GB`) go there, all but posted results encrypted with the backup key. For R2, put its access key in `RMLIVE_STORAGE_ACCESS_KEY_ID` and `RMLIVE_STORAGE_SECRET_ACCESS_KEY`; the `AWS_*` variables are then only for SES mail.
- **A public bucket for photos** (Cloudflare R2, L18): RM sends approved event photos here, under random names, and anyone can view them. Give it a custom domain, `photos.axti.me` (R2 → the bucket → Settings → Custom Domains), and set `RMLIVE_PHOTOS_BUCKET` and `RMLIVE_PHOTOS_URL=https://photos.axti.me`; the same R2 access key works if it can write both buckets. Keep it separate from the private bucket: nothing else may go in it. Without it, live tells RM it takes no photos.
- **Amazon SES** for email, with the domain verified (DKIM, SPF and DMARC records) and production access, so mail can go to any address.
- **DNS**: `live.axti.me` and `*.axti.me` pointing at the tunnel (Cloudflare) or at the server (Caddy, plus an API token that can edit the zone, for the wildcard certificate).

## Install
1. Make the user and folders:
   ```bash
   sudo useradd --system --home /var/lib/rmlive --shell /usr/sbin/nologin rmlive
   sudo mkdir -p /opt/rmlive /var/lib/rmlive /etc/rmlive
   sudo chown rmlive:rmlive /var/lib/rmlive && sudo chmod 700 /var/lib/rmlive
   ```
2. Get the code at a release tag and build it:
   ```bash
   sudo git clone https://github.com/AXtime/rm-live /opt/rmlive/app
   cd /opt/rmlive/app && sudo git checkout <tag>
   sudo npm ci && sudo npm run build
   ```
3. Settings: copy `deploy/env.example` to `/etc/rmlive/env`, fill it in, and `sudo chmod 600 /etc/rmlive/env`.
   - Make the backup key with `openssl rand -base64 32`.
   - **Keep a copy of the key off the server**, in a password manager. Without it, no cloud backup and no database copy can be read.
   - Notifications for followed drivers (web push) need a VAPID key pair: run `npm run push:keys` once (on any computer with the code), and put `publicKey` in `RMLIVE_VAPID_PUBLIC_KEY` and `privateKey` in `RMLIVE_VAPID_PRIVATE_KEY`. Keep a copy with the backup key. Never change them once people follow drivers: every browser's subscription is tied to the public key, so a new pair silently ends them all (people have to tap Notify me again). With the two left empty the server starts without notifications and logs a warning. Push goes straight to each browser's push service (Google, Apple, Mozilla, Microsoft), so there's no account to set up; the server needs outbound HTTPS to them.
   - Turnstile (the check that a person, not a script, is sending the sign-up, log in, reset, claim and invitation forms): in the Cloudflare dashboard, Turnstile → Add widget, hostname `axti.me` (it covers every club address), mode Managed. Put its site key in `RMLIVE_TURNSTILE_SITE_KEY` and its secret in `RMLIVE_TURNSTILE_SECRET`. The server asks `challenges.cloudflare.com` about each answer (outbound HTTPS); if Cloudflare is down (no answer, a 5xx or its own internal error) it lets the form through and logs a warning, so an outage at Cloudflare doesn't lock anyone out, and the rate limits still hold. A browser that can't load Turnstile (blocked by a privacy extension or a filter) can't send these forms; the form says to allow `challenges.cloudflare.com` or try another browser. Left empty, the forms have no such check.
4. Start it:
   ```bash
   sudo cp deploy/rmlive.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now rmlive
   ```
   Then check `journalctl -u rmlive` and `/var/lib/rmlive/logs/rmlive.log`.
5. Put it on the internet: [behind Cloudflare](#behind-cloudflare) or [behind Caddy](#behind-caddy), below.
6. The first site admin. Do this straight after the first start, before importing the old site's data and before telling clubs it's up: until there's a site admin, nobody is told about clubs waiting for approval or a failed nightly copy, and the server logs a warning on start and every night.
   - Run `sudo systemd-run --pty --wait --collect -p User=rmlive -p EnvironmentFile=/etc/rmlive/env -p WorkingDirectory=/opt/rmlive/app npm run db -- site-admin you@example.com --name "Your Name"`. systemd reads the env file the same way the service does.
   - If the address has no account yet (or hasn't confirmed its email), the command prints a link to set its password. Open it within an hour; it works once, and setting the password confirms the address and makes the account a site admin, so SES doesn't need to reach you yet. Until then the account isn't a site admin, so a mistyped address does no harm; `--remove` cancels an unused link. Anyone with the link can set the password, so don't paste it anywhere. Run the command again for a new one.
   - If you've already signed up and confirmed your email, the command just makes you a site admin.
   - Use your own new account, not one brought over from the old site. The import never makes anyone a site admin, whatever they were on the old site, and the command refuses an old-site account that hasn't been taken back. If the import already ran and has your address, take that account back with Forgot password on the login page first; it then works with the command.
   - After that, site admins add others on the site admin page. Keep at least two, so one can undo the other's mistakes (site admins can't change their own account).
   - `npm run db -- site-admins` lists them. If nobody can log in, `npm run db -- site-admin <email> --remove` takes the flag off an account, and the command above makes a new one. Both are in the history as "command line".

## Behind Cloudflare
live.axti.me runs this way. Visitors reach the server only through Cloudflare, so its firewall allows SSH and nothing else, and Caddy isn't needed. Cloudflare's free Universal SSL certificate covers `axti.me` and `*.axti.me`. It covers one level only, so `club.axti.me` works and `club.test.axti.me` doesn't.

1. **The tunnel.** In the Cloudflare dashboard, Zero Trust → Networks → Tunnels → Create a tunnel (Cloudflared). Run the install command it shows on the server: it installs `cloudflared` as a service with the tunnel's token. Then add two public hostnames, `live.axti.me` and `*.axti.me`, both to `http://127.0.0.1:3000`.
   - If the dashboard won't take `*` as a subdomain, add a proxied `CNAME` record named `*` pointing at `<tunnel id>.cfargotunnel.com` yourself, and manage the tunnel from the server with [`deploy/cloudflared.yml`](../deploy/cloudflared.yml) instead.
   - Names with their own DNS records (`docs`, `www`, `photos`, `demo`, the bare `axti.me`) aren't affected by the `*` record.
2. **HTTPS settings** (SSL/TLS in the dashboard):
   - Set the encryption mode to Full (strict).
   - Turn **Always Use HTTPS off**, and leave Cloudflare's HSTS setting off. Both cover every name in the zone, and RM 2.3 sends to `http://live.axti.me` and can't follow a redirect (SEC-04). It can't use HTTPS either: its Node 0.10 doesn't trust the Let's Encrypt certificates Cloudflare issues (tested 2026-12-15). The rules below do the same job with an exception for RM 2.3.
3. **Rules** (Rules → Overview; the Free plan has room for all of them):
   - **Redirect Rule**, "Redirect from HTTP to HTTPS", with this filter (Edit expression), a dynamic target `concat("https://", http.host, http.request.uri.path)`, status 308, and Preserve query string ticked:
     ```
     not ssl and not (http.host eq "live.axti.me" and (http.request.uri.path in {"/api/olr" "/api/results" "/api/backup" "/api/version/latest" "/api/upgrade"} or starts_with(http.request.uri.path, "/api/result/") or starts_with(http.request.uri.path, "/api/backup/")))
     ```
     These are the same RM 2.3 paths as in `deploy/Caddyfile`. The rule covers the whole zone, so the public site and docs keep their redirect to HTTPS.
   - **Response Header Transform Rule**: set `Strict-Transport-Security` to `max-age=31536000` when
     ```
     http.host wildcard "*.axti.me" and not http.host in {"live.axti.me" "docs.axti.me" "photos.axti.me" "demo.axti.me"}
     ```
     Club addresses get HSTS; `live.axti.me` never does, and never add `includeSubDomains`.
   - **Cache Rule**: Bypass cache when `starts_with(http.request.uri.path, "/api/") or starts_with(http.request.uri.path, "/socket.io/")`.
4. **Let RM through.** Leave Bot Fight Mode and "I'm Under Attack" off: they challenge callers that aren't browsers, which blocks RM's sync. If you add a WAF rule later, skip it for `/api/*`.
5. **Check:** `https://live.axti.me/api/v1/health` answers 200, `http://live.axti.me/api/version/latest` answers without a redirect, and `http://<a club>.axti.me` redirects to HTTPS.

Good to know:
- `cloudflared` connects from `127.0.0.1` and Cloudflare puts the visitor's address last in `X-Forwarded-For`, so `RMLIVE_TRUST_PROXY=true` gives the rate limits each visitor, as with Caddy.
- Cloudflare refuses request bodies over 100 MB on its Free and Pro plans. RM Live's largest upload, an RM 3 backup, is capped at 95 MB to stay under it.
- WebSockets pass through on every plan. If Cloudflare drops a connection, pages reconnect on their own.
- Cloudflare sees each request, including RM 2.3's `?cloudkey=`. RM 2.3 already sends it over plain HTTP, and the Free plan keeps no request logs.
- The nightly certificate check sees Cloudflare's certificate, which Cloudflare renews.

## Behind Caddy
Use this when the domain's DNS isn't on Cloudflare, or you'd rather not send traffic through Cloudflare.

- Copy `deploy/Caddyfile` to `/etc/caddy/Caddyfile`.
- Give Caddy `ACME_EMAIL`, `RMLIVE_BASE_DOMAIN` and `CLOUDFLARE_API_TOKEN`, for example with `sudo systemctl edit caddy`:
  ```
  [Service]
  EnvironmentFile=/etc/caddy/env
  ```
- Then `sudo systemctl reload caddy`.

Open ports 80 and 443 in the server's firewall.

## Updating
```bash
cd /opt/rmlive/app && sudo git fetch && sudo git checkout <new tag>
sudo npm ci && sudo npm run build && sudo systemctl restart rmlive
```
- Migrations run on start. A restart drops live viewers for a moment, and their pages reconnect on their own.
- Check what's new before updating: the CHANGELOG, and the entries in `changelog.d/` for changes not yet under a version (`npm run changelog` shows them together).
- The version (on `/api/v1/health`, the footer and the site admin Overview) is read from the checkout when the server starts, like `0.1.0+412.abc1234`: the package version, then the number of commits and the commit id. Every merge to main raises the number, so after a `git pull` or `git checkout` and a restart you can tell the new code is running without anyone bumping `package.json`. Without `.git` or `git` it's just the package version. The footer's version links to that commit on GitHub, and the Overview's **Compare with main** opens what `main` has that the server doesn't run yet.

## What runs by itself
- **Every night at 10:00 UTC**, with `storage` set to `s3`:
  - The database is copied, compressed and encrypted with the backup key, to `db/rmlive-YYYY-MM-DD.db.gz.rmlb` in the bucket.
  - Copies are kept for 30 days. Copies made on the 1st of a month are kept for a year.
  - The same job checks the certificate on `live.<domain>`.
  - It also removes files that a club deletion or merge couldn't remove at the time.
  - If the copy fails, files can't be removed, or the certificate has fewer than 14 days left, every site admin is emailed.
- **Every hour**, expired sessions and old email links are removed, and so are notification follows of events more than a week old and browsers with no follows unused for 30 days.
- **Logs** rotate by size in `/var/lib/rmlive/logs`.
- **From outside:** point an uptime monitor at `https://live.axti.me/api/v1/health`. It answers 200 with the version and database state. Nothing on the server can tell you it's down.

## Restoring the database
1. Fetch a copy:
   ```bash
   sudo systemd-run --pty --wait --collect -p User=rmlive -p EnvironmentFile=/etc/rmlive/env -p WorkingDirectory=/opt/rmlive/app npm run db -- fetch 2027-04-11 /tmp/rmlive.db
   ```
2. Stop the service:
   ```bash
   sudo systemctl stop rmlive
   ```
3. Move the current database aside. Move `rmlive.db`, `rmlive.db-wal` and `rmlive.db-shm` out of `/var/lib/rmlive`; keep them until you're sure.
4. Put the copy in place and start the service:
   ```bash
   sudo install -o rmlive -g rmlive -m 600 /tmp/rmlive.db /var/lib/rmlive/rmlive.db
   sudo systemctl start rmlive
   ```

What you lose: anything since the copy was made. RM 3 sends whole events again when the server asks, so live results catch up the next time RM sends. Backups and posted results made since then are still in the bucket, but they aren't listed.

## Going live
The old site is no longer running, so there's nothing to switch over from: the new server is set up on its real names (`live.axti.me`, `*.axti.me`, `RMLIVE_BASE_DOMAIN=axti.me`) from the start. Don't use a temporary name like `new.axti.me`: its clubs would be `club.new.axti.me`, two levels deep, which Cloudflare's free certificate doesn't cover. Clubs running RM 2.3 start working again as soon as it's up, because RM 2.3's key, API and plain-HTTP address all carry over.

1. **Set up and check** (install above, including the first site admin, step 6)
   - Check that `https://live.axti.me/api/v1/health` is fine and that `http://live.axti.me/api/version/latest` answers without a redirect.
   - Register a test club, send from RM 3 and RM 2.3, and check backups and posted results.
   - Run the load test against it (see [load-test.md](load-test.md)).
2. **Bring the old data across** (after the first site admin exists)
   - Import the old site's database: L11.
   - Then import the old backups (L7): copy the old bucket down with `aws s3 sync s3://axtime-backups <folder>` and run `npm run import:old-backups -- <folder>` on the server the same way, dry run first. Each backup goes straight to its waiting club, matched by the cloud key inside. The real bucket (1,216 zips, 1.6 GB) took a few seconds.
3. **After**
   - Watch the logs for a day.
   - Delete the test club.

## Importing the old site's database (L11)
The 2020 copy of the old site's database (a `mongodump` folder) holds real accounts and plaintext cloud keys. It never goes in git or the bucket, and is deleted from the server after the import.

1. Copy only the six files the import reads, from the Mac to the server:
   ```bash
   cd <dump folder>
   scp clubs.bson events.bson participants.bson runs.bson resultfiles.bson users.bson you@server:/tmp/old-site/
   ```
2. Let the service user read them:
   ```bash
   sudo chown -R rmlive: /tmp/old-site && sudo chmod -R go-rwx /tmp/old-site
   ```
3. Dry run, with the service's settings (it only reads the live database and stores no files):
   ```bash
   sudo systemd-run --pty --wait --collect -p User=rmlive -p EnvironmentFile=/etc/rmlive/env -p WorkingDirectory=/opt/rmlive/app npm run import:old-site -- /tmp/old-site --dry-run
   ```
4. If the counts look right, run the same command without `--dry-run`. It writes to the live database and the bucket. Running it again only adds what's new.
5. Delete the copy: `sudo rm -rf /tmp/old-site`. Keep the original only somewhere private, off the server.

## Before launch: the old site's credentials (SEC-01)
The old site's code held live credentials. Before going live, Chris needs to:
- Rotate or delete every AWS access key it used, and the SES SMTP user.
- Delete the Facebook and Twitter app secrets, and close the Clickatell account.
- Check that the old repository and its history are private.

None of these are used by the new site.
