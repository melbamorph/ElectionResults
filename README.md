# Election Results Dashboard

Static municipal election-night dashboard with a mobile-first, keyboard-friendly, ADA-conscious interface.

- Frontend only: React + Vite + Tailwind CSS
- Data source: published Google Sheets CSV tabs
- Hosting target: GitHub Pages
- Refresh model: automatic polling every 20 seconds
- Current primary input model: one workbook with separate published tabs

## 1. Local Setup

1. Install Node.js 20+.
2. Install dependencies:

```bash
npm install
```

3. Copy the example env file:

```bash
cp .env.example .env
```

4. Optionally set your dashboard location theme:

```bash
VITE_THEME_LOCATION=City of Mos Eisley, Tatooine
```

5. Start the dev server:

```bash
npm run dev
```

`.env.example` points to workbook-style mock CSV tabs in `public/mock/`.

## 2. Workbook Integration

Create one Google workbook with these tabs:

- `Setup - Races` for pre-election setup only
- `Ward Results` for ward-scoped races
- `Citywide Results` for citywide races
- `Reporting` for election status, ward status, and turnout

Only publish these clerk-facing tabs to CSV:

- `Ward Results`
- `Citywide Results`
- `Reporting`

Set these env vars to the published CSV URLs:

- `VITE_WARD_RESULTS_CSV_URL`
- `VITE_CITYWIDE_RESULTS_CSV_URL`
- `VITE_REPORTING_CSV_URL`

Optional security env vars:

- `VITE_ALLOWED_CSV_HOSTS` default: `docs.google.com,googleusercontent.com`
- `VITE_ALLOW_ANY_CSV_HOST` default: `false`

### Workbook Workflow

`Setup - Races` is the non-published admin tab. Use it to define:

- `election`
- `race`
- `display_section`
- `scope`
- `ward`
- `seats`
- `display_order`
- candidate names

That setup tab should feed the published clerk tabs so clerks do not retype race metadata on election night.

Recommended protected or prefilled columns:

- `election`
- `display_section`
- `race`
- `ward`
- `seats`
- `display_order`
- `candidate`

Recommended clerk-editable columns:

- `votes`
- `ward_1`, `ward_2`, `ward_3`
- `status`
- `ballots_counted`
- `registered_voters`
- `write_in_winner_name`

### Required Workbook CSV Schemas

`ward_results.csv`

```csv
election,display_section,race,ward,seats,display_order,candidate,votes[,write_in_winner_name]
```

`citywide_results.csv`

```csv
election,display_section,race,seats,display_order,candidate,votes,ward_1,ward_2,ward_3[,write_in_winner_name]
```

`reporting.csv`

```csv
kind,election,ward,status,ballots_counted,registered_voters
```

### Workbook Field Rules

- `display_section` must be one of `POSITIONS`, `ARTICLES`, `QUESTIONS`, `AMENDMENTS`.
- `votes` is the candidate total.
- In `citywide_results.csv`, `ward_1`, `ward_2`, and `ward_3` drive the public ward-breakdown cards.
- Keep the `candidate` value as `Write-Ins` or `Write In` for write-in totals.
- Fill `write_in_winner_name` only when that write-in row is the winning office row.
- Office races always render a `Write-Ins` line in the app, defaulting to `0` if none is entered.

### Reporting Kinds

- `ELECTION_STATUS`
- `WARD_REPORTING`

### Status Values

- `PENDING`
- `COUNTING`
- `REPORTED`
- `FINAL`

### Notes

- City turnout summary uses ward rows and sums them for the dashboard totals.
- The app preserves current mobile behavior, keyboard navigation, ARIA labels, and touch-target sizing while using the new workbook format.
- School ballot items still render under the `Articles` section in the public UI.

## 3. Legacy Compatibility

The app still supports the older 5-sheet format during the cutover.

Legacy env vars:

- `VITE_RESULTS_CSV_URL`
- `VITE_WARD_STATUS_CSV_URL`
- `VITE_ELECTION_STATUS_CSV_URL`
- `VITE_TURNOUT_CSV_URL`
- `VITE_RACE_CONFIG_CSV_URL`

If all three workbook env vars are present, the app uses workbook mode. Otherwise it falls back to the legacy format.

Legacy schemas remain supported:

- `results.csv`
- `ward_status.csv`
- `election_status.csv`
- `turnout.csv`
- `race_config.csv`

## 4. Build And Preview

```bash
npm run build
npm run preview
```

## 5. GitHub Pages Deployment

This repo includes `.github/workflows/deploy.yml` for Pages deployment.

1. In GitHub repo settings, enable Pages with `GitHub Actions` as the source.
2. Add repository variables for the workbook CSV URLs:
   - `VITE_WARD_RESULTS_CSV_URL`
   - `VITE_CITYWIDE_RESULTS_CSV_URL`
   - `VITE_REPORTING_CSV_URL`
3. If you are still cutting over, you may continue using the legacy CSV variables instead.
4. Push to `main`. The workflow validates the workbook set first, then falls back to validating the legacy set when workbook vars are absent.

The workflow automatically sets:

- `VITE_BASE_URL=/<repo-name>/`

For root deployment on a custom domain, set:

- `VITE_BASE_URL=/`

## 6. Security Baseline

### In-app hardening

- CSV endpoints are validated at startup.
- Relative local paths are allowed.
- Absolute URLs must be HTTPS.
- Host allowlists are enforced unless `VITE_ALLOW_ANY_CSV_HOST=true`.
- Browser fetches use `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`.
- `index.html` includes a restrictive CSP and referrer policy.
- `.env` is ignored by git.

### CI security automation

- `.github/workflows/security.yml`: dependency review and `npm audit`
- `.github/workflows/codeql.yml`: CodeQL scanning
- `.github/dependabot.yml`: weekly dependency updates

## 7. Testing

Run the test suite:

```bash
npm test
```

Current coverage includes:

- workbook and legacy CSV parsing
- endpoint validation and mode selection
- winner logic and write-in handling
- turnout and ward-reporting aggregation
- ward filtering and ward-breakdown UI behavior
- auto-refresh and stale-data fallback

## 8. Sample CSV Templates

Sample local CSV files are in `public/mock/`.

Workbook samples:

- `ward_results.csv`
- `citywide_results.csv`
- `reporting.csv`

Legacy samples are also retained during the cutover:

- `results.csv`
- `ward_status.csv`
- `election_status.csv`
- `turnout.csv`
- `race_config.csv`

## 9. GitHub Hardening Checklist

See `docs/GITHUB_SETUP.md` for repository settings and election-night validation steps.
