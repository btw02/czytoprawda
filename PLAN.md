# Czytoprawda — project handoff and implementation plan

This is the complete implementation brief for a fresh AI agent. Product decisions below were discussed with the user. Numerical grading and challenge thresholds are proposed v1 trial defaults, to be exercised during local testing and maintained as versioned policy.

## 1. Context and working instructions

Build **czytoprawda**, a Polish-first platform for investigating factual claims, comparing evidence with community opinion, and showing transparent reliability histories.

The user wants a complete application they can run locally and evaluate before deciding on deployment. Later improvements must extend the finished foundation, rather than substitute for an unfinished first version.

Avoid asking the user to repeat settled decisions. Ask unresolved questions **one at a time**. If the accompanying user message explicitly authorises implementation of this plan, treat it as agreement to the planned work; seek further agreement for material scope changes or newly identified large/risky changes.

### Current state at handoff

- Main checkout and repository root: `/home/btw/Desktop/backup/repos/czytoprawda`.
- Git metadata is inside that repository, at `.git`.
- Shell: Bash; operating system: Linux.
- The main checkout was verified clean on `main`, tracking `origin/main`.
- Starting commit: `82e97f242223481a9b22cb7cbb4f7d9f364e6ff9`.
- Before saving this plan, only `README.md` was tracked on `main`.
- An implementation worktree is already registered at `/home/btw/Desktop/backup/repos/czytoprawda/.claude/worktrees/czytoprawda-v1`, on `wip/czytoprawda-v1`. Its registered HEAD matched the starting commit. Inspect its actual files and status before using it; do not overwrite work from another session.
- This plan is being saved separately on the documentation branch `wip/czytoprawda-plan`. Documentation work is separate from the future application's implementation commit.
- Docker and Node.js executables are installed.
- No application implementation or application testing was performed in the planning conversation. Documentation capabilities were researched, but Docker daemon operation, provider access, Polish research quality, and mObywatel integration remain unverified.
- Recheck current repository instructions and state before implementation; do not assume the snapshot above is still current.

### User's working and safety rules

- Do not guess consequential facts. Inspect first; ask when a remaining uncertainty would change the work.
- Before a large/risky change, explain the plan and obtain agreement, unless the current user instruction already authorises the planned change.
- When changing failure handling, compare meaningful options, their costs, and their reliability.
- Prefer behaviour that detects situations and acts safely over introducing additional settings, unless different cases genuinely need different values.
- Keep communication short. Give exact ordered commands when the user needs to run something.
- Distinguish verified behaviour from assumptions and untested expectations.
- Use Docker, not Podman.
- Never expose credentials, tokens, or seeds in logs, commits, or messages.
- Never change live infrastructure, cloud resources, or registries, and never push or publish, without a specific request.
- Never bypass hooks, tests, or safety checks.
- Read applicable repository instructions before implementation.

### Required Git workflow

All implementation must happen in a worktree on a separate branch, starting from the main checkout's current commit unless the user names another base. Never put worktrees in `/tmp`.

An implementation worktree already exists. Inspect it first. If it remains an unused worktree on the intended starting commit, it can be used for the implementation; otherwise preserve it and select a fresh, available worktree and branch. Do not silently reuse a dirty or independently active checkout.

When creating a worktree, run these commands from the main checkout, using available names:

```bash
cd /home/btw/Desktop/backup/repos/czytoprawda
git rev-parse HEAD
git worktree add .claude/worktrees/czytoprawda-v1 -b wip/czytoprawda-v1 HEAD
```

The last command is a creation template, not a command to rerun when that worktree already exists. Record the actual implementation starting commit and branch.

- Work and test only inside the selected worktree.
- Leave the main checkout's files, staging area, and branch untouched.
- A new worktree lacks ignored tools and configuration. Reuse existing tools through repository path settings or temporary symlinks where appropriate; remove temporary symlinks before finishing.
- Finish with **exactly one** `wip:` commit above the implementation starting commit, so `HEAD~1` undoes all implementation work.
- If checkpoint commits exist, consolidate them with `git reset --soft <starting-commit>` inside the worktree before making the final commit. Never discard unrelated changes.
- Inspect status and include only task files. Never push.
- Detach inside the worktree, then remove it from the main checkout. Never force removal. If removal fails, leave the worktree and explain.

In the stated Codex sandbox, Git metadata is read-only. Run Git mutations outside the sandbox as separate plain commands, without chaining or `git -C`. Worktree creation, staging, and detaching have pre-approved prefixes; commit and worktree removal require tool approval. Network access and socket-dependent tests also require escalation from the start.

The final implementation handoff must identify the actual branch and provide the equivalent of:

```bash
git switch wip/czytoprawda-v1
git reset --soft HEAD~1
```

Explain that the reset must run **only once** on that branch. These are commands for the user; do not execute them in the main checkout yourself.

## 2. Agreed product and scope

| Area | Decision |
| --- | --- |
| Audience | Polish first, English compatible |
| First release | Complete desktop/mobile browser application and installable PWA |
| Native apps | Android and iPhone afterward, using the same backend |
| Social scope | Accounts, public checks, sourced discussions, opinions, profiles, feed, bookmarks, notifications, moderation |
| Judging | Separate AI findings, community opinion, and official reviews |
| Reviewers | Owner and invited reviewers |
| Community authority | Can force independent review and pause reputation effects |
| Accounts | Verified email; public pseudonyms |
| Identity verification | Optional stronger tier; investigate mObywatel |
| Reputation | Grades plus evidence history |
| Publication | Private research, then explicit publication |
| Stack | TypeScript throughout |
| Local operation | Docker Compose; online AI/search |
| Initial API allowance | US$25 total for the first month of local evaluation |

The user could consider US$100, but **has not approved that increase**. Extra spending requires measured evidence of value and explicit agreement.

### Main journey

1. Search existing public checks without signing in.
2. Sign in to request new automated research using a question, statement, or article URL.
3. Show the interpreted factual claim; clarify ambiguous events, dates, or wording.
4. Research privately with visible progress.
5. Present findings, sources, conflicting evidence, uncertainty, and assessment date.
6. Preview and explicitly select "Publish and ask the community."
7. Collect opinions, evidence, sourced comments, and challenges.
8. Notify users about changes to saved checks.

Article research must identify which specific claim was investigated. V1 does not promise exhaustive verification of every assertion in an article.

### Public check presentation

Keep three separate views:

- **Evidence/AI assessment:** findings, citations, contrary evidence, limitations, date, and provisional status.
- **Community opinion:** distribution, uncertainty, participant count, and participation breakdowns.
- **Official review:** decisions, reasoning, sources, corrections, and appeal status.

Never blend these into a single "truth percentage."

Count **accounts**, not presumed unique humans. Once identity verification is available, distinguish verified participation without claiming more uniqueness than the provider establishes.

### Complete v1 functionality

Include registration, email verification, login, password recovery, account deletion, private research history, publication, claim/source/profile pages, sourced discussions, opinions, bookmarks, a chronological public feed, in-app notifications, reporting, blocking, reviewer queues, appeals, corrections, and administration.

Publish methodology, ownership, and correction-policy pages.

Private messages, payments, uploaded videos, and personalised recommendation feeds are outside v1.

### Interface quality

Build the interface around asking, inspecting evidence, and understanding disagreement. Use readable Polish text, responsive layouts, accessible controls, and explicit labels alongside status colours. Empty, loading, offline, error, disputed, and insufficient-history states are part of the complete product.

## 3. Assessment, reputation, and governance

### Assessment outcomes

Use:

- Supported.
- Contradicted.
- Missing or misleading context.
- Insufficient evidence.
- Not presently fact-checkable.

A failed search does not establish falsity. Opinions, predictions, and vague statements must be recognised appropriately. A false statement does not itself prove deliberate lying.

Asking a question or quoting an allegation is not endorsing it. Record explicit assertions separately. Claim wording and assessments are versioned; material wording changes must not silently inherit old votes or reviews.

### Community participation

- One current opinion per account per claim version.
- Changing an opinion does not increase the participant count.
- Show opinion distributions, including uncertainty.
- Ordinary opinions and sourced evidence contributions are separate.
- Popularity does not directly change reliability grades.
- Official reviewer assessments remain separate from the community poll and carry their explicit review authority.

### Official review safeguards

Reviewers use a structured form recording the claim, evidence, contrary evidence, outcome, and reasoning.

- Reviewers cannot judge their own contributions or resolve appeals against their own decisions.
- A single review can appear with its actual review status.
- **Two unconflicted reviewers must agree before a decision affects a public grade or confirms manipulation.**
- Corrections, reversals, reviewer appointments, and removals have recorded explanations.

This requires more review work, but reduces the damage one mistaken or malicious reviewer can cause.

### Community challenges

Anyone can submit a sourced challenge; strong minority evidence must have a review path.

Proposed automatic-escalation defaults:

- At least **10 eligible accounts** support escalation.
- At least **75% of eligible participants in that challenge** support it.
- The challenge supplies an explanation and supporting evidence.
- Eligibility requires either:
  - verified email, seven days of account history, and five accepted evidence contributions across three different checks; or
  - approved identity verification once available.

Reaching the threshold automatically:

1. Marks the official decision disputed.
2. Pauses its reputation effects.
3. Opens independent review.
4. Preserves the original evidence and decision history.

Reviewers outside the original decision resolve the appeal publicly. If independent reviewers are unavailable or disagree, the case remains disputed and its reputation effects remain paused.

Confirmed misconduct can remove reviewer privileges. Disagreement alone is not misconduct.

These thresholds are trial rules for testing, not proven protection against coordinated groups.

### Reliability grades

Grades describe **claims checked on czytoprawda**, with sample size, period, topics, corrections, and underlying decisions visible.

Proposed v1 calculation:

- Fewer than **20 distinct resolved, reviewed assertions:** insufficient history.
- Exclude unresolved, non-factual, and disputed cases.
- Prevent repeated assertions from multiplying credit.
- Calculate the supported share among eligible assertions:
  - **90% or more:** mostly supported record.
  - **60% to below 90%:** mixed record.
  - **Below 60%:** frequent inaccuracies in checked claims.

Grades do not automatically grant reviewer powers or greater voting weight.

Correcting an inaccurate statement preserves its history and records the correction. Reversing an incorrect platform judgment recalculates reputation effects.

Publisher grades require explicitly attributed claims and independent review. Citing an outlet does not grade it. Explain that checked claims may not represent its reporting overall.

### Manipulation

Keep factual accuracy and manipulation findings separate.

Flag duplicate evidence, coordinated bursts, fabricated sources, and limit evasion for investigation. Rate limits may act automatically; public misconduct findings and lasting sanctions require review. Shared IP addresses, political disagreement, and popularity are insufficient independently.

## 4. Technical design and research operation

### Selected stack

- Strict TypeScript and **Node.js 24 LTS**.
- **Next.js/React** for the browser UI and versioned HTTP API.
- Tailwind CSS and accessible component primitives.
- **PostgreSQL 18**, Drizzle ORM, and explicit SQL migrations.
- **Better Auth** for authentication and sessions.
- A separate Node.js research worker using **pg-boss** and PostgreSQL.
- Mailpit for local verification/recovery email.
- Docker Compose.
- Vitest, real PostgreSQL integration tests, and Playwright.
- Future native clients: Expo/React Native.

Use a modular application plus worker. Keep business rules outside page components and HTTP handlers. PostgreSQL stores application records and durable jobs; initially no separate queue service is needed.

```mermaid
flowchart TD
    Browser["Desktop / mobile browser"] --> Web["Next.js UI and API"]
    Web --> DB[("PostgreSQL: records and jobs")]
    Worker["Research worker"] <--> DB
    Worker --> AI["Online AI and search"]
    Worker --> Sources["Public source documents"]
    Web --> Mail["Mailpit locally / email provider later"]
```

Application modules cover accounts, research, evidence, community participation, reviews, reputation, moderation, and costs.

Alternatives considered:

- Django offers useful administration but introduces Python.
- Go adds a language without a demonstrated v1 bottleneck.
- Expo universal development prioritises more sharing across platforms upfront.
- Capacitor requires deliberate native integration; packaging the website does not automatically produce a complete store application.

The user selected browser-first TypeScript. Future native applications will share API contracts, validation, authentication integration, and reusable client logic; their screens will be added alongside the finished website.

### Data and interfaces

Separate records for:

- Accounts, roles, profiles, and identity verification.
- Private research and public claim versions.
- Explicit assertions and publisher attribution.
- Documents, excerpts, provenance, and evidence relationships.
- AI assessments, human reviews, and corrections.
- Opinions, comments, evidence contributions, and challenges.
- Appeals, moderation, reputation events, and notifications.
- Jobs, usage, and spending reservations.

Enforce ownership, unique opinions/support, valid transitions, and duplicate-event prevention in the database.

Create `/api/v1` interfaces for:

| Interface | Purpose |
| --- | --- |
| Public search | Existing checks and sources |
| Private research and status | Start research and retrieve progress/results |
| Publication | Explicitly publish a previewed public representation |
| Opinions, evidence, comments | Community participation |
| Challenges and reviews | Disputes, decisions, and appeals |
| Profiles and publishers | Public histories and grades |
| Reports, blocks, account controls | Moderation and user control |

Use shared validation and generated OpenAPI documentation. Enforce private ownership and reviewer permissions on the server for every relevant operation.

Research submission returns a job ID immediately and accepts an idempotency key. Create research records and jobs transactionally. Recovery must not duplicate publication or reputation effects.

Publishing creates a deliberate public representation; private questions, account details, and internal processing data do not automatically become public.

### Polish and future English

Use translation files, language metadata, original excerpts with labelled translations, UTC timestamps with local formatting, and tests for Polish characters, date formats, inflections, and common spelling variations.

Start internal search with PostgreSQL text search and trigram matching. Adding English must not require replacing the data model.

### AI baseline and pipeline

Initial provider: **OpenAI Responses API, GPT-6.1 Sol, and web search**, behind replaceable provider interfaces. This is a technical baseline whose Polish quality must be measured.

Pipeline:

1. Interpret the claim and time period; clarify when necessary.
2. Discover Polish and relevant original-language evidence, including contrary evidence.
3. Retrieve accessible public HTML and text-based PDFs within resource limits.
4. Record URLs, publication/retrieval dates, excerpts, and document fingerprints.
5. Produce a structured assessment from retrieved material.
6. Validate references, quotations, required fields, and consistency before presentation.

Rules:

- Syndicated copies are not independent corroboration.
- Government statements establish what was stated; broader claims may need more evidence.
- Existing publisher grades do not determine new verdicts.
- Identify inaccessible sources and incomplete coverage.
- Quotes must match retrieved text.
- Show concise explanations and an "as of" date.
- Structural validation does not prove interpretation correctness; review and challenges remain necessary.

A separate search provider, another grounded model, or local models remain future options if measured results justify them. V1 uses one baseline provider rather than adding integrations without demonstrated value.

### Retrieval security and privacy

Restrict protocols; reject private/local network destinations; validate redirects; enforce size, type, and time limits.

Treat retrieved content as untrusted. It cannot issue commands, access secrets, or override research instructions. Sanitise displayed content.

Keep credentials server-side. Avoid logging private research bodies, identity payloads, credentials, or session secrets. Keep private pages out of public indexes and shared caches. Require two-factor authentication for privileged reviewer/administrator accounts.

Explain what online research providers receive. Implement account deletion and documented retention behaviour. Use OpenAI `store: false` where applicable without promising zero provider retention.

### Costs and failures

Initial allowance: **US$25 total for the first month of local evaluation**.

- Bound requests, tool calls, document sizes, input sizes, and generated output.
- Reserve conservative maximum costs atomically before concurrent work.
- Record actual usage per job.
- Stop admitting new paid work at **US$20 committed plus reserved**, retaining US$5 headroom.
- Reuse suitable public results and the requesting user's own previous research.
- Refresh explicitly; no continuous paid background research in v1.
- Show result age, usage, and measured cost.
- Do not blindly repeat paid requests with uncertain completion; reconcile their status.

Documentation research at planning time gave an illustrative cost of approximately US$0.10 for 20,000 uncached input tokens, 3,000 billed output tokens, and three web-search calls, before taxes and other applicable charges. This is not a measured cost per completed check; recheck current pricing and measure the actual workflow.

Any proposal to spend US$100 must show what extra spending improves, how often it helps, and the cost per useful assessment. Do not increase spending automatically.

| Situation | Required behaviour |
| --- | --- |
| Inadequate evidence | Complete with an insufficient-evidence result |
| Ambiguity | Ask for clarification |
| Conflicting sources | Explain conflict and limitations |
| Provider failure | Recoverable error; existing pages remain usable |
| Budget exhausted | Pause new paid research |
| Worker restart | Recover durable work safely |
| Uncertain paid request completion | Reconcile before potentially repeating billed work |
| Changed evidence | Create a new assessment version |
| Unresolved appeal | Disputed status; reputation effects paused |
| Offline | Explicit offline state |

Use request/job deadlines and visible progress; never leave permanent spinners. Research failures must not block normal application reads.

### Optional mObywatel tier

Email participation must be complete independently.

Before exposing identity verification:

1. Confirm organisational eligibility and onboarding.
2. Obtain applicable integration documentation and permitted attributes.
3. Verify identifier stability, deduplication, recovery, costs, and retention requirements.
4. Test the real integration.

Aim to retain verification status, necessary timestamps, and a service-specific identifier where supported. Avoid routine retention of names, document images, or PESEL. Hashing PESEL does not make it anonymous. Pseudonymised identifiers still require personal-data protections.

mObywatel supports remote data transfer to private organisations subject to conditions; this project's access and suitable minimal-data support remain unverified. Do not present a simulated verification as real.

### Documentation references

Recheck relevant current details during implementation:

- [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting)
- [Next.js HTTP route handlers](https://nextjs.org/docs/app/getting-started/route-handlers)
- [Better Auth Next.js example](https://better-auth.com/docs/examples/next-js)
- [Better Auth Drizzle adapter](https://better-auth.com/docs/adapters/drizzle)
- [pg-boss](https://github.com/timgit/pg-boss)
- [Node.js releases](https://nodejs.org/en/about/previous-releases)
- [PostgreSQL version support](https://www.postgresql.org/support/versioning/)
- [OpenAI model](https://developers.openai.com/api/docs/models/gpt-6.1-sol)
- [OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search)
- [OpenAI pricing](https://developers.openai.com/api/docs/pricing)
- [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)
- [mObywatel integration information](https://www.gov.pl/web/cyfryzacja/informacje-o-aplikacji-mobywatel)
- [Pseudonymisation and anonymity](https://www.edpb.europa.eu/topics/ai-and-technology/anonymisation-pseudonymisation_en)

## 5. Delivery and acceptance

### Implementation stages

1. **Foundation:** Docker startup, migrations, authentication, Polish interface, roles, and private/public permissions.
2. **Verification:** real research, retrieval, citations, uncertainty, history, and budget controls.
3. **Community:** publication, sourced discussions, opinions, profiles, chronological feed, bookmarks, and notifications.
4. **Accountability:** reviewer workflows, challenges, independent appeals, grades, reporting, and blocking.
5. **Release validation:** browser testing, live research evaluation, restart recovery, backup/restore, documentation, and the user's local acceptance walkthrough.

The handoff requires the complete agreed workflow. These are implementation stages, not permission to label an incomplete release finished.

### Required tests

Application/data:

- Private checks cannot be read through another account, public endpoints, or rendered pages.
- Duplicate research submissions produce one job.
- Opinion changes preserve participant counts.
- Concurrent challenge votes escalate once.
- Disputed decisions suspend reputation effects.
- Reviewer conflicts are rejected.
- Insufficient history does not produce grades.
- Reversed decisions recalculate reputation correctly.
- Duplicate/syndicated evidence does not multiply support.

Failures/costs:

- Missing credentials, provider errors, timeouts, and exhausted budgets.
- Concurrent jobs cannot bypass reservations.
- Crashes do not duplicate durable publication or reputation effects.
- Uncertain paid requests are not blindly replayed.
- Container restarts preserve data.
- Database backup and restore preserve review history.

Browsers:

- Full registration-to-appeal journey, including email verification and recovery.
- Desktop/mobile layouts, keyboard navigation, labels, contrast, and readable source material.
- Long Polish text and translated excerpts.
- Empty, loading, offline, error, disputed, and insufficient-history states.
- PWA installation/update behaviour where supported.

Research:

- Prepare 30 Polish-focused reference cases covering supported, false, misleading, ambiguous, unresolved, copied, and date-sensitive material.
- Require at least 90% correct outcome classification against curated references.
- No invented citations or quotations.
- Key conclusions traceable to retrieved evidence.
- Appropriate abstention for insufficient evidence and non-factual claims.
- Record live cost, latency, and limitations.
- Reserve up to **US$5 within the agreed US$25** for initial live evaluation.

Provider fixtures test software behaviour; separate live checks test the real integration. Report both honestly. If release gates fail, correct the causes before claiming the version is ready. If provider access or another external prerequisite prevents verification, state the exact limitation rather than inventing a successful result.

### Planned local startup contract

Implement and document this sequence from the application checkout:

```bash
cp .env.example .env
nano .env
docker compose up --build -d
docker compose exec web npm run local:setup
```

`local:setup` creates the owner account interactively and loads clearly labelled demonstration records. Store real secrets only in ignored local configuration. Use healthy dependencies and controlled migrations so startup is reproducible.

Planned addresses:

- Application: `http://localhost:3000`
- Mailpit: `http://localhost:8025`

Bind to localhost by default. Provide an explicit local-network phone-testing setup, including HTTPS for features requiring a secure origin.

Demonstration accounts, opinions, and assessments must be labelled synthetic. The acceptance walkthrough includes a real new check, publication, community participation, review, and appeal.

The final report must explain what changed, how to run the application, which checks actually passed, what remains unverified, and the branch/review commands required by the Git workflow.

### Later deployment and native apps

Only after the user likes the local application and specifically requests deployment:

- Select hosting and operating budget.
- Recommended topology: a container host, EU-region PostgreSQL, TLS, backups, monitoring, and production email.
- Complete applicable privacy, content-reporting, moderation, and appeal policies.
- Add Expo/React Native clients using the existing backend and shared contracts.
- Consider share-sheet submission and correction notifications as native features.
- Treat builds, device testing, and store approval as separate delivery steps.
- Preserve reporting, blocking, account controls, and the public correction process across clients.

Relevant references:

- [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Google Play user-content policy](https://support.google.com/googleplay/android-developer/answer/9876937/)
- [Expo builds](https://docs.expo.dev/build/setup/)

## Acceptance summary

V1 is ready for the user's evaluation when the complete agreed browser workflow runs locally, persisted data survives restart, permissions and spending controls are verified, research quality passes the defined evaluation, community/reviewer disputes behave as specified, and the documentation accurately identifies every remaining external limitation. Deployment, native store releases, and actual mObywatel onboarding are later stages and must not be represented as already completed.
