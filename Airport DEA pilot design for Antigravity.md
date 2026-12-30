# Airport DEA pilot - two councillor back office
## Build specification for Antigravity


Version 0.1 - 24 December 2026. Companion to anbc-sf-muse-network-architecture-gdpr-2026-12-24.md.
Pilot users: Dara MacCoille and Anne Marie Logue, Airport DEA, Antrim and Newtownabbey Borough Council.
Status: design only. Build with synthetic data. No real constituent data until DPIA, controller arrangement and processor DPAs are signed off.

## 1. Purpose
Replace the shared spreadsheet workflow for two councillors with a small, secure web app:
- Shared reference data both councillors use - groups, funding deadlines, street names, social planner.
- Private casework silos - each councillor sees only their own cases, enforced in the database.
- Joint drafts - one object, two approvers, eg a joint funding email to Airport groups.
- Anonymised trend counts - no names, small numbers suppressed.

Non-goals for the pilot:
- No public intake form yet. Design the table, do not expose the route.
- No email sending from the app. Drafts are copy-and-paste, councillors send from council email.
- No social posting from the app. Planner tracks approval and published status only.
- No in-confidence council material. Ever.
- No campaigning, canvassing or fundraising data.

## 2. Stack
- Next.js App Router, TypeScript, deployed on Vercel.
- Neon Postgres, EU region. Drizzle ORM with migrations checked into git.
- Auth: email magic link or passkey plus TOTP two-factor. No passwords stored by the app if avoidable. Sessions short-lived, revocable.
- Styling: Tailwind. Irish-first labels where agreed, English underneath. Ulster Irish only.
- Punctuation rule in all UI copy and seed content: single hyphen - only. No em dash, no en dash.
- Tests: Vitest for units, Playwright for the silo-isolation tests in section 9. Those tests are release blockers.

## 3. Environments and secrets
- local - Neon dev branch, synthetic seed only.
- preview - Vercel preview, Neon branch per preview or shared synthetic branch, access protection on.
- production - Neon main branch, EU region, backups on, point-in-time restore tested before real data.
- Secrets in Vercel env vars only: DATABASE_URL, AUTH_SECRET, email provider key. Never in code, chat, screenshots or seed files.
- Two named admins, accounts owned by party or cumann, not an individual.

## 4. Roles and permissions
Roles: admin, councillor, viewer (read-only Layer 1, for a researcher if agreed).
- admin - manages users, reference data, retention flags. Admin does NOT read Layer 3 casework by default. Break-glass access is a separate, audit-logged action requiring a reason.
- councillor - full access to own silo, read-write Layer 1, read Layer 2, approve own and joint drafts.
- viewer - Layer 1 read only. No Layer 2 small-area breakdowns, no Layer 3.

Enforcement, defence in depth:
1. App checks role and ownership on every request.
2. Neon row-level security on every Layer 3 table, keyed to current councillor id set per transaction.
3. Read-only database role for any public or reporting query, Layer 1 and Layer 2 views only.

## 5. Data model
All tables: id uuid, created_at, updated_at, created_by. Soft delete only where retention rules require it, otherwise hard delete with audit entry.

### Layer 1 - shared
- councillors - name, dea, party, council_email, role, active.
- deas - name, council.
- groups - name, dea_id, ward, type, activity, public_email, public_phone, funding_route, outreach_wave, outreach_status, last_contacted_on, notes. Seed from the 46 Airport DEA groups in the spreadsheet.
- funding_opportunities - title, funder, opens_on, closes_at, amount_min, amount_max, eligibility, url, notes, status.
- deadlines - title, due_at, owner_councillor_id nullable for shared, funding_id nullable, reminder_days_before, done.
- street_names - street, town, postcode_area, dea_id, irish_form, irish_form_source, irish_form_status (candidate, sourced, verified), council_stage, notes.
- street_status_history - street_id, stage, changed_on, outcome, reason, source.
- social_posts - title, platform (nextdoor, facebook, x), stage (smaoineamh, le_fiosru, ag_fiosru, dreacht_reidh, ag_fanacht_ar_fhaomhadh, faofa, sceidealaithe, foilsithe), owner_id, approved_by, publish_date, event_date, source_url, draft_text plain text no markdown for Nextdoor, notes.
- joint_drafts - title, body, created_by, status. joint_draft_approvals - draft_id, councillor_id, approved_at. A joint draft is send-ready only when every named approver has approved the current version. Editing resets approvals.

### Layer 3 - private silos
Every table below has owner_councillor_id and RLS policy: owner only, plus break-glass admin with reason.
- cases - owner_id, constituent_name, phone, email, address_line nullable, dea_id, issue_type, status (open, waiting_reply, waiting_constituent, closed), opened_on, closed_on, retention_until, lawful_basis, special_category_condition, consent_notes, summary.
- case_events - case_id, kind (note, letter_sent, reply_received, call, referral), body, happened_on, reply_due_on nullable. Reply clock: 14 days default for agency letters, configurable per event.
- referrals - case_id, from_councillor_id, to_councillor_id, constituent_agreed boolean, agreed_on, minimum_necessary_summary, status. Referral creates a new case in the receiving silo. It does not share the original case row.
- consents - case_id, purpose, given boolean, given_on, wording_version, withdrawn_on nullable.
- subject_access_exports - requested_on, due_on, completed_on, exported_by. Export file itself is not stored in the database.

### Layer 2 - anonymised
- Materialised view case_stats - month, dea_id, issue_type, opened_count, closed_count, median_reply_days. Suppress any cell with count under 5 at query time. No names, no free text, ever.
- Refresh nightly. View reads through a security-definer function so Layer 3 rows are never exposed to the reporting role.

### Audit
- audit_log - actor_id, actor_kind (councillor, admin, muse, system), action, table_name, row_id, reason nullable, at. Append-only, no update or delete grants.
- Muse actions are logged as actor_kind muse with the councillor it acted for.

## 6. Pages
- /login - magic link or passkey, then TOTP.
- / - dashboard. My open cases, replies overdue, deadlines next 30 days, posts awaiting my approval, joint drafts awaiting me.
- /cases - my silo only. Filter by status and issue type. New case form with lawful basis and consent fields required.
- /cases/[id] - timeline of case_events, referral action, retention date, subject access export button.
- /groups - Airport DEA groups, wave filter, outreach status, last contacted.
- /funding - opportunities and deadlines, closing soon first.
- /streets - street names with Irish form, source and council stage. Candidate forms clearly labelled, never shown as verified.
- /posts - social planner board by stage. Draft editor warns if Nextdoor text contains markdown characters or a large dash.
- /joint - joint drafts with approval state per councillor.
- /trends - Layer 2 counts, small numbers suppressed, no drill-down to cases.
- /admin - users, retention flags, audit log search, break-glass with reason.

## 7. Muse integration points
Muse does not write to the database directly in the pilot. Integration is by agreed surfaces:
- Export - councillor asks their Muse for a briefing, Muse reads an exported Layer 1 and own-silo summary the councillor provides or approves.
- Import drafts - Muse produces plain-text drafts to the style guide, councillor pastes into /posts or /joint. Approval stays human.
- Later phase, only after DPIA: scoped API tokens per councillor, Layer 1 read, own-silo read-write, every call audit-logged as actor_kind muse, token revocable in /admin.
Design the API routes now, keep them disabled behind a feature flag: MUSE_API_ENABLED=false.

## 8. Seed data
- Synthetic councillors for dev, real names only in production seed run by admin.
- Groups, funding deadlines and street names seeded from the existing spreadsheet and drafts - Layer 1 only.
- Cases seeded synthetic - invented names, issue types matching real patterns (street light, speed hump, crossroads), no real constituent detail.
- Seed script idempotent, refuses to run against production without an explicit flag.

## 9. Acceptance tests - release blockers
1. Councillor A cannot read, update or delete councillor B cases by UI, API or direct query with A credentials. RLS test at database level, not only app level.
2. Admin cannot read casework without break-glass, and break-glass writes an audit entry with reason.
3. Referral without constituent_agreed=true is rejected.
4. Joint draft edited after approval returns to unapproved for all approvers.
5. Trends view returns no cell with count under 5 and no free text.
6. Subject access export contains all rows for one constituent in one silo and nothing from the other silo.
7. Retention flag lists closed cases past retention_until, deletion writes audit entry.
8. Nextdoor draft containing markdown bold or an em dash shows a warning before save.
9. Preview deployment cannot connect to production database. Checked in CI.
10. Audit log cannot be updated or deleted by app roles.

## 10. Build order for Antigravity
1. Repo, Next.js, Tailwind, Drizzle, Neon dev branch, CI with tests.
2. Auth with two-factor, roles, session revocation.
3. Schema and migrations, RLS policies, audit log.
4. Layer 1 CRUD - groups, funding, deadlines, streets, posts.
5. Layer 3 cases and events, referral flow, retention flags, subject access export.
6. Joint drafts with versioned approvals.
7. Trends materialised view with suppression.
8. Dashboard aggregating the above.
9. Seed scripts, synthetic data, acceptance tests green.
10. Production setup checklist - EU region confirmed, backups tested, DPAs filed, privacy notice published, training done. Real data only after sign-off.

## 11. Open decisions
- Auth provider choice and email sender domain.
- Retention period for closed casework - needs data protection advice.
- Whether Anne Marie wants her existing cases migrated or starts fresh in the pilot.
- Irish-first UI everywhere, or Irish headings with English body.
- Who is second admin alongside Dara.

## 12. Guardrails for the build agent
- Synthetic data only until sign-off is recorded in this file.
- No real names, phone numbers or case detail in code, seeds, tests, screenshots or commit messages.
- Single hyphen in all copy. No markdown in Nextdoor draft fields.
- Nothing sends, posts or publishes from the app in the pilot.
- If a feature would weaken silo isolation, stop and flag it instead of building it.
