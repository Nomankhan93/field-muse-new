export const id=n=>'b4160000-0000-4000-8000-'+String(n).padStart(12,'0');
export const user=id(9001),org=id(9002),project=id(9003),alternateUser=id(9100);
window.fixtureUser=user;
const day='2026-10-01';
// Explicit per-document fixture configuration is set by addInitScript before
// module evaluation. Unlike a one-shot property setter it survives repeated
// fixture initialization. Never used by the production Supabase client.
window.rpcCalls=[];window.queryCalls=[];window.fixtureAuthorityTrace=[];
window.fixture={failFocus:new URLSearchParams(location.search).has("failFocus"),hidden:false,loseFunding:true,rejectFunding:false,...(window.fixtureSetup||{})};
const base={organization_id:org,organization_name:'Fixture Organization',user_id:user,survey_project_id:project,project_title:'Fixture project',volunteer_name:'Fixture Worker',opportunity_id:null,opportunity_title:'Field project',created_at:day+'T00:00:00Z',version:1};
const assignments=Array.from({length:201},(_,i)=>({...base,id:id(i+1),status:i===0?'offered':'completed',work_mode:'volunteer',compensation_type:'none',currency:'PKR',rate:null,target_surveys:10,start_date:day,end_date:'2027-01-01',terms_note:'Formal fixture offer',responded_at:i===0?null:day}));
const applications=Array.from({length:501},(_,i)=>({...base,id:id(i+1001),volunteer_name:'Fixture Applicant '+(i+1001),status:'pending',profile_snapshot:{},profile_share_consent:true,availability:'Available',note:'Application fixture'}));
const drafts=[{id:id(9010),organization_id:org,name:'Saved template',questions:[],source:{},version:1,review_status:'draft',updated_at:day}];
const projectDrafts=[{id:id(9011),organization_id:org,title:'Saved project',template_id:null,geography_id:null,target:null,start_date:null,end_date:null,purpose:'',consent_version:'v1',consent_notice:'',version:1,review_status:'draft',updated_at:day}];
const account={id:user,platform_role:'super_admin',status:'active',full_name:'Fixture Admin',email:'fixture@example.test'};
const orgRow={id:org,name:'Fixture Organization',status:'active'};
// Complete synthetic survey_projects Row, matching the generated database contract.
// In particular the overview formats compensation_type and target without null guards
// because these fields are NOT NULL in PostgreSQL.
const projectRow={
 id:project,organization_id:org,title:'Fixture project',template_id:id(9010),geography_id:id(9012),
 target:100,start_date:day,end_date:'2027-01-01',purpose:'Synthetic project delivery',
 consent_version:'v1',consent_notice:'Synthetic consent notice',status:'active',created_by:user,created_at:day+'T00:00:00Z',
 sharing_discoverable:false,governance_version:1,governance_notice:'',required_volunteers:10,recruitment_status:'open',recruitment_version:1,
 work_mode:'volunteer',compensation_type:'none',compensation_currency:'PKR',compensation_rate:null,compensation_note:'',compensation_version:1,
 project_closure_state:'open',collection_closed_at:null,operational_completed_at:null,financially_reconciled_at:null,fully_closed_at:null,closure_note:'',
 moderation_status:'allowed',moderation_reason:'',moderated_by:null,moderated_at:null,moderation_origin:'direct',moderation_template_id:null,
 compensation_max_payable_units:null,closure_version:1,closure_financial_review_required:false
};
const journals=JSON.parse(sessionStorage.getItem('fixture-journals')||'[]');
const tables={accounts:[account],organizations:[orgRow],organization_memberships:[{organization_id:org,user_id:user,role:'ngo_admin',status:'active'}],volunteer_profiles:[{user_id:user,status:'verified',details:{full_name:'Fixture Admin'}}],survey_projects:[projectRow],work_assignments:assignments,work_applications:applications,survey_template_drafts:drafts,survey_project_drafts:projectDrafts,survey_templates:[],finance_funding_sources:[{id:id(9013),organization_id:org,name:'Verified grant',currency:'PKR',source_type:'grant'}],finance_journals:journals};
if(window.largeDirectory){
 for(let i=1;i<=500;i++)tables.organizations.push({...orgRow,id:id(20000+i),name:'NGO '+String(i).padStart(3,'0')});
 for(let i=1;i<=1000;i++){
   tables.accounts.push({...account,id:id(30000+i),full_name:'Worker '+i,email:'worker'+i+'@example.test'});
   tables.organization_memberships.push({organization_id:org,user_id:id(30000+i),role:'ngo_admin',status:'active'});
 }
}
export const db={
 auth:{getUser:async()=>({data:{user:{id:user}},error:null}),signOut:async()=>{window.signedOut=true;return {error:null}}},
 from(table){
  const filters=[],orders=[];let limit=Infinity,start=0,single=false,cursor=null;
  const q={select(){return q},eq(k,v){filters.push(row=>row[k]===v);q.exact=k==='id'?v:q.exact;return q},filter(k,op,v){if(op!=='eq')throw Error('Unexpected filter');return q.eq(k,v)},is(k,v){filters.push(row=>(row[k]??null)===v);return q},in(k,values){filters.push(row=>values.includes(row[k]));return q},not(k,op,v){filters.push(row=>row[k]!==v);return q},order(k,{ascending=true}={}){orders.push([k,ascending]);return q},limit(n){limit=n;return q},range(a,b){start=a;limit=b-a+1;return q},or(value){cursor=value;return q},single(){single=true;return q},maybeSingle(){single=true;return q},then(resolve,reject){
   window.queryCalls.push({table,limit:Number.isFinite(limit)?limit:null,exact:q.exact||null,cursor});
   if(window.fixture.failFocus&&q.exact&&(table==='work_assignments'||table==='work_applications'))return Promise.resolve({data:null,error:{message:'Simulated network error'}}).then(resolve,reject);
   if(window.fixture.failAudit && table==='audit_events')return Promise.resolve({data:null,error:{message:'Simulated audit failure'}}).then(resolve,reject);
   let source=tables[table]||[];
   if(table==='accounts')source=window.fixtureUser===alternateUser?[{...account,id:alternateUser,platform_role:'volunteer',full_name:'Second Fixture User',email:'second@example.test'}]:source.map(row=>row.id===user?{...row,platform_role:window.fixture.platformRole||row.platform_role}:row);
   if(table==='volunteer_profiles'&&window.fixtureUser===alternateUser)source=[{user_id:alternateUser,status:'verified',details:{full_name:'Second Fixture User'}}];
   if(table==='organization_memberships'&&window.fixture.membershipRole)source=source.map(row=>row.user_id===user?{...row,role:window.fixture.membershipRole}:row);
   if(table==='project_staff_assignments'&&window.fixture.projectRole)source=[{id:id(9300),project_id:project,user_id:user,role:window.fixture.projectRole,status:'active',version:window.fixture.projectRole==='project_manager'?1:2}];
   let rows=source.filter(row=>filters.every(fn=>fn(row)));
   // The older linked project is deliberately absent from the bounded preview.
   if(table==='survey_projects'&&!q.exact&&new URLSearchParams(location.search).get('surface')==='recruitment')rows=[];
   if(window.fixture.hidden&&(table==='work_assignments'||table==='work_applications'))rows=[];
   if(cursor){const match=cursor.match(/created_at.lt.([^,]+),and\(created_at.eq.[^,]+,id.lt.([^)]+)\)/);if(!match)throw Error('Unexpected cursor '+cursor);rows=rows.filter(row=>row.created_at<match[1]||(row.created_at===match[1]&&row.id<match[2]));}
   const count=rows.length;
   rows=[...rows].sort((a,b)=>{for(const [k,asc]of orders){if(a[k]!==b[k])return (a[k]<b[k]?-1:1)*(asc?1:-1)}return 0}).slice(start,start+limit);
   const response={data:single?(rows[0]||null):rows,error:null,count};
   if(['accounts','organization_memberships','project_staff_assignments','survey_projects'].includes(table))window.fixtureAuthorityTrace.push({kind:'query',table,count,returned:rows.length,rows:rows.slice(0,8).map(({id,project_id,organization_id,user_id,role,platform_role,status})=>({id,project_id,organization_id,user_id,role,platform_role,status}))});
   if(table==='survey_projects'&&q.exact&&window.fixture.pauseProject){window.fixture.pauseProject=false;return new Promise(done=>{window.resumeProject=()=>done(response)}).then(resolve,reject);}
   return Promise.resolve(response).then(resolve,reject);
  }};return q;
 },
 rpc:async(name,args)=>{try{return {data:await rpc(name,args),error:null}}catch(error){return {data:null,error}}}
};
export async function rpc(name,args){
 window.rpcCalls.push({name,args:structuredClone(args)});
 if(name==='my_workspace_access'){
   const owner=window.fixtureUser;
   if(window.fixture.failAccessOnce){window.fixture.failAccessOnce=false;throw Error('Simulated initial access failure');}
   const personal={workspaces:[{id:'personal',label:'Field Worker'}],defaultScope:'personal',worker:true,enrollment:'worker',applications:[]};
   const result=owner===alternateUser||window.revokeOrg?personal:window.fixture.projectOnly?{...personal,workspaces:[...personal.workspaces,{id:'project:'+project,label:'Fixture project'}],defaultScope:'project:'+project}:{...personal,workspaces:[{id:org,label:'Fixture Organization'},{id:'poem',label:'FieldLance Staff'},...personal.workspaces,...(window.fixture.projectRole?[{id:'project:'+project,label:'Fixture project'}]:[])],defaultScope:org};
   window.fixtureAuthorityTrace.push({kind:'access',owner,projectRole:window.fixture.projectRole??null,scopes:result.workspaces.map(w=>w.id),defaultScope:result.defaultScope});
   // Capture the response before pausing: it deliberately represents old access.
   if(window.pauseBootstrap){window.pauseBootstrap=false;await new Promise(resolve=>{window.resumeBootstrap=resolve});}
   return result;
 }
 if(name==='project_staff_roster')return window.fixture.projectRole&&args.p_project===project?[{id:id(9300),user_id:user,name:account.full_name,role:window.fixture.projectRole,status:'active',starts_at:day,ends_at:null,version:window.fixture.projectRole==='project_manager'?1:2,areas:[]}]:[];
 if(name.includes('save_')&&name.includes('_draft'))return (args.p_version||0)+1;
 if(name==='available_work_opportunities')return {rows:[],total:0};
 if(name==='review_work_application'){applications.find(row=>row.id===args.p_id).status=args.p_status;return null}
 if(name==='respond_work_assignment'){const row=assignments.find(row=>row.id===args.p_id);if(!row||row.status!=='offered')throw Error('Offer unavailable');row.status=args.p_status==='accepted'?'active':'declined';return row.id}
 if(name==='project_funding_status')return {project_id:project,organization_id:org,project_status:'active',currency:'PKR',organization_available:1000,project_reserved:1000,can_manage:true,can_record_external:true};
 if(name==='project_funding_history')return {rows:[]};
 if(name==='project_funding_assurance'||name==='project_closure_status'||name==='project_payable_finance_reconciliation')return null;
 if(['record_organization_funding','reserve_project_funding','release_project_funding'].includes(name)){
  if(window.fixture.rejectFunding)throw {code:'P0001',message:'Insufficient organization available funds'};
  let existing=journals.find(row=>row.idempotency_key===args.p_idempotency_key);
  if(!existing){existing={id:id(9999-journals.length),created_by:user,organization_id:org,idempotency_key:args.p_idempotency_key,journal_type:{record_organization_funding:'organization_funding_received',reserve_project_funding:'project_funding_reserved',release_project_funding:'project_funding_released'}[name]};journals.push(existing);sessionStorage.setItem('fixture-journals',JSON.stringify(journals));}
  if(window.fixture.loseFunding){window.fixture.loseFunding=false;throw new TypeError('Response lost after commit')}
  return existing.id;
 }
 return null;
}
