import assert from 'node:assert/strict';
import {workspaceLifecycle, workspaceAuthorityKey, contextWorkspaceIds} from '../src/app/workspaceLifecycle.ts';
import {directoryCache, readDirectory} from '../src/app/directory.ts';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const report=(name)=>console.log('PASS J1 WORKSPACE '+name);
{
 const life=workspaceLifecycle(), bootstrap=deferred(), log=[];
 const initial=life.run(async()=>{log.push('load');await bootstrap.promise;log.push('terminal')});
 const refresh=life.refresh(async()=>{log.push('refresh')});
 assert.equal(refresh,life.refresh(async()=>assert.fail('duplicate refresh')));
 const change=life.run(async()=>{log.push('switch')});
 await tick();assert.deepEqual(log,['load']);bootstrap.resolve();
 await Promise.all([initial,refresh,change]);assert.deepEqual(log,['load','terminal','refresh','switch']);
 report('focus burst queues behind bootstrap; switch keeps order');
}
{
 const life=workspaceLifecycle(), initial=life.run(async()=>{throw Error('transport failed')});
 const next=life.refresh(async()=>{});await assert.rejects(initial,/transport failed/);await next;
 await life.run(async()=>{});report('failed job does not poison retry queue');
}
{
 const life=workspaceLifecycle(), old=deferred(), log=[];const first=life.run(async()=>{await old.promise;log.push('old completed')});
 const queued=life.refresh(async()=>assert.fail('disposed job executed'));await tick();life.reset();
 const second=life.refresh(async()=>{log.push('new')});await second;old.resolve();await Promise.all([first,queued]);
 assert.deepEqual(log,['new','old completed']);await life.refresh(async()=>{log.push('new refresh')});assert.equal(log.at(-1),'new refresh');
 report('disposed session queue cannot invoke queued work or clear new refresh');
}
const user='u',other='v',org='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222';
const membership={organization_id:org,user_id:user,role:'ngo_admin',status:'active'};
const assignment={id:'a',project_id:project,user_id:user,role:'project_manager',status:'active',version:1};
const orgs=[{id:org,status:'active'}], projects=[{id:project}], scopes=[org,'project:'+project,'poem','personal'];
const key=(r,m,a,ids=scopes)=>workspaceAuthorityKey(r,'active',ids,m,a);
assert.equal(key('admin',[membership],[assignment]),key('admin',[membership],[assignment],[...scopes].reverse()));
assert.notEqual(key('admin',[membership],[assignment]),key('volunteer',[membership],[assignment]));
assert.notEqual(key('admin',[membership],[assignment]),key('admin',[{...membership,role:'member'}],[assignment]));
assert.notEqual(key('admin',[membership],[assignment]),key('admin',[membership],[{...assignment,role:'area_focal_person'}]));
assert.notEqual(key('admin',[membership],[assignment]),key('admin',[membership],[{...assignment,version:2}]));
report('permission changes with stable scope IDs invalidate cached authority');
const allowed=(m,a,p=projects,staff=true,who=user)=>contextWorkspaceIds(scopes,orgs,m,a,p,who,staff);
assert.deepEqual(allowed([membership],[assignment]),scopes);
assert.deepEqual(allowed([{...membership,role:'member'}],[assignment]),scopes.slice(1));
assert.deepEqual(allowed([membership],[{...assignment,status:'revoked'}]),[org,'poem','personal']);
assert.deepEqual(allowed([membership],[assignment],[],false),[org,'personal']);
assert.deepEqual(allowed([membership],[assignment],projects,false,other),['personal']);
assert.deepEqual(contextWorkspaceIds(['personal'],orgs,[membership],[assignment],projects,user,true),['personal']);
assert.deepEqual(contextWorkspaceIds([org],[],[membership],[],[],user,false),[]);
report('context intersection denies stale membership, missing project, cross-account and stale staff grant');
{
 const cache=directoryCache(), old=deferred(), rows=[], errors=[];
 const start=cache.load(()=>old.promise,String,x=>rows.push(x),e=>errors.push(e));
 cache.reset();await cache.load(async()=>({data:[2],count:1,error:null}),String,x=>rows.push(x),e=>errors.push(e));
 old.reject(Error('obsolete tenant failure'));await start;assert.deepEqual(rows,[[2]]);assert.deepEqual(errors,[]);assert.equal(cache.loaded,true);
 cache.reset();await cache.load(async()=>({data:[],count:1,error:null}),String,()=>assert.fail('published incomplete'),e=>errors.push(e));
 assert.equal(cache.loaded,false);assert.match(errors.at(-1),/incomplete/);
 await cache.load(async()=>({data:[3],count:1,error:null}),String,x=>rows.push(x),e=>errors.push(e));
 assert.deepEqual(rows,[[2],[3]]);assert.equal(cache.loaded,true);report('directory invalidation rejects old failure and incomplete pages; retry succeeds');
}
for(const n of [501,1001]){const data=Array.from({length:n},(_,i)=>({id:i}));const rows=await readDirectory(async(a,b)=>({data:data.slice(a,Math.min(b+1,a+83)),count:n,error:null}),x=>String(x.id),()=>true);assert.equal(rows.at(-1).id,n-1);}
report('large directories reach final record under server page caps');
console.log('J1 workspace behavioral unit suite PASS (not browser/RLS certification)');
