# LedgerKit

A spend and rewards ledger for Indian cards. It tracks expenses, refunds,
reimbursements, transfers, discounts, reward rules, and monthly or quarterly
reward caps.

## Local development

To run LedgerKit against the same database as your deployment, use Node 22.5
or newer and the existing Supabase project. From the repository folder in
PowerShell, install dependencies and open the local configuration file.

```powershell
npm.cmd ci
notepad .env.local
```

Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and
`SUPABASE_SECRET_KEY` in `.env.local` to the values for your deployed app's
Supabase project, one `NAME=value` per line. Keep the server secret private.
If you also need to register new accounts locally, set `REGISTRATION_SECRET`
to your deployment's registration secret.

Run `npm.cmd run dev` and open <http://localhost:4400>. Sign in with your
existing LedgerKit account. Changes you make locally write to the shared
database. To verify the connection from a second PowerShell terminal, run
`Invoke-RestMethod http://localhost:4400/api/health` and look for
`database` equal to `connected` and `ok` equal to `True`.

If Node reports `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` when connecting to
Supabase on Windows, start LedgerKit with `npm.cmd run dev:system-ca`.
This uses the Windows certificate store for HTTPS verification and serves
the app at <http://127.0.0.1:4400>.

For a new, empty database, follow [DEPLOYMENT.md](./DEPLOYMENT.md) to run the
initial migrations and seed the catalogue before registering your first user.
Card selection is mandatory (with an explicit no-credit-card option), and can
be changed later under Settings. If an issuer product is not in the curated
catalogue, add its bank and printed card name as a private manual-tracking card;
LedgerKit does not invent fees or reward rules for it.

## Shared trips

Open a trip, add a companion, then use **Share trip** to create an invitation
for that person. The recipient signs in and accepts the invitation to see the
trip in **Overview** and **Trips**. Their existing shares follow them when they
join. Each member uses their own accounts and cards when filing a personal charge.

When running locally, set `NEXT_PUBLIC_APP_URL` in `.env.local` to a reachable
LedgerKit deployment running this feature against the same Supabase project.
Restart the dev server after changing the value. Generated links otherwise
use the current origin. A localhost URL opens the recipient's own device.

## Reward model

The card picker is seeded from issuer-owned Indian card catalogues. A card marked
**Partial estimate** has reviewed calculator rules, but the result is explicitly
an estimate because not every current issuer exclusion, cap, or redemption term
is modeled. A **Manual tracking** card is available for expense attribution but
does not claim an estimated reward. Users can enter the reward confirmed on their
issuer statement for those expenses. After source revalidation, no catalogue
card claims exact coverage. One maintained HDFC Millennia calculator provides a
clearly labelled estimate; every other catalogue card remains manual until its full
current terms can be modelled safely.

Implemented rules can match merchants, categories, payment apps, or channels and
support percentage or points-per-block earnings. Caps reset by month, quarter,
year, or statement cycle. Official card links and verification dates are shown in
the product so users can confirm time-sensitive fees, exclusions, and benefits.

Expenses are replayed in date order, so the transaction that actually exhausts a
cap is the one that stops earning. Received refunds reduce the eligible amount and
trigger a reward recalculation. Money is stored as integer paise and reward
quantities as integer milli-units; floating-point values never touch a balance.

## Stack

- Next.js 16 App Router, React 19, and TypeScript
- Supabase Postgres, with runtime reads and writes through the Supabase Data API
- Drizzle ORM and Postgres.js for explicit schema migrations and maintenance
- TanStack Query, Tailwind CSS, Radix UI, Motion, Recharts, Lucide, and Zod
- REST route handlers under `/api/*`

User-owned rows are scoped to the signed-in Supabase user. The global card and
reference catalogues are read-only through normal application routes.

## Database commands

```bash
npm run db:generate  # generate a migration after schema changes
npm run db:migrate   # apply checked-in migrations
npm run db:push      # development-only direct schema sync
npm run db:seed      # seed reference data (idempotent on an initialized DB)
npm run db:catalog:sql # regenerate the checked-in card catalogue SQL block
```

Migrations are explicit. They do not run during `next build` or a Vercel cold
start.

## Tests

```bash
npm test
npm run typecheck
python tests/api.e2e.py   # read-only smoke check; requires a running app/database
```

The reward engine unit tests are pure and database-free.
