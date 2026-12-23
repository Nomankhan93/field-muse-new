import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const migrationPath = 'supabase/migrations/20261013000630_paid_publication_envelope.sql';
const marker = '-- C-r2 pending-only repair: classify existing rows before validating paid snapshots.\n';
const classification = "update public.work_opportunities\nset funding_state=case when payment_type='paid' then 'legacy_review_required' else 'not_required' end;";

export function repairPendingPublicationMigration(sql) {
  if (sql.startsWith(marker)) return sql;
  const anchor = ',\n  add constraint work_opportunity_paid_cap_snapshot_valid check(';
  if (sql.split(anchor).length !== 2 || sql.split(classification).length !== 2) throw new Error('Unknown 00630 layout; manual review required.');
  const withoutLateClassification = sql.replace(classification, '');
  return marker + withoutLateClassification.replace(anchor,
    ';\n\n' + classification + '\n\nalter table public.work_opportunities\n  add constraint work_opportunity_paid_cap_snapshot_valid check(');
}

export function preparationDecision(sql, applied) {
  // An applied migration is never rewritten, even if an earlier version is present locally.
  if (applied) return { changed: false, sql, reason: '00630 is already applied; preserved unchanged. Apply only forward migrations.' };
  const repaired = repairPendingPublicationMigration(sql);
  return { changed: repaired !== sql, sql: repaired, reason: repaired === sql ? 'Pending repair is already prepared.' : 'Pending 00630 requires classification before constraint validation.' };
}

function main() {
  if (!process.argv.includes('--prepare') && !process.argv.includes('--check')) throw new Error('Use --check or --prepare from the project root. Local Supabase only.');
  const config = readFileSync('supabase/config.toml', 'utf8');
  const project = config.match(/^project_id\s*=\s*"([A-Za-z0-9_-]+)"/m)?.[1];
  if (!project) throw new Error('Local Supabase project_id is missing.');
  const container = `supabase_db_${project}`;
  const query = (sql) => execFileSync('docker', ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8', stdio: ['pipe','pipe','pipe'] }).trim();
  const historyExists = query("select to_regclass('supabase_migrations.schema_migrations') is not null") === 't';
  const applied = historyExists && query("select exists(select 1 from supabase_migrations.schema_migrations where version='20261013000630')") === 't';
  const original = readFileSync(migrationPath, 'utf8');
  const decision = preparationDecision(original, applied);
  console.log(decision.reason);
  if (!decision.changed || !process.argv.includes('--prepare')) return;
  const digest = createHash('sha256').update(original).digest('hex');
  // Accept only the audited migration, not arbitrary changes in a user's working tree.
  if (digest !== EXPECTED_SHA256) throw new Error('00630 differs from the audited baseline; refusing to overwrite local changes.');
  const backupDir = '.fieldlance-patch-backups/2.43.1-C-r2-pending-upgrade';
  mkdirSync(backupDir, { recursive: true });
  const backup = `${backupDir}/00630-${digest}.sql`;
  writeFileSync(backup, original, { flag: 'wx' });
  writeFileSync(migrationPath, decision.sql);
  console.log('Prepared pending local migration. No database writes performed. Review the diff, then apply local migrations and run the populated upgrade test.');
}

const EXPECTED_SHA256 = '4c99017e75c879d6b417347aef4e3dac49a22918ed8e8e9ca0cbf207e08014db';
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (error) {
    console.error(error?.code === 'ENOENT' || error?.status ? 'Local migration history could not be verified. Start local Supabase/Docker; no migration file was changed.' : error.message);
    process.exitCode = 1;
  }
}
