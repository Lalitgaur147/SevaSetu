const groups=['SPS','DPS'], roles=['area','management','facilitator','coordinator','leader']
const has=(p,r)=>p.roles.split(',').includes(r)
const admin=p=>has(p,'area')
const routes={facilitator:'area',management:'area',coordinator:'management',leader:'coordinator',personal:'leader'}
const roleOf=m=>m.roles||'personal'
const eligible=(people,id,r,g)=>people.filter(m=>m.active&&m.id!==id&&roleOf(m)===r&&(!['leader','coordinator'].includes(r)||m.grp===g))
function mapping(people,id,b,allowLater=false){
 const role=b.role
 assert(typeof role==='string'&&Object.hasOwn(routes,role)&&!b.roles,'Invalid field')
 const grp=role==='facilitator'?'':b.grp
 assert(role==='facilitator'||groups.includes(grp),'Invalid field')
 function pick(r,value,optional=false){
  const options=eligible(people,id,r,grp)
  if((!options.length||allowLater)&&optional&&!value)return ''
  const selected=options.find(m=>m.ref===value)
  assert(selected,'Select an approved authority')
  return selected.id
 }
 const authority=routes[role]==='area'?eligible(people,id,'area','')[0]?.id:pick(routes[role],b.authority)
 assert(authority,'Select an approved authority')
 const facilitator=grp?pick('facilitator',b.facilitator):''
 const guide=role==='personal'?authority:['management','coordinator'].includes(role)?pick('leader',b.guide,true):''
 return {grp,role:role==='personal'?'':role,authority,facilitator,guide}
}
function access(a,b,care){
 if(!a.active||!b.active)return false
 if(a.id===b.id||admin(a))return true
 if(admin(b)||has(b,'facilitator'))return false
 if(has(a,'facilitator'))return care&&b.facilitator===a.id
 if(care&&has(a,'leader')&&a.grp===b.grp&&b.guide===a.id)return true
 if(has(b,'management'))return false
 if(has(a,'management'))return true
 if(a.grp!==b.grp||has(b,'coordinator'))return false
 return has(a,'coordinator')||has(a,'leader')&&!b.roles&&b.authority===a.id
}
async function directoryRows(q,all){
 const people=await all("SELECT m.*,coalesce(r.authority,'') authority,coalesce(r.facilitator,'') facilitator,coalesce(r.guide,'') guide,coalesce(r.status,'') status FROM members m LEFT JOIN reporting r ON m.id=r.uid")
 for(const m of people){
  if(admin(m)||has(m,'facilitator')){m.grp='';m.team=''}
  if(m.active&&m.roles&&!admin(m)){
   const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('seva-choice:'+m.id))
   m.ref=Array.from(new Uint8Array(hash).slice(0,12),x=>x.toString(16).padStart(2,'0')).join('')
  }
 }
 return people
}
function valid(x,i){return typeof x==='string'&&(clock(i)?/^([01]\d|2[0-3]):[0-5]\d$/.test(x):/^\d{1,4}$/.test(x)&&+x<=(i===6?999:1440))}
function assert(x,msg="Action not allowed"){if(!x)throw Error(msg)}
function str(x,n=80){assert(typeof x==='string'&&x.trim()&&x.length<=n,'Invalid field');return x.trim()}
const json=x=>Response.json(x,{headers:{'cache-control':'private,no-store'}})
function checkContact(phone,email,photo){
  assert(typeof phone==='string'&&phone.length<=24&&(!phone||(/^[+0-9 ().-]+$/.test(phone)&&/^\d{7,15}$/.test(phone.replace(/\D/g,'')))),'Invalid field')
  assert(typeof email==='string'&&email.length<=254&&(!email||/^[^\s@]+@[^\s@]+$/.test(email)),'Invalid field')
  assert(typeof photo==='string'&&photo.length<=140000&&(!photo||/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(photo)),'Invalid field')
}
function pushOrigin(endpoint){
 const u=new URL(endpoint)
 assert(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&endpoint.length<2000&&
 ((u.hostname==='fcm.googleapis.com'&&/^\/fcm\/send\/[\w:-]+$/.test(u.pathname))||
 (u.hostname==='updates.push.services.mozilla.com'&&u.pathname.startsWith('/wpush/'))||
 (u.hostname==='web.push.apple.com'&&u.pathname.length>10)))
 return u.origin
}
const base64url=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
async function deliver(env,targets,batch=null){
 if((!batch&&!targets.size)||!env.VAPID)return
 const {jwk,pub}=JSON.parse(env.VAPID)
 const endpoints=batch||(await env.DB.prepare('SELECT endpoint,uid FROM devices').all()).results.filter(d=>targets.has(d.uid))
 if(!endpoints.length)return
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign'])
 const enc=new TextEncoder(),encode=x=>base64url(enc.encode(JSON.stringify(x)))
 const tokens=new Map()
 for(const {endpoint} of endpoints){
  const aud=pushOrigin(endpoint)
  if(tokens.has(aud))continue
  const header=encode({alg:'ES256',typ:'JWT'})+'.'+encode({aud,exp:Math.floor(Date.now()/1000)+21600,sub:env.SITE_ORIGIN||'https://workers.dev/'})
  tokens.set(aud,header+'.'+base64url(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(header))))
 }
 for(let i=0;i<endpoints.length;i+=5)await Promise.allSettled(endpoints.slice(i,i+5).map(async({endpoint,uid})=>{
  const res=await fetch(endpoint,{method:'POST',redirect:'error',headers:{TTL:'3600',Authorization:'vapid t='+tokens.get(pushOrigin(endpoint))+', k='+pub},body:new Uint8Array(0)})
  if([404,410].includes(res.status))await env.DB.prepare('DELETE FROM devices WHERE endpoint=? AND uid=?').bind(endpoint,uid).run()
  if(res.body)await res.body.cancel()
 }))
}
// Additive schema: existing accounts, tasks, and submissions are preserved.
let featureSchema
async function ensureFeatures(q){
 if(!featureSchema)featureSchema=(async()=>{
  await q("CREATE TABLE IF NOT EXISTS seva_recurring (id TEXT PRIMARY KEY, uid TEXT NOT NULL, author TEXT NOT NULL, name TEXT NOT NULL, start TEXT NOT NULL, days TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1)").run()
  await q("CREATE TABLE IF NOT EXISTS seva_alerts (id TEXT PRIMARY KEY, uid TEXT NOT NULL, subject TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL)").run()
  await q("CREATE INDEX IF NOT EXISTS seva_alerts_uid ON seva_alerts(uid,created)").run()
  await q("CREATE INDEX IF NOT EXISTS tasks_due ON tasks(done,due)").run()
  // Preserve historical completions. Older records did not store completion time,
  // so start their 24-hour grace period when this upgrade first runs.
  const columns=async()=> (await q('PRAGMA table_info(tasks)').all()).results
  if(!(await columns()).some(c=>c.name==='completed_at')){
   try{await q('ALTER TABLE tasks ADD COLUMN completed_at INTEGER').run()}
   catch(e){if(!(await columns()).some(c=>c.name==='completed_at'))throw e}
  }
  await q('UPDATE tasks SET completed_at=? WHERE done=1 AND completed_at IS NULL',Date.now()).run()

 })().catch(e=>{featureSchema=null;throw e})
 await featureSchema
}
async function materializeRecurring(env,people,today,q,all){
 const active=people.filter(p=>p.active)
 const rules=await all('SELECT * FROM seva_recurring WHERE active=1')
 const pending=[]
 const existing=new Set((await all('SELECT id FROM tasks WHERE due>=? AND due<?',new Date(today+'T00:00:00+05:30').toISOString(),new Date(shift(today,2)+'T00:00:00+05:30').toISOString())).map(t=>t.id))
 for(const r of rules){
  const m=active.find(p=>p.id===r.uid),author=active.find(p=>p.id===r.author)
  if(!m||!author||!access(author,m,false))continue
  const local=new Date(Date.parse(r.start)+19800000).toISOString()
  const first=local.slice(0,10),time=local.slice(11,19),days=JSON.parse(r.days)
  // Materialize today and tomorrow, using deterministic IDs. Future schedules stay visible in the recurring list.
  for(let k=0;k<2;k++){
   const day=shift(today,k)
   if(day<first||!days.includes(new Date(day+'T12:00Z').getUTCDay()))continue
   const id='repeat:'+r.id+':'+day
   if(!existing.has(id))pending.push([id,r.uid,r.author,r.name,new Date(day+'T'+time+'+05:30').toISOString()])
  }
 }
 for(let i=0;i<pending.length;i+=20){const batch=pending.slice(i,i+20);await q('INSERT OR IGNORE INTO tasks(id,uid,author,name,due,done) VALUES '+batch.map(()=>'(?,?,?,?,?,0)').join(','),...batch.flat()).run()}
}
async function checkReminders(env,people,today,q,all,now){
 const slot=new Date(now+19800000).getUTCHours()
 const active=people.filter(p=>p.active), targets=new Set()
 const owners=new Set((await all('SELECT DISTINCT uid FROM devices')).map(d=>d.uid))
 const due=await all('SELECT uid,id,due,name FROM tasks WHERE done=0 AND due<=?',new Date(now+7200000).toISOString())
 const events=new Map(),pendingAlerts=[]
 const record=(...a)=>pendingAlerts.push([...a,now])
 function add(key,uid){
  if(!owners.has(uid))return
  if(!events.has(key))events.set(key,new Set())
  events.get(key).add(uid)
 }
 if(slot>=20&&slot<23){
  const submitted=new Set((await all('SELECT uid FROM entries WHERE day=?',today)).map(d=>d.uid))
  for(const m of active)if(!submitted.has(m.id)){
   add('daily',m.id)
   if(active.some(p=>p.id===m.guide&&has(p,'leader')&&access(p,m,true)))add('daily',m.guide)
  }
 }
 for(const t of due){
  const m=active.find(p=>p.id===t.uid)
  if(!m)continue
  const late=Date.parse(t.due)<=now
  add((late?'late':'soon')+t.id,m.id)
  const authority=active.find(p=>p.id===m.authority&&access(p,m,false))
  if(authority&&Date.parse(t.due)+7200000<=now){
   const key='overdue:'+t.id+':'+authority.id
   record(key,authority.id,m.id,'overdue',t.name)
  }
 }
 const filters=new Date(now).getUTCMinutes()%15===0?await all('SELECT * FROM filters'):[]
 const careEntries=filters.length?await all('SELECT uid,day,vals FROM entries WHERE day>=?',shift(today,-90)):[]
 const care=new Map()
 for(const e of careEntries){if(!care.has(e.uid))care.set(e.uid,{});care.get(e.uid)[e.day]=JSON.parse(e.vals)}
 for(const f of filters){
  const owner=active.find(p=>p.id===f.uid&&has(p,'facilitator'))
  if(!owner)continue
  const rule=JSON.parse(f.rule)
  for(const m of active.filter(p=>p.id!==owner.id&&access(owner,p,true)&&(!rule.member||rule.member===p.id))){
   const days=care.get(m.id)||{},end=days[today]?today:shift(today,-1)
   if(!matches(days,end,rule))continue
   const key='followup:'+f.id+':'+m.id+':'+end
   const detail=names[rule.i]+' '+(rule.op==='gt'?'above ':'below ')+rule.value+' for '+rule.n+' day(s) through '+end
   record(key,owner.id,m.id,'followup',detail)
  }
 }
 for(let i=0;i<pendingAlerts.length;i+=16){
  const batch=pendingAlerts.slice(i,i+16)
  const claimed=await all('INSERT OR IGNORE INTO seva_alerts VALUES '+batch.map(()=>'(?,?,?,?,?,?)').join(',')+' RETURNING id,uid',...batch.flat())
  for(const row of claimed)add(row.id,row.uid)
 }
 if(!events.size)return
 const marker=today+'|'
 const sent=new Set((await all('SELECT slot FROM reminder_runs WHERE slot>=?',marker)).map(r=>r.slot))
 const keys=[...events.keys()].filter(k=>!sent.has(marker+k))
 for(let i=0;i<keys.length;i+=50){
  const batch=keys.slice(i,i+50)
  const claimed=await all('INSERT OR IGNORE INTO reminder_runs(slot) VALUES '+batch.map(()=>'(?)').join(',')+' RETURNING slot',...batch.map(k=>marker+k))
  for(const row of claimed)for(const uid of events.get(row.slot.slice(marker.length)))targets.add(uid)
 }
 if(targets.size){
  const ids=[...targets]
  for(let i=0;i<ids.length;i+=80){
   const group=ids.slice(i,i+80)
   await q('INSERT OR IGNORE INTO outbox SELECT endpoint,uid,? FROM devices WHERE uid IN ('+group.map(()=>'?').join(',')+')',now,...group).run()
  }
 }
}
async function entryAlerts(env,p,people,today,all){
 const targets=new Set()
 if(people.some(m=>m.id===p.guide&&has(m,'leader')&&access(m,p,true)))targets.add(p.guide)
 await deliver(env,targets)
}

async function api(request,env,ctx,platform,accessEmail,firebaseIdentity){
 const defer=promise=>ctx.waitUntil(promise.catch(()=>console.warn('Notification delivery unavailable')))

 const q=(sql,...a)=>a.length?env.DB.prepare(sql).bind(...a):env.DB.prepare(sql),all=async(...a)=>(await q(...a).all()).results
 const b=request.method==='POST'?await request.json():{},action=b.action
 const key=request.headers.get('X-Seva-Code')
 const digest=async raw=>{
  assert(typeof raw==='string'&&/^[a-f0-9]{40}$/.test(raw),'Invalid access code')
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('sevasetu-access:'+raw))
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
 }
 let id=platform
 const firebaseMode=env.IDENTITY_MODE==='firebase',emailMode=env.IDENTITY_MODE==='email'||firebaseMode
 if(firebaseMode){
  if(!firebaseIdentity?.uid)return json({error:'Authentication required'},401)
  const linked=()=>q('SELECT uid FROM firebase_identities WHERE project_id=? AND firebase_uid=?',env.FIREBASE_PROJECT_ID,firebaseIdentity.uid).first()
  id=(await linked())?.uid||''
  // First login can bind only the explicitly configured, verified owner email.
  // Unique uid and primary key prevent rebinding or duplicate claims.
  if(!id&&typeof env.OWNER_EMAIL==='string'&&env.OWNER_EMAIL.trim()&&firebaseIdentity.email===env.OWNER_EMAIL.trim().toLowerCase()){
   await q("INSERT OR IGNORE INTO firebase_identities (project_id,firebase_uid,uid,verified_email) SELECT ?,?,id,? FROM members WHERE roles='area' AND active=1 AND (SELECT count(*) FROM members WHERE roles='area' AND active=1)=1 AND NOT EXISTS(SELECT 1 FROM firebase_identities WHERE uid=members.id)",env.FIREBASE_PROJECT_ID,firebaseIdentity.uid,firebaseIdentity.email).run()
   id=(await linked())?.uid||''
   if(!id){
    const currentHead=await q("SELECT f.verified_email FROM members m LEFT JOIN firebase_identities f ON f.uid=m.id WHERE m.roles='area' AND m.active=1").first()
    if(!currentHead?.verified_email||currentHead.verified_email===env.OWNER_EMAIL.trim().toLowerCase())return json({error:'Head account already linked. Contact the administrator.'})
   }
  }
 }
 if(emailMode&&!firebaseMode&&!id) id=(await q('SELECT uid FROM access_identities WHERE email=?',accessEmail).first())?.uid||null
 if(key&&!emailMode){
  id=(await q('SELECT uid FROM member_keys WHERE digest=?',await digest(key)).first())?.uid
  if(!id)return json({invalid:true})
 }
 let p=id?await q('SELECT * FROM members WHERE id=?',id).first():null
 if(!p&&action!=='join')return json({guest:true,directory:[],emailMode,...(firebaseMode?{firebaseMode}: {})})
 if(!p){
  id='member-'+crypto.randomUUID()
  assert(!key||emailMode)
 }
 if(p&&!p.active){
  const status=(await q('SELECT status FROM reporting WHERE uid=?',p.id).first())?.status
  return json({pending:true,status,emailMode,...(firebaseMode?{firebaseMode}: {})})
 }
 if(p?.active)await ensureFeatures(q)
 if(emailMode&&['rotate','revoke'].includes(action))return json({error:'Email sign-in is managed by the authentication provider'})
 if(action==='rotate'&&p?.active){
  assert(!admin(p)||(!key&&platform===p.id))
  await q('INSERT OR REPLACE INTO member_keys VALUES (?,?)',id,await digest(b.newCode)).run()
  return json({changed:true})
 }
 if(action==='revoke'&&p?.active){
  await q('DELETE FROM devices WHERE uid=?',id).run()
  await q('DELETE FROM member_keys WHERE uid=?',id).run()
  return json({revoked:true})
 }
 if(p&&(admin(p)||has(p,'facilitator'))&&(p.grp||p.team))await q("UPDATE members SET grp='',team='' WHERE id=? AND (roles='area' OR roles='facilitator')",id).run()
 if(p&&(admin(p)||has(p,'facilitator'))){p.grp='';p.team=''}
 const people=await directoryRows(q,all)
 const directory=people.filter(m=>m.ref).map(m=>({ref:m.ref,name:m.name,role:m.roles,grp:m.grp}))
 const link=(uid,v,status)=>q('INSERT OR REPLACE INTO reporting VALUES (?,?,?,?,?)',uid,v.authority,v.facilitator,v.guide,status)
 if(!p&&action==='join'){
  const name=str(b.name)
  const normalize=x=>String(x||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ').replace(/ (prabhu|pr|prabhuji|prabhu ji)$/,'')
  assert(typeof b.role==='string'&&Object.hasOwn(routes,b.role)&&!b.roles,'Invalid field')
  const grp=b.role==='facilitator'?'':b.grp
  assert(b.role==='facilitator'||groups.includes(grp),'Invalid field')
  const requested=[]
  function identify(field,role,label,optional=false){
   if(!role)return ''
   if(optional&&!b[field])return ''
   const raw=str(b[field])
   requested.push(label+' · '+raw)
   const found=eligible(people,id,role,grp).filter(m=>normalize(m.name)===normalize(raw))
   return found.length===1?found[0].id:''
  }
  const authority=routes[b.role]==='area'?people.find(m=>admin(m)&&m.active)?.id||'':identify('authority',routes[b.role],'Authority')
  const facilitator=grp?identify('facilitator','facilitator','Facilitator'):''
  const guide=b.role==='personal'?authority:['management','coordinator'].includes(b.role)?identify('guide','leader','Sadhana Group Leader',true):''
  const v={authority,facilitator,guide}
  const ops=[q('INSERT INTO members VALUES (?,?,?,?,?,0)',id,name,grp,requested.join(' / '),b.role==='personal'?'':b.role),link(id,v,'pending')]
  if(firebaseMode)ops.push(q('INSERT INTO firebase_identities(project_id,firebase_uid,uid,verified_email) VALUES (?,?,?,?)',env.FIREBASE_PROJECT_ID,firebaseIdentity.uid,id,firebaseIdentity.email));else if(emailMode)ops.push(q('INSERT INTO access_identities(email,uid) VALUES (?,?)',accessEmail,id));else ops.push(q('INSERT INTO member_keys VALUES (?,?)',id,await digest(b.newCode)))
  if(b.phone||b.email||b.photo){
   checkContact(b.phone,b.email,b.photo)
   ops.push(q('INSERT INTO profiles VALUES (?,?,?,?)',id,b.phone,b.email,b.photo))
  }
  await env.DB.batch(ops)
  return json({pending:true,created:true,emailMode,...(firebaseMode?{firebaseMode}: {})})
 }
 p=people.find(m=>m.id===id)
 if(action==='pushKey')return json({pub:JSON.parse(env.VAPID).pub})
 if(action==='subscribe'||action==='unsubscribe'){
  pushOrigin(b.endpoint)
  if(action==='subscribe'){
   assert(env.VAPID)
   const current=await all('SELECT endpoint FROM devices WHERE uid=?',id)
   assert(current.length<4||current.some(d=>d.endpoint===b.endpoint))
   await q('INSERT OR REPLACE INTO devices VALUES (?,?)',b.endpoint,id).run()
   defer(deliver(env,new Set([id])))
  }else await q('DELETE FROM devices WHERE uid=? AND endpoint=?',id,b.endpoint).run()
  return json({saved:true})
 }
 if(action==='backup'){
  const tables=['members','reporting','profiles','entries','tasks','filters','albums','seva_recurring','seva_alerts'];if(emailMode)tables.push(firebaseMode?'firebase_identities':'access_identities')
  assert(admin(p)&&tables.includes(b.table)&&Number.isSafeInteger(b.after)&&b.after>=0)
  const size=b.table==='profiles'?8:1000
  const data=await all('SELECT rowid AS cursor,* FROM '+b.table+' WHERE rowid>? ORDER BY rowid LIMIT ?',b.after,size)
  return json({data,next:data.length===size?data[data.length-1].cursor:0})
 }
 if(action==='guide'){
  assert(['management','coordinator'].includes(p.roles))
  const options=eligible(people,id,'leader',p.grp)
  const chosen=options.find(m=>m.ref===b.guide)
  assert(chosen&&!options.some(m=>m.id===p.guide),'Select an approved authority')
  await q("UPDATE reporting SET guide=? WHERE uid=? AND guide=?",chosen.id,id,p.guide).run()
  return json({reload:true})
 }
 if(action==='profile'){
  assert(!('uid' in b || 'roles' in b || 'grp' in b || 'team' in b || 'active' in b))
  const name=str(b.name),{phone,email,photo}=b
  checkContact(phone,email,photo)
  await env.DB.batch([q('UPDATE members SET name=? WHERE id=?',name,id),q('INSERT OR REPLACE INTO profiles(uid,phone,email,photo) VALUES (?,?,?,?)',id,phone,email,photo)])
  p.name=name
 }
 const refFor=uid=>people.find(m=>m.id===uid&&m.active)?.ref||''
 const display=m=>({...m,authority:refFor(m.authority),guide:refFor(m.guide),facilitator:refFor(m.facilitator)})
 const contact=await q('SELECT phone,email,photo FROM profiles WHERE uid=?',id).first()
 const target=people.find(m=>m.id===b.uid)
 const today=new Date(Date.now()+19800000).toISOString().slice(0,10)
 if(!action&&env.VAPID&&!firebaseMode)defer(checkReminders(env,people,today,q,all,Date.now()))
 if(action==='resetApplication'||action==='deleteAccountData'||action==='transferHead'){
  assert(firebaseMode&&admin(p)&&target&&target.id!==id&&!admin(target),'Only the current Head can do this.')
  const confirmWord=action==='transferHead'?'TRANSFER':action==='resetApplication'?'RESET':'DELETE'
  assert(b.confirm===confirmWord,'Type the confirmation word to continue.')
  assert(Number.isInteger(firebaseIdentity.authTime)&&Math.floor(Date.now()/1000)-firebaseIdentity.authTime<=600,'For security, sign out and sign in again before this action.')
  const noDependents="NOT EXISTS(SELECT 1 FROM reporting WHERE uid<>? AND (authority=? OR facilitator=? OR guide=?))"
  const depArgs=[target.id,target.id,target.id,target.id]
  const dep=await q("SELECT uid FROM reporting WHERE uid<>? AND (authority=? OR facilitator=? OR guide=?) LIMIT 1",...depArgs).first()
  assert(!dep,'Reassign this member’s dependents in Team before continuing.')
  const current="EXISTS(SELECT 1 FROM members WHERE id=? AND active=1 AND roles='area')"
  const notHead="EXISTS(SELECT 1 FROM members WHERE id=? AND roles<>'area')"
  const changes=r=>Number(r?.meta?.changes??r?.changes??0)
  if(action==='transferHead'){
   assert(target.active&&groups.includes(b.grp),'Choose an approved new Head and your class.')
   assert(await q('SELECT uid FROM firebase_identities WHERE project_id=? AND uid=?',env.FIREBASE_PROJECT_ID,target.id).first(),'The new Head needs a verified Firebase account.')
   const before=current+" AND EXISTS(SELECT 1 FROM members WHERE id=? AND active=1 AND roles<>'area') AND (SELECT count(*) FROM members WHERE roles='area' AND active=1)=1 AND "+noDependents+" AND EXISTS(SELECT 1 FROM firebase_identities WHERE project_id=? AND uid=?)"
   const beforeArgs=[id,target.id,...depArgs,env.FIREBASE_PROJECT_ID,target.id]
   const after="EXISTS(SELECT 1 FROM members WHERE id=? AND roles='area' AND active=1) AND EXISTS(SELECT 1 FROM members WHERE id=? AND roles='' AND active=0)"
   const afterArgs=[target.id,id]
   const result=await env.DB.batch([
    q("WITH allowed AS MATERIALIZED (SELECT 1 WHERE "+before+") UPDATE members SET roles=CASE WHEN id=? THEN 'area' ELSE '' END,grp=CASE WHEN id=? THEN '' ELSE ? END,team='',active=CASE WHEN id=? THEN 1 ELSE 0 END WHERE id IN (?,?) AND EXISTS(SELECT 1 FROM allowed)",...beforeArgs,target.id,target.id,b.grp,target.id,id,target.id),
    q("UPDATE reporting SET authority=? WHERE authority=? AND uid<>? AND "+after,target.id,id,target.id,...afterArgs),
    q("INSERT OR REPLACE INTO reporting(uid,authority,facilitator,guide,status) SELECT ?,'','','','approved' WHERE "+after,target.id,...afterArgs),
    q("INSERT OR REPLACE INTO reporting(uid,authority,facilitator,guide,status) SELECT ?,'','','','pending' WHERE "+after,id,...afterArgs),
    q("DELETE FROM devices WHERE uid=? AND "+after,id,...afterArgs),
    q("DELETE FROM outbox WHERE uid=? AND "+after,id,...afterArgs),
    q("DELETE FROM filters WHERE uid=? AND "+after,id,...afterArgs)
   ])
   assert(changes(result[0])===2,'Head transfer was not completed. Refresh Team and retry.')
   return json({reload:true})
  }
  const reset=action==='resetApplication'
  const noHistory="NOT EXISTS(SELECT 1 FROM entries WHERE uid=?) AND NOT EXISTS(SELECT 1 FROM tasks WHERE uid=? OR author=?) AND NOT EXISTS(SELECT 1 FROM filters WHERE uid=?)"
  const historyArgs=[target.id,target.id,target.id,target.id]
  if(reset){
   assert(!target.active&&['pending','rejected'].includes(target.status),'Reset is only for pending or rejected applications.')
   assert(await q('SELECT 1 ok WHERE '+noHistory,...historyArgs).first(),'This member has saved history. Reset is not available.')
  }
  const guard=current+" AND "+notHead+" AND "+noDependents+(reset?" AND EXISTS(SELECT 1 FROM members WHERE id=? AND active=0) AND "+noHistory:'')
  const guardArgs=[id,target.id,...depArgs,...(reset?[target.id,...historyArgs]:[])]
  const del=table=>q("DELETE FROM "+table+" WHERE uid=? AND "+guard,target.id,...guardArgs)
  const ops=[del('devices'),del('outbox'),del('profiles'),del('member_keys'),del('access_identities'),del('firebase_identities')]
  if(!reset)ops.push(del('entries'),del('filters'),del('tasks'),del('seva_recurring'),del('seva_alerts'),q('DELETE FROM seva_alerts WHERE subject=? AND '+guard,target.id,...guardArgs),q('UPDATE seva_recurring SET active=0 WHERE author=? AND '+guard,target.id,...guardArgs),q("UPDATE tasks SET author='' WHERE author=? AND "+guard,target.id,...guardArgs))
  ops.push(del('reporting'),q("DELETE FROM members WHERE id=? AND "+guard,target.id,...guardArgs))
  const result=await env.DB.batch(ops)
  assert(changes(result.at(-1))===1,'Account change was not completed. Refresh Team and retry.')
  return json({reload:true})
 }
 if(action==='approve'){
  assert(admin(p)&&target&&target.id!==id&&!admin(target))
  const guard="EXISTS(SELECT 1 FROM members WHERE id=? AND active=1 AND roles='area') AND EXISTS(SELECT 1 FROM members WHERE id=? AND roles<>'area')"
  const args=[id,target.id]
  const safeLink=(v,status)=>q("INSERT OR REPLACE INTO reporting SELECT ?,?,?,?,? WHERE "+guard,target.id,v.authority,v.facilitator,v.guide,status,...args)
  if(b.active===false){
   await env.DB.batch([q('DELETE FROM devices WHERE uid=? AND '+guard,target.id,...args),q('UPDATE members SET active=0 WHERE id=? AND '+guard,target.id,...args),safeLink(target,target.active?'suspended':'rejected')])
  }else{
   assert(b.active===true)
   const v=mapping(people,target.id,b,!target.guide)
   await env.DB.batch([q("UPDATE members SET active=1,grp=?,team='',roles=? WHERE id=? AND "+guard,v.grp,v.role,target.id,...args),safeLink(v,'approved')])
  }
  return json({reload:true})
 }
 if(action==='entry'){
  assert(/^\d{4}-\d\d-\d\d$/.test(b.day)&&b.day<=today&&shift(b.day,0)===b.day&&Array.isArray(b.a)&&b.a.length===7&&b.a.every(valid),'Check date and fields')
  const first=env.VAPID&&b.day===today&&!await q('SELECT uid FROM entries WHERE uid=? AND day=?',id,today).first()
  await q('INSERT OR REPLACE INTO entries VALUES (?,?,?)',id,b.day,JSON.stringify(b.a)).run()
  if(first)defer(entryAlerts(env,p,people,today,all))
 }
 if(action==='task'){
  assert(target&&access(p,target,false)&&Number.isFinite(Date.parse(b.due)))
  const name=str(b.name,100),due=new Date(b.due).toISOString()
  if(b.repeat!==undefined){
   assert(Array.isArray(b.repeat)&&b.repeat.length>=1&&b.repeat.length<=7&&b.repeat.every(d=>Number.isInteger(d)&&d>=0&&d<=6)&&new Set(b.repeat).size===b.repeat.length,'Invalid field')
   await q('INSERT INTO seva_recurring VALUES (?,?,?,?,?,?,1)',crypto.randomUUID(),target.id,id,name,due,JSON.stringify(b.repeat)).run()
   await materializeRecurring(env,people,today,q,all)
  }else await q('INSERT INTO tasks(id,uid,author,name,due,done) VALUES (?,?,?,?,?,0)',crypto.randomUUID(),target.id,id,name,due).run()
  if(env.VAPID&&target.id!==id)defer(deliver(env,new Set([target.id])))
 }
 if(action==='stopRepeat'){
  const r=await q('SELECT * FROM seva_recurring WHERE id=?',b.id).first()
  assert(r&&(r.uid===id||r.author===id||admin(p)))
  await env.DB.batch([q('UPDATE seva_recurring SET active=0 WHERE id=?',r.id),q("DELETE FROM tasks WHERE id LIKE ? AND done=0 AND due>?",'repeat:'+r.id+':%',new Date().toISOString())])
 }
 if(action==='done'){
  assert(typeof b.done==='boolean','Invalid field')
  const now=Date.now(),done=b.done?1:0
  // Idempotent completion preserves its first timestamp; reopen clears it.
  await q('UPDATE tasks SET done=?,completed_at=CASE WHEN ?=1 THEN COALESCE(completed_at,?) ELSE NULL END WHERE id=? AND uid=? AND (?=1 OR done=0 OR completed_at>?)',done,done,now,b.id,id,done,now-86400000).run()
 }
 if(action==='rule'){
  const {i,op,value,n}=b
  const member=b.member||''
  assert(typeof member==='string'&&(!member||people.some(m=>m.id===member&&m.id!==id&&access(p,m,true))),'Invalid field')
  assert((admin(p)||has(p,'facilitator'))&&Number.isInteger(i)&&i>=0&&i<7&&valid(value,i)&&['gt','lt'].includes(op)&&Number.isInteger(n)&&n>0&&n<=90)
  await q('INSERT INTO filters VALUES (?,?,?)',crypto.randomUUID(),id,JSON.stringify({i,op,value,n,member})).run()
 }
 if(action==='unrule')await q('DELETE FROM filters WHERE id=? AND uid=?',b.id,id).run()
 if(action==='album'){
  assert(admin(p)&&/^https:\/\/t\.me\/[a-zA-Z0-9_+/-]+$/.test(b.url),'Use a Telegram link without query parameters')
  await q('INSERT INTO albums VALUES (?,?,?)',crypto.randomUUID(),str(b.name),str(b.url,350)).run()
 }
 if(action==='unAlbum'){assert(admin(p));await q('DELETE FROM albums WHERE id=?',b.id).run()}
 const list=people.filter(m=>access(p,m,true)).map(m=>({id:m.id,name:m.name,grp:m.grp,roles:m.roles,report:m.guide===id&&m.grp===p.grp,assign:access(p,m,false)}))
 const ids=new Set(list.map(m=>m.id)),taskIds=new Set(list.filter(m=>m.assign).map(m=>m.id))
 if(action==='report'){
  assert([b.from,b.to].every(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&shift(d,0)===d)&&b.from<=b.to&&b.to<=today&&b.to<=shift(b.from,89))
  return json({entries:(await all('SELECT * FROM entries WHERE day BETWEEN ? AND ?',b.from,b.to)).filter(e=>ids.has(e.uid))})
 }
 if(!action&&b.view==='daily'){
  const entries=await all('SELECT * FROM entries WHERE uid=?',id)
  return json({partial:true,emailMode,...(firebaseMode?{firebaseMode}:{}),directory,p:display(p),contact,list,entries,tasks:[],recurring:[],alerts:[],rules:[],albums:[],manage:[],today})
 }
 const start=shift(today,-96)
 const [entryRows,recurringRows,alertRows,taskRows,ruleRows,albums,loginEmails]=await Promise.all([
  all('SELECT * FROM entries WHERE day>=? OR uid=?',start,id),
  all('SELECT * FROM seva_recurring WHERE active=1'),
  all('SELECT * FROM seva_alerts WHERE uid=? ORDER BY created DESC LIMIT 200',id),
  all('SELECT * FROM tasks ORDER BY done,due'),
  all('SELECT * FROM filters WHERE uid=?',id),
  all('SELECT * FROM albums ORDER BY rowid DESC'),
  admin(p)&&emailMode?(firebaseMode?all('SELECT uid,verified_email AS email FROM firebase_identities WHERE project_id=?',env.FIREBASE_PROJECT_ID):all('SELECT uid,email FROM access_identities')):[]
 ])
 const entries=entryRows.filter(e=>ids.has(e.uid))
 const recurring=recurringRows.filter(r=>taskIds.has(r.uid))
 const alerts=alertRows.filter(a=>ids.has(a.subject))
 const tasks=taskRows.filter(t=>taskIds.has(t.uid))
 const rules=ruleRows.map(r=>({...JSON.parse(r.rule),id:r.id}))
 return json({emailMode,...(firebaseMode?{firebaseMode}: {}),directory,p:display(p),contact,list,entries,tasks,recurring,alerts,rules,albums,manage:admin(p)?people.map(m=>({...display(m),signInEmail:loginEmails.find(x=>x.uid===m.id)?.email||''})):[],today})
}
function firebaseConfig(env){
 const cfg=JSON.parse(env.FIREBASE_WEB_CONFIG)
 assert(cfg.projectId===env.FIREBASE_PROJECT_ID&&typeof cfg.apiKey==='string'&&typeof cfg.appId==='string')
 return {projectId:cfg.projectId,apiKey:cfg.apiKey,appId:cfg.appId,authDomain:cfg.authDomain,google:cfg.google===true}
}
export default {
 async scheduled(event,env){
  const q=(sql,...args)=>args.length?env.DB.prepare(sql).bind(...args):env.DB.prepare(sql)
  const all=async(...args)=>(await q(...args).all()).results
  const now=event.scheduledTime
  await ensureFeatures(q)
  const today=new Date(now+19800000).toISOString().slice(0,10)
  const people=await directoryRows(q,all)
  if(new Date(now).getUTCMinutes()%15===0)await materializeRecurring(env,people,today,q,all)
  {
   await checkReminders(env,people,today,q,all,now)
   if(new Date(now+19800000).getUTCHours()===0&&new Date(now).getUTCMinutes()%15===0)await q('DELETE FROM reminder_runs WHERE slot<?',shift(today,-3)).run()
  }
  const batch=await all('DELETE FROM outbox WHERE endpoint IN (SELECT endpoint FROM outbox ORDER BY created LIMIT 15) RETURNING endpoint,uid,created')
  if(batch.length){
   const devices=await all('SELECT d.endpoint,d.uid FROM devices d JOIN members m ON m.id=d.uid WHERE m.active=1')
   await deliver(env,null,batch.filter(b=>now-b.created<3600000&&devices.some(d=>d.endpoint===b.endpoint&&b.uid===d.uid)))
  }
 },
 async fetch(req,env,ctx){
  const denied=()=>new Response('Access required',{status:403})
  let identity,platform=null,firebaseIdentity=null
  if(env.IDENTITY_MODE==='firebase'){if(typeof env.FIREBASE_PROJECT_ID!=='string'||!env.FIREBASE_PROJECT_ID.trim())return denied();if(new URL(req.url).pathname==='/api'){const m=/^Bearer ([^\s]+)$/.exec(req.headers.get('Authorization')||'');if(!m)return denied();try{firebaseIdentity=await verifyFirebaseToken(m[1],env.FIREBASE_PROJECT_ID)}catch{return denied()}}}
  else{if(!ctx.access||typeof env.ACCESS_AUD!=='string'||!env.ACCESS_AUD||ctx.access.aud!==env.ACCESS_AUD)return denied();if(typeof env.OWNER_EMAIL!=='string'||!env.OWNER_EMAIL.trim()||typeof env.OWNER_MEMBER_ID!=='string'||!env.OWNER_MEMBER_ID.trim())return denied();try{identity=await ctx.access.getIdentity()}catch{return denied()}if(typeof identity?.email!=='string'||!identity.email.trim())return denied();platform=identity.email.trim().toLowerCase()===env.OWNER_EMAIL.trim().toLowerCase()?env.OWNER_MEMBER_ID:null}

 let url=new URL(req.url),path=url.pathname
 if(path==='/api'){
  if(req.method!=='GET'&&(req.method!=='POST'||req.headers.get('X-Seva')!=='1'||req.headers.get('content-type')!=='application/json'||req.headers.get('origin')&&req.headers.get('origin')!==url.origin))return new Response(null,{status:403})
  try{return await api(req,env,ctx,platform,identity?identity.email.trim().toLowerCase():'',firebaseIdentity)}catch(e){return json({error:['Invalid access code','Check the authority names and class with your Head','Select an approved authority','Check date and fields','Invalid field','Use a Telegram link without query parameters','Only the current Head can do this.','Type the confirmation word to continue.','For security, sign out and sign in again before this action.','Reassign this member’s dependents in Team before continuing.','Choose an approved new Head and your class.','The new Head needs a verified Firebase account.','Head transfer was not completed. Refresh Team and retry.','Reset is only for pending or rejected applications.','This member has saved history. Reset is not available.','Account change was not completed. Refresh Team and retry.'].includes(e.message)?e.message:'Unable to save or load. Check access and retry.'})}
 }
 if(env.IDENTITY_MODE==='firebase'&&path==='/firebase-config'){
  try{
   return json(firebaseConfig(env))
  }catch{return new Response('{}',{status:503,headers:{'content-type':'application/json'}})}
 }
 const staticCache=url.searchParams.get('v')===assetVersion?'public, max-age=31536000, immutable':'public, max-age=3600'
 if(env.IDENTITY_MODE==='firebase'&&path==='/firebase-client.js')return new Response(firebaseClient,{headers:{'content-type':'application/javascript','cache-control':staticCache,'x-content-type-options':'nosniff'}})
 if(path==='/icon.png')return new Response(Uint8Array.from(atob(icon),c=>c.charCodeAt(0)),{headers:{'content-type':'image/png','cache-control':staticCache}})
 if(path==='/manifest.webmanifest')return json({name:'SevaSetu',short_name:'SevaSetu',start_url:'/',display:'standalone',background_color:'#fff6ef',theme_color:'#682a72',icons:[{src:'/icon.png',type:'image/png',sizes:'512x512'},{src:'/small.png',type:'image/png',sizes:'192x192'}]})
 if(path==='/small.png')return new Response(Uint8Array.from(atob(smallIcon),c=>c.charCodeAt(0)),{headers:{'content-type':'image/png','cache-control':staticCache}})
 if(path==='/sw.js')return new Response("self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('SevaSetu',{body:'Open your inbox to review updates.',icon:'/small.png',tag:'seva-inbox'})));self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.openWindow('/'))})",{headers:{'content-type':'application/javascript'}})
 let page=html.replace('src="/small.png"','src="/small.png?v='+assetVersion+'"')
 if(env.IDENTITY_MODE==='firebase'){
  let cfg=null
  try{cfg=firebaseConfig(env)}catch{}
  const src='/firebase-client.js?v='+assetVersion
  const safeConfig=JSON.stringify(cfg).replace(/</g,'\\u003c')
  page=page.replace('<title>','<link rel="modulepreload" href="'+src+'"><title>').replace('<script>','<script>window.sevaFirebaseMode=true;window.sevaFirebaseConfig='+safeConfig+';</script><script>').replace('</body>','<script type=module src="'+src+'"></script></body>')
 }
 return new Response(page,{headers:{'content-type':'text/html;charset=UTF-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'}})
}}
