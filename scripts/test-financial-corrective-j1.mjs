// Local disposable-only financial qualification; no hosted connection or signing.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const gates=[
 ['FL-F01-policy','scripts/FL-F01-Phase-BC-Policy-Model.mjs'],
 ['FL-F01-pglite','scripts/test-late-payable2431hr2.mjs'],
 ...['later-first','earlier-first','delayed-arrival','true-cap'].map(s=>['FL-F01-'+s,'scripts/test-late-payable-pg2431hr2.mjs',s]),
 ...['multi-amendment','reduction','reduction-increase','attendance-priority','unverified-attendance'].map(s=>['FL-F01-'+s,'scripts/test-late-payable-extended1-2431hr2.mjs',s]),
 ...['survey-priority','effective-date-race','last-slot-race','populated-upgrade','snapshot-mismatch'].map(s=>['FL-F01-'+s,'scripts/test-late-payable-extended2-2431hr2.mjs',s]),
 ...['monetary-priority','verified-both-fit','paid-later-conflict'].map(s=>['FL-F01-'+s,'scripts/test-late-payable-extended3-2431hr2.mjs',s]),
 ['FL-F02','scripts/test-closure-concurrency2431f.mjs']
];
assert.equal(gates.length,20);
for(const [name,file,...args] of gates){
 console.log('===== '+name+' =====');
 const result=spawnSync(process.execPath,[file,...args],{stdio:'inherit'});
 if(result.error)throw result.error;
 assert.equal(result.signal,null,name+' interrupted');assert.equal(result.status,0,name+' failed');
 console.log('PASS J1 FINANCIAL '+name);
}
console.log('PASS J1 financial gates: 20/20 (17 dedicated FL-F01 cases, PGlite, policy model, FL-F02 suite)');
