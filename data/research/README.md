# Credit-card reward research

`LedgerKit_credit_card_catalogue_rewards_second_pass.xlsx` is the maintained
source workbook for the 295-card India catalogue. Its `Catalogue` sheet maps
exactly to the stable card names in `src/data/credit-card-seed.ts`.

The purchase calculator uses the issuer and programme terms in
`src/data/card-offers/` for currently selectable cards. Each profile is keyed
by the exact catalogue name and links to its source. The IndianOil RBL Bank
XTRA calculator uses `src/data/rbl-xtra.ts` and its dedicated estimator.
The December 2026 review takes precedence over older workbook earning notes.
Use `npm test` to check catalogue coverage, amount boundaries and cap handling.

Purchase scenarios estimate one eligible purchase. They are independent of
the rules that automatically post rewards when someone files an expense.

Blank workbook cells mean **unknown or not sufficiently verified**. They must
never be interpreted as zero, no cap, no exclusion, or no fee.

After updating the workbook, regenerate the normalized application data:

    npm run db:research:import

Then regenerate a timestamped catalogue migration after updating the output
path used for the release:

    node --import tsx --input-type=module -e "import {writeFileSync} from 'node:fs'; import {generateCardCatalogSql} from './scripts/generate-card-catalog-sql.mjs'; writeFileSync('supabase/migrations/<timestamp>_card_research.sql', generateCardCatalogSql()+'\\n', 'utf8');"

The import utility uses Python and `openpyxl`; neither is required by the
production application or Vercel build.
