import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
const pkg=JSON.parse(read('package.json'));
const migrations=readdirSync('supabase/migrations').filter(x=>x.endsWith('.sql')).sort();
const sql=read('supabase/migrations/20261013000700_operational_sweep_integration.sql');
const funding=read('src/features/finance/ProjectFundingWorkspace.tsx');
const fundingCss=read('src/features/finance/ProjectFundingWorkspace.module.css');
const presentation=read('src/features/finance/financialPresentation.ts');
const team=read('src/features/projects/ProjectTeamWorkspace.tsx');
const market=read('src/features/workforce/WorkforceMarketplace.tsx');
const payables=read('src/features/payables/PayablesWorkspace.tsx');
const terms=read('src/features/workforce/AssignmentFinancialTerms.tsx');
const types=read('src/lib/supabase/database.types.ts');
const phase=read('docs/PHASE-2.43.1-G.md');
const spec=read('docs/FINANCIAL-CONTRACT-SPEC-2.43.1.md');
let passed=0;const ok=(name,fn)=>{fn();console.log('PASS '+name);passed++;};

ok('2.43.1-G release and migration head are registered',()=>{
  assert.match(pkg.version,/^(?:2\.43\.1-(?:G|H(?:-r1)?|I)|2\.44\.0|2\.45\.0)$/);
  assert.ok(migrations.at(-1)===(['2.43.1-I','2.44.0','2.45.0'].includes(pkg.version)?'20261013000800_public_rpc_abuse_limits.sql':'20261013000700_operational_sweep_integration.sql'));
  assert.equal(pkg.scripts['test:operational-finance-2431g'],'node scripts/test-operational-finance2431g.mjs');
});
ok('bounded sweep filters eligibility before LIMIT and never limits generic pending rows first',()=>{
  assert.match(sql,/where c\.project_id=p\.id[\s\S]*c\.status='pending'[\s\S]*o\.reply_by<now\(\)[\s\S]*not exists[\s\S]*order by o\.reply_by,c\.created_at,c\.id[\s\S]*limit \(sweep_limit-released\)/i);
  assert.doesNotMatch(sql,/c\.id\s+in\s*\(\s*select\s+id\s+from\s+public\.project_funding_commitments[\s\S]*status='pending'[\s\S]*limit/i);
});
ok('sweep locks closure/currencies and uses deterministic SKIP LOCKED selection',()=>{
  assert.match(sql,/lock_project_closure_scope\(p\.id\)/i);
  assert.match(sql,/lock_project_financial_scopes\(p\.id,currencies\)/i);
  assert.ok((sql.match(/for update of [ec] skip locked/gi)||[]).length>=2);
  assert.match(sql,/order by o\.reply_by,e\.created_at,e\.id/i);
  assert.match(sql,/order by o\.reply_by,c\.created_at,c\.id/i);
});
ok('authoritative expired recruitment protection returns to free reserve with append-only evidence',()=>{
  assert.match(sql,/event_kind,amount,from_bucket,to_bucket/i);
  assert.match(sql,/'envelope_released'[\s\S]*'recruitment_envelope','free_reserve'/i);
  assert.match(sql,/remaining_amount=0[\s\S]*status='released'/i);
});
ok('sweep preview is finance-read protected and execution stays funding-manager protected',()=>{
  assert.match(sql,/create or replace function public\.project_funding_sweep_status/i);
  assert.match(sql,/can_read_finance\(p\.organization_id\)/i);
  assert.match(sql,/can_manage_project_funding\(p\.id\)/i);
  assert.match(sql,/'can_sweep',app_private\.can_manage_project_funding\(p\.id\)/i);
  assert.doesNotMatch(sql,/'authoritative_release_amount'|'legacy_commitment_amount'/i);
  assert.match(sql,/'authoritative_amount',x\.authoritative_amount[\s\S]*'legacy_amount',x\.legacy_amount/i);
});
ok('funding workspace exposes preview, server release cap, actionable blockers and audited reopen',()=>{
  assert.match(funding,/project_funding_sweep_status/);
  assert.match(funding,/sweepStatus\?\.eligible_count/);
  assert.match(funding,/max=\{assurance\?\.releasable_amount/);
  assert.match(funding,/financialBlockerPresentation/);
  assert.match(funding,/Resolve in \{item\.navigation\.page\}/);
  assert.match(funding,/reopen_project_closure/);
  assert.match(funding,/ReasonDialog/);
});
ok('compensation and offer UX share finite-liability and funding-state vocabulary',()=>{
  assert.match(team,/fundingPresentation\(compensation\.funding_state\)/);
  assert.match(team,/compensationUnitLabel\(compType\)/);
  assert.match(market,/fundingPresentation\(opportunity\.funding_state\)/);
  assert.match(market,/Maximum liability is rate × authorized payable units/);
  assert.match(terms,/operational survey target is separate from payment authorization/i);
});
ok('payable exception and amendment feedback are actionable and accessible',()=>{
  assert.match(payables,/financialBlockerPresentation\(blocker\)/);
  assert.match(payables,/Restore protection for late evidence/);
  assert.match(payables,/aria-live="polite"/);
  assert.match(payables,/financialActionError/);
});
ok('shared copy covers recoverable finance states without presenting zero as success',()=>{
  for(const token of ['awaiting_cap','awaiting_funding','legacy_review_required','STALE_CLOSURE_VERSION','FINANCIAL_CONCURRENCY_RETRY','funded_unpaid_liability','residual_free_reserve']) assert.ok(presentation.includes(token),token);
});
ok('financial controls retain the approved 639px mobile contract',()=>{
  assert.match(fundingCss,/@media \(max-width: 639px\)/);
  assert.match(fundingCss,/min-height: 48px/);
  assert.match(fundingCss,/\.sweepSummary[\s\S]*grid-template-columns: 1fr/);
});
ok('generated function type surface includes the G sweep preview RPC',()=>{
  assert.match(types,/project_funding_sweep_status: \{ Args: \{[\s\S]*p_project: string \| null;[\s\S]*Returns: Json/);
});
ok('production activation rule is prominent and H remains the activation boundary',()=>{
  const required='A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production';
  assert.ok(phase.includes(required));assert.ok(spec.includes(required));assert.match(phase,/H must rehearse/i);
});
console.log(`\n${passed} FieldLance 2.43.1-G operational integration scenarios passed.`);
