# czytoprawda

A Polish-first platform for investigating factual claims. Every check shows three **separate** views that are never blended into a single "truth percentage":

- **Evidence and AI assessment** — automated research with quotations that must match the retrieved sources, contrary evidence, limitations and an "as of" date.
- **Community opinion** — one opinion per account per claim version, with uncertainty intervals; accounts are counted, not people.
- **Official review** — structured reviews; a decision affects reliability grades only when two unconflicted reviewers agree. Sourced challenges can escalate to independent appeal.

This is a local evaluation instance. See [PLAN.md](PLAN.md) for the agreed product and the published methodology page (`/methodology`) for the rules in force (policy version `2026-11-v1-trial`).

## Start locally

Requirements: Docker with the Compose plugin (`docker compose version`). Nothing else needs to be installed on the host.

```bash
cp .env.example .env
nano .env                      # set BETTER_AUTH_SECRET and POSTGRES_PASSWORD (see below)
docker compose up --build -d
docker compose exec web npm run local:setup
```

In `.env`:

- `BETTER_AUTH_SECRET` — output of `openssl rand -base64 48`.
- `POSTGRES_PASSWORD` — any long random value, e.g. `openssl rand -hex 24`.
- `OPENAI_API_KEY` — optional. Without it the app works, but new research reports that the AI provider is not configured.
- `WEB_PORT` / `MAILPIT_PORT` — only if `3000` / `8025` are already used on this computer.

`local:setup` asks for the owner's e-mail, pseudonym and password (the password is not shown while typing), opens the approved first-month budget (US$25, new paid research stops at US$20) and offers clearly labelled synthetic demonstration records. It is safe to run again.

Then open:

- Application: http://localhost:3000 (or your `WEB_PORT`)
- Mail (verification and recovery e-mails, local only): http://localhost:8025 (or your `MAILPIT_PORT`)

All ports are bound to `127.0.0.1`.

### First steps

1. Sign in as the owner, then **Settings → Two-step verification** (required before any review or administration).
2. Create more accounts with **Create account**; their verification e-mails arrive in Mailpit.
3. **Administration → Reviewers**: invite reviewers by pseudonym. They accept under **Notifications** and enable two-step verification.
4. **Ask**: research a claim (needs `OPENAI_API_KEY`), then **Publish and ask the community**.
5. On the published check: opinions, sourced comments, evidence, attributions, bookmarks.
6. Two reviewers confirm a decision; anyone can challenge it with sources. A reviewer outside the decision can open independent review (**Open independent review**), or the challenge escalates automatically once 10 eligible accounts support it (eligibility needs 7 days of account history and accepted evidence, so fresh accounts cannot trigger it the same day; the demonstration data contains an escalated case).

## Phone testing over HTTPS

Service workers and installation need a secure origin, so phones use a local HTTPS proxy:

```bash
hostname -I                    # note this computer's LAN address, e.g. 192.168.1.20
echo 'PHONE_HOST=192.168.1.20' >> .env
docker compose up -d           # web picks up the extra trusted origin
docker compose --profile phone up -d
docker compose cp https:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
sudo firewall-cmd --add-port=3443/tcp     # Fedora; temporary until reboot
```

Install `caddy-root.crt` on the phone as a trusted certificate, then open `https://192.168.1.20:3443`. This profile listens on all interfaces (`PHONE_BIND`, default `0.0.0.0`); stop it with `docker compose --profile phone stop https`.

## Daily operation

```bash
docker compose ps                         # status
docker compose logs -f web worker         # logs (no research bodies, passwords or tokens are logged)
docker compose stop                       # stop; data stays in the pgdata volume
docker compose up -d                      # start again (migrations run automatically)
scripts/backup.sh                         # backup to ./backups (git-ignored)
scripts/verify-backup.sh                  # backup, restore into a scratch database, compare review history
scripts/restore.sh backups/<file>.dump    # restore; keeps the previous database as a copy
docker compose down -v                    # DELETE everything, including the database
```

## Research costs

- Each paid step reserves its maximum possible cost first (row lock on the budget period), so concurrent research cannot overshoot. Measured cost replaces the reservation afterwards.
- New paid research stops when spent + reserved reaches US$20 of the approved US$25 first-month allowance. A request whose outcome is unknown (crash, lost connection) is charged at its reserved maximum and never repeated automatically; the owner can retry explicitly.
- Prices (checked 2026-11-09): `gpt-6.1-sol` US$2 / 1M input tokens, US$10 / 1M output tokens, US$0.01 per web search; see `src/lib/pricing.ts`. Costs shown in the app are estimates from reported usage; the provider dashboard is authoritative.
- **Administration → Budget** shows spent, reserved and available amounts. When the period ends, only the owner can approve a new one, with a typed confirmation. Spending never increases automatically.
- Repeating your own question within 30 days returns your earlier result at no cost; similar published checks are suggested before you submit.

### Live research evaluation

```bash
docker compose exec web npm run eval:research               # 30 Polish reference cases
docker compose exec web npm run eval:research -- --limit 3  # a small first run
```

Uses the real provider and counts against a separate US$5 evaluation allowance inside the approved budget; it stops when that allowance is used. Results are saved in `eval/results/` (git-ignored). The reference cases in `eval/cases.json` were curated by the implementing agent and should be reviewed.

## Tests

```bash
npm ci
npm run typecheck
npm test                                        # unit tests

# Integration tests need a throwaway PostgreSQL 18 (the suite resets the "test" database):
docker run -d --name czytoprawda-testdb -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test -p 127.0.0.1:55432:5432 postgres:18
npm run test:integration
docker rm -f czytoprawda-testdb
```

End-to-end tests drive a running instance that uses the deterministic **synthetic** test provider (`RESEARCH_PROVIDER=fixture` with `ALLOW_FIXTURE_PROVIDER=1`; every result it produces is labelled synthetic). The e2e global setup **empties the database**, so use a throwaway Compose project:

```bash
printf 'RESEARCH_PROVIDER=fixture\nALLOW_FIXTURE_PROVIDER=1\n' >> .env     # test-only settings
export COMPOSE_PROJECT_NAME=czytoprawda-e2e
docker compose -f compose.yaml -f tests/e2e/compose.e2e.yaml up --build -d
set -a; . ./.env; set +a
docker run --rm --network host --security-opt label=disable --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e E2E_BASE_URL=http://localhost:${WEB_PORT:-3000} -e E2E_MAILPIT_URL=http://127.0.0.1:${MAILPIT_PORT:-8025} \
  -e "E2E_DATABASE_URL=postgres://czytoprawda:${POSTGRES_PASSWORD}@127.0.0.1:55433/czytoprawda" \
  -e E2E_CONFIRM_DATABASE=czytoprawda -e E2E_ALLOW_RESET=1 -e PW_OUTPUT_DIR=/tmp/results \
  -e "BETTER_AUTH_SECRET=${BETTER_AUTH_SECRET}" -e APP_URL=http://localhost:${WEB_PORT:-3000} -e SMTP_HOST=127.0.0.1 -e SMTP_PORT=1125 \
  -e RESEARCH_PROVIDER=fixture -e ALLOW_FIXTURE_PROVIDER=1 \
  -v "$PWD":/app:ro -w /app mcr.microsoft.com/playwright:v1.65.0-noble node node_modules/@playwright/test/cli.js test
docker compose down -v; unset COMPOSE_PROJECT_NAME
```

Remove the two test-only lines from `.env` afterwards. `--security-opt label=disable` is needed on SELinux systems (Fedora) for the read-only source mount.

## Structure

| Path | Contents |
| --- | --- |
| `src/db` | Drizzle schema; `drizzle/` holds the SQL migrations, including hand-written integrity rules (status transitions, publication ownership, append-only reviews, search) |
| `src/server` | Business rules: research, budget, publication, community, governance (reviews, challenges, appeals, reputation), moderation, roles, accounts |
| `src/server/api` | `/api/v1` routing table, request schemas and the generated OpenAPI document (`/api/v1/openapi.json`, `/api-docs`) |
| `src/worker` | Research worker: pipeline, OpenAI provider, synthetic test provider, SSRF-safe retrieval, validation |
| `src/app` | Next.js pages (Polish and English) |
| `messages/` | Translation files |
| `scripts/` | Migrations, local setup, backup/restore, evaluation |
| `tests/` | Unit, integration (real PostgreSQL) and Playwright end-to-end tests |

## Known limits of this version

- Live research quality has not been evaluated until `eval:research` is run with a real API key; until then only software behaviour is verified (with the synthetic provider).
- Optional identity verification (mObywatel) is not integrated and is never simulated; eligibility, organisational onboarding and data minimisation still need to be confirmed.
- Ownership and privacy pages describe a local evaluation instance; the legal operator, contact details and production e-mail must be added before any public deployment.
- Challenge thresholds and grade bands are trial rules, not proven protection against coordinated groups.
- Retrieval reads public HTML and text PDFs only; paywalled, script-rendered and scanned documents are reported as inaccessible.
