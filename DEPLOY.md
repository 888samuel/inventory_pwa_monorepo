# Free test deployment

Recommended free stack:

- **Database:** Neon Postgres (free, does not expire)
- **API server:** Render free Web Service
- **Web app:** Vercel Hobby (free Next.js hosting)

The browser talks only to the Vercel app. Next.js proxies `/api/*` to the Render API, so login cookies stay first-party.

## 1. Create the database (Neon)

1. Create a project at <https://neon.tech>.
2. Copy the connection string. It looks like:
   `postgresql://user:password@ep-xxx.region.aws.neon.tech/neondb?sslmode=require`
3. Keep it for the Render environment variable `DATABASE_URL`.

The server runs migrations automatically when it starts.

## 2. Deploy the API (Render)

1. Push this repository to GitHub.
2. In Render, choose **New -> Blueprint** and select the repo.
   Render reads `render.yaml` and creates the `inventory-api` free Web Service.
   If you prefer manual setup: root directory is the repo root, build command
   `npm ci --omit=dev`, start command `npm start`, health check `/api/health`.
3. Set these environment variables:
   - `DATABASE_URL` = your Neon connection string
   - `CLIENT_ORIGIN` = your Vercel URL (for example `https://inventory-test.vercel.app`)
4. Deploy and open `https://YOUR-RENDER-APP.onrender.com/api/health`. It should return `{"status":"ok", ...}`.

Free Render services sleep after about 15 minutes of inactivity. The next request may take 30–60 seconds to wake up. During testing you can open the `/api/health` URL first to wake the server, or ping it every 10–14 minutes with a free monitor such as UptimeRobot.

## 3. Deploy the web app (Vercel)

1. Import the same GitHub repository in Vercel.
2. Set **Root Directory** to `client`.
3. Add the environment variable:
   - `API_ORIGIN` = `https://YOUR-RENDER-APP.onrender.com` (no trailing slash, no `/api`)
4. Deploy. `API_ORIGIN` is read by `next.config.mjs` at build time, so redeploy after changing it.

## 4. Use it

Open the Vercel URL and register a new organization, or seed demo data.

To seed the hosted database from your machine (PowerShell):

```powershell
$env:DATABASE_URL = "postgresql://user:password@ep-xxx.region.aws.neon.tech/neondb?sslmode=require"
$env:SEED_OWNER_PASSWORD = "choose-a-strong-test-password"
npm run seed -w server
```

Default demo login: `owner@springfield.test` with the password from `SEED_OWNER_PASSWORD` (or `springfield-pass` if unset).

## Environment variables summary

| Where | Variable | Value |
|---|---|---|
| Render | `DATABASE_URL` | Neon connection string |
| Render | `CLIENT_ORIGIN` | Vercel app URL (comma-separated if more than one) |
| Vercel | `API_ORIGIN` | Render API URL |
