# LU360 AI Chat Assistant

Next.js, React, TypeScript, and Prisma implementation for the LU360 AI Chat Assistant.

The first slice includes:

- Discover page with program carousel, recommendations, and program cards.
- Advisor chat page with local fallback responses and optional OpenAI runtime support.
- Student profile page styled to match the Figma Material 3 direction.
- Prisma schema for organizations, users, Google OAuth tables, students, advisors, programs, requirements, chat threads/messages, saved/hidden programs, and recommendation results.

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

The UI works with the static program catalog even before a database is configured.


## Database

The repo includes a local Docker PostgreSQL setup in `docker-compose.yml`.

Start Postgres:

```bash
npm run db:docker:up
```

The local database connection string is already listed in `.env.example`:

```env
DATABASE_URL="postgresql://lu360:lu360_dev_password@localhost:5432/lu360_advising_hub?schema=public"
```

Prisma 7 reads this connection string from `prisma.config.ts`, not directly from `prisma/schema.prisma`. The app and seed script use Prisma's PostgreSQL driver adapter for direct local database connections.

After copying `.env.example` to `.env`, initialize Prisma:

```bash
npm run db:generate
npm run db:push
npm run db:seed
```

Useful Docker commands:

```bash
npm run db:docker:logs
npm run db:docker:down
```

`db:docker:down` stops the database container but keeps the named Docker volume, so local database data is preserved. To fully delete local database data, remove the `lu360_postgres_data` Docker volume manually.

The schema is intentionally lean. It models the program requirement fields needed now, including deadline, period, eligible class years, colleges, credit, work study, financial aid, GPA requirement, funding type, opportunity type, SDG tags, and keywords.

### Deploying Past Experiences

Apply the schema from the release branch before deploying the app. Profile, Discover, and Chat query `StudentProgramParticipation` for signed-in students, so the table must exist before the new release serves traffic.

1. From `advising-hub/`, confirm that `DATABASE_URL` targets the database used by the deployment (preview or production).
2. Run `npm run db:push` with the release branch's schema to create `StudentProgramParticipation` and `ChatExperienceProposal`. Stop the rollout if the command fails or reports potential data loss. Neither table requires a seed or backfill. Confirmations from chats written before this release cannot be restored.
3. After the schema update succeeds, deploy the app. Sign in and open Profile, Discover, and Chat to verify they load, then save a past experience and confirm it appears in Profile.

### Deploying Program Updates

Students follow programs and receive email when a deadline changes, a program reopens, or a deadline approaches. Apply the schema and run the backfill before deploying the app.

1. From `advising-hub/`, confirm that `DATABASE_URL` targets the database used by the deployment (preview or production).
2. Run `npm run db:push` with the release branch's schema. It creates `ProgramSubscription`, `ProgramUpdate`, and `EmailDelivery`, and adds `emailUpdatesEnabled` and `unsubscribeToken` to `Student`. Existing students get an `unsubscribeToken` from the database default (`gen_random_uuid()`) and have email updates turned on.
   - On a database that already has students, `db:push` stops with a "potential data loss" warning about the new unique constraint on `Student.unsubscribeToken`. This is expected: the default gives every row its own uuid, so the constraint cannot fail.
   - Before accepting it, review the SQL with `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`. It should only create tables, columns and indexes.
   - If that unique constraint is the only warning and the SQL contains no `DROP`, rerun with `npx prisma db push --accept-data-loss`.
   - Stop the rollout if the command fails for any other reason or reports any other warning.
3. Run `npm run backfill:subscriptions` once so every saved program becomes a followed program. The script skips subscriptions that already exist, so rerunning it is safe.
4. Deploy the app.

#### Program update emails

Each weekday run of the `Sync program catalog` workflow (`.github/workflows/sync-program-catalog.yml`) scrapes and syncs the catalog, which records deadline changes and reopened programs as `ProgramUpdate` rows, then runs:

1. `npm run reminders:deadlines` (`scripts/create-deadline-reminders.mjs`) to record reminders for deadlines that are coming up.
2. `npm run emails:program-updates` (`scripts/send-program-update-emails.mjs`) to send at most one email per student per run, listing every pending update for the programs they follow.

An update goes to a student only when all of these hold: the student has email updates turned on, they followed the program before the update was created, the update is at most 30 days old (a deadline reminder also stops once its deadline has passed), and no email for that update has been sent to them yet. A failed send is recorded as `FAILED` in `EmailDelivery` and retried on later runs, up to 3 attempts in total.

Add these GitHub Actions secrets next to `DATABASE_URL` (and the same variables to `.env` for local runs):

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` | API key for [Resend](https://resend.com), the email provider. Leave it unset to keep the email step in dry-run mode. |
| `EMAIL_FROM` | Sender, e.g. `LU360 <updates@your-domain.edu>`. It must use a domain verified in Resend and approved by Lehigh. Required once `RESEND_API_KEY` is set. |
| `APP_URL` | Public base URL of the deployed app, e.g. `https://lu360.example.edu`. Used for the "Ask the advisor about this" and unsubscribe links. Always required. |

Dry run: without `RESEND_API_KEY`, or with `--dry-run`, the sender renders every email and logs it (recipient address masked, unsubscribe token redacted) but sends nothing and writes no `EmailDelivery` rows, so a later real run still sends those updates. The workflow switches to `--dry-run` on its own while the `RESEND_API_KEY` secret is empty.

If `RESEND_API_KEY` is set but `EMAIL_FROM` is missing, the sender exits with an error before selecting anything and records no deliveries, so a configuration mistake does not use up the 3 attempts. Only real send failures (provider or network errors) are recorded as `FAILED` and retried.

To run the scripts locally against your local database (`npm run db:docker:up`, then `npm run db:push`):

```bash
npm run reminders:deadlines
APP_URL=http://localhost:3000 npm run emails:program-updates -- --dry-run
```

Drop `--dry-run` only when `RESEND_API_KEY` and `EMAIL_FROM` are set and you mean to send real email. The email content and recipient rules live in `lib/program-update-emails.ts`, and the provider call in `lib/email-sender.ts` (switching providers means changing only that file); `node --test tests/program-update-emails.test.mjs` covers both.

## Google OAuth

The app uses Auth.js / NextAuth with Google OAuth and the Prisma adapter.

Add these values to `.env`:

```env
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="replace-with-a-long-random-secret"
GOOGLE_CLIENT_ID="your-google-oauth-client-id"
GOOGLE_CLIENT_SECRET="your-google-oauth-client-secret"
```

In Google Cloud Console, configure the OAuth client with this redirect URI:

```text
http://localhost:3000/api/auth/callback/google
```

For production, replace the host with the production domain:

```text
https://your-domain.com/api/auth/callback/google
```

## Chat

Without `OPENAI_API_KEY`, `/api/chat` returns deterministic advising responses from local program data. With `OPENAI_API_KEY`, it calls the OpenAI Responses API and still stores messages in Prisma when `DATABASE_URL` is configured.

## How the app fits together

### Directory map

```text
advising-hub/
├── app/
│   ├── page.tsx                 # Discover page and its data-loading flow
│   └── api/                     # API route handlers
├── components/
│   ├── AppShell.tsx             # Shared page layout and navigation
│   ├── DiscoverCarousel.tsx     # Featured program carousel
│   ├── ProgramCard.tsx          # Program cards in the catalog
│   └── ProgramActions.tsx       # Save, apply, chat, and source actions
├── lib/
│   ├── program-data.ts          # Static program catalog and fallback data
│   ├── program-records.ts       # Selects database or fallback records
│   └── recommendations.ts       # Program scoring and ranking
└── prisma/
    ├── schema.prisma            # PostgreSQL data model
    └── seed.mjs                 # Copies the static catalog into PostgreSQL
```

### Discover page flow

1. **Load the page context.** [`app/page.tsx`](app/page.tsx) handles `/` and loads the program catalog together with the student's profile and saved or hidden programs. Signed-out users use the demo profile.

2. **Select the program source.** [`lib/program-records.ts`](lib/program-records.ts) reads from PostgreSQL when the database is available and contains programs. Otherwise, it falls back to [`lib/program-data.ts`](lib/program-data.ts).

3. **Filter and rank.** Hidden programs are removed, then [`lib/recommendations.ts`](lib/recommendations.ts) scores and sorts the remaining programs using class year, college, interests, keywords, and funding needs.

4. **Render the results.** [`DiscoverCarousel`](components/DiscoverCarousel.tsx) displays featured matches, while [`ProgramCard`](components/ProgramCard.tsx) renders the full visible catalog. Both use [`ProgramActions`](components/ProgramActions.tsx) for program interactions.

### Static catalog and database data

Running `npm run db:seed` executes [`prisma/seed.mjs`](prisma/seed.mjs), which copies the static catalog into PostgreSQL. The seed script does not run while the Discover page renders.

At runtime, Discover uses database records when PostgreSQL is configured, reachable, and non-empty. Otherwise, it uses the static catalog as a fallback.
