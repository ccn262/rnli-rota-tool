# RNLI Night Cover Rota

Mobile-first rota management for RNLI-style night cover teams, built with Next.js App Router, Supabase, and Resend.

## Stack

- Next.js 16 App Router
- Supabase database and Auth
- Resend for outbound notifications
- Tailwind CSS 4

## Local development

1. Install dependencies:
```bash
npm install
```

2. Create `.env.local` from `.env.example` and fill in your values.

3. Start the app:
```bash
npm run dev
```

4. Open [http://localhost:3000](http://localhost:3000).

## Required environment variables

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_SITE_URL=
APP_BASE_URL=
RESEND_API_KEY=
NOTIFICATION_FROM_EMAIL=
NOTIFICATION_REPLY_TO=
```

## Production deployment

Recommended hosting: Vercel.

### 1. Deploy the app

1. Push the codebase to GitHub.
2. Import the repository into Vercel.
3. Leave the framework as `Next.js`.
4. Keep the default build command: `next build`.
5. Keep the default output setting used by Vercel for Next.js.

Official references:
- Next.js deployment docs: [https://nextjs.org/docs/app/building-your-application/deploying](https://nextjs.org/docs/app/building-your-application/deploying)
- Vercel environment variables: [https://vercel.com/docs/environment-variables](https://vercel.com/docs/environment-variables)

### 2. Add production environment variables in Vercel

Set these in the Vercel project settings for Production:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
NEXT_PUBLIC_SITE_URL=https://app.rotacloud.uk
APP_BASE_URL=https://app.rotacloud.uk
RESEND_API_KEY=YOUR_RESEND_API_KEY
NOTIFICATION_FROM_EMAIL=RNLI Night Cover <noreply@mail.rotacloud.uk>
NOTIFICATION_REPLY_TO=chriscnicholls@outlook.com
```

Notes:
- `NEXT_PUBLIC_SITE_URL` and `APP_BASE_URL` should be the public app URL.
- The email links in notifications and magic-link auth use these values.
- After changing env vars in Vercel, redeploy the app.

### 3. Configure Supabase for the live domain

In Supabase Auth settings, update:
- Site URL: `https://app.rotacloud.uk`
- Redirect URLs: include `https://app.rotacloud.uk/auth/callback`

If you keep a preview environment, also add that preview URL as an allowed redirect URL.

Official references:
- Supabase redirect URLs: [https://supabase.com/docs/guides/auth/redirect-urls](https://supabase.com/docs/guides/auth/redirect-urls)
- Supabase Next.js server-side auth guide: [https://supabase.com/docs/guides/auth/server-side/nextjs](https://supabase.com/docs/guides/auth/server-side/nextjs)

### 4. Point your domain at Vercel

1. Add `app.rotacloud.uk` to the Vercel project.
2. Add the DNS records Vercel gives you in Porkbun.
3. Wait for domain verification.
4. Once live, update the Vercel env vars to use that final URL if needed.

### 5. Resend production sending

Resend is already set up to send from `mail.rotacloud.uk`.
For production, keep:

```env
NOTIFICATION_FROM_EMAIL=RNLI Night Cover <noreply@mail.rotacloud.uk>
```

Official reference:
- Resend domains: [https://resend.com/docs/dashboard/domains/introduction](https://resend.com/docs/dashboard/domains/introduction)

## Production checklist

Before go-live, test these on the live URL:

1. Magic-link sign-in from a phone
2. Crew fallback login cards
3. Dashboard next shift
4. Offer for cover from Calendar and My Shifts
5. Accept cover from another crew account
6. Notification email links back into the live app
7. Admin rota generation and future-data clear tools
8. Audit log entries appearing in Admin
9. Profile updates, away dates, and preference changes

## Operations notes

- The app still supports the crew-card fallback login while Supabase Auth is bedding in.
- Notifications no-op safely if mail env vars are missing.
- Admin routes are role-gated through `rota_memberships.role`.
- `people.auth_user_id` is used when available, with email matching as a fallback bridge.
