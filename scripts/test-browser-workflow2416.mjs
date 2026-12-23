import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
const root=process.cwd(),temp=await mkdtemp(path.join(tmpdir(),'fieldlance-workflow-browser2416-')),dist=path.join(temp,'dist');
let server,browser;
try{
 await writeFile(path.join(temp,'index.html'),'<html><body><div id="root"></div><script type="module" src="'+path.join(root,'scripts/fixtures/workflow2416/main.jsx')+'"></script></body></html>');
 await build({configFile:false,root:temp,publicDir:path.join(root,'public'),plugins:[{name:'fixture-transport',enforce:'pre',resolveId(id){if(id.endsWith('/supabase/client'))return path.join(root,'scripts/fixtures/workflow2416/client.js');}},react()],resolve:{dedupe:['react','react-dom']},build:{outDir:dist,emptyOutDir:true},logLevel:'error'});
 server=createServer(async(req,res)=>{const url=new URL(req.url,'http://localhost');let file=!url.pathname.split('/').at(-1).includes('.')?'/index.html':url.pathname;try{const body=await readFile(path.join(dist,file));res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/octet-stream');res.end(body);}catch{res.writeHead(404);res.end('missing');}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});

 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});page.on('dialog',dialog=>dialog.accept(dialog.defaultValue()));page.setDefaultTimeout(12000);
 const org='b4160000-0000-4000-8000-000000009002',id=n=>'b4160000-0000-4000-8000-'+String(n).padStart(12,'0');
 const templatePath='/org/'+org+'/survey-templates',projectPath='/org/'+org+'/projects';
 // Interrupt bootstrap with focus, then remove the last organization on refresh.
 const startup=await context.newPage();
 await startup.addInitScript(()=>{window.pauseBootstrap=true});
 await startup.goto(origin+templatePath);
 await startup.waitForFunction(()=>!!window.resumeBootstrap);
 await startup.evaluate(()=>{
   window.dispatchEvent(new Event('focus'));
   document.dispatchEvent(new Event('visibilitychange'));
   window.resumeBootstrap();
 });
 await startup.getByRole('button',{name:'New blank draft',exact:true}).waitFor({timeout:15000});
 await startup.waitForFunction(()=>window.rpcCalls.filter(c=>c.name==='my_workspace_access').length===2 && window.queryCalls.filter(q=>q.table==='audit_events').length>=2);
 assert.equal(await startup.evaluate(()=>window.queryCalls.filter(q=>q.table==='volunteer_profiles').length),1);
 assert.equal(await startup.locator('option[value="'+org+'"]').count(),1);
 assert.equal(await startup.evaluate(()=>window.queryCalls.filter(q=>q.table==='organization_memberships').length),2);
 await startup.evaluate(()=>{
   window.revokeOrg=true;
   const now=Date.now();
   Date.now=()=>now+31000;
   window.dispatchEvent(new Event('focus'));
 });
 await startup.waitForFunction(()=>!location.pathname.startsWith('/org/'),null,{timeout:12000});
 await startup.locator('#workspace-content').waitFor();
 assert.equal(await startup.locator('option[value="'+org+'"]').count(),0);
 assert.equal(new URL(startup.url()).pathname,'/app/home');
 await startup.close();
 console.log('PASS startup focus burst, profile bootstrap and removal of last organization');
 // R1-D: verify real AppShell behavior with independent fixture pages.
 const freshPage=async(init,route)=>{const p=await context.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>{errors.push(e.message);console.error('Fixture page error:',e.stack||e.message)});if(init)await p.addInitScript(init);await p.goto(origin+route);return p;};
 const foreground=async p=>p.evaluate(()=>{const now=Date.now();Date.now=()=>now+31000;window.dispatchEvent(new Event('focus'))});
 const ready=async p=>p.locator('#workspace-content').waitFor();
 const failed=await freshPage(()=>{window.fixtureSetup={failAccessOnce:true}},templatePath);
 await failed.getByRole('button',{name:'Retry',exact:true}).waitFor();await failed.getByRole('button',{name:'Retry',exact:true}).click();await ready(failed);await failed.getByRole('button',{name:'New blank draft',exact:true}).waitFor();await failed.close();
 console.log('PASS J1 BROWSER failed bootstrap can retry and complete profile');
 const revoke=await freshPage(null,templatePath);await ready(revoke);
 await revoke.evaluate(()=>{window.fixture.membershipRole='member';window.fixture.platformRole='volunteer';window.fixture.failAudit=true;});
 await foreground(revoke);await revoke.waitForURL('**/app/home');await ready(revoke);
 assert.equal(await revoke.locator('option[value="'+org+'"]').count(),0);assert.equal(await revoke.locator('option[value="poem"]').count(),0);
 await revoke.close();console.log('PASS J1 BROWSER stale scope RPC cannot override current membership or role even if audit refresh fails');
 const project=id(9003), projectRoute='/projects/'+project+'/overview';
 const projectPage=await freshPage(()=>{window.fixtureSetup={projectRole:'project_manager',projectOnly:true,platformRole:'volunteer',membershipRole:'member'}},projectRoute);
 // Verify the input independently of rendering; a bad fixture must not look
 // like an application regression. Still require the original UI behavior.
 await projectPage.waitForFunction(()=>!!window.fixture);
 assert.equal(await projectPage.evaluate(()=>window.fixture.projectRole),'project_manager','Project-manager fixture was not initialized');
 await ready(projectPage);await projectPage.locator('option[value="project:'+project+'"]').waitFor({state:'attached'});
 assert.equal(await projectPage.locator('#scope').inputValue(),'project:'+project,'Project deep link did not select its authorized workspace');
 const overview=projectPage.locator('.project-overview .project-command-card');
 const recruitmentNav=projectPage.locator('#workspace-navigation').getByRole('button',{name:'Recruitment',exact:true,includeHidden:true});
 const recruitmentTab=projectPage.locator('nav[aria-label="Project workspace sections"]').getByRole('button',{name:'Recruitment',exact:true,includeHidden:true});
 await overview.waitFor({state:'visible'});
 assert.match(await overview.innerText(),/0\s*\/\s*100/,'Expected complete project fixture to render its target');
 assert.equal(await projectPage.locator('option[value="'+org+'"]').count(),0,'Project-role test must not retain NGO-admin access');
 assert.equal(await projectPage.locator('option[value="poem"]').count(),0,'Project-role test must not retain platform staff access');
 await recruitmentNav.waitFor({state:'attached'});
 await recruitmentTab.waitFor({state:'attached'});
 const beforeRoleRefresh=await projectPage.evaluate(()=>window.fixtureAuthorityTrace.filter(r=>r.kind==='query'&&r.table==='project_staff_assignments').length);
 await projectPage.evaluate(()=>{window.fixture.projectRole='area_focal_person'});await foreground(projectPage);
 await projectPage.waitForFunction(before=>window.fixtureAuthorityTrace.filter(r=>r.kind==='query'&&r.table==='project_staff_assignments').length>before,beforeRoleRefresh);
 await recruitmentNav.waitFor({state:'detached'});
 await recruitmentTab.waitFor({state:'detached'});
 await ready(projectPage);
 assert.equal(await projectPage.locator('#scope').inputValue(),'project:'+project);
 await overview.waitFor({state:'visible'});
 assert.equal(await recruitmentNav.count(),0);
 assert.equal(await recruitmentTab.count(),0);
 assert.equal(await projectPage.locator('.project-overview .project-metric').filter({hasText:'Recruitment'}).count(),0);
 await projectPage.close();console.log('PASS J1 BROWSER same project scope role downgrade removes manager-only navigation');
 const switched=await freshPage(()=>{window.pauseBootstrap=true},templatePath);
 await switched.waitForFunction(()=>!!window.resumeBootstrap && !!window.switchFixtureUser);
 await switched.evaluate(()=>window.switchFixtureUser());await ready(switched);await switched.waitForURL('**/app/home');
 await switched.evaluate(async()=>{window.resumeBootstrap();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
 // On mobile, account identity is inside the closed navigation drawer.
 const switchToggle=switched.locator('#navigation-toggle');
 await switchToggle.waitFor({state:'visible'});
 if(await switchToggle.getAttribute('aria-expanded')!=='true')await switchToggle.click();
 const switchedIdentity=switched.locator('#workspace-navigation .identity strong');
 await switchedIdentity.filter({hasText:/^Second Fixture User$/}).waitFor({state:'visible'});
 assert.equal(await switchedIdentity.innerText(),'Second Fixture User');
 assert.equal(await switched.locator('#scope').inputValue(),'personal');
 assert.equal(await switched.locator('option[value="'+org+'"]').count(),0);
 assert.equal(await switched.locator('option[value="poem"]').count(),0);
 await switched.close();
 console.log('PASS J1 BROWSER delayed account bootstrap cannot overwrite a different user');
 const stale=await freshPage(()=>{window.fixtureSetup={pauseProject:true}},'/org/'+org+'/projects/'+project+'/overview');
 await stale.waitForFunction(()=>!!window.resumeProject);await ready(stale);
 if(await stale.locator('#navigation-toggle').isVisible())await stale.locator('#navigation-toggle').click();
 await stale.locator('#scope').selectOption('personal');await stale.waitForURL('**/app/home');await stale.evaluate(async()=>{window.resumeProject();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
 assert.equal(await stale.locator('#scope').inputValue(),'personal');await stale.close();
 console.log('PASS J1 BROWSER delayed project response cannot restore switched tenant');

 const directory=await context.newPage();
 await directory.addInitScript(()=>{window.largeDirectory=true});
 directory.setDefaultTimeout(15000);
 for(const [route,label,total,last] of [
   ['organizations','Organizations',501,'NGO 500'],
   ['memberships','Memberships',1001,'worker1000@example.test'],
 ]){
   await directory.goto(origin+'/staff/'+route);
   const pager=directory.getByRole('navigation',{name:label+' pages'});
   await pager.getByText(new RegExp('of '+total+'$')).waitFor();
   for(let i=1;i<Math.ceil(total/25);i++)await pager.getByRole('button',{name:'Next'}).click();
   await directory.getByText(last,{exact:true}).filter({visible:true}).first().waitFor();
   assert.ok(await pager.getByRole('button',{name:'Next'}).isDisabled());
 }
 await directory.close();
 await page.bringToFront();
 console.log('PASS last organization and last membership beyond previous query limits');
 async function nav(name){if(await page.locator('#navigation-toggle').isVisible())await page.locator('#navigation-toggle').click();await page.locator('#workspace-navigation').getByRole('button',{name,exact:true}).click();}
 const stay=()=>page.getByRole('button',{name:'Stay / Continue editing',exact:true}).click();
 const discard=()=>page.getByRole('button',{name:'Discard changes',exact:true}).click();
 await page.goto(origin+templatePath);
 await page.getByRole('button',{name:'New blank draft',exact:true}).click();
 await page.getByRole('textbox',{name:/^Template name/}).fill('Unsaved template');
 await nav('Projects');await stay();
 assert.equal(await page.getByRole('textbox',{name:/^Template name/}).inputValue(),'Unsaved template');
 assert.equal(new URL(page.url()).pathname,templatePath);
 assert.equal(await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented}),true);
 page.removeAllListeners('dialog');
 const unloadPrompt=page.waitForEvent('dialog'),reload=page.evaluate(()=>location.reload());
 const unload=await unloadPrompt;assert.equal(unload.type(),'beforeunload');await unload.dismiss();await reload;
 assert.equal(await page.getByRole('textbox',{name:/^Template name/}).inputValue(),'Unsaved template');
 page.on('dialog',dialog=>dialog.accept(dialog.defaultValue()));
 await page.getByRole('button',{name:'Back to drafts',exact:true}).click();
 await page.getByRole('button',{name:'Open saved draft',exact:true}).click();await stay();
 await page.getByRole('button',{name:'New blank draft',exact:true}).click();await stay();
 await page.getByRole('tab',{name:'Builder',exact:true}).click();
 assert.equal(await page.getByRole('textbox',{name:/^Template name/}).inputValue(),'Unsaved template');
 // The modal keeps keyboard focus within the two explicit choices.
 await nav('Projects');await page.getByRole('button',{name:'Stay / Continue editing',exact:true}).focus();
 await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.querySelector('[role=dialog][aria-modal=true]')?.contains(document.activeElement)),true);
 await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.querySelector('[role=dialog][aria-modal=true]')?.contains(document.activeElement)),true);
 await page.keyboard.press('Escape');
 assert.equal(await page.getByRole('textbox',{name:/^Template name/}).inputValue(),'Unsaved template');
 await nav('Projects');await discard();
 await page.getByLabel('Project title',{exact:true}).fill('Unsaved project');
 await nav('Survey templates');await stay();
 assert.equal(await page.getByLabel('Project title',{exact:true}).inputValue(),'Unsaved project');
 await page.getByRole('button',{name:'Open draft',exact:true}).click();await stay();
 await page.getByRole('button',{name:'New project draft',exact:true}).click();await stay();
 // Save clears dirty state, including a no-op edit restored to its saved value.
 await page.getByRole('button',{name:'Save draft',exact:true}).click();
 await page.getByText('Saved project draft',{exact:false}).waitFor();
 await page.getByLabel('Project title',{exact:true}).fill('Temporary edit');
 await page.getByLabel('Project title',{exact:true}).fill('Unsaved project');
 assert.equal(await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented}),false);
 await nav('Survey templates');
 await page.getByRole('tab',{name:'Builder',exact:true}).click();
 await page.getByRole('textbox',{name:/^Template name/}).fill('Template saved');
 await page.getByRole('button',{name:'Save draft',exact:true}).click();
 await page.getByText('Organization template draft saved.',{exact:true}).waitFor();
 await nav('Projects');
 await page.getByLabel('Project title',{exact:true}).fill('History retained');
 await page.evaluate(()=>history.back());await stay();
 assert.equal(new URL(page.url()).pathname,projectPath);
 assert.equal(await page.getByLabel('Project title',{exact:true}).inputValue(),'History retained');
 await page.evaluate(()=>history.back());await discard();
 await page.getByRole('tab',{name:'Builder',exact:true}).click();
 await page.getByRole('textbox',{name:/^Template name/}).fill('Forward retained');
 await page.evaluate(()=>history.forward());await stay();
 assert.equal(new URL(page.url()).pathname,templatePath);
 await page.evaluate(()=>history.forward());await discard();
 await page.getByLabel('Project title',{exact:true}).fill('Workspace retained');
 if(await page.locator('#navigation-toggle').isVisible())await page.locator('#navigation-toggle').click();
 await page.locator('#scope').selectOption('poem');await stay();
 assert.equal(await page.getByLabel('Project title',{exact:true}).inputValue(),'Workspace retained');
 if(await page.locator('#navigation-toggle').isVisible())await page.locator('#navigation-toggle').click();
 await page.getByRole('button',{name:'Sign out',exact:true}).click();await stay();
 assert.equal(await page.evaluate(()=>Boolean(window.signedOut)),false);
 for(const width of [360,390,430]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth).map(e=>({tag:e.tagName,cls:e.className,text:e.textContent?.slice(0,70),right:e.getBoundingClientRect().right})).slice(-30))))}
 await page.getByRole('button',{name:'Save draft',exact:true}).click();await page.getByText('Project draft saved. Publish it when the project is ready to become operational.',{exact:true}).waitFor();
 await page.evaluate(()=>{window.fixture.failDraftFlush=true;history.back()});await page.getByText(/Could not protect device draft\. Please retry\./).waitFor();
 assert.equal(new URL(page.url()).pathname,projectPath);assert.equal(await page.getByLabel('Project title',{exact:true}).inputValue(),'Workspace retained');await page.evaluate(()=>window.fixture.failDraftFlush=false);
 console.log('PASS F04 actual AppShell: template/project sidebar, Stay/Discard/Escape, save/revert clean state, another draft, workspace/sign-out, Back/Forward and beforeunload');

 for(const width of [360,390,430]){
  await page.setViewportSize({width,height:844});
  await page.goto(origin+'/?surface=finance');
  const reserve=page.locator('form').filter({has:page.getByRole('button',{name:'Review reservation',exact:true})});
  await reserve.getByLabel('Amount',{exact:true}).fill('100');
  await reserve.getByLabel('Reason',{exact:true}).fill('Retained finance intent');
  await reserve.getByRole('button',{name:'Review reservation',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Reserve funding',exact:true}).click();
  await page.getByRole('button',{name:'Retry same request',exact:true}).waitFor();
  assert.equal(await reserve.getByLabel('Amount',{exact:true}).inputValue(),'100');
  assert.equal(await reserve.getByLabel('Reason',{exact:true}).inputValue(),'Retained finance intent');
  const key=await page.evaluate(()=>window.rpcCalls.find(c=>c.name==='reserve_project_funding').args.p_idempotency_key);
  if(width===390){await page.reload();await page.getByRole('button',{name:'Retry same request',exact:true}).waitFor();}
  await page.getByRole('button',{name:'Retry same request',exact:true}).click();
  await page.getByText('Funding operation confirmed in the journal.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(key=>JSON.parse(sessionStorage.getItem('fixture-journals')).filter(j=>j.idempotency_key===key).length,key),1);
  assert.equal(await page.getByRole('button',{name:'Retry same request',exact:true}).count(),0);
  await page.evaluate(()=>window.fixture.rejectFunding=true);
  await reserve.getByLabel('Amount',{exact:true}).fill('9999');
  await reserve.getByLabel('Reason',{exact:true}).fill('Rejected amount stays');
  await reserve.getByRole('button',{name:'Review reservation',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Reserve funding',exact:true}).click();
  await page.getByText(/Funding was not recorded. Check/).waitFor();
  assert.equal(await reserve.getByLabel('Amount',{exact:true}).inputValue(),'9999');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 console.log('PASS F02 mobile 360/390/430: lost response, frozen payload, explicit safe retry, reload recovery, rejection values and no duplicate journal');

 for(const width of [360,390,430]){
  await page.setViewportSize({width,height:844});
  await page.goto(origin+'/app/work/assignments/'+id(1)+'?surface=recruitment');
  const focused=page.locator('#workforce-assignment-'+id(1));
  await focused.getByRole('button',{name:'Accept offer',exact:true}).waitFor();
  assert.equal(await page.locator('[id^="workforce-assignment-"]').count(),51);
  const queries=await page.evaluate(()=>window.queryCalls.filter(q=>q.table==='work_assignments'));
  assert(queries.some(q=>q.exact===id(1)&&q.limit===null));
  assert(queries.some(q=>!q.exact&&q.limit===51));
  await page.reload();await focused.getByRole('button',{name:'Accept offer',exact:true}).click();
  await focused.getByText(/Offer accepted/).waitFor();
  assert.equal(await focused.getByRole('button',{name:'Accept offer',exact:true}).count(),0);
  while(await page.getByRole('button',{name:'Load 50 more',exact:true}).count())await page.getByRole('button',{name:'Load 50 more',exact:true}).click();
  assert.equal(await page.locator('[id^="workforce-assignment-"]').count(),201);
  assert.equal(await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id^="workforce-assignment-"]')].map(e=>e.id);return new Set(ids).size}),201);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 await page.goto(origin+'/org/'+org+'/recruitment/applications/'+id(1001)+'?surface=recruitment');
 const applicant=page.getByRole('button',{name:/Fixture Applicant 1001\b/});
 const applicants=page.getByRole('button',{name:/Fixture Applicant [0-9]+\b/});
 const detail=page.getByRole('region',{name:'Applicant detail'});
 await detail.getByRole('button',{name:'Select',exact:true}).waitFor();
 assert((await page.evaluate(()=>window.queryCalls)).some(q=>q.table==='work_applications'&&q.exact===id(1001)&&q.limit===null));
 await page.reload();await detail.getByRole('button',{name:'Select',exact:true}).waitFor();
 await detail.getByRole('button',{name:/Back to applications/}).click();
 await applicant.waitFor();
 assert.equal(await applicants.count(),51);
 while(await page.getByRole('button',{name:'Load 50 more',exact:true}).count())await page.getByRole('button',{name:'Load 50 more',exact:true}).click();
 const names=await applicants.allTextContents();
 assert.equal(names.length,501);
 assert.equal(new Set(names).size,501);
 await applicant.click();
 await detail.getByRole('button',{name:'Select',exact:true}).click();
 await detail.getByRole('button',{name:'Send formal offer',exact:true}).click();
 await page.getByRole('heading',{name:/Assignment terms for/}).waitFor();
 await page.goto(origin+'/app/work/assignments/'+id(201)+'?surface=recruitment');
 await page.locator('#workforce-assignment-'+id(201)).getByText(/retained in your verified FieldLance work history/).waitFor();
 assert.equal(await page.locator('#workforce-assignment-'+id(201)).getByRole('button',{name:'Accept offer'}).count(),0);
 await page.goto(origin+'/app/work/assignments/'+id(999)+'?surface=recruitment');await page.getByText('Recruitment record unavailable',{exact:true}).waitFor();
 await page.goto(origin+'/app/work/assignments/'+id(1)+'?surface=recruitment&failFocus');await page.getByRole('button',{name:'Retry linked record'}).waitFor();
 await page.evaluate(()=>window.fixture.failFocus=false);await page.getByRole('button',{name:'Retry linked record'}).click();await page.locator('#workforce-assignment-'+id(1)).getByRole('button',{name:'Accept offer'}).waitFor();
 await page.addInitScript(()=>{window.fixtureSetup={hidden:true}});
 await page.goto(origin+'/app/work/assignments/'+id(1)+'?surface=recruitment');await page.getByText('Recruitment record unavailable',{exact:true}).waitFor();
 assert.equal(await page.locator('[id^="workforce-assignment-"]').count(),0);
 console.log('PASS F05 exact older offer/application independent of 201/501 records, acceptance/reload, completed/unavailable/revoked states, bounded keyset pages without duplicates, mobile layouts');
 assert.deepEqual(errors,[]);

}catch(error){
 // Keep the failing assertion and exit status. Emit only synthetic fixture
 // evidence from the local test server; no real account/database is involved.
 if(browser){for(const ctx of browser.contexts())for(const p of ctx.pages()){
   try{const u=new URL(p.url());if(u.hostname!=='127.0.0.1')continue;
     const evidence=await p.evaluate(()=>({route:location.pathname,fixtureSetup:window.fixtureSetup??null,fixture:window.fixture??null,scope:document.querySelector('#scope')?.value??null,options:[...document.querySelectorAll('#scope option')].map(o=>({value:o.value,label:o.textContent})),status:[...document.querySelectorAll('[role=status],[role=alert]')].map(e=>e.textContent).slice(0,8),authority:(window.fixtureAuthorityTrace||[]).slice(-30),queries:(window.queryCalls||[]).slice(-20),rpcNames:(window.rpcCalls||[]).slice(-20).map(r=>r.name)}));
     console.error('J1 BROWSER FAILURE EVIDENCE '+JSON.stringify(evidence));
   }catch(snapshotError){console.error('J1 BROWSER EVIDENCE UNAVAILABLE '+snapshotError.message);}
 }}
 throw error;
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true});}
