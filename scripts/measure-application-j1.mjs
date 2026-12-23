import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {resolve,relative,isAbsolute} from 'node:path';
import {gzipSync} from 'node:zlib';
const root=resolve(process.argv[2]||'dist');
const manifest=JSON.parse(readFileSync(resolve(root,'.vite/manifest.json'),'utf8'));
const entryKeys=Object.keys(manifest).filter(k=>manifest[k].isEntry);
assert.ok(entryKeys.length,'Missing production entry');
const visited=new Set(),initial=new Set();
function visit(key){if(visited.has(key))return;visited.add(key);const m=manifest[key];assert.ok(m,`Missing manifest entry ${key}`);for(const file of [m.file,...(m.css||[]),...(m.assets||[])])if(file)initial.add(file);for(const dep of m.imports||[])visit(dep);}
entryKeys.forEach(visit);
function assetPath(name){const file=resolve(root,name.replace(/^\//,''));const rel=relative(root,file);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel),'Unsafe asset path');assert.ok(statSync(file).isFile());return file;}
const sum=names=>[...names].reduce((n,file)=>n+statSync(assetPath(file)).size,0);
const js=[...initial].filter(x=>/\.m?js$/.test(x));
const precacheMatch=readFileSync(resolve(root,'field-sw.js'),'utf8').match(/ASSETS=(\[[^;]+\]);/);
assert.ok(precacheMatch,'Missing generated service-worker asset list');
const precache=new Set(JSON.parse(precacheMatch[1]).map(file=>file==='/'?'index.html':file.replace(/^\//,'')));
console.log(JSON.stringify({scope:'static production asset inventory; gzip estimates, not actual network transfer or browser memory measurements',initial_javascript_files:js.length,initial_javascript_bytes:sum(js),initial_javascript_gzip_estimate_bytes:js.reduce((n,file)=>n+gzipSync(readFileSync(assetPath(file))).length,0),initial_manifest_assets_bytes:sum(initial),precache_files:precache.size,precache_bytes:sum(precache)},null,2));
