# Hourswise MVP

Working prototype of Hourswise, a tool that helps project managers run projects alongside the tools their teams already use.

Built with Next.js, Untitled UI React, Supabase and the Anthropic API.

## Run it on your machine

You need Node.js 22 or newer.

1. Install packages:
   ```bash
   npm install
   ```
2. Copy the example settings and fill them in:
   ```bash
   cp .env.example .env.local
   ```
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: Supabase dashboard, Project settings, API keys, the **publishable** key.
   - `ANTHROPIC_API_KEY`: your Anthropic key. Without it the app still works and AI features show their manual fallback.
3. Start the app:
   ```bash
   npm run dev
   ```
4. Open http://localhost:3000.

## One time Supabase settings

In the Supabase dashboard, Authentication, URL Configuration:
- **Site URL:** `http://localhost:3000`
- **Redirect URLs:** add `http://localhost:3000/auth/callback`

Without these, verification and password reset emails link to the wrong place.

## Project guide

Architecture, product rules and conventions are in [CLAUDE.md](./CLAUDE.md).
