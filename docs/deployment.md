# Cloudflare deployment and rollback

## Build and publication

Use scripts in `package.json`:

```bash
pnpm install --frozen-lockfile
pnpm run check
pnpm run build
pnpm run preview
pnpm run build:cloudflare
pnpm run deploy:dry-run
```

`cf`, its configuration parser, and the Build Output utilities are pinned together because their beta interfaces can change. `scripts/package-cloudflare.ts` packages the existing Astro `dist` with the official utilities. The static hosting configuration does not require an adapter, Worker handler, or SSR. The production deploy applies application database migrations before uploading assets, as described below. `.cloudflare/output` is generated and ignored. Do not use `cf init` here: its Astro auto-configuration installs an adapter. `cf deploy --prebuilt` consumes the validated output without rebuilding or reconfiguring Astro.

`pnpm run build` fails before bundling when required public Supabase variables are missing or a privileged key is supplied. Shell variables take precedence over dotenv files. Cloudflare builds additionally reject local or non-HTTPS Supabase URLs. Only the public URL and anonymous/publishable key belong in browser code; service-role credentials and Cloudflare deployment tokens must never use the `PUBLIC_` prefix.

Astro loads application environment files for its active mode, preserving its standard precedence. The separate build preflight validates production files without injecting them into development. Set configuration variables such as `SITE_URL` and `DEPLOY_TARGET` in the shell or build platform environment; Astro configuration does not preload dotenv files.

Connect the Worker defined in `cloudflare.config.ts` to the GitHub repository in Workers Builds. Configure:

| Setting | Required value |
| --- | --- |
| Repository / root | `Benj4/absent-aurora` / repository root |
| Production branch | `master` |
| Non-production deploy command | `pnpm run check` (validation only) |
| Build command | `pnpm install --frozen-lockfile && pnpm run build:cloudflare` |
| Deploy command | `pnpm run deploy` |
| Node runtime | Match `mise.toml` |
| Package manager | Exact `packageManager` in `package.json` |
| `SKIP_DEPENDENCY_INSTALL` | `true` (the build command installs with the frozen lockfile) |
| `PUBLIC_SUPABASE_URL` | Existing production Supabase HTTPS API URL |
| `PUBLIC_SUPABASE_ANON_KEY` | Public anonymous/publishable key for that project |
| `SITE_URL` | `https://absent-aurora.bdiazcaballero.workers.dev` |
| `SUPABASE_ACCESS_TOKEN` | Build secret: scoped Supabase token for production migrations |
| Deployment credentials | Cloudflare-managed build token; never committed |

`pnpm run deploy` requires the platform's `WORKERS_CI_BRANCH=master` and `WORKERS_CI_COMMIT_SHA`, matching the checkout and packaged revision. It checks the current remote `master` SHA immediately before deployment and rejects stale output; Git read access must work inside Builds. Do not override platform metadata. Wait for each production deployment to finish before merging again, retrying a build, or applying migrations manually. The script does not provide a deployment lock; the SHA checks do not eliminate concurrent execution. Preserve the last successful deployment when build/check/deploy fails. A single Workers Builds trigger owns production; do not add a GitHub Actions deployment in parallel.

## Database migrations

`pnpm run deploy` checks the production branch, checkout and packaged revision, requires `SUPABASE_ACCESS_TOKEN`, then applies pending migrations to the explicit production project `yrffsentjvbkoycyxbdb`. It invokes `supabase db push --remote=yrffsentjvbkoycyxbdb --skip-vault --yes` and only publishes the prebuilt assets if that command succeeds. It checks remote `master` again after migrations to reject a superseded release. Completed database migrations remain applied if publication fails or a newer commit prevents it.

Add `SUPABASE_ACCESS_TOKEN` as an encrypted secret in the Worker's **Build variables and secrets**, not runtime variables or a `PUBLIC_` variable. Use a scoped token restricted to the production project. With token-based authentication, the installed CLI lists `database_write`, `database_pooling_config_read`, `projects_read`, and `branching_production_read` as potentially required permissions; verify the token with a remote dry run. Do not copy a developer's full-access login token into CI. See [Supabase token scopes](https://supabase.com/docs/guides/platform/personal-access-tokens).

The build command, `deploy:dry-run`, and non-production `pnpm run check` do not apply migrations. Review and validate SQL before merging it into `master`. Keep migrations compatible with the currently serving client, which remains active until publication. Do not edit migrations already applied to production.

Compare the repository migrations with the production project's migration history before releasing database-dependent client changes:

```bash
pnpm run supabase:cli migration list --remote=yrffsentjvbkoycyxbdb
```

Supabase CLI v3 targets the local stack by default; the explicit remote target is required. Remote inspection requires CLI authentication. Review pending SQL and a remote `db push --dry-run` before requesting authorization to apply it. Apply compatible, additive database changes before publishing their dependent client; a failed migration must prevent that publication. Do not add migration writes to preview builds or assume a web rollback reverses database changes.

For a separately authorized manual database release, run:

```bash
pnpm run supabase:cli db push --remote=yrffsentjvbkoycyxbdb --skip-vault --yes
pnpm run supabase:cli db push --remote=yrffsentjvbkoycyxbdb --dry-run --skip-vault
pnpm run generate:types --remote=yrffsentjvbkoycyxbdb
pnpm run ci
```

Authenticate with `pnpm run supabase:cli login` before remote operations. Use `pnpm run supabase:cli db push --remote=yrffsentjvbkoycyxbdb --dry-run --skip-vault` to inspect pending files before applying them. A dry run lists files without executing their SQL against production data. Validate migrations locally or on a dedicated test database, and review and commit the regenerated types with the release.

## Publish and verify

Merge the validated release into `master` to trigger the configured build and deploy commands. Check that the deployment succeeds for the expected commit, then verify the production URL: `https://absent-aurora.bdiazcaballero.workers.dev`.

To avoid builds on other branches, disable the non-production branch trigger. If those builds are enabled, keep their deploy command limited to validation.

Before changing Supabase Auth, export the current Site URL, allowed redirect URLs, and confirmation/recovery templates to a private operational record. Allow `https://absent-aurora.bdiazcaballero.workers.dev/login` and its `?recovery=1` destination. Keep the previous Pages destinations through the rollback window. Set Site URL to the Cloudflare origin at cutover; inspect templates for hard-coded Pages URLs. Sessions and browser drafts are origin-local and will not transfer automatically.

Validate confirmation, password recovery, sign-in/out, data reads, charts, and authorized writes with dedicated accounts and an isolated backend. Do not point write-flow previews at production or run integration tests without the repository's explicit authorization requirements.

Verify the following before retiring Pages. Keep release evidence and task progress in Linear:

- Deployed `master` commit, automatic Workers Builds run, Worker version and deployment IDs, and public HTTPS URL.
- Browser results for assets, navigation, direct nested routes/reloads, post and analysis query parameters, charts, and unknown-route HTTP 404 responses.
- Authentication confirmation/recovery results and the saved prior Auth settings.
- Trigger evidence that only `master` promotes, non-overlapping production execution, and failure evidence that a rejected build preserves the prior deployment.

Only after that evidence exists, remove Pages deploy/upload jobs, `pages:write`, `id-token:write`, and Pages-specific concurrency/environment settings from `.github/workflows/astro.build.yml`. Preserve useful validation. Old GitHub Pages links cannot receive Cloudflare HTTP redirects: retain a Pages transition artifact or explicitly agree on their retirement before disabling Pages hosting.

## Rollback

A web rollback does not reverse database migrations. Check compatibility with the migrated schema and review and authorize corrective database changes separately.

For a failed Cloudflare build, preserve the currently serving version. For a bad published version, disable the Builds trigger first, then redeploy the previous known-good Worker version from Cloudflare's deployment history. Record its commit/version and verify HTTPS, nested routes, and Auth before restoring automatic builds. Inspect `pnpm run cloudflare workers deployments --help` for the pinned CLI's operations before making changes.

To restore GitHub Pages after cutover, recover `.github/workflows/astro.build.yml` and the known-good source from the recorded pre-cutover revision in a reviewed rollback change. Preserve or archive its artifact before GitHub retention expires. Re-enable Pages' GitHub Actions source and workflow permissions. Build explicitly with `DEPLOY_TARGET=github-pages`, `GITHUB_REPOSITORY_OWNER=Benj4`, and `GITHUB_REPOSITORY=Benj4/absent-aurora`; the existing workflow now sets the target explicitly. Restore saved Supabase Site URL/template settings while keeping both origins allowed. Verify assets, navigation, nested routes and authentication under `/absent-aurora/`. No custom domain or DNS change is part of this migration.

References: [cf project builds](https://developers.cloudflare.com/cf/projects/), [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [branch controls](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/), [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).
