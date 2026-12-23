import assert from 'node:assert/strict';
import {directoryCache,readDirectory} from '../src/app/directory.ts';

for (const count of [0,1,250,501,1001]) {
  const data=Array.from({length:count},(_,id)=>({id:String(id)}));
  const result=await readDirectory(async(start,end)=>({
    data:data.slice(start,Math.min(start+83,end+1)),count,error:null,
  }),row=>row.id,()=>true);
  assert.deepEqual(result,data);
}
for (const failure of [
  {data:[],count:2},
  {data:[1],count:2},
  {data:[2],count:3},
  {error:new Error('query failed')},
]) {
  await assert.rejects(readDirectory(async start=>start?failure:{data:[1],count:2},String,()=>true),/Directory|query failed/);
}
let current=true;
const stale=await readDirectory(async()=>{
  current=false;
  return {data:[1],count:1};
},String,()=>current);
assert.deepEqual(stale,[]);
console.log('PASS directory boundaries, capped responses, incomplete pages, duplicates, changes, errors and invalidation');
const cache=directoryCache();
let release;
const received=[];
const load=fetch=>cache.load(fetch,String,rows=>received.push(rows),assert.fail);
const old=load(()=>new Promise(resolve=>{release=resolve}));
assert.equal(old,load(assert.fail));
cache.reset();
await load(async()=>({data:[2],count:1}));
release({data:[1],count:1});
await old;
await load(assert.fail);
assert.deepEqual(received,[[2]]);
console.log('PASS duplicate loads share a request and stale data cannot replace a newer scope');
