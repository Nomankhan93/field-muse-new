import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync('src/features/payables/PayablesWorkspace.tsx','utf8');
const types=readFileSync('src/lib/supabase/database.types.ts','utf8');
for(const name of ['work_contract_settlement_status','acknowledge_contract_evidence','settle_work_contract','restore_work_contract_protection']){assert.ok(ui.includes(name));assert.ok(types.includes(name+':'));}
console.log('PASS settlement UI and generated types expose the guarded server RPC contracts');
assert.match(ui,/p_version: settlement.version/);assert.match(ui,/settlementRequests.current.keyFor/);assert.match(ui,/settlementRequests.current.complete/);assert.match(ui,/disabled=\{disabled \|\| !settlement.can_settle\}/);
console.log('PASS settlement uses server eligibility, evidence version and stable retry intent');
for(const field of ['remaining_protection','realized_amount','released_amount','blockers','review_code'])assert.ok(ui.includes('settlement.'+field));
assert.match(ui,/settlement.review_code === 'late_evidence'/);assert.match(ui,/selected.completed_at \|\| selected.cancelled_at/);
console.log('PASS protected balances, review blockers and cancelled fixed entitlement are visible');
