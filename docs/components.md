# Domain and Component Map

This document maps product domains to their routes, UI entry points, and supporting modules. It intentionally avoids duplicating the complete `src/` tree, because file-by-file inventories become stale quickly.

Update this map when a route, domain boundary, important entry point, or ownership rule changes. Ordinary file additions inside an existing domain do not require an update.

## Runtime flow

```text
Astro route
  -> layout and page composition
  -> React or Astro domain component
  -> reusable logic in src/lib
  -> singleton Supabase client
  -> PostgreSQL tables and views
```

Astro owns routing and build-time page composition. React components own interactive state and client-side Supabase operations. Shared data-access and transformation logic belongs in `src/lib/` rather than page files.

## Domain map

| Domain | Routes | UI entry points | Supporting modules |
|---|---|---|---|
| Experimental landing | `/landing` | `HomeExploration.tsx`, `PublishedAnalysisList.tsx` | `lib/analysis-indicators.ts`, `lib/paths.ts` |
| Indicator catalog | `/` | `Dashboard.astro`, `IndicatorCard.tsx` | `data/indicators.json`, `lib/frequency.ts`, `lib/paths.ts` |
| Authentication and navigation | `/login` | `Welcome.astro`, `LoginForm.tsx`, `Navbar.tsx`, `Breadcrumbs.tsx`, `AuthSessionBootstrap.tsx` | `lib/login.ts`, `lib/auth-session.ts`, `lib/use-auth-session.ts`, `lib/supabase.ts` |
| Posts and validation | `/post`, `/postlist` | `PostDetail.tsx`, `PostCard.tsx`, `PostListClient.tsx`, `PostListFilters.tsx` | `lib/supabase.ts`, generated database types |
| Indicators and series | `/indicators/[id]/data`, `/series/[frequency]/[id]` | `ApprovedSeriesLoader.tsx`, `ApprovedSeriesSelector.tsx`, `IndicatorChart.tsx`, `IndicatorPostsLoader.tsx`, `SeriesForm.tsx` | `lib/frequency.ts`, `lib/series-form-draft.ts`, `lib/url-title.ts` |
| Analyses | `/analisis`, `/analisis/nuevo`, `/analisis/editar` | `AnalysisBuilder.tsx`, `AnalysisViewer.tsx`, `components/analysis-builder/` | `lib/analysis.ts`, `lib/macro-events.ts` |
| Macro events | `/eventos` (public), `/admin/macro-events` (redirect) | `components/macro-events/MacroEventsPage.tsx`, `MacroEventForm.tsx` | `lib/macro-events.ts`, `lib/macro-event-catalog.ts` |
| User workspace | `/user`, `/user/reviews`, `/user/analisis` | `components/user/UserPosts.tsx`, `UserReviews.tsx`, `UserAnalyses.tsx`, `UserEdit.tsx` | `lib/auth-session.ts`, `lib/paths.ts`, `lib/supabase.ts` |
| Shared shell | All routes using the main layout | `layouts/Layout.astro`, `Navbar.tsx` | `styles/global.css`, `lib/paths.ts` |

Paths in the table are relative to `src/` unless they begin with `/`.

## Important entry points

### Event catalog

`MacroEventsPage.tsx` owns catalog pagination and management actions. `EventCatalogFilters.tsx` groups status, topic, geography and date controls. `MacroEventCard.tsx` presents event content and provenance; `EventCorrections.tsx` loads correction links on demand. `lib/macro-event-catalog.ts` owns catalog-specific RPCs and cursor queries, separate from `lib/macro-events.ts`, whose full-event loader remains available to analysis readers and editors.

### Application shell

- `src/layouts/Layout.astro`: global document shell, styles, and navigation.
- `src/pages/index.astro`: indicator catalog.
- `src/pages/landing.astro`: experimental landing page with reader and analyst entry points, recent public analyses, and the indicator catalog. Each landing page simulation links to public analyses through their saved indicator IDs, the matching series, and the new editor with a validated indicator preset. Preset drafts are stored separately by indicator to preserve the general draft.
- `src/pages/login.astro`: authentication route.
- `src/components/LoginForm.tsx`: login-first authentication with signup fallback, recovery email requests, and password updates. Supabase intentionally does not distinguish missing accounts from incorrect passwords; only `invalid_credentials` triggers the signup fallback. Recovery and confirmation redirects respect the deployment base path. Add the deployed `/login` URL (including its `?recovery=1` variant) to Supabase Auth's allowed redirect URLs. `Welcome.astro` preserves the recovery hash marker before the shared client consumes it.
- `src/components/Navbar.tsx`: desktop and mobile navigation, including the public events catalog.
- `src/lib/paths.ts`: deployment base-path helpers. Cloudflare uses `/`; the explicit GitHub Pages rollback target uses the repository prefix. Internal links must use these helpers where required.

### Supabase and generated types

- `src/pages/e2e-environment.json.ts`: public configuration metadata used by manual E2E prerequisite checks in development and static preview; exposes the Supabase URL, never keys or session state. Tooling and browser ownership live in `scripts/e2e-*.mjs`; see `docs/e2e.md`.

- `src/lib/supabase.ts`: singleton application client and database-type re-exports.
- `src/types/database.types.ts`: generated table interfaces; never edit manually.
- `scripts/generate-types.ts`: official Supabase CLI type-generation wrapper.
- `database/schema.sql`: consolidated application schema reference, generated by `scripts/generate-schema.mjs`; table purposes and business rules are documented in `docs/database-schema.md`.
- `supabase/migrations/`: versioned database schema and policy history.
- `supabase/config.toml`: local Supabase CLI configuration.

### Analysis builder

`src/components/analysis-builder/` is the most developed domain folder:

- `analysis-builder.types.ts`, `analysis-builder.data.ts`, and `analysis-builder.utils.ts`: compatibility exports for shared modules in `src/lib/`.
- `use-analisis-state.ts`: orchestration, loading, and derived state.
- `AnalysisSidebar.tsx`: editor controls.
- `AnalysisContent.tsx`: editable analysis canvas.
- `../analysis/AnalysisContainer.tsx`: controlled composition shared by editor and viewer, choosing `charts/CalendarChart.tsx` or `charts/IndexZeroChart.tsx`.
- `../analysis/charts/HighchartsAdapter.tsx`: shared Highcharts lifecycle; `chart-options.ts` supplies common options and provenance tooltips.
- `../analysis/AnalysisSources.tsx`: shared mode-aware source cards.
- `SourceConflictResolver.tsx`: source conflict handling.

`src/components/AnalysisBuilder.tsx` and `AnalysisViewer.tsx` are the public entry components for editing and reading analyses.

The [calendar and index-zero separation proposal](analysis-chart-separation.md) records the pre-refactor investigation. The implemented boundary keeps configuration in the editor hook or viewer, neutral types in `lib/analysis-types.ts`, indicator lookup in `lib/analysis-indicators.ts`, shared preparation in `lib/analysis-chart.ts`, and mode-specific series in `lib/analysis-calendar.ts` and `lib/analysis-index-zero.ts`. Calendar colors identify indicators and period backgrounds; index zero displays one selected indicator with period-colored lines. Month offsets and optional base-100 mathematics remain independent.

`analysis.chart_settings` persists indicator color assignments and the selected index-zero indicator, including when creating versions. Legacy empty settings use deterministic defaults. Viewer changes remain local. Apply the additive migration before deploying this client.

## Dependency direction

Prefer dependencies in this direction:

```text
pages -> domain components -> shared components and lib -> Supabase client/types
```

Avoid importing UI component types from `src/lib/`. If a type is shared by data access and UI, place it in a domain-neutral module and import it from both layers.

## Placement guidance for new work

- Keep page front matter focused on route parameters, redirects, and page composition.
- Add domain UI beside the closest existing domain folder.
- Create a new domain folder when a feature gains several related components; do not add an unrelated cluster to the root of `src/components/`.
- Put pure parsing, validation, URL, and data-access logic in `src/lib/`.
- Keep Supabase/RLS integration tests in `tests/rls/`; creating tests requires an explicit user request.
- Keep product notes and positioning under `docs/`, never inside `src/components/`.

## Known structural pressure

Several legacy components at `src/components/` combine data access, state, and presentation. When changing them substantially, prefer extracting cohesive logic rather than performing a repository-wide move. The intended long-term direction is domain-oriented grouping, but migrations should remain incremental and reviewable.

**Last reviewed:** 2026-08-27
