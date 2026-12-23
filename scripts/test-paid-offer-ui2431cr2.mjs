import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createOfferRequestTracker } from '../src/features/workforce/offerRequestIdentity.ts';
const temp=mkdtempSync('scripts/.library-test-paid-offer-ui-');
let passed=0;const ok=async(n,f)=>{await f();passed++;console.log(`PASS ${n}`);};
try {
  mkdirSync(`${temp}/workforce`,{recursive:true});
  mkdirSync(`${temp}/finance`,{recursive:true});
  const presentation=readFileSync('src/features/finance/financialPresentation.ts','utf8');
  writeFileSync(`${temp}/finance/financialPresentation.mjs`,ts.transpileModule(presentation,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText);
  const component=readFileSync('src/features/workforce/AssignmentFinancialTerms.tsx','utf8').replace('../finance/financialPresentation','../finance/financialPresentation.mjs');
  writeFileSync(`${temp}/workforce/AssignmentFinancialTerms.mjs`,ts.transpileModule(component,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText);
  const {AssignmentFinancialTerms}=await import(pathToFileURL(resolve(`${temp}/workforce/AssignmentFinancialTerms.mjs`)).href);
  const terms={work_mode:'paid',compensation_type:'daily_rate',currency:'PKR',max_payable_units:3,max_contract_amount:300,offer_expires_at:'2030-01-02T10:00:00Z'};
  const render=(assignment)=>renderToStaticMarkup(React.createElement(AssignmentFinancialTerms,{assignment}));
  await ok('worker summary renders cap, maximum amount, expiry and extension/evidence policy',async()=>{
    const html=render(terms);
    for(const text of ['Maximum payable days','Maximum contract amount','PKR 300','Offer expires']) assert.ok(html.includes(text),text);
    assert.match(html,/beyond the accepted payable-unit limit needs an agreed funded extension/i);
    assert.match(html,/submitted evidence and earned-payment claims remain reviewable/i);
  });
  await ok('survey/fixed labels are distinct and missing financial values never display zero',async()=>{
    assert.match(render({...terms,compensation_type:'per_verified_survey'}),/approved survey units/);
    assert.match(render({...terms,compensation_type:'fixed_assignment'}),/fixed entitlement/);
    const html=render({...terms,max_payable_units:null,max_contract_amount:null,offer_expires_at:null});
    assert.equal((html.match(/Review required/g)||[]).length,3);assert.doesNotMatch(html,/PKR 0/);
    assert.equal(render({...terms,work_mode:'volunteer'}),'');
  });
  await ok('inline acceptance and the detail card both use the shared financial summary',async()=>{
    const ui=readFileSync('src/features/workforce/WorkforceMarketplace.tsx','utf8');
    assert.equal((ui.match(/<AssignmentFinancialTerms assignment=\{a\}/g)||[]).length,2);
    const inline=ui.slice(ui.indexOf('{showAssigned &&'),ui.indexOf('{showAssigned &&')+6000);
    assert.ok(inline.indexOf('<AssignmentFinancialTerms')<inline.indexOf('Accept offer'));
    assert.match(ui,/p_offer_expires_at: modeSnapshot === "paid" \? new Date/);
  });
  await ok('uncertain offer retries reuse identity; changed terms get a different identity',async()=>{
    let next=0;const tracker=createOfferRequestTracker(()=>`request-${++next}`);
    const intent={project:'one',cap:3};const original=tracker.keyFor(intent);
    assert.equal(tracker.keyFor({...intent}),original);
    assert.notEqual(tracker.keyFor({...intent,cap:4}),original);
    assert.equal(tracker.keyFor(intent),original);
    tracker.complete(intent);assert.notEqual(tracker.keyFor(intent),original);
  });
  console.log(`\n${passed} C-r2 UI/retry scenarios passed.`);
} finally {rmSync(temp,{recursive:true,force:true});}
