export async function paidFixture(db) {
  const ids = Object.fromEntries(['super','ngo','worker','second','third','outsider'].map((n,i)=>[n,`a2431000-0000-4000-8000-${String(i+1).padStart(12,'0')}`]));
  const rows = async(q,p=[]) => (await db.query(q,p)).rows;
  async function as(name) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[name ? ids[name] : '']);
    if(name) await db.exec('set role authenticated');
  }
  const call = async(name,args=[]) => (await rows(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args))[0].result;
  for(const [name,id] of Object.entries(ids)) await db.query('insert into auth.users(id,email) values($1,$2)',[id,`${name}@c-r2.test`]);
  await db.query("update public.accounts set platform_role='super_admin' where id=$1",[ids.super]);
  await as('super');
  const org=await call('save_organization',[null,{name:'C-r2 funding fixture',status:'active'}]);
  await call('set_membership',[org,ids.ngo,'ngo_admin','active']);
  const province=await call('save_geography',[null,null,'province','C-r2 Province','CR2P','Fixture',true]);
  const division=await call('save_geography',[null,province,'division','C-r2 Division','CR2D','Fixture',true]);
  const district=await call('save_geography',[null,division,'district','C-r2 District','CR2X','Fixture',true]);
  const template=await call('publish_survey_template',['C-r2 template',[{id:'q',label:'Question',type:'text',required:true}]]);
  const dates=(await rows("select (current_date+1)::text start,(current_date+30)::text finish"))[0];
  await as(null);
  for(const name of ['worker','second','third']) {
    await db.query("update public.volunteer_profiles set status='verified',geography_id=$1,details=jsonb_build_object('full_name',$3::text,'availability','Full-time','skills','Survey','languages','Urdu') where user_id=$2",[district,ids[name],name]);
    await db.query('insert into public.profile_shares(user_id,organization_id) values($1,$2)',[ids[name],org]);
    await db.query("insert into public.volunteer_shortlists(organization_id,user_id,status,note,updated_by) values($1,$2,'selected','C-r2 fixture',$3)",[org,ids[name],ids.ngo]);
  }
  let sequence=0;
  async function project() {
    await as('super');
    return call('create_survey_project',[org,`C-r2 Project ${++sequence}`,template,district,10,dates.start,dates.finish,'Paid financial regression fixture','v1','Explain consent before collecting field data.']);
  }
  async function fund(project,amount) {
    await as('super');
    const source=await call('create_finance_funding_source',[org,'grant',`C-r2 grant ${crypto.randomUUID()}`,crypto.randomUUID(),'PKR','Verified test funding']);
    await call('record_organization_funding',[source,amount,crypto.randomUUID(),'Test project funding']);
    await as('ngo');
    await call('reserve_project_funding',[project,'PKR',amount,crypto.randomUUID(),'Test project reserve']);
  }
  async function compensate(project,type='daily_rate',units=3) {
    await as('ngo');
    const state=await call('project_compensation_status',[project]);
    await call('set_project_compensation_defaults',[project,'paid',type,'PKR',100,'Agreed paid terms','Configure finite paid terms',state.version,units]);
  }
  function offerArgs(project,worker='worker',kind='shortlist',source=null,request=crypto.randomUUID(),expiry=null) {
    return [project,ids[worker],kind,source,'paid','daily_rate','PKR',100,10,dates.start,dates.finish,'Agreed capped field work',3,expiry,request];
  }
  return {ids,rows,as,call,org,dates,project,fund,compensate,offerArgs};
}
