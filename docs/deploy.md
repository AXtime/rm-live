# Running RM Live in production

This is how live.axti.me is set up and moved over from the old site (L10). Files referred to are in [`deploy/`](../deploy).

## What it needs
- **A Linux server** (Ubuntu 24.04 LTS or similar) with Node 24. One small machine is enough: the load test in [load-test.md](load-test.md) shows the headroom.
- **Caddy** built with the DNS module for wherever `axti.me`'s DNS is hosted. The Caddyfile assumes Cloudflare (`caddy-dns/cloudflare`); get a build from Caddy's download page with that module ticked, or use `xcaddy`.
- **A private bucket** for files: Cloudflare R2 or AWS S3. Posted results, cloud backups, the nightly database copies and photo backups from RM (originals, L21; 100 GB per club by default, `RMLIVE_PHOTO_BACKUP_QUOTA_GB`) go there, all but posted results encrypted with the backup key. For R2, put its access key in `RMLIVE_STORAGE_ACCESS_KEY_ID` and `RMLIVE_STORAGE_SECRET_ACCESS_KEY`; the `AWS_*` variables are then only for SES mail.
- **A public bucket for photos** (Cloudflare R2, L18): RM sends approved event photos here, under random names, and anyone can view them. Give it a custom domain, `photos.axti.me` (R2 → the bucket → Settings → Custom Domains), and set `RMLIVE_PHOTOS_BUCKET` and `RMLIVE_PHOTOS_URL=https://photos.axti.me`; the same R2 access key works if it can write both buckets. Keep it separate from the private bucket: nothing else may go in it. Without it, live tells RM it takes no photos.
- **Amazon SES** for email, with the domain verified (DKIM, SPF and DMARC records) and production access, so mail can go to any address.
- **DNS**: `axti.me` and `*.axti.me` pointing at the server, plus an API token that can edit the zone, for the wildcard certificate.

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
4. Start it:
   ```bash
   sudo cp deploy/rmlive.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now rmlive
   ```
   Then check `journalctl -u rmlive` and `/var/lib/rmlive/logs/rmlive.log`.
5. Caddy:
   - Copy `deploy/Caddyfile` to `/etc/caddy/Caddyfile`.
   - Give Caddy `ACME_EMAIL`, `RMLIVE_BASE_DOMAIN` and `CLOUDFLARE_API_TOKEN`, for example with `sudo systemctl edit caddy`:
     ```
     [Service]
     EnvironmentFile=/etc/caddy/env
     ```
   - Then `sudo systemctl reload caddy`.
6. The first site admin. Do this straight after the first start, before importing the old site's data and before cutover: until there's a site admin, nobody is told about clubs waiting for approval or a failed nightly copy, and the server logs a warning on start and every night.
   - Run `sudo systemd-run --pty --wait --collect -p User=rmlive -p EnvironmentFile=/etc/rmlive/env -p WorkingDirectory=/opt/rmlive/app npm run db -- site-admin you@example.com --name "Your Name"`. systemd reads the env file the same way the service does.
   - If the address has no account yet (or hasn't confirmed its email), the command prints a link to set its password. Open it within an hour; it works once, and setting the password confirms the address and makes the account a site admin, so SES doesn't need to reach you yet. Until then the account isn't a site admin, so a mistyped address does no harm; `--remove` cancels an unused link. Anyone with the link can set the password, so don't paste it anywhere. Run the command again for a new one.
   - If you've already signed up and confirmed your email, the command just makes you a site admin.
   - Use your own new account, not one brought over from the old site. The import never makes anyone a site admin, whatever they were on the old site, and the command refuses an old-site account that hasn't been taken back. If the import already ran and has your address, take that account back with Forgot password on the login page first; it then works with the command.
   - After that, site admins add others on the site admin page. Keep at least two, so one can undo the other's mistakes (site admins can't change their own account).
   - `npm run db -- site-admins` lists them. If nobody can log in, `npm run db -- site-admin <email> --remove` takes the flag off an account, and the command above makes a new one. Both are in the history as "command line".

## Updating
```bash
cd /opt/rmlive/app && sudo git fetch && sudo git checkout <new tag>
sudo npm ci && sudo npm run build && sudo systemctl restart rmlive
```
- Migrations run on start. A restart drops live viewers for a moment, and their pages reconnect on their own.
- Check the CHANGELOG before updating.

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

## Moving over from the old site (cutover)
Do this between events, mid-week. Clubs running RM 2.3 keep working through the move, because RM 2.3's key, API and plain-HTTP address all carry over.

1. **A week before**
   - Run the new server at a temporary name, such as `new.axti.me` with `RMLIVE_BASE_DOMAIN` set to match, or on a staging domain.
   - Register a test club, send from RM 3 and RM 2.3, and check backups and posted results.
   - Lower the DNS TTL of `axti.me` and `*.axti.me` to 5 minutes.
2. **Bring the old data across** (after the first site admin exists, install step 6)
   - Import the old backups: `npm run import:old-backups -- <folder>` (L7).
   - Import the old site's database: L11.
3. **Cutover**
   - Point `axti.me` and `*.axti.me` at the new server.
   - Set `RMLIVE_BASE_DOMAIN=axti.me` and restart.
   - Reload Caddy and watch it get the wildcard certificate.
   - Check that `live.axti.me` opens and that `/api/v1/health` is fine.
   - Check that RM 2.3 can still reach `http://live.axti.me/api/version/latest` without a redirect.
4. **After**
   - Watch the logs for a day.
   - Keep the old server read-only for a month, then shut it down.
   - Put the DNS TTL back.

**Rolling back:** point DNS back at the old server. Anything sent to the new one in the meantime stays there.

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
The old site's code held live credentials. Before cutover, Chris needs to:
- Rotate or delete every AWS access key it used, and the SES SMTP user.
- Delete the Facebook and Twitter app secrets, and close the Clickatell account.
- Check that the old repository and its history are private.

None of these are used by the new site.
