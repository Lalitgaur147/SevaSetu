import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import worker from './worker/index.js'
import vm from 'node:vm'
const originalFetch=worker.fetch
const policy={ACCESS_AUD:'test-aud',OWNER_EMAIL:'owner@example.com',OWNER_MEMBER_ID:'a'}
const ctxFor=email=>({access:{aud:'test-aud',getIdentity:async()=>({email})},waitUntil:()=>{}})
worker.fetch=(req,env,ctx={})=>originalFetch(req,{...env,...policy},{...ctxFor(req.headers.get('oai-authenticated-user-id')==='a'?'owner@example.com':'guest@example.com'),...ctx})

const db=new DatabaseSync(':memory:')
db.exec(readFileSync('schema.sql','utf8'))
const DB={batch(stmts){return stmts.map(s=>s.run())},prepare(sql){return {run:()=>db.prepare(sql).run(),first:()=>db.prepare(sql).get(),all:()=>({results:db.prepare(sql).all()}),bind(...args){let s=db.prepare(sql);return {first:()=>s.get(...args),all:()=>({results:s.all(...args)}),run:()=>s.run(...args)}}}}}
const direct=async(id,b)=> (await worker.fetch(new Request('https://example.com/api',{method:b?'POST':'GET',headers:{'oai-authenticated-user-id':id,'X-Seva':'1','Content-Type':'application/json'},body:JSON.stringify(b)}),{DB})).json()
const secrets={},ids={}
const generate=()=>crypto.randomUUID().replaceAll('-','')+'aabbccdd'
async function guest(code,b){
 const headers={'X-Seva':'1','Content-Type':'application/json'}
 if(code)headers['X-Seva-Code']=code
 return (await worker.fetch(new Request('https://example.com/api',{method:'POST',headers,body:JSON.stringify(b||{})}),{DB})).json()
}
async function call(id,b){
 if(b?.action==='join'){
  let code=generate()
  let x=await guest(null,{...b,newCode:code})
  if(x.created){secrets[id]=code;ids[id]=db.prepare('SELECT id FROM members WHERE name=?').get(b.name).id}
  return x
 }
 if(b?.uid&&ids[b.uid])b={...b,uid:ids[b.uid]}
 if(id==='a')return direct(id,b)
 return guest(secrets[id],b)
}
db.prepare('INSERT INTO members VALUES(?,?,?,?,?,1)').run('a','Head','','','area')
const testReq=()=>new Request('https://example.com/api',{headers:{'oai-authenticated-user-id':'a'}})
assert.equal((await originalFetch(testReq(),{DB,...policy},{})).status,403)
assert.equal((await originalFetch(testReq(),{DB,...policy},{access:{aud:'wrong',getIdentity:async()=>({email:'owner@example.com'})}})).status,403)
assert.equal((await originalFetch(testReq(),{DB,...policy},{access:{aud:'test-aud',getIdentity:async()=>{throw new Error('invalid')}}})).status,403)
assert.equal((await originalFetch(testReq(),{DB},ctxFor('owner@example.com'))).status,403)
assert.deepEqual(await (await originalFetch(testReq(),{DB,...policy},ctxFor('guest@example.com'))).json(),{guest:true,directory:[],emailMode:false})

const today=(await call('a')).today
const lite=await direct('a',{view:'daily'});assert.equal(lite.partial,true);assert(lite.entries.every(e=>e.uid===lite.p.id));assert.equal(lite.tasks.length,0)
const raw=(await worker.fetch(new Request('https://example.com/api'),{DB}))
assert.deepEqual(await raw.json(),{guest:true,directory:[],emailMode:false})
const ref=async id=>(await call(id)).p.ref
async function enroll(id,role,grp='',authority='',facilitator='',guide=''){
 const b={role,grp,authority,facilitator,guide}
 const directory=(await call('a')).directory
 const title=x=>directory.find(m=>m.ref===x)?.name||''
 const pending=await call(id,{...b,authority:title(authority),facilitator:title(facilitator),guide:title(guide),action:'join',name:id})
 assert(pending.pending,JSON.stringify(pending))
 assert(!(await call(id)).p)
 assert((await call('a',{...b,action:'approve',uid:id,active:true})).reload)
}
await enroll('f','facilitator')
await enroll('g','facilitator')
let f=await ref('f'),g=await ref('g')
await enroll('m','management','SPS','',f)
await enroll('c','coordinator','DPS',await ref('m'),g)
await enroll('b','coordinator','SPS',await ref('m'),g)
await enroll('l','leader','DPS',await ref('c'),g)
await enroll('k','leader','SPS',await ref('b'),f)
let l=await ref('l'),k=await ref('k')
assert((await call('m',{action:'guide',guide:l})).error)
assert((await call('m',{action:'guide',guide:k})).reload)
assert((await call('c',{action:'guide',guide:l})).reload)
await enroll('d','personal','DPS',l,f)
await enroll('s','personal','SPS',k,g)
assert((await call('z',{action:'join',name:'Test',role:'area'})).error)
assert((await call('z',{action:'join',name:'Test',role:'personal',grp:'SPS',authority:'',facilitator:'f'})).error)
assert((await call('z',{action:'join',name:'Test',role:'personal',grp:'SPS',authority:"k",facilitator:"f",roles:['leader']})).error)
assert((await call('z',{action:'join',name:'Test',role:'personal',grp:'SPS',authority:"k",facilitator:"f"})).pending)
assert((await call('l',{action:'approve',uid:'z',active:false})).error)
assert((await call('a',{action:'approve',uid:'z',active:false})).reload)
assert.equal((await call('z')).status,'rejected')
const unauth=await call('new')
assert.deepEqual(Object.keys(unauth),['guest','directory','emailMode'])
assert(unauth.directory.every(m=>!m.id&&!m.phone&&!m.email&&m.role))
for(let id of 'afgmcblkds')assert(!(await call(id,{action:'entry',day:today,a:['22:10','04:30','0','20:30','20','10','60']})).error)
for(let [id,expected] of Object.entries({m:'mcblkds',f:'fmkd',g:'gcbls',c:'cld',l:'ldc',k:'ksm',d:'d',s:'s',a:'afgmcblkds'})){
 let data=await call(id);assert.deepEqual(data.entries.map(e=>e.uid).sort(),expected.split('').map(x=>ids[x]||x).sort())
}
assert((await call('l')).list.find(m=>m.id===ids.c).report)
assert(!(await call('l')).list.find(m=>m.id===ids.c).assign)
assert((await call('l')).list.find(m=>m.id===ids.d).assign)
assert(!(await call('l',{action:'task',uid:'c',name:'test',due:new Date().toISOString()})).tasks)
const task={action:'task',uid:'s',name:'Demo',due:new Date().toISOString()}
assert((await call('l',task)).error)
let t=(await call('m',task)).tasks[0]
assert.equal((await call('d')).tasks.length,0)
await call('d',{action:'done',id:t.id,done:true})
assert.equal((await call('s')).tasks[0].done,0)
assert.equal((await call('s',{action:'done',id:t.id,done:true})).tasks[0].done,1)
let doneTask=(await call('s')).tasks.find(x=>x.id===t.id)
assert(Number.isInteger(doneTask.completed_at)&&Math.abs(Date.now()-doneTask.completed_at)<10000)
assert.equal((await call('s',{action:'done',id:t.id,done:true})).tasks.find(x=>x.id===t.id).completed_at,doneTask.completed_at)
assert.equal((await call('s',{action:'done',id:t.id,done:false})).tasks.find(x=>x.id===t.id).completed_at,null)
await call('s',{action:'done',id:t.id,done:true})
db.prepare('UPDATE tasks SET completed_at=? WHERE id=?').run(Date.now()-86400001,t.id)
assert.equal((await call('s',{action:'done',id:t.id,done:false})).tasks.find(x=>x.id===t.id).done,1)
assert((await call('m')).tasks.some(x=>x.id===t.id&&x.completed_at))
assert(!(await call('d')).tasks.some(x=>x.id===t.id))

assert.equal((await call('f',{action:'rule',i:3,n:2,op:'gt',value:'19:00'})).rules.length,1)
// New sadhana scoring and weekly aggregate coverage.
const scoring=vm.runInNewContext(readFileSync('logic.js','utf8')+';({score,weeklyScores,total,rangeMarks,pastReportRange,afterSadhanaDeadline,sevaArchived})')
assert.equal(scoring.score(0,'21:00'),25)
assert.equal(scoring.score(0,'00:30'),0)
assert.equal(scoring.score(1,'04:00'),25)
assert.equal(scoring.score(1,'06:30'),0)
assert.equal(scoring.score(6,'26'),25)
assert.equal(scoring.score(6,'0'),0)
assert.equal(scoring.weeklyScores([['21:00','04:00','0','06:00','25','25','180']])[6],100)
assert.equal(scoring.weeklyScores([['21:00','04:00','0','06:00','25','25','180']])[0],14.29)
assert(!scoring.sevaArchived({done:1,completed_at:1000},86400999))
assert(scoring.sevaArchived({done:1,completed_at:1000},86401000))
assert(!scoring.sevaArchived({done:0,completed_at:1000},86401000))
const full=['21:00','04:00','0','06:00','25','25','26']
assert.equal(scoring.total(full),175)
assert.equal(scoring.total(['21:00','04:00','0','06:00','25','25','0']),150)
assert.equal(scoring.weeklyScores([full,full],2)[0],100)
assert.equal(scoring.weeklyScores([full],2)[0],50)
assert.equal(scoring.weeklyScores([['21:00','04:00','0','06:00','25','25','180']],2)[6],100)
assert.deepEqual(JSON.parse(JSON.stringify(scoring.pastReportRange('2','2026-12-30','2026-12-30'))),{from:'2026-12-28',to:'2026-12-29'})
assert.deepEqual(JSON.parse(JSON.stringify(scoring.pastReportRange('5','2026-12-30','2026-12-30'))),{from:'2026-12-25',to:'2026-12-29'})
assert.deepEqual(JSON.parse(JSON.stringify(scoring.pastReportRange('Week','2026-12-30','2026-12-30'))),{from:'2026-12-28',to:'2026-12-29'})
assert.equal(scoring.afterSadhanaDeadline(Date.parse('2026-12-30T19:59:59+05:30')),false)
assert.equal(scoring.afterSadhanaDeadline(Date.parse('2026-12-30T20:00:00+05:30')),true)
const recurring=await call('d',{action:'task',uid:'d',name:'Recurring cleaning',due:new Date().toISOString(),repeat:[0,1,2,3,4,5,6]})
assert.equal(recurring.recurring.length,1)
assert(recurring.tasks.some(t=>t.id.startsWith('repeat:')))
assert((await call('s',{action:'stopRepeat',id:recurring.recurring[0].id})).error)
assert.equal((await call('d',{action:'stopRepeat',id:recurring.recurring[0].id})).recurring.length,0)
assert((await call('f',{action:'rule',member:ids.s,i:3,n:2,op:'gt',value:'19:00'})).error)
assert((await call('f',{action:'rule',member:ids.d,i:3,n:2,op:'gt',value:'19:00'})).rules.some(r=>r.member===ids.d))
console.log('Corrected daily and weekly scores, recurring seva and individual filter scope passed')
const page=await (await worker.fetch(new Request('https://example.com'))).text()
let nodes={},document={getElementById(id){return nodes[id]??(nodes[id]={value:'',style:{}})}}
// Startup loads the daily payload, then preloads full data without a tab click.
{
 const full=await call('a'),partial={...full,partial:true,entries:full.entries.filter(e=>e.uid===full.p.id),tasks:[],rules:[]}
 const timers=[],requests=[],env={document,full,partial,requests,window:{sevaFirebase:{}},setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout:()=>{}}
 const source=page.split('<script>')[1].split('</script>')[0].split("if('serviceWorker'in navigator)")[0]
 const run=vm.runInNewContext(source+`;render=()=>{};notify=()=>{};flash=()=>{};
 apiRequest=async payload=>{requests.push(payload||{});return {ok:true,json:async()=>payload?.view==='daily'?partial:full}};
 globalThis.boot=()=>sync();globalThis.waitFull=()=>preloadPromise;globalThis.getState=()=>state;`,env)
 await env.boot();assert.equal(env.getState().partial,true);assert.equal(timers.length,1)
 timers.shift()();await env.waitFull()
 assert.equal(env.getState().partial,undefined);assert.equal(requests.length,2);assert.equal(requests[0].view,'daily')
 console.log('Automatic background preload without navigation passed')
}
for(let id of ['a','f','s','l']){
 const state=await call(id)
 vm.runInNewContext(page.split('<script>')[1].split('</script>')[0].split("if('serviceWorker'in navigator)")[0]+
 'state=data;db={days:rows(data.p.id),tasks:data.tasks,rules:data.rules};day=today=data.today;group=data.p.grp;for(tab=0;tab<=5;tab++)render()', {document,data:state})
}
for(const id of ['a','l','d']){
 const data=await call(id)
 const env={document,data}
 vm.runInNewContext(page.split('<script>')[1].split('</script>')[0].split("if('serviceWorker'in navigator)")[0]+
 "state=data;db={days:rows(data.p.id),tasks:data.tasks,rules:data.rules};day=today=data.today;group=data.p.grp;period='2';tab=1;render();globalThis.report=reportData;tab=2;render();globalThis.sevaHTML=sevaTasks();",env)
 assert.equal(env.report.to,scoring.pastReportRange('2',data.today,data.today).to)
 assert(env.sevaHTML.includes('Devotee-wise seva'))
 assert(data.list.filter(m=>!m.assign).every(m=>!env.sevaHTML.includes('<h2>'+m.name+'</h2>')))
}
// Individual selector must be independent of the consolidated table and obey role scope.
for(const id of ['a','f','l','d']){
 const data=await call(id)
 const elements={},doc={getElementById(k){return elements[k]??(elements[k]={value:'',style:{}})}}
 const env={document:doc,data}
 vm.runInNewContext(page.split('<script>')[1].split('</script>')[0].split("if('serviceWorker'in navigator)")[0]+
 "state=data;db={days:rows(data.p.id),tasks:data.tasks,rules:data.rules};day=today=data.today;group=data.p.grp;period='2';tab=1;render();globalThis.before=reportData.weekly;globalThis.html=$('page').innerHTML;globalThis.choice=data.list.find(m=>m.id!==state.p.id);if(choice){selectVertical(choice.id);globalThis.selected=$('verticalBody').innerHTML};globalThis.after=reportData.weekly;selectVertical('not-authorized');globalThis.current=verticalMember;",env)
 assert(env.html.includes('vertical-scores'))
 if(id==='d'){
  assert(!env.html.includes('Copy all score rows'))
  assert(!env.html.includes('Individual devotee'))
  assert(env.html.includes('My Sadhana report'))
 }else{
  assert(env.html.includes('Copy all score rows'))
  assert(env.html.includes('Individual devotee'))
  assert(env.html.indexOf('Copy all score rows')<env.html.indexOf('Individual devotee'))
  assert(env.selected.includes(env.choice.name))
  assert.equal(env.before,env.after)
  assert.equal(env.current,env.choice.id)
 }
}
console.log('Independent individual report, self-only personal reports, and scope checks passed')
console.log('175-point score, prior-day reports, IST deadline, and devotee-wise scoped seva tests passed')
for(const id of ['s','m','d']){
 const data=await call(id),env={document,data}
 vm.runInNewContext(page.split('<script>')[1].split('</script>')[0].split("if('serviceWorker'in navigator)")[0]+
 "state=data;db={days:rows(data.p.id),tasks:data.tasks,rules:data.rules};day=today=data.today;group=data.p.grp;tab=2;render();globalThis.historyHtml=sevaTasks();",env)
 if(id==='d')assert(!env.historyHtml.includes('Completed History ('))
 else{
  assert(env.historyHtml.includes('Completed History (1)'))
  const pos=env.historyHtml.indexOf('Completed History (1)')
  assert(!env.historyHtml.slice(0,pos).includes('<b>Demo</b>'))
  assert(env.historyHtml.slice(pos).includes('<b>Demo</b>'))
  assert(!env.historyHtml.slice(pos).includes('Reopen'))
 }
}
console.log('24-hour completion timestamps, legacy-safe retention, read-only history and authority scope passed')
console.log('Passed role, approval, task, submission, rule and 24 tab tests')
for(const id of ['a','f']){
 const data=await call(id)
 assert.equal(data.p.grp,'');assert.equal(data.p.team,'')
 assert.equal(db.prepare('SELECT grp FROM members WHERE id=?').get(ids[id]||id).grp,'')
 const elements={},doc={getElementById(k){return elements[k]??(elements[k]={value:'',style:{}})}}
 vm.runInNewContext(page.split('<script>')[1].split('</script>')[0].split("if('serviceWorker'in navigator)")[0]+
 'state=data;db={days:rows(data.p.id),tasks:data.tasks,rules:data.rules};day=today=data.today;group=data.p.grp||roleTitle(data.p);document.getElementById("identity").textContent=roleTitle(data.p);render()', {document:doc,data})
 assert.equal(elements.identity.textContent,id==='a'?'Centre Head':'Facilitator')
 assert(!elements.page.innerHTML.includes(' · DPS'))
}
assert.equal((await call('m')).p.grp,'SPS')
let update={action:'profile',name:'Test Head',phone:'+91 90000 00000',email:'test@example.org',photo:'data:image/jpeg;base64,/9j/2Q=='}
let saved=await call('a',update)
assert.equal(saved.p.name,'Test Head')
assert.equal(saved.p.roles,'area')
assert.equal(saved.p.grp,'')
assert.equal((await call('a')).contact.phone,update.phone)
assert.equal((await call('a')).contact.photo,update.photo)
assert(!(JSON.stringify(await call('f')).includes(update.email)))
for(let invalid of [{uid:'a'},{roles:['area']},{email:'invalid'},{name:' '},{photo:'data:text/html,abc'},{phone:'oops'}])assert((await call('m',{...update,...invalid})).error)
assert.equal((await call('m')).p.name,'m')
assert.equal((await call('a',{...update,photo:'',phone:'',email:''})).contact.photo,'')
console.log('Passed profile update, removal, privacy and access checks')
const sim={data:unauth,document}
vm.runInNewContext(page.split('<script>')[1].split('</script>')[0].split("if('serviceWorker'in navigator)")[0]+
 "state=data;out=registration();fac=assignment('test',{roles:'facilitator'});mgr=routeFields('x','management','SPS',{});per=routeFields('y','personal','DPS',{});",sim)
assert(sim.out.includes('Serving As')&&!sim.out.includes('Group name'))
assert(sim.fac.includes('id="classBoxtest" hidden'))
assert(sim.mgr.includes('Sadhana Group Leader'))
assert(sim.per.includes('Authority')&&!sim.per.includes(k))
console.log('Passed registration, class separation, facilitator scope, rejection and self-selection tests')
assert((await guest('f'.repeat(40))).invalid)
assert((await guest('wrong')).error)
assert((await guest(null,{action:'entry'})).guest)
assert(!(await guest(null,{action:'approve'})).manage)
assert(!page.includes('Sign in with ChatGPT'))
assert((await guest(null,{action:'join',role:'area',newCode:generate(),name:'fake'})).error)
let code=generate()
assert((await guest(null,{action:'join',role:'personal',name:'Rahul',grp:'DPS',authority:'L Prabhu',facilitator:'F',newCode:code})).pending)
assert((await guest(code,{action:'approve',active:true})).pending)
assert.equal((await guest(code)).p,undefined)
let second=generate()
assert((await guest(secrets.d,{action:'rotate',newCode:second})).changed)
assert((await guest(secrets.d)).invalid)
assert.equal((await guest(second)).p.name,'d')
let ownerCode=generate()
assert((await call('a',{action:'rotate',newCode:ownerCode})).changed)
assert.equal((await guest(ownerCode)).p.roles,'area')
assert((await guest(ownerCode,{action:'rotate',newCode:generate()})).error)
assert((await call('a',{action:'revoke'})).revoked)
assert((await guest(ownerCode)).invalid)
console.log('Guest registration, pending restrictions, private access, code change and revocation passed')

let pendingCode=generate()
assert((await guest(null,{action:'join',name:'First applicant',role:'personal',grp:'SPS',authority:'Not registered yet',facilitator:'New guide',newCode:pendingCode})).pending)
const pendingMember=(await call('a')).manage.find(m=>m.name==='First applicant')
assert(pendingMember.team.includes('Not registered yet'))
assert((await call('a',{action:'approve',uid:pendingMember.id,role:'personal',grp:'SPS',authority:l,facilitator:f,active:true})).error)
assert((await guest(pendingCode)).pending)
console.log('Unmatched names stay pending, wrong-class approval blocked')
for(const table of ['members','reporting','profiles','entries','tasks','filters','albums']){
 const body={action:'backup',table,after:0}
 assert(Array.isArray((await call('a',body)).data))
 assert((await call('f',body)).error)
}
assert((await call('a',{action:'backup',table:'member_keys',after:0})).error)
const data=await call('a')
while(data.list.length<100)data.list.push({...data.list[0],id:'sample'+data.list.length,name:'=sample & example'})
const trial={document,data,TextEncoder,Blob}
vm.runInNewContext(page.split('<script>')[1].split('</script>')[0].split("if('serviceWorker'in navigator)")[0]+
 "state=data;day=today='2026-12-31';period='Month';tab=1;render();globalThis.size=reportData.rows.length;globalThis.xlsx=excelBlob(reportData.rows)",trial)
assert.equal(trial.size,3001)
if(process.env.TEST_EXCEL)(await import('node:fs')).writeFileSync(process.env.TEST_EXCEL,new Uint8Array(await trial.xlsx.arrayBuffer()))
console.log('100 member monthly report, backup access checks passed')
const vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
const VAPID=JSON.stringify({jwk:await crypto.subtle.exportKey('jwk',vapid.privateKey),pub:Buffer.from(await crypto.subtle.exportKey('raw',vapid.publicKey)).toString('base64url')})
const originalGlobalFetch=globalThis.fetch,posts=[],pending=[]
globalThis.fetch=async(url,init)=>{posts.push({url,init});return new Response(null,{status:201})}
async function simulate(b){
 const result=await worker.fetch(new Request('https://example.com/api',{method:'POST',headers:{'oai-authenticated-user-id':'a','X-Seva':'1','Content-Type':'application/json'},body:JSON.stringify(b)}),{DB,VAPID},{waitUntil(p){pending.push(p)}})
 await Promise.all(pending)
 return result.json()
}
const endpoint='https://fcm.googleapis.com/fcm/send/example'
assert((await simulate({action:'subscribe',endpoint:'https://example.com'})).error)
assert((await simulate({action:'subscribe',endpoint})).saved)
assert.equal(posts.length,1)
assert(posts[0].init.headers.Authorization.startsWith('vapid t='))
assert((await simulate({action:'unsubscribe',endpoint})).saved)
assert.equal(db.prepare('SELECT count(*) AS n FROM devices').get().n,0)
globalThis.fetch=originalGlobalFetch
console.log('Simulated push opt-in, signed request, unsubscribe passed')
const emailCall=async(email,b={},extra={})=>(await originalFetch(new Request('https://example.com/api',{method:'POST',headers:{'X-Seva':'1','Content-Type':'application/json',...extra},body:JSON.stringify(b)}),{DB,...policy,IDENTITY_MODE:'email'},ctxFor(email))).json()
const emailGuest=await emailCall(' Newcomer@Example.com ',{}, {'oai-authenticated-user-id':'a','X-Seva-Code':secrets.f})
assert.equal(emailGuest.guest,true)
assert.deepEqual(emailGuest.directory,[])
assert.equal(emailGuest.emailMode,true)
const emailJoined=await emailCall('Newcomer@Example.com',{action:'join',name:'Email member',role:'facilitator'})
assert.equal(emailJoined.created,true)
assert.equal(emailJoined.pending,true)
const emailIdentity=db.prepare('SELECT uid,email FROM access_identities WHERE email=?').get('newcomer@example.com')
assert.ok(emailIdentity?.uid)
assert.equal(db.prepare('SELECT count(*) AS n FROM member_keys WHERE uid=?').get(emailIdentity.uid).n,0)
const duplicate=await emailCall('newcomer@example.com',{action:'join',name:'Another',role:'facilitator'})
assert.equal(duplicate.pending,true)
assert.equal(db.prepare('SELECT count(*) AS n FROM access_identities WHERE email=?').get('newcomer@example.com').n,1)
assert.equal((await emailCall('newcomer@example.com',{action:'approve',uid:emailIdentity.uid,active:true,role:'facilitator'})).pending,true)
const ownerEmailState=await emailCall('owner@example.com')
assert.equal(ownerEmailState.manage.find(m=>m.id===emailIdentity.uid)?.signInEmail,'newcomer@example.com')
assert.equal((await emailCall('other@example.com',{}, {'oai-authenticated-user-id':'a','X-Seva-Code':secrets.f})).guest,true)
assert.equal((await emailCall('owner@example.com',{action:'approve',uid:emailIdentity.uid,active:true,role:'facilitator',grp:'',authority:'',facilitator:'',guide:''})).reload,true)
const activeEmail=await emailCall('newcomer@example.com')
assert.equal(activeEmail.p.id,emailIdentity.uid)
assert.ok(activeEmail.p.active)
assert.deepEqual(activeEmail.manage,[])
assert.ok((await emailCall('newcomer@example.com',{action:'backup',table:'access_identities',after:0})).error)
const identityBackup=await emailCall('owner@example.com',{action:'backup',table:'access_identities',after:0})
assert.equal(identityBackup.data.find(r=>r.uid===emailIdentity.uid)?.email,'newcomer@example.com')
assert.equal((await emailCall('owner@example.com',{action:'approve',uid:emailIdentity.uid,active:false})).reload,true)
assert.equal((await emailCall('newcomer@example.com')).status,'suspended')
assert.equal((await originalFetch(testReq(),{DB,...policy,IDENTITY_MODE:'email'},ctxFor(''))).status,403)
console.log('Email identity, pending, approval, isolation and suspension tests passed')
const emailUi={document,data:emailGuest,localStorage:{getItem:()=>null,removeItem:()=>{},setItem:()=>{}},location:{assign(url){this.href=url}}}
vm.runInNewContext(page.split('<script>')[1].split('</script>')[0].split(/if\s*\(\s*'serviceWorker'\s*in\s*navigator\s*\)/)[0]+';state=data;globalThis.reg=registration();globalThis.ret=returnForm();globalThis.key=keyPanel();globalThis.sec=securityPanel();globalThis.out=signOut()',emailUi)
assert.ok(emailUi.reg.includes('same verified email'))
assert.ok(!emailUi.reg.includes('Save your personal access code'))
assert.equal(emailUi.ret,'')
assert.equal(emailUi.key,'')
assert.equal(emailUi.sec,'')
await emailUi.out
assert.equal(emailUi.location.href,'/cdn-cgi/access/logout')
console.log('Email registration and sign-out UI checks passed')
const {execFileSync:fbExec}=await import('node:child_process')
const {mkdtempSync:fbMkdtemp,rmSync:fbRm}=await import('node:fs')
const {tmpdir:fbTmpdir}=await import('node:os')
const {join:fbJoin}=await import('node:path')
const {createPrivateKey:fbPrivate}=await import('node:crypto')
const {SignJWT:FBSignJWT,importPKCS8:fbImport}=await import('jose')
const fbDir=fbMkdtemp(fbJoin(fbTmpdir(),'sevasetu-test-'))
process.on('exit',()=>fbRm(fbDir,{recursive:true,force:true}))
fbExec('openssl',['req','-x509','-newkey','rsa:2048','-keyout',fbJoin(fbDir,'key.pem'),'-out',fbJoin(fbDir,'cert.pem'),'-nodes','-subj','/CN=SevaSetu Test Only','-days','1'],{stdio:'ignore'})
const fbKey=await fbImport(fbPrivate(readFileSync(fbJoin(fbDir,'key.pem'))).export({type:'pkcs8',format:'pem'}),'RS256'),fbCert=readFileSync(fbJoin(fbDir,'cert.pem'),'utf8')
globalThis.fetch=async url=>{assert.equal(url,'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');return new Response(JSON.stringify({'test-key':fbCert}),{headers:{'Cache-Control':'max-age=60'}})}
const fbEnv={DB,IDENTITY_MODE:'firebase',FIREBASE_PROJECT_ID:'test-project'},fbCtx={waitUntil(){}}
const fbNow=Math.floor(Date.now()/1000),fbToken=async(sub,email,changes={})=>new FBSignJWT({iss:'https://securetoken.google.com/test-project',aud:'test-project',sub,iat:fbNow,exp:fbNow+3600,auth_time:fbNow,email,email_verified:true,...changes}).setProtectedHeader({alg:'RS256',kid:'test-key'}).sign(fbKey)
const fbReq=async(token,b={},extra={})=>originalFetch(new Request('https://example.com/api',{method:'POST',headers:{'X-Seva':'1','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(b)}),fbEnv,fbCtx)
const fbCall=async(token,b={},extra={})=>(await fbReq(token,b,extra)).json()
assert.equal((await fbReq(null)).status,403)
assert.equal((await fbReq('not-a-token')).status,403)
assert.equal((await fbReq(await fbToken('bad','bad@example.com',{email_verified:false}))).status,403)
assert.equal((await fbReq(await fbToken('bad','bad@example.com',{aud:'other-project'}))).status,403)
assert.equal((await originalFetch(new Request('https://example.com/'),fbEnv,fbCtx)).status,200)
assert.equal((await originalFetch(new Request('https://example.com/'),{DB,IDENTITY_MODE:'firebase'},fbCtx)).status,403)
const fbOwner=await fbToken('owner-fb','owner@example.com'),fbImpostor=await fbToken('other-owner','owner@example.com')
assert.equal((await fbCall(fbImpostor,{}, {'oai-authenticated-user-id':policy.OWNER_MEMBER_ID,'X-Seva-Code':'spoof'})).guest,true)
db.prepare('INSERT INTO firebase_identities(project_id,firebase_uid,uid,verified_email) VALUES (?,?,?,?)').run('test-project','owner-fb',policy.OWNER_MEMBER_ID,'owner@example.com')
assert.equal((await fbCall(fbOwner)).p.id,policy.OWNER_MEMBER_ID)
const fbMember=await fbToken('member-fb','member@example.com'),fbGuest=await fbCall(fbMember)
assert.equal(fbGuest.guest,true)
assert.deepEqual(fbGuest.directory,[])
const fbJoined=await fbCall(fbMember,{action:'join',name:'Firebase member',role:'facilitator'})
assert.equal(fbJoined.created,true)
assert.equal(fbJoined.pending,true)
const fbIdentity=db.prepare('SELECT uid,verified_email FROM firebase_identities WHERE project_id=? AND firebase_uid=?').get('test-project','member-fb')
assert.ok(fbIdentity?.uid)
assert.equal(fbIdentity.verified_email,'member@example.com')
assert.equal((await fbCall(fbMember,{action:'join',name:'Duplicate',role:'facilitator'})).pending,true)
assert.equal((await fbCall(fbMember,{action:'approve',uid:fbIdentity.uid,active:true})).pending,true)
assert.equal((await fbCall(await fbToken('different-fb','member@example.com'))).guest,true)
assert.equal((await fbCall(fbOwner,{action:'approve',uid:fbIdentity.uid,active:true,role:'facilitator',grp:'',authority:'',facilitator:'',guide:''})).reload,true)
const fbActive=await fbCall(fbMember)
assert.equal(fbActive.p.id,fbIdentity.uid)
assert.ok(fbActive.p.active)
assert.deepEqual(fbActive.manage,[])
const fbBackup=await fbCall(fbOwner,{action:'backup',table:'firebase_identities',after:0})
assert.equal(fbBackup.data.find(r=>r.uid===fbIdentity.uid)?.firebase_uid,'member-fb')
assert.equal((await fbCall(fbOwner,{action:'approve',uid:fbIdentity.uid,active:false})).reload,true)
assert.equal((await fbCall(fbMember)).status,'suspended')
globalThis.fetch=originalGlobalFetch
console.log('Firebase Worker token, identity, approval, isolation, backup and suspension tests passed')
const configured={...fbEnv,FIREBASE_WEB_CONFIG:JSON.stringify({projectId:'test-project',apiKey:'example-key',appId:'example-app',authDomain:'test-project.firebaseapp.com',google:false})}
const cfg=await originalFetch(new Request('https://example.com/firebase-config'),configured,fbCtx)
assert.equal(cfg.status,200)
assert.equal((await cfg.json()).projectId,'test-project')
assert.equal((await originalFetch(new Request('https://example.com/firebase-config'),{...configured,FIREBASE_PROJECT_ID:'other'},fbCtx)).status,503)
const firebasePage=await (await originalFetch(new Request('https://example.com/'),configured,fbCtx)).text()
assert(firebasePage.includes('window.sevaFirebaseMode=true'))
assert(firebasePage.includes('src="/firebase-client.js?v='))
assert(firebasePage.includes('window.sevaFirebaseConfig='))
const versionedSrc=firebasePage.match(/src="(\/firebase-client\.js\?v=[a-f0-9]+)"/)[1]
assert.match((await originalFetch(new Request('https://example.com'+versionedSrc),configured,fbCtx)).headers.get('cache-control'),/immutable/)
const script=await originalFetch(new Request('https://example.com/firebase-client.js'),configured,fbCtx)
assert.match(script.headers.get('content-type'),/javascript/)
assert((await script.text()).length>10000)
console.log('Public config, Firebase login bundle and protected API tests passed')
const delivered=[],evTime=Date.parse('2031-04-01T05:00:00Z')
db.exec('DELETE FROM tasks; DELETE FROM devices; DELETE FROM outbox')
db.prepare('INSERT INTO tasks(id,uid,author,name,due,done) VALUES (?,?,?,?,?,0)').run('cron-seva',ids.m,policy.OWNER_MEMBER_ID,'Example',new Date(evTime+3600000).toISOString())
for(const [name,uid] of [['member',ids.m],['head',policy.OWNER_MEMBER_ID]])db.prepare('INSERT INTO devices VALUES (?,?)').run('https://fcm.googleapis.com/fcm/send/'+name,uid)
globalThis.fetch=async url=>{delivered.push(url.split('/').pop());return new Response(null,{status:201})}
await worker.scheduled({scheduledTime:evTime},{DB,VAPID})
assert.deepEqual(delivered,['member'])
await worker.scheduled({scheduledTime:evTime+3600000},{DB,VAPID})
assert.deepEqual(delivered.sort(),['member','member'])
await worker.scheduled({scheduledTime:evTime+4500000},{DB,VAPID})
assert.equal(delivered.length,2)
await worker.scheduled({scheduledTime:evTime+10800000},{DB,VAPID})
assert.deepEqual(delivered.sort(),['head','member','member'])
assert.equal(db.prepare("SELECT count(*) n FROM seva_alerts WHERE kind='overdue' AND subject=?").get(ids.m).n,1)
await worker.scheduled({scheduledTime:evTime+11100000},{DB,VAPID})
assert.equal(delivered.length,3)
globalThis.fetch=originalGlobalFetch
console.log('Scheduled reminders and duplicate prevention passed')
// One-time Head enrollment uses verified server claims and cannot reassign Head.
globalThis.fetch=async()=>new Response(JSON.stringify({'test-key':fbCert}),{headers:{'Cache-Control':'max-age=600'}})
db.prepare('DELETE FROM firebase_identities WHERE uid=?').run(policy.OWNER_MEMBER_ID)
const bootstrapEnv={...fbEnv,OWNER_EMAIL:'owner@example.com'}
const boot=async(token)=> (await originalFetch(new Request('https://example.com/api',{headers:{Authorization:'Bearer '+token}}),bootstrapEnv,fbCtx)).json()
assert.equal((await boot(await fbToken('unrelated','other@example.com'))).guest,true)
assert.equal((await boot(await fbToken('first-verified','owner@example.com'))).p.id,policy.OWNER_MEMBER_ID)
assert((await boot(await fbToken('second-verified','owner@example.com'))).error)
assert.equal(db.prepare('SELECT firebase_uid FROM firebase_identities WHERE uid=?').get(policy.OWNER_MEMBER_ID).firebase_uid,'first-verified')
globalThis.fetch=originalGlobalFetch
console.log('One-time verified owner binding passed')
// Current Firebase Head can reset a pending member or transfer control without changing other data.
globalThis.fetch=async()=>new Response(JSON.stringify({'test-key':fbCert}),{headers:{'cache-control':'public, max-age=600'}})
const firstHead=await fbToken('first-verified','owner@example.com')
const pendingToken=await fbToken('reset-test','resetter@example.com')
assert((await fbCall(pendingToken,{action:'join',name:'Pending reset',role:'facilitator'})).created)
const pendingId=db.prepare('SELECT uid FROM firebase_identities WHERE firebase_uid=?').get('reset-test').uid
assert((await fbCall(fbMember,{action:'resetApplication',uid:pendingId,confirm:'RESET'})).pending)
assert((await fbCall(firstHead,{action:'resetApplication',uid:pendingId,confirm:'NO'})).error)
assert((await fbCall(firstHead,{action:'resetApplication',uid:pendingId,confirm:'RESET'})).reload)
assert.equal((await fbCall(pendingToken)).guest,true)
assert(!db.prepare('SELECT id FROM members WHERE id=?').get(pendingId))
assert((await fbCall(pendingToken,{action:'join',name:'Pending again',role:'facilitator'})).created)
const replacementId=db.prepare('SELECT uid FROM firebase_identities WHERE firebase_uid=?').get('reset-test').uid
assert.notEqual(replacementId,pendingId)
assert((await fbCall(firstHead,{action:'deleteAccountData',uid:replacementId,confirm:'DELETE'})).reload)
assert.equal((await fbCall(pendingToken)).guest,true)
const newHead=await fbToken('successor','successor@example.com')
assert((await fbCall(newHead,{action:'join',name:'New Head',role:'facilitator'})).created)
const newHeadId=db.prepare('SELECT uid FROM firebase_identities WHERE firebase_uid=?').get('successor').uid
const transfer={action:'transferHead',uid:newHeadId,grp:'DPS',confirm:'TRANSFER'}
assert((await fbCall(firstHead,transfer)).error) // pending account not eligible
assert((await fbCall(firstHead,{action:'approve',uid:newHeadId,active:true,role:'facilitator'})).reload)
assert((await fbCall(newHead,{...transfer,uid:policy.OWNER_MEMBER_ID})).error)
const staleHead=await fbToken('first-verified','owner@example.com',{auth_time:fbNow-3600})
assert((await fbCall(staleHead,transfer)).error)
// Prevent transfer if the candidate already has an assigned devotee.
const originalFac=db.prepare('SELECT facilitator FROM reporting WHERE uid=?').get(ids.m).facilitator
db.prepare('UPDATE reporting SET facilitator=? WHERE uid=?').run(newHeadId,ids.m)
assert((await fbCall(firstHead,transfer)).error)
db.prepare('UPDATE reporting SET facilitator=? WHERE uid=?').run(originalFac,ids.m)
const oldEntries=db.prepare('SELECT count(*) n FROM entries WHERE uid=?').get(policy.OWNER_MEMBER_ID).n
assert((await fbCall(firstHead,transfer)).reload)
assert.equal(db.prepare("SELECT count(*) n FROM members WHERE roles='area' AND active=1").get().n,1)
assert.equal((await fbCall(newHead)).p.roles,'area')
assert.deepEqual(db.prepare('SELECT roles,grp,active FROM members WHERE id=?').get(policy.OWNER_MEMBER_ID),Object.assign(Object.create(null),{roles:'',grp:'DPS',active:0}))
assert.equal((await fbCall(firstHead)).pending,true)
assert.equal(db.prepare('SELECT count(*) n FROM entries WHERE uid=?').get(policy.OWNER_MEMBER_ID).n,oldEntries)
assert.equal(db.prepare('SELECT authority FROM reporting WHERE uid=?').get(ids.m).authority,newHeadId)
assert((await fbCall(newHead,{action:'approve',uid:policy.OWNER_MEMBER_ID,role:'personal',grp:'DPS',authority:l,facilitator:f,active:true})).reload)
assert.equal((await fbCall(firstHead)).p.roles,'')
assert.deepEqual((await fbCall(firstHead)).manage,[])
assert((await fbCall(firstHead,{action:'deleteAccountData',uid:newHeadId,confirm:'DELETE'})).error)
globalThis.fetch=originalGlobalFetch
console.log('Application reset, data removal, verified Head transfer, dependency checks and former Head demotion passed')
