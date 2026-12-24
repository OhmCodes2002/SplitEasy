# Deploying SplitEasy (Vercel + Render / Railway + PostgreSQL)

SplitEasy deploys as two services from this monorepo:
1. **API + PostgreSQL** on **Render** (via [`render.yaml`](./render.yaml)) or **Railway** (via [`railway.json`](./railway.json) + [`Dockerfile`](./Dockerfile)).
2. **React Web App** on **Vercel** (root directory `apps/web`, using [`apps/web/vercel.json`](./apps/web/vercel.json) to rewrite `/api/*` first-party to your API so `httpOnly` refresh-token cookies work across Safari, Chrome, and mobile browsers).

---

## 1. Push Repository to GitHub

Create an empty repository on GitHub (e.g. `https://github.com/<your-username>/spliteasy.git`), then run:

```bash
git add .
git commit -m "Initial SplitEasy release"
git remote add origin https://github.com/<your-username>/spliteasy.git
git push -u origin main
```

GitHub Actions ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) will automatically run Prisma migrations, lint, typecheck, unit + PostgreSQL integration tests, and workspace builds on every push.

---

## 2A. Deploy API on Render (+ Render Postgres or Neon)

### Fastest path: Render Blueprint (`render.yaml`)
1. In the Render Dashboard, click **New + → Blueprint** and select your GitHub repository.
2. Render reads [`render.yaml`](./render.yaml) and prepares:
   - `spliteasy-db` (managed PostgreSQL) — *Tip: Render's free Postgres expires after a limited period; for a non-expiring free database, create a free PostgreSQL project on [Neon](https://neon.tech) and paste its pooled/direct connection string into `DATABASE_URL` instead.*
   - `spliteasy-api` (Node 20 Web Service, health check `/api/health`, auto-generated `JWT_ACCESS_SECRET`).
3. For `CLIENT_ORIGIN`, enter your Vercel URL once created (e.g. `https://spliteasy.vercel.app`, or temporary `http://localhost:5173` and update after Step 3).
4. Note your live API URL (e.g. `https://spliteasy-api.onrender.com`).

### Manual Render settings (if not using Blueprint)
- **Root Directory:** *(leave blank / repo root)*
- **Build Command:** `npm ci --include=dev && npm run build:api`
- **Start Command:** `npm run start:api`
- **Health Check Path:** `/api/health`

---

## 2B. Alternative: Deploy API on Railway

1. In Railway, click **New Project → Deploy from GitHub repo** and select `spliteasy`.
2. In the same Railway project, click **+ New → Database → Add PostgreSQL**.
3. Railway automatically detects [`railway.json`](./railway.json) and [`Dockerfile`](./Dockerfile) (which runs `prisma migrate deploy` on startup and checks `/api/health`).
4. Add environment variables on the API service:
   - `DATABASE_URL`: `${{Postgres.DATABASE_URL}}`
   - `JWT_ACCESS_SECRET`: a random string of at least 32 characters
   - `CLIENT_ORIGIN`: your Vercel URL (e.g. `https://spliteasy.vercel.app`)
   - `NODE_ENV`: `production`
   - `TRUST_PROXY`: `1`
5. Generate a public domain under **Settings → Networking** (e.g. `https://spliteasy-api-production.up.railway.app`).

---

## 3. Deploy Web App on Vercel

1. Update the `/api/(.*)` destination host in [`apps/web/vercel.json`](./apps/web/vercel.json) to match your live Render or Railway API URL, then commit and push:
   ```json
   {
     "source": "/api/(.*)",
     "destination": "https://<your-api-host>/api/$1"
   }
   ```
2. In Vercel, click **Add New… → Project** and import your GitHub repository.
3. Set **Root Directory** to `apps/web`.
   - Vercel automatically uses `installCommand` (`npm --prefix ../.. ci`), `buildCommand` (`npm --prefix ../.. run build:web`), and `outputDirectory` (`dist`) from [`apps/web/vercel.json`](./apps/web/vercel.json).
4. Click **Deploy**. Once live, copy your Vercel domain (e.g. `https://spliteasy.vercel.app`) into `CLIENT_ORIGIN` on Render/Railway.

---

## 4. Production Smoke Test Checklist

1. **Health check:** Visit `https://<your-vercel-domain>/api/health` — verify `{"status":"ok","database":"connected",...}`.
2. **Auth & cookie rotation:** Register an account, reload the page (confirms `/api/auth/refresh` first-party `httpOnly; Secure` cookie works), and sign out/in.
3. **Core workflow:** Create a group → generate an invite link → add an expense with custom splits → record a settlement → confirm balances reach zero.
