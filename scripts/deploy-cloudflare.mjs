import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Fail closed outside the production Workers Builds trigger, including local/staging runs.
if (process.env.WORKERS_CI_BRANCH !== 'master' || !process.env.WORKERS_CI_COMMIT_SHA) {
  throw new Error('Production deployment requires a Workers Builds master trigger');
}
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const revision = JSON.parse(readFileSync('.cloudflare/output/revision.json', 'utf8'));
if (commit !== process.env.WORKERS_CI_COMMIT_SHA || revision.commit !== commit) {
  throw new Error('Build output does not match the Workers Builds commit');
}
function requireLatestRevision() {
  const latest = execFileSync('git', ['ls-remote', 'origin', 'refs/heads/master'], { encoding: 'utf8' }).trim().split(/\s+/)[0];
  if (latest !== commit) throw new Error('A newer master revision exists; refusing stale deployment');
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (!process.env.SUPABASE_ACCESS_TOKEN?.trim()) {
  throw new Error('Production deployment requires the SUPABASE_ACCESS_TOKEN build secret');
}

requireLatestRevision();
console.log('Applying production database migrations before publication...');
run('supabase', ['db', 'push', '--remote=yrffsentjvbkoycyxbdb', '--skip-vault', '--yes']);
// A newer merge may arrive while migrations run; keep the current web version in that case.
requireLatestRevision();
run('cf', ['deploy', '--prebuilt', '--tag', commit]);
