# SplitEasy

Lightweight Splitwise-style expense splitting and settlement tracker.

## Stack
- **Web (`apps/web`)**: React 18, Vite, TypeScript, Tailwind CSS v3, TanStack Query, React Router, react-hook-form
- **API (`apps/api`)**: Node.js, Express, TypeScript, Prisma, PostgreSQL, JWT + rotating `httpOnly` refresh cookies
- **Shared (`packages/shared`)**: Zod schemas, money helpers, deterministic largest-remainder split engine, greedy min-cash-flow debt simplifier

## Local Setup

1. Start PostgreSQL:
   ```bash
   docker compose up -d --wait
   ```

2. Install dependencies:
   ```bash
   npm.cmd install
   ```

3. Configure API environment:
   ```bash
   cp apps/api/.env.example apps/api/.env
   ```

4. Generate Prisma client & run migrations:
   ```bash
   npm.cmd --workspace=@spliteasy/api run prisma:generate
   npm.cmd --workspace=@spliteasy/api run prisma:migrate
   ```

5. (Optional) Seed demo users, groups, expenses & settlements:
   ```bash
   npm.cmd run seed
   ```
   Demo accounts (all use password `password123`):
   - `aarav@demo.spliteasy.app`
   - `priya@demo.spliteasy.app`
   - `rohan@demo.spliteasy.app`
   - `meera@demo.spliteasy.app`

6. Start dev servers (API on `:4000`, Web on `:5173`):
   ```bash
   npm.cmd run dev
   ```

## Production Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for step-by-step instructions to deploy on **Vercel** + **Render** ([`render.yaml`](./render.yaml)) or **Railway** ([`railway.json`](./railway.json) + [`Dockerfile`](./Dockerfile)).
