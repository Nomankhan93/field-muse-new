// Reference model only: no database, filesystem writes, network or project dependencies.
import assert from 'node:assert/strict';
// caps: accepted effective-date intervals, ordered oldest to newest.
// counts: DISTINCT admitted units assigned to each interval (including candidate).
function admissible(caps, counts) {
  assert.equal(caps.length, counts.length);
  let prefix=0;
  return caps.every((cap,i)=>{
    assert.ok(Number.isSafeInteger(cap)&&cap>0);
    assert.ok(Number.isSafeInteger(counts[i])&&counts[i]>=0);
    prefix+=counts[i];
    // A reduction is prospective: an empty later interval never invalidates
    // earlier admissions. If any new-period units exist, the actual cap binds.
    return counts[i]===0 || prefix<=cap;
  });
}
function add(counts,i){const out=[...counts];out[i]++;return out;}
let passed=0;
function check(name,fn){fn();passed++;console.log('PASS '+name);}
check('B01 later-first, cap increase',()=>assert.ok(admissible([1,2],add([0,1],0))));
check('B02 earlier-first, cap increase',()=>assert.ok(admissible([1,2],add([1,0],1))));
check('B03 earlier interval genuinely exhausted',()=>assert.equal(admissible([1,2],[2,0]),false));
check('B04 total cumulative cap exhausted',()=>assert.equal(admissible([1,2],[1,2]),false));
check('B05 later-only set within cap',()=>assert.ok(admissible([1,2],[0,2])));
check('B06 late earlier cannot displace existing later units',()=>assert.equal(admissible([1,2],[1,2]),false));
check('B07 reduction cannot erase earlier-only admissions',()=>assert.ok(admissible([3,1],[3,0])));
check('B08 reduction blocks new-period admission when earlier count exceeds cap',()=>assert.equal(admissible([3,1],[2,1]),false));
check('B09 reduced cap permits units when cumulative capacity remains',()=>assert.ok(admissible([3,2],[1,1])));
check('B10 late earlier unit cannot invalidate an existing reduced-period admission',()=>assert.equal(admissible([3,1],[1,1]),false));
check('B11 reduction followed by increase restores only remaining cumulative slots',()=>{assert.ok(admissible([3,1,4],[3,0,1]));assert.equal(admissible([3,1,4],[3,0,2]),false);});
check('B12 later increase cannot excuse an intermediate-period violation',()=>assert.equal(admissible([1,2,4],[1,2,0]),false));
check('B13 intermediate empty interval does not retroactively reduce cap',()=>assert.ok(admissible([3,1,4],[2,0,2])));
check('B14 fixed assignment one-unit cap',()=>{assert.ok(admissible([1],[1]));assert.equal(admissible([1],[2]),false);});
check('B15 invalid cap fails closed',()=>assert.throws(()=>admissible([0],[1])));
check('B16 invalid count fails closed',()=>assert.throws(()=>admissible([1],[-1])));
let vectors=0,valid=0,removals=0;
for(let a=1;a<=3;a++)for(let b=1;b<=3;b++)for(let c=1;c<=3;c++)
 for(let x=0;x<=3;x++)for(let y=0;y<=3;y++)for(let z=0;z<=3;z++){
  const caps=[a,b,c], counts=[x,y,z];vectors++;
  if(!admissible(caps,counts))continue;
  valid++;
  for(let i=0;i<3;i++)if(counts[i]>0){const smaller=[...counts];smaller[i]--;assert.ok(admissible(caps,smaller));removals++;}
 }
console.log(`PASS exhaustive hereditary-set check: ${vectors} vectors, ${valid} valid sets, ${removals} one-unit removals`);
console.log(`${passed}/16 named reference-model cases passed. Not a PostgreSQL or financial runtime certification.`);
