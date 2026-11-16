# Database Schema Guide - Absent Aurora

## Overview

This guide describes the data model and how to work with it safely in the app.

Use [`database/schema.sql`](../database/schema.sql) for the consolidated application schema: tables, columns, constraints, indexes, views, functions, triggers, RLS policies, grants and default privileges. It includes application-owned schemas such as `public` and `private`. This guide explains what the tables store and the business rules agents must preserve.

The snapshot is generated from a database with the official Supabase CLI. Do not edit it manually or execute it as an incremental update. `supabase/migrations/` remains the source of versioned changes and the deployment mechanism. This is not a declarative-schema workflow.

The export contains no row data, users, credentials or Storage files. Supabase-managed service internals and cluster role definitions are outside its scope; it assumes a Supabase environment with its standard roles and managed schemas. It is not a complete project backup. Recreate a development environment through the migrations and `supabase/config.toml`.

Analysis presentation settings are stored in `analysis.chart_settings` (JSON object):
`indicatorColors` maps indicator IDs to stable hex colors, and `indexZeroIndicatorId`
selects the indicator compared across periods. Empty legacy settings use deterministic
client defaults. The atomic save RPC writes these settings; published-content protection
and version copying include them. The database requires a JSON object, but does not
validate its individual keys, indicator membership or color values.

Core rules:
- Data submissions are immutable
- Validation history is append-only for browser roles; reviewers cannot validate their own submissions.
- Posts move through controlled status transitions

---

## Data Model Definitions

### serie_posts
Purpose: metadata for each submission (one indicator per post).

Key fields:
- `id`: unique post identifier (UUID)
- `indicator_id`: indicator code (for example, `E01`, `S15`)
- `submitted_by`: user who created the post
- `data_source`: data origin name
- `url`: optional source URL
- `frequency`: `monthly`, `annual`, or `quarterly`
- `status`: `pending`, `approved`, `rejected`, or `disabled`
- `notes`: optional submission notes, immutable with the rest of the content; review notes belong in `serie_validations.validation_notes`
- `submitted_at`, `created_at`, `updated_at`: lifecycle timestamps

Business constraint:
- Post content is immutable. Only status transitions are allowed.

### serie_data
Purpose: time-series points attached to a post.

Key fields:
- `id`: unique row identifier
- `post_id`: parent post reference
- `date`: time point
- `value`: numeric value

Format rules:
- Annual series use `YYYY` at the input boundary and are stored as a SQL date on January 1.
- Monthly and quarterly series use `YYYY-MM-DD`

These frequency conventions are application rules. `serie_posts.frequency` has no enum/check constraint, and `serie_data.date` is a SQL date without a frequency-specific constraint. `create_series_with_points` converts any four-digit year input to January 1; it does not check that the post frequency is annual. Values use `numeric(20,6)`.

Relationship:
- One post has many data points.

### serie_validations
Purpose: event log of peer validations.

Key fields:
- `id`: unique validation event id
- `post_id`: referenced post
- `validated_by`: reviewer user id
- `validated_at`: validation timestamp
- `validation_status`: `approved` or `rejected`
- `validation_notes`: optional reviewer notes

Constraint:
- A user can validate the same post only once.
- Authenticated editors and administrators can read pending reviews before voting. Other authenticated users can read their own reviews and, after submitting one, other reviews of that series. Non-pending reviews remain readable by authenticated users. The private lookup avoids recursive RLS; the summary view uses invoker permissions to respect review visibility. Anonymous users cannot read validation rows.

---

## Derived Views

### approved_series_view
Purpose: exposes observation rows joined to their post metadata, filtered to posts with status `approved`. It returns `post_id`, `indicator_id`, `data_source`, `frequency`, `date` and `value` for charting.

### duplicate_data_detector
Purpose: highlights duplicated indicator/source/date/value points across posts.

Usage:
- Review possible duplicated submissions
- Support moderation and quality checks

### validation_summary
Purpose: summarizes validations per post.

Usage:
- Show approval/rejection totals
- Build validation dashboards and review queues

`validation_summary` uses `security_invoker = true`: its totals and reviewer arrays include only the validation rows visible to the caller. Anonymous callers lack SELECT access to `serie_validations`, so this view is not an anonymous summary endpoint. `approved_series_view` and `duplicate_data_detector` use the default owner permissions rather than invoker permissions; the latter excludes `disabled` posts but includes other statuses.

---

## Application Role Assignments


### user_roles

Purpose: stores application role assignments for Auth users. Its trigger synchronizes assignments into `app_metadata.role`; application authorization reads the current session JWT, not this table. Only administrators may manage assignments through the protected policies. Issued tokens must be refreshed before role changes affect authorization.

`user_id` is the primary key and references `auth.users` with cascading deletion, so each user has at most one assignment row. `role` accepts `admin`, `editor` or `user`. Administrators can read assignments, but cannot insert, update or delete their own assignment through browser policies. Updates are granted only on the `role` column. The `on_user_role_change` trigger sets the metadata role on insertion/update and removes only that key on deletion, preserving other metadata.

## Analysis and Event Domain Definitions

Analysis tables store the `AnalysisState` from the analysis form; macro events are shared records referenced by analyses.

### analysis
Root analysis record.

Only the creator or an administrator may delete an analysis, and only while it is a draft. PostgreSQL checks the administrator role in the authenticated JWT's `app_metadata.role`; role changes take effect when the token is refreshed. Dependent analysis configuration rows are removed by cascading foreign keys. Browser roles cannot truncate analyses.

Maps:
- `titulo` -> `title`
- `descripcion` -> `description`
- `modoAlineacion` -> `alignment_mode`
- `region` -> `region`
- `showBase100Line` -> `show_base100`

Authenticated users can copy any public analysis with `create_analysis_version`; authors can also copy their own hidden analyses. The transaction creates a draft attributed to the caller with a new ID, copies its configuration and recorded references, and links it to the immediate predecessor through `previous_version_id`. Each version retains its own references and validity is checked against their current status. Copying a hidden analysis does not make the original public. If the predecessor becomes inaccessible, the viewer reports that it is unavailable without exposing its contents.

The schema does not record an analysis-level invalidation timestamp. Reference status history records individual changes and cannot establish an authoritative invalidation date for the analysis.

Published configuration and version links are immutable. RLS permits authors to change configuration rows only while their analysis is a draft; published analyses may still change visibility without changing their content.

Draft and hidden roots and their configuration are readable only by their author; public analyses are readable by everyone. Administrators do not gain read access to another author's private analysis through this policy. The root UPDATE/DELETE policies include an administrator condition, but do not bypass SELECT visibility or the immutability trigger.

`status` accepts `draft`, `public` and `hidden`; `alignment_mode` accepts `indice_cero` and `calendario`. Once an analysis leaves `draft`, it cannot return to draft. Ownership and predecessor links cannot be changed, even while it is a draft.

### analysis_indicators
Stores selected indicators for an analysis, preserving UI order.

The primary key is `(analysis_id, indicator_id)`. Indicator IDs are catalog codes, not foreign keys to a database indicator table.

### analysis_periods
Stores configured periods (`name`, start/end dates, color, order).

The client supplies the period UUID. PostgreSQL requires `end_date >= start_date` and a six-digit hex color (`#RRGGBB`).

### analysis_source_selections
Stores the post used for every displayed `(indicator, date)` point, including points with only one available source. Saved analyses load only these references, so later catalog additions do not add or replace points. Older analyses may contain only explicit conflict choices and cannot reconstruct missing original references from this table. The reader loads recorded posts regardless of their current status and flags points from posts that are no longer approved. Missing references and retrieval failures are reported as unknown, not as confirmed invalidation.

An explicit source selection must not fall back to another post if unavailable. Saving is blocked when an active selected reference or event cannot be recovered. `data_source` is immutable text on a series, not an independent source record with its own lifecycle. Only approved series and valid events are usable; all other defined states invalidate their use independently of analysis visibility.

These capture and validity requirements are application rules. The database primary key is `(analysis_id, indicator_id, date)`, and the foreign key guarantees that `post_id` exists. It does not verify that the post is approved, matches the selected indicator, or contains an observation for the selected date. `save_analysis` persists the supplied references without performing those checks.

Sources have no independent status by domain definition. Validity is evaluated per referenced series; invalidating a series does not affect other series with the same source name. Source-related warnings identify the source of the affected series, not a separate source lifecycle.

`reference_capture_version` records capture provenance independently of visibility and validity: `0` means reference completeness is unverified; `1` identifies the full-reference capture workflow used by new `save_analysis` calls. Existing rows default to `0`, since their completeness cannot be established retrospectively. Versions inherit the flag, and a trigger prevents changing it. Saving an existing draft does not upgrade its provenance. This is workflow metadata, not proof that an arbitrary API caller submitted every point. Unverified references are shown explicitly in the reader, editor and user list; missing historical points are never reconstructed from today's catalog.

The analysis reader and user analysis list check the current status of recorded source posts and events. Restoring a series to `approved` or an event to `valid` removes its invalidity on the next check. Transitions recorded after the status history migration contain a reason when invalidating use, an actor and a timestamp. Earlier transitions have no recorded history and are displayed as unavailable rather than inferred.

### macro_events

Any authenticated user, including an account without an application role, can create a macro event with initial status `valid`. Public reading is allowed. Existing content is immutable; a correction creates a new event. Only editors and administrators may invalidate or restore events, and only administrators may delete unreferenced events through the protected RPCs.

`corrects_event_id` optionally references the immediate event being corrected. Creation records this link atomically with the new event; corrections can themselves be corrected and an event can have several corrections. The predecessor must already exist, identity and correction links cannot be updated, and the foreign key prevents deleting an event with corrections. Creating a correction does not change the predecessor's validity or replace references in saved analyses. Existing rows retain a null link because historical correction provenance was not recorded and cannot be inferred from matching content.


`topic` uses the `macro_event_topic` enum: `politics`, `economy`, `nature`, `health` or `social`. `source_url` is required text, but the database does not validate its URL format. Dates are SQL dates; there is no table constraint requiring `end_date >= start_date`.

The catalog uses read-only, security-invoker RPCs. `search_macro_events` combines status, topic, normalized geography and inclusive date overlap, returning at most 20 event rows and a `has_more` flag. A bounded 21-row internal lookahead avoids an exact total count. Ordering and the cursor use `(start_date DESC, id DESC)` with a matching composite index. A null end date means a point event on its start date. Lower and upper date bounds are independently optional; a specific date passes the same value as both bounds.

`macro_event_locations` returns distinct normalized geography values across the accessible catalog, independent of result pages. Normalization collapses whitespace, trims and lowercases; stored event content remains unchanged. `macro_event_context` batches immediate predecessor names and all direct-correction counts for up to 20 event IDs. Correction lists load in pages only when opened. Linked events outside the results are fetched individually and shown separately without changing the active filters. All RPCs retain caller permissions and existing RLS. Analysis readers/editors retain their separate full-event loading path.

### analysis_macro_events
Stores selected macro events and marker customization. Events are valid or invalid; referenced events cannot be deleted. Invalid events remain visible in saved analyses and cannot be newly selected.

The primary key is `(analysis_id, macro_event_id)`. `marker_mode` accepts null or `none`, `start`, `end`, `both`; `marker_color` accepts null or `#RRGGBB`. Null uses the client default. The foreign key enforces event existence, but selecting only valid events is an application rule rather than a database constraint.

### status_change_history
Append-only history of series and event status transitions. The transactional `change_record_status` function checks the JWT role, enforces the reason rules below and records the old and new state, actor and time. No-op requests create no history. Administrators and editors can change status; only administrators can delete series or events, and references prevent deletion. Series and their observations are created atomically by `create_series_with_points`; browser clients cannot edit existing content or append observations later. Existing history is not backfilled.

`record_type` is `series` or `event`. `record_id` is a UUID without a foreign key, so history remains after the referenced record is deleted. Browser roles have public read access and no direct write access. Append-only behavior applies to browser clients; privileged database operations can bypass that access boundary.

---

## Status and Integrity Rules

### Status transitions
- `pending`, `approved`, and `rejected` may transition among one another or to `disabled`.
- Administrators can change a series between any defined statuses, including from `disabled`; editors cannot leave `disabled`.
- Administrators must provide a nonblank reason for every actual series or event status change.
- Editors must provide a nonblank reason when entering `rejected` or `disabled`, leaving `approved`, or invalidating an event. Editors can restore an event without a reason.

### Immutability
- Do not edit existing post metadata or data points.
- If a submission is wrong, create a new post.
- Browser clients cannot update, delete, or truncate validation events. An authenticated user may validate another user's series in any status, once per series.

### Cascading behavior
- Removing a post also removes its data points and validations.
- Removing an analysis cascades to its indicator, period, source-selection and event-selection rows. A referenced predecessor analysis cannot be deleted.
- Source selections prevent deleting referenced posts; event selections and correction links prevent deleting referenced events.
- Deleting an Auth user cascades to their analyses and role assignment. Series authors and validation actors are UUID values without Auth foreign keys in this snapshot.

---

## How to Use This Schema in the App

### Read path
1. Load posts and related series points for dashboards and detail pages.
2. Use validation summary data for review states.
3. Use duplicate detector data for moderation and data quality workflows.

### Write path
1. Create a new post with `pending` status and all related data points atomically.
2. Corrections create a new post.
3. Reviewers append validation events.
4. Update post status according to review outcome.

### Safe update strategy
- Prefer insert-only behavior for content changes.
- Use `disabled` for soft-removal of invalid/outdated posts.

### Client integration guidance
- **Never generate or hand-write TypeScript types for Supabase tables.** Always import the existing types from `src/lib/supabase.ts`. 
- Always handle Supabase errors before using returned data.
- Keep all user-facing strings in Spanish.

---

## Operational Instructions

- Versioned DDL and policies: `supabase/migrations/`, captured from the source project with `pnpm run supabase:cli db pull --remote=<project-ref>`; review the SQL and any request to update remote migration history.
- Migration process: create SQL with `pnpm run supabase:migration:new <name>`, validate locally or on a dedicated test database, and review `pnpm run supabase:cli db push --remote=<project-ref> --dry-run --skip-vault` before an authorized deployment.
- Refresh the consolidated SQL after applying migrations to the source database:
  ```bash
  pnpm run generate:schema
  # Or explicitly export production:
  pnpm run generate:schema --remote=yrffsentjvbkoycyxbdb
  ```
  The default source is local. Remote export requires CLI authentication; Docker must be available for `pg_dump`. The generator preserves the previous snapshot if export fails. Review the diff for schema completeness and unexpected changes, then commit `database/schema.sql`. Update this guide when table purposes or business rules change.
- Version control: commit migrations and `supabase/config.toml`; exclude credentials and `supabase/.temp/`.
- Type generation uses the official CLI to introspect the linked database; `db pull` does not refresh application types automatically.
- **After applying database schema changes, regenerate TypeScript types by running:**
  ```bash
  pnpm run generate:types
  ```
  This updates the generated `Database` type used by `createClient<Database>` in `src/lib/supabase.ts`. For a running local database, use `pnpm generate:types --local`. Run `pnpm check` and `pnpm build` after generation. The wrapper preserves the last generated file if the CLI fails.
- If enabling RLS, validate with real user sessions and role-scoped tests.
