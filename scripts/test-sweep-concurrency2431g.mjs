// Dedicated disposable PostgreSQL container only. Never connects to the application DB.
import assert from 'node:assert/strict';
import {spawnSync,spawn} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {schemaBootstrapSql} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const container=`fieldlance-g-sweep-${process.pid}-${Date.now()}`;
const docker=(args,input)=>{const p=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:32*1024*1024});if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr||p.stdout);return p.stdout.trim();};
const psql=['exec','-i',container,'psql','-U','postgres','-d','postgres','-qAt','-v','ON_ERROR_STOP=1'];const sql=t=>docker(psql,t);const lit=v=>v==null?'NULL':"'"+String(typeof v==='object'?JSON.stringify(v):v).replaceAll("'","''")+"'";
let actor='',role=false,created=false;const context=()=>`set request.jwt.claim.sub=${lit(actor)};${role?'set role authenticated;':''}`;
const db={async exec(t){if(t==='reset role'){role=false;return}if(t==='set role authenticated'){role=true;return}sql(context()+t)},async query(t,args=[]){if(t.startsWith("select set_config('request.jwt.claim.sub'")){actor=args[0];return{rows:[]}}const b=t.replace(/\$(\d+)/g,(_,n)=>lit(args[Number(n)-1]));if(/^\s*select\b/i.test(b))return{rows:JSON.parse(sql(context()+`select coalesce(json_agg(q),'[]'::json) from (${b}) q;`))};if(/\breturning\b/i.test(b))return{rows:JSON.parse(sql(context()+`with q as (${b}) select coalesce(json_agg(q),'[]'::json) from q;`))};sql(context()+b);return{rows:[]}}};
const asyncSql=t=>new Promise(resolve=>{const p=spawn('docker',psql);let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('close',code=>resolve({code,out,err}));p.stdin.end(t)});
try{
 // Probe TCP so the entrypoint’s temporary socket-only server does not count as ready.
 docker(['run','--detach','--rm','--name',container,'--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;let ready=false;for(let i=0;i<60;i++){if(spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres']).status===0){ready=true;break}await new Promise(r=>setTimeout(r,250))}assert.ok(ready);
 sql(schemaBootstrapSql);sql(readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort()
    .map(file=>readFileSync('supabase/migrations/'+file,'utf8')).join('\n'));
 const f=await paidFixture(db);const project=await f.project();await f.compensate(project);await f.fund(project,1000);await f.as(null);const op=(await f.rows('select id from public.work_opportunities where survey_project_id=$1 and marketplace_current order by created_at desc limit 1',[project]))[0].id;await f.rows("update public.work_opportunities set reply_by=now()-interval '1 day' where id=$1 returning id",[op]);await f.as('ngo');const auth=context();
 const a=asyncSql(`begin;set statement_timeout='15s';${auth}select public.sweep_expired_project_funding_commitments(${lit(project)},1);commit;`);const b=asyncSql(`begin;set statement_timeout='15s';${auth}select public.sweep_expired_project_funding_commitments(${lit(project)},1);commit;`);const results=await Promise.all([a,b]);assert.equal(results.filter(x=>x.code===0).length,2,results.map(x=>x.err).join('\n'));const remaining=Number(sql(`select remaining_amount from public.project_recruitment_envelopes where opportunity_id=${lit(op)} order by created_at desc limit 1;`));assert.equal(remaining,0);const events=Number(sql(`select count(*) from public.financial_reservation_events e join public.project_recruitment_envelopes r on r.id=e.envelope_id where r.opportunity_id=${lit(op)} and e.event_kind='envelope_released';`));assert.equal(events,1);console.log('PASS concurrent bounded sweeps release one authoritative envelope exactly once');
}finally{if(created)docker(['rm','--force',container])}
