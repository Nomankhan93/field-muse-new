import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
import {waitForDeviceState} from './browser-device-state-j1.mjs';
const root=process.cwd(),temp=await mkdtemp(path.join(tmpdir(),'fieldlance-mobile2419-')),dist=path.join(temp,'dist');
const id=n=>'b4180000-0000-4000-8000-'+String(n).padStart(12,'0'),org=id(2),project=id(3),opportunity=id(4);
let server,browser,diagnosticPage,stage='build';
try{
 await writeFile(path.join(temp,'index.html'),'<html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body><div id="root"></div><script type="module" src="'+path.join(root,'scripts/fixtures/mobile2419/main.jsx')+'"></script></body></html>');
 await build({configFile:false,root:temp,publicDir:path.join(root,'public'),plugins:[{name:'fixture-transport',enforce:'pre',resolveId(id){if(id.endsWith('/supabase/client'))return path.join(root,'scripts/fixtures/mobile2419/client.js');}},react()],resolve:{dedupe:['react','react-dom']},build:{outDir:dist,emptyOutDir:true},logLevel:'error'});
 server=createServer(async(req,res)=>{const p=new URL(req.url,'http://localhost').pathname;const file=p.startsWith('/assets/')?p:'/index.html';try{const body=await readFile(path.join(dist,file));res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(body)}catch{res.writeHead(404);res.end('missing')}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage(),errors=[];
 diagnosticPage=page;
 page.on('pageerror',e=>{errors.push(e.message);console.error('Page error:',e.message)});page.setDefaultTimeout(12000);
 await page.addInitScript(()=>{window.gpsRequests=0;Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(){window.gpsRequests++}}})});
 const go=async(route,role='worker',scenario='normal')=>{await page.goto(origin+route+'?role='+role+'&case='+scenario)};
 const assignmentCard=()=>page.locator('#workforce-assignment-'+id(20));
 const applicationCard=()=>page.locator('#workforce-application-'+id(10));

 const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page must fit viewport');
 // SurveyForm.reveal() focuses inside requestAnimationFrame, so wait for the
 // intended focus to land instead of asserting activeElement immediately
 // after the click (which races the animation frame).
 const assertFocused=async locator=>{
  await page.waitForFunction(el=>el===document.activeElement,await locator.elementHandle());
  assert.equal(await locator.evaluate(el=>el===document.activeElement),true);
 };
 for(const width of [360,390,430]){
  stage='mobile hierarchy '+width;await page.setViewportSize({width,height:844});
  await go('/app/work/opportunities','worker','apply');
  const firstHeading=page.getByRole('heading',{name:'Community opportunity 0',exact:true});await firstHeading.waitFor();
  const first=firstHeading.locator('xpath=ancestor::article[1]');
  const marketplaceSummary=page.getByLabel('Field Worker marketplace summary');await marketplaceSummary.waitFor();
  const firstBox=await first.boundingBox(),summaryBox=await marketplaceSummary.boundingBox();
  assert.ok(firstBox&&summaryBox,'marketplace summary and first opportunity must both be rendered');
  assert.ok(summaryBox.y<firstBox.y,'approved 2.42 marketplace summary should precede opportunity records');
  await noOverflow();
  if(width===390)await page.screenshot({path:'/tmp/fieldlance-2419-opportunities390.png'});
  await page.getByRole('button',{name:'Filters',exact:true}).click();
  const filters=page.getByRole('dialog',{name:'Filter opportunities'});await filters.waitFor();
  await filters.getByLabel('Skill',{exact:true}).fill('mobile');
  await filters.getByLabel('Payment',{exact:false}).selectOption('paid');
  await filters.getByRole('button',{name:'Apply filters'}).click();
  await page.getByRole('heading',{name:'mobile opportunity 0'}).waitFor();
  await page.getByRole('button',{name:'Filters (2)',exact:true}).click();
  assert.equal(await filters.getByLabel('Skill',{exact:true}).inputValue(),'mobile');
  assert.equal(await filters.getByLabel('Payment',{exact:false}).inputValue(),'paid');
  await filters.getByRole('button',{name:'Clear filters',exact:true}).click();
  await filters.getByRole('button',{name:'Apply filters'}).click();
  await page.getByRole('heading',{name:'Community opportunity 0'}).waitFor();
  await page.waitForFunction(()=>window.rpcCalls.filter(c=>c.name==='available_work_opportunities').at(-1).args.p_payment===null);
  assert.equal(await page.locator('#workspace-content>footer').isVisible(),false);
  const sync=page.locator('.survey-sync>summary');await sync.waitFor();
  assert.ok((await sync.boundingBox()).width<120);assert.ok(await sync.getAttribute('aria-label'));
  await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:false});window.dispatchEvent(new Event('offline'))});
  await page.locator('.sync-compact').getByText('Offline',{exact:true}).waitFor();await noOverflow();
  await go('/app/notifications');
  await page.locator('.notification-card').waitFor();
  assert.ok((await page.locator('.notification-card').boundingBox()).y<430);
  assert.ok((await page.locator('.notification-center-actions').boundingBox()).y>(await page.locator('.notification-card').boundingBox()).y);
  await noOverflow();
  await page.getByRole('button',{name:'Mark all read',exact:true}).click();
  await page.getByText('0 unread',{exact:true}).waitFor();
  await go('/app/tasks');
  await page.getByRole('heading',{name:'No active tasks',exact:true}).waitFor();
  assert.equal(await page.getByText('Turn operational queues into accountable action.',{exact:true}).count(),0);
  await noOverflow();
 }
 console.log('PASS 360/390/430: approved marketplace hierarchy, filter apply/clear/preservation, task copy, compact accessible sync/offline header, hidden nonessential footer, no overflow');
 for(const [scenario,label] of [['no-offer','Selection'],['offered','Offer pending'],['normal','Assigned'],['completed','Completed']]){
  stage='lifecycle '+scenario;await go('/app/work/applications','worker',scenario);
  await page.getByLabel('Field Worker recruitment lifecycle').locator('[aria-current=step]').getByText(label,{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Open link',exact:true}).count(),0);
  await applicationCard().getByRole('button',{name:'View application details',exact:true}).click();
  await page.waitForURL('**/app/work/applications/'+id(10));
 }
 stage='home priority';await go('/app/home');
 const priority=page.locator('.field-worker-next-action');
 await priority.getByRole('button',{name:'Open field work',exact:true}).waitFor();
 assert.ok((await priority.boundingBox()).y<(await page.locator('.field-worker-hero').boundingBox()).y);
 await priority.getByRole('button',{name:'Open field work',exact:true}).click();
 await page.waitForURL('**/app/field/projects/'+project+'/work');
 await page.getByRole('button',{name:'Start survey',exact:true}).waitFor();
 console.log('PASS linked assignment lifecycle, precise application destination and Home priority -> guarded field-work route');
 const startSurvey=async()=>{
  await go('/app/field/projects/'+project+'/work');
  await page.getByRole('button',{name:'Start survey',exact:true}).click();
  await page.getByRole('button',{name:'Save draft',exact:true}).waitFor();
 };
 for(const width of [360,390,430]){
  stage='survey sections '+width;await page.setViewportSize({width,height:844});
  // Independent device store per scenario; no production data is used.
  await startSurvey();
  const form=page.getByRole('heading',{name:'Collect a survey',exact:true}).locator('xpath=ancestor::form[1]');
  if(await page.getByRole('button',{name:'Discard draft',exact:true}).count()){page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Discard draft',exact:true}).click()}
  await form.getByRole('button',{name:'Save draft',exact:true}).click();
  await assertFocused(form.getByLabel('I explained this notice and obtained informed consent'));
  await form.getByRole('button',{name:'Next section'}).click();
  assert.equal(await form.locator('[data-survey-section=consent]').isVisible(),true);
  assert.equal(await page.evaluate(()=>window.savedSurveys.length),0);
  if(width===390)await page.screenshot({path:'/tmp/fieldlance-2419-consent390.png'});
  const collectionHeader=form.locator('header').first();
  assert.equal(await collectionHeader.evaluate(el=>getComputedStyle(el).position),'static','survey summary must not inherit sticky shell header');
  assert.ok(await collectionHeader.evaluate(el=>el.clientHeight>=el.scrollHeight-2),'survey header must contain its contents');
  const consent=form.getByLabel('I explained this notice and obtained informed consent');
  await consent.scrollIntoViewIfNeeded();
  assert.ok(await consent.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el || el.contains(hit);}), 'consent must be directly hit-testable without forcing input');
  await consent.check();
  await form.getByLabel('Guardian / representative name',{exact:false}).fill('Guardian One');
  await form.getByLabel('Relationship to person',{exact:true}).fill('Parent');
  await form.getByRole('button',{name:'Next section'}).click();
  await form.getByRole('button',{name:'Next section'}).click();
  await assertFocused(form.getByLabel('Person name',{exact:true}));
  await form.getByLabel('Person name',{exact:true}).fill('Person Example');
  await form.getByLabel('Birth date (leave blank if unknown)',{exact:true}).fill('1990-01-01');
  await form.getByLabel('Household label',{exact:true}).fill('Household example');
  await form.getByRole('button',{name:'Previous section'}).click();
  await form.getByText('Add a guardian / representative if applicable',{exact:true}).waitFor();
  assert.equal(await form.getByLabel('Guardian / representative name',{exact:false}).isVisible(),false);
  await form.getByText('Add a guardian / representative if applicable',{exact:true}).click();
  assert.equal(await form.getByLabel('Guardian / representative name',{exact:false}).inputValue(),'Guardian One');
  await form.getByRole('button',{name:'Next section'}).click();
  await form.getByRole('button',{name:'Next section'}).click();
  await form.getByLabel('Visit purpose',{exact:false}).fill('Field visit '+width);
  await form.getByLabel('Contact phone',{exact:false}).fill('bad');
  await form.getByLabel('Any access barrier?',{exact:false}).selectOption('true');
  await form.getByLabel('Describe the access barrier',{exact:false}).fill('Transport');
  await form.getByRole('button',{name:'Next section'}).click();
  await form.getByLabel('Health advice',{exact:true}).check();
  const sectionProgress=form.getByRole('progressbar',{name:'Survey section progress',exact:true});
  await sectionProgress.waitFor();
  const progressBox=await sectionProgress.boundingBox();
  assert.ok(progressBox&&progressBox.width>0&&progressBox.width<=width,'current section progress stays rendered within the mobile form width');
  if(width===390)await page.screenshot({path:'/tmp/fieldlance-2419-questions390.png'});
  await form.getByLabel('Follow-up date',{exact:true}).fill('2026-12-01');
  for(const name of ['Previous section','Next section','Save draft']){
   const action=form.getByRole('button',{name,exact:true});await action.scrollIntoViewIfNeeded();
   const box=await action.boundingBox(),bottom=await page.getByRole('navigation',{name:'Field Worker primary navigation'}).boundingBox();
   assert.ok(box.y+box.height<=bottom.y,name+' stays clear of bottom navigation');
  }
  await form.getByRole('button',{name:'Previous section'}).click();
  assert.equal(await form.getByLabel('Visit purpose',{exact:false}).inputValue(),'Field visit '+width);
  await form.getByRole('button',{name:'Next section'}).click();
  assert.equal(await form.getByLabel('Health advice',{exact:true}).isChecked(),true);
  await noOverflow();
  await form.getByRole('button',{name:'Next section'}).click();
  await form.getByLabel('I reviewed the answers with the respondent before submitting.').check();
  await form.getByRole('button',{name:'Submit for review',exact:true}).click();
  await form.getByText('Contact phone: use 7–15 digits, optional leading +',{exact:true}).waitFor();
  await assertFocused(form.getByLabel('Contact phone',{exact:false}));
  assert.equal(await page.evaluate(()=>window.savedSurveys.length),0);
  await form.getByLabel('Contact phone',{exact:false}).fill('+923001234567');
  await form.getByRole('button',{name:'Next section'}).click();
  await form.getByRole('button',{name:'Next section'}).click();
  assert.equal(await form.getByRole('button',{name:'Submit for review',exact:true}).isDisabled(),true);
  await form.getByLabel('I reviewed the answers with the respondent before submitting.').check();
  const submit=form.getByRole('button',{name:'Submit for review',exact:true});await submit.scrollIntoViewIfNeeded();
  const r=await submit.boundingBox(),nav=await page.getByRole('navigation',{name:'Field Worker primary navigation'}).boundingBox();
  assert.ok(r.y+r.height<=nav.y);await noOverflow();
  await submit.click();
  await page.waitForFunction(()=>window.savedSurveys.length===1);
  const saved=await page.evaluate(()=>window.savedSurveys[0]);
  assert.equal(saved.p_submit,true);assert.equal(saved.p_consent.agreed,true);assert.equal(saved.p_answers.visit,'Field visit '+width);assert.equal(saved.p_answers.phone,'+923001234567');assert.equal(saved.p_answers.detail,'Transport');
  // RPC receipt in the fixture precedes queue acknowledgement and encrypted draft cleanup.
  await form.waitFor({state:'hidden'});
  await waitForDeviceState(page,async()=>await window.mobileDraft()===null,'submitted draft removed before next fixture');
 }
 console.log('PASS survey 360/390/430: consent gate, Previous/Next preserves answers, validation reveals/focuses correct section, review resets on edit, unchanged submit payload, no overflow or obscured actions');
 stage='draft save and recovery';await startSurvey();
 const form=page.getByRole('heading',{name:'Collect a survey',exact:true}).locator('xpath=ancestor::form[1]');
 await form.getByLabel('I explained this notice and obtained informed consent').check();
 await form.getByLabel('Guardian / representative name',{exact:false}).fill('Guardian Two');
 await form.getByLabel('Relationship to person',{exact:true}).fill('Parent');
 await form.getByRole('button',{name:'Next section'}).click();
 await form.getByLabel('Person name',{exact:true}).fill('Draft Person');
 await form.getByLabel('Household label',{exact:true}).fill('Draft household');
 await form.getByRole('button',{name:'Next section'}).click();
 await form.getByLabel('Visit purpose',{exact:false}).fill('Retained device answer');
 // Playwright 1.62.1's page.waitForFunction can stop on an unresolved Promise.
 // Read encrypted storage to completion, including all required values, before reloading.
 await waitForDeviceState(page,async()=>{
  const d=await window.mobileDraft();
  return !!d && d.answers.visit==='Retained device answer' && d.name==='Draft Person' && d.householdLabel==='Draft household' && d.consent.agreed===true && d.consent.representative==='Guardian Two' && d.consent.relationship==='Parent';
 },'complete encrypted survey snapshot before reload');
 console.log('PASS pre-reload encrypted snapshot matches consent, guardian, person, household and answer');
 await page.reload();await page.getByRole('button',{name:'Start survey',exact:true}).click();
 // Match the current restore alert, then prove the recovered values.
 await page.getByText('Encrypted device draft restored',{exact:true}).waitFor({state:'visible'});
 await page.getByText('The protected local draft was restored after this form was reopened.',{exact:true}).waitFor({state:'visible'});
 assert.equal(await page.getByLabel('I explained this notice and obtained informed consent').isChecked(),true);
 assert.equal(await page.getByLabel('Guardian / representative name',{exact:false}).inputValue(),'Guardian Two');
 assert.equal(await page.getByLabel('Relationship to person',{exact:true}).inputValue(),'Parent');
 await page.getByRole('button',{name:'Next section'}).click();
 assert.equal(await page.getByLabel('Person name',{exact:true}).inputValue(),'Draft Person');
 assert.equal(await page.getByLabel('Household label',{exact:true}).inputValue(),'Draft household');
 await page.getByRole('button',{name:'Next section'}).click();
 assert.equal(await page.getByLabel('Visit purpose',{exact:false}).inputValue(),'Retained device answer');
 assert.equal(await page.evaluate(async()=>{
  const d=await window.mobileDraft();
  return !!d && d.answers.visit==='Retained device answer' && d.name==='Draft Person' && d.householdLabel==='Draft household' && d.consent.agreed===true && d.consent.representative==='Guardian Two' && d.consent.relationship==='Parent';
 }),true,'restored encrypted record still contains the full snapshot');
 // A second edit/reload exercises the same draft without reusing a stale storage match.
 await page.getByLabel('Visit purpose',{exact:false}).fill('Retained device answer revision 2');
 await waitForDeviceState(page,async()=>((await window.mobileDraft())?.answers.visit)==='Retained device answer revision 2','second encrypted snapshot before reload');
 await page.reload();await page.getByRole('button',{name:'Start survey',exact:true}).click();
 await page.getByText('Encrypted device draft restored',{exact:true}).waitFor({state:'visible'});
 assert.equal(await page.getByLabel('I explained this notice and obtained informed consent').isChecked(),true);
 assert.equal(await page.getByLabel('Guardian / representative name',{exact:false}).inputValue(),'Guardian Two');
 assert.equal(await page.getByLabel('Relationship to person',{exact:true}).inputValue(),'Parent');
 await page.getByRole('button',{name:'Next section'}).click();
 assert.equal(await page.getByLabel('Person name',{exact:true}).inputValue(),'Draft Person');
 assert.equal(await page.getByLabel('Household label',{exact:true}).inputValue(),'Draft household');
 await page.getByRole('button',{name:'Next section'}).click();
 assert.equal(await page.getByLabel('Visit purpose',{exact:false}).inputValue(),'Retained device answer revision 2');
 await page.getByRole('button',{name:'Save draft',exact:true}).click();
 await page.waitForFunction(()=>window.savedSurveys.length===1);
 assert.equal(await page.evaluate(()=>window.savedSurveys[0].p_submit),false);
 assert.equal(await page.evaluate(()=>window.savedSurveys[0].p_answers.visit),'Retained device answer revision 2');
 await form.waitFor({state:'hidden'});
 await waitForDeviceState(page,async()=>await window.mobileDraft()===null,'draft removed only after save acknowledgement');
 console.log('PASS real encrypted device draft survives reload; Save draft preserves payload and p_submit=false without mandatory survey answers');
 stage='desktop section navigator (2.42.3)';
 // A separate desktop browser context proves desktop layout rather than merely resizing a touch device.
 const desktopContext=await browser.newContext({viewport:{width:1280,height:900},isMobile:false,hasTouch:false});
 const desktop=await desktopContext.newPage();diagnosticPage=desktop;
 desktop.on('pageerror',e=>{errors.push(e.message);console.error('Desktop page error:',e.message)});desktop.setDefaultTimeout(12000);
 await desktop.goto(origin+'/app/work/opportunities?role=worker&case=apply');
 await desktop.getByLabel('Skill',{exact:false}).waitFor({state:'visible'});
 assert.equal(await desktop.getByRole('dialog',{name:'Filter opportunities'}).count(),0);
 await desktop.goto(origin+'/app/field/projects/'+project+'/work?role=worker&case=normal');
 await desktop.getByRole('button',{name:'Start survey',exact:true}).click();
 const desktopForm=desktop.getByRole('heading',{name:'Collect a survey',exact:true}).locator('xpath=ancestor::form[1]');
 await desktopForm.getByRole('button',{name:'Save draft',exact:true}).waitFor({state:'visible'});
 const rail=desktopForm.getByRole('navigation',{name:'Survey sections',exact:true});
 await rail.waitFor({state:'visible'});
 const desktopFit=async()=>assert.ok(await desktop.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'desktop page must fit viewport');
 const expectSection=async(section,label)=>{
  await desktopForm.locator('[data-survey-section="'+section+'"]').waitFor({state:'visible'});
  assert.equal(await desktopForm.getAttribute('data-current-section'),section);
  assert.equal(await desktopForm.locator('[data-survey-section]:visible').count(),1,'desktop must expose one active collection section');
  assert.equal(await rail.locator('[aria-current="step"]').count(),1);
  assert.equal(await rail.getByRole('button',{name:label}).getAttribute('aria-current'),'step');
  await desktopFit();
 };
 const visitSection=async(section,label)=>{await rail.getByRole('button',{name:label}).click();await expectSection(section,label)};
 await expectSection('consent',/Consent$/);
 assert.equal(await desktopForm.getByRole('button',{name:'Next section',exact:true}).isVisible(),false,'desktop uses section rail, not mobile step controls');
 assert.equal(await desktopForm.getByLabel('Person name',{exact:true}).isVisible(),false);
 await desktopForm.getByLabel('I explained this notice and obtained informed consent').check();
 await desktopForm.getByLabel('Guardian / representative name',{exact:false}).fill('Desktop Guardian');
 await desktopForm.getByLabel('Relationship to person',{exact:true}).fill('Parent');
 await visitSection('person',/Person & household$/);
 const desktopName=desktopForm.getByLabel('Person name',{exact:true});
 await desktopName.waitFor({state:'visible'});
 // Save from another section must reveal and focus the required missing name, without a server write.
 await visitSection('review',/Review & submit$/);
 await desktopForm.getByRole('button',{name:'Save draft',exact:true}).click();
 await expectSection('person',/Person & household$/);
 await desktop.waitForFunction(()=>document.activeElement?.closest('[data-survey-section]')?.dataset.surveySection==='person');
 assert.equal(await desktopName.evaluate(el=>el===document.activeElement),true);
 assert.equal(await desktop.evaluate(()=>window.savedSurveys.length),0);
 await desktopName.fill('Desktop Person');
 await desktopForm.getByLabel('Birth date (leave blank if unknown)',{exact:true}).fill('1990-01-01');
 await desktopForm.getByLabel('Household label',{exact:true}).fill('Desktop household');
 await visitSection('questions-0',/Questions 1–4$/);
 await desktopForm.getByLabel('Visit purpose',{exact:false}).fill('Desktop visit');
 await visitSection('questions-1',/Questions 5–8$/);
 await desktopForm.getByLabel('Additional notes',{exact:true}).fill('Desktop notes');
 await visitSection('consent',/Consent$/);
 assert.equal(await desktopForm.getByLabel('I explained this notice and obtained informed consent').isChecked(),true);
 await desktopForm.getByText('Add a guardian / representative if applicable',{exact:true}).click();
 assert.equal(await desktopForm.getByLabel('Guardian / representative name',{exact:false}).inputValue(),'Desktop Guardian');
 assert.equal(await desktopForm.getByLabel('Relationship to person',{exact:true}).inputValue(),'Parent');
 await visitSection('person',/Person & household$/);
 assert.equal(await desktopName.inputValue(),'Desktop Person');
 assert.equal(await desktopForm.getByLabel('Household label',{exact:true}).inputValue(),'Desktop household');
 await visitSection('questions-0',/Questions 1–4$/);
 assert.equal(await desktopForm.getByLabel('Visit purpose',{exact:false}).inputValue(),'Desktop visit');
 await visitSection('questions-1',/Questions 5–8$/);
 assert.equal(await desktopForm.getByLabel('Additional notes',{exact:true}).inputValue(),'Desktop notes');
 await visitSection('review',/Review & submit$/);
 await desktopForm.getByLabel('I reviewed the answers with the respondent before submitting.').waitFor({state:'visible'});
 assert.equal(await desktopForm.getByRole('button',{name:'Submit for review',exact:true}).isDisabled(),true);
 await desktopContext.close();diagnosticPage=page;
 console.log('PASS desktop 1280: inline filters, 2.42.3 section rail, active-section visibility, required-field reveal/focus, adult representative and answer preservation, review guard, no overflow');
 assert.deepEqual(errors,[]);
 console.log('PASS FieldLance 2.41.9 mobile UX browser suite');
}catch(error){
 console.error('FAILED STAGE:',stage);
 if(stage==='draft save and recovery' && diagnosticPage){
  try{
   const evidence=await diagnosticPage.evaluate(async()=>{
    let stored=null,readError=null;
    try{const draft=await window.mobileDraft?.();stored=draft?{present:true,visitMatches:draft.answers?.visit==='Retained device answer',visitRevision2Matches:draft.answers?.visit==='Retained device answer revision 2',consentAgreed:draft.consent?.agreed===true}: {present:false};}
    catch(e){readError=String(e?.message||e)}
    return {route:location.pathname,stored,readError,alerts:[...document.querySelectorAll('[role=alert],[role=status]')].map(e=>e.textContent).slice(0,12),restoreTitlePresent:document.body.innerText.includes('Encrypted device draft restored')};
   });
   console.error('J1 MOBILE DRAFT EVIDENCE '+JSON.stringify(evidence));
  }catch(e){console.error('J1 MOBILE DRAFT EVIDENCE UNAVAILABLE '+e.message)}
 }
  if(stage.startsWith('desktop') && diagnosticPage){
   try{console.error('J1 DESKTOP SURVEY EVIDENCE '+JSON.stringify(await diagnosticPage.evaluate(()=>({width:innerWidth,route:location.pathname,activeSection:document.querySelector('[data-current-section]')?.getAttribute('data-current-section'),sections:[...document.querySelectorAll('[data-survey-section]')].map(el=>({id:el.dataset.surveySection,visible:!!el.getClientRects().length})),rail:[...document.querySelectorAll('nav[aria-label="Survey sections"] button')].map(el=>({label:el.textContent,current:el.getAttribute('aria-current')})),activeField:document.activeElement?.closest('[data-survey-section]')?.dataset.surveySection}))))}catch(e){console.error('J1 DESKTOP SURVEY EVIDENCE UNAVAILABLE '+e.message)}
  }
  throw error;
 }
finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true});}
