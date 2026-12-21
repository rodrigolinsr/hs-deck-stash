# Deploying HSDeckStash with Coolify

This deployment uses one public HTTPS site. Nginx serves the React app and
proxies `/api` to the private FastAPI service; MongoDB is also private. Do not
use the local-development `compose.yaml` in Coolify.

## Before deploying

1. Ensure the GitHub Container Registry packages for the backend and frontend
   are public. The publishing workflow creates them after the first push to
   `main`; change their visibility in GitHub's package settings if necessary.
2. Point an A/AAAA DNS record such as `decks.example.com` to the Coolify server.
3. Decide where MongoDB will live:
   - The included `mongo` service is the simplest option. It has a persistent
     Docker volume, but you must configure regular off-server backups.
   - For managed MongoDB/Atlas, remove the `mongo` service and replace
     `MONGO_URL` with a new least-privilege connection string. Allow-list the
     Coolify server's egress IP.
4. Rotate any MongoDB password that has been copied into a chat, ticket, or
   repository history.

## Coolify setup

1. Create a **Docker Compose Application** from the Git repository.
2. Choose `compose.coolify.yaml` as its Compose definition.
3. In **Environment Variables**, set:

   ```dotenv
   DB_NAME=hsdeckstash
   CORS_ORIGINS=https://decks.example.com
   RESEND_API_KEY=re_your_resend_api_key
   EMAIL_FROM=HSDeckStash <hello@your-verified-domain.example>
   APP_BASE_URL=https://decks.example.com
   EMAIL_DELIVERY_ENABLED=true
   ```

   Coolify generates and persists `SERVICE_USER_MONGO`,
   `SERVICE_PASSWORD_64_MONGO`, and `SERVICE_HEX_64_HSDECKSTASH` from the
   Compose file. Do not replace them with committed values.

   To deploy a fixed version instead of `latest`, also set
   `BACKEND_IMAGE=ghcr.io/rodrigolinsr/hs-deck-stash-backend:<tag>` and
   `FRONTEND_IMAGE=ghcr.io/rodrigolinsr/hs-deck-stash-frontend:<tag>`, using a
   release tag or the `sha-...` tag emitted by the workflow.

4. Assign `https://decks.example.com` to the **frontend** service only. The
   frontend listens on container port `80`; do not add `:80` to the domain
   field. Do not assign a domain or host port to `backend` or `mongo`.
5. Deploy both images together. Startup applies outstanding migrations and
   refreshes missing or outdated card metadata. It never downloads images.

## Verification after deployment

1. Open the domain and create a new account.
2. Sign out and sign back in to verify the HTTPS session cookie.
3. Import a deck and open its detail page.
4. Create a folder, assign a deck to it, and check that it remains after a
   redeploy.
5. Confirm that the `mongo_data` volume is included in your backup process.
6. In Resend, verify the sender domain and add the SPF/DKIM records it provides before
   sending verification and password-reset emails.

## Ongoing operations

- Deploys are safe to repeat: migrations are recorded in `schema_migrations`.
- Never run `python seed.py` in production. It creates the demo account.

## Card art and the hourly Cards sync task

Keep the existing hourly task in `backend` and its 300-second timeout. Its command
refreshes metadata and images together.

```sh
python -c "import asyncio; from lib.cards import refresh_cards; print(asyncio.run(refresh_cards()))"
```

The image phase stops 240 seconds after the command starts, including time spent
on metadata. Check the task log for downloaded, skipped, failed, remaining and
elapsed seconds. Failed images remain in the queue for the next run. An upstream
404 counts as skipped until the next patch. The task checks stored files against
the CDN only when the `cards.json` ETag changes. Each file's validator and patch
are recorded so a partial check resumes on the next run.

For a one-off fill without the image time limit, run this in a backend terminal
that will stay open until it finishes.

```sh
/app/update-cards --images-no-time-limit
```

A volume lock lets only one image sync run at a time. An overlapping task still
refreshes metadata, prints `locked` and exits cleanly. The operating system
releases the lock if the process dies.

Both Compose files mount the persistent `card_art` volume at `/srv/card-art`.
The backend writes it and the frontend reads it. **Exclude it from backups.**
The next sync rebuilds a fresh volume. Continue backing up `mongo_data`.
Until a file is available the API sends an empty URL, which keeps the existing
no-art display. Nginx caches each versioned PNG for 30 days and returns a
non-cacheable transparent image if the file disappears after the page loads.

- `CARD_ART_CONCURRENCY` defaults to 16 parallel requests and is capped at 32.
  Reduce it if the CDN rate-limits requests or the server is busy.
- `CARD_ART_RENDERS=collectible` (default) syncs tiles for every cached card and
  512px renders for collectibles. Set it to `all` to include generated renders.
  Changing it back does not delete previously downloaded files.

### Capacity estimate

A 16-way sample of 64 requests per group measured the following rates, including
the time spent on 404s. Sizes are means for successful PNGs.

| Image group | PNGs found | Mean size | PNGs per second |
| --- | ---: | ---: | ---: |
| Tiles | 61/64 | 27.2 kB | 26.7 |
| Collectible renders | 64/64 | 495.3 kB | 17.9 |
| Generated renders | 47/64 | 463.4 kB | 12.8 |

For 22,455 cards including 8,342 collectibles, budget about **4.7 GB** by
default or **11.3 GB** for all renders, plus headroom for growth. These sizes
assume every image exists. At the sampled request rates, a first fill takes
roughly 21 or 35 minutes of active downloading respectively, about 6 or 9
hourly runs before allowing for metadata, retries and server bandwidth.
