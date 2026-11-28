# Next.js 16 and Vercel guide

## Key Next.js 15/16 changes
- `params` and `searchParams` in pages, layouts and route handlers are Promises: `export default async function Page({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; }`.
- `cookies()`, `headers()`, `draftMode()` are async: `const c = await cookies();`.
- Turbopack is the default bundler for `next dev` and `next build` in 16.
- Caching is opt-in: `fetch` is not cached by default. Next 16 "Cache Components" use the `'use cache'` directive with `cacheLife()` / `cacheTag()`; `revalidateTag(tag, profile)` and `updateTag()`.
- `next lint` was removed in 16 (run `eslint` directly). Check package.json scripts.
- React 19.2 features available (View Transitions, `useEffectEvent`).

## App Router basics
- `app/page.tsx` (route), `layout.tsx` (shared shell), `loading.tsx`, `error.tsx` ('use client'), `not-found.tsx`, `route.ts` (API: `export async function GET(req: Request) { return Response.json({...}) }`).
- Dynamic segments `[slug]`, catch-all `[...parts]`, route groups `(marketing)`.
- Server Components by default; add `'use client'` only for state, effects, browser APIs, event handlers. Keep client components small and leaf-level.
- Server Actions: `'use server'` functions called from forms; validate input, check auth inside the action.
- Metadata: `export const metadata = {...}` or `export async function generateMetadata({ params })`.
- `generateStaticParams` for prebuilt dynamic pages. `export const dynamic = 'force-dynamic'` to opt out of static.
- Images: `next/image` with width/height; remote hosts need `images.remotePatterns` in next.config.

## Strict Turbopack projects
Some projects' Turbopack builds reject certain template literals. If a build fails that way: avoid template literals that contain Unicode arrows/dashes, `[${x}]`, nested backticks, or that sit inside ternaries/`push()`. Use `'a' + b + 'c'` instead.

## Vercel
- Env vars are set in the Vercel dashboard per environment (Production / Preview / Development); `vercel env pull .env.local` copies them locally (needs the owner's login).
- Functions: default Node.js runtime; set `export const maxDuration = 60` in a route for longer work (plan limits apply). Fluid compute is on by default.
- `@vercel/functions` `waitUntil(promise)` keeps work running after the response.
- Cron jobs: `vercel.json` `"crons": [{ "path": "/api/cron/x", "schedule": "0 3 * * *" }]`; protect with `CRON_SECRET` (Vercel sends `Authorization: Bearer <CRON_SECRET>`).
- Vercel Blob: `import { put } from '@vercel/blob'; await put('logos/x.png', file, { access: 'public' })` using `BLOB_READ_WRITE_TOKEN`.
- Build locally first to catch errors: `npm.cmd run build`.
- Logs: Vercel dashboard or `vercel logs <deployment-url>`.

## Stripe, Resend and Turnstile
- Stripe webhooks: read the RAW body (`await req.text()`), verify with `stripe.webhooks.constructEvent(body, sig, STRIPE_WEBHOOK_SECRET)`. Use test mode keys for local testing.
- Resend: `await resend.emails.send({ from, to, subject, html })`; the from-domain must be verified in Resend.
- Cloudflare Turnstile protects forms (site key public, secret checked server-side).
