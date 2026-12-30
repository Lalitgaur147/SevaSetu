let state,db,group,day,today,tab=0,draft={},busy=false
const attr=s=>esc(s).replaceAll('"','&quot;').replaceAll("'",'&#39;')
const is=r=>state.p.roles.split(',').includes(r)
function rows(uid){return Object.fromEntries(state.entries.filter(e=>e.uid===uid).map(e=>[e.day,JSON.parse(e.vals)]))}
const keyStore='ss-member-code-v1'
let access='',issued='',tempJoin=''
try{access=localStorage.getItem(keyStore)||''}catch{}
function makeCode(){return Array.from(crypto.getRandomValues(new Uint8Array(20)),v=>v.toString(16).padStart(2,'0')).join('')}
function remember(value){
 access=value
 try{if(value)localStorage.setItem(keyStore,value);else localStorage.removeItem(keyStore)}catch{}
}
async function signOut(){
 if(localStorage.getItem("ss-opt"))await stopAlerts()
    if(typeof window!=='undefined'&&window.sevaFirebase){remember('');issued='';await window.sevaFirebase.signOut();return}
    if(state.emailMode){remember('');issued='';location.assign('/cdn-cgi/access/logout');return}
 if(access){remember('');issued='';location.replace('/');return}
 location.assign('/signout-with-chatgpt?return_to=/')
}
function enterCode(e){
 e.preventDefault()
 const raw=$('returnCode').value.toLowerCase().replace(/[\s-]/g,'')
 if(!/^[0-9a-f]{40}$/.test(raw)){flash('Enter your complete personal code');return}
 if(busy)return
 access=raw;sync()
}
function returnForm(){
    if(state.emailMode)return ''
 return `<details ${state.invalid?'open':''}><summary>Already registered? Use access code</summary>
 <form class=stack onsubmit="enterCode(event)"><label>Personal access code<input required type=password id=returnCode autocomplete=current-password></label>
 <button class=primary>Open my account</button></form></details>`
}
function keyPanel(){
    if(state.emailMode)return ''
 if(!access&&!issued)return ''
 return `<details ${issued?'open':''}><summary>Personal access code</summary>
 <p>Keep this code in a password manager. Anyone with it can open your account. Never share it with your group.</p>
 <input readonly id=personalCode type=password value="${issued||access}" style="width:100%;margin:12px 0" aria-label="Personal access code">
 <div class=row><button onclick="const box=$('personalCode');box.type=box.type==='password'?'text':'password';this.textContent=box.type==='text'?'Hide':'Show'">Show</button><button onclick="copyCode()">Copy code</button></div>
 <small>This browser remembers your code until you sign out. Save a copy before switching devices.</small></details>`
}
async function copyCode(){
 try{await navigator.clipboard.writeText(issued||access);flash('Copied. Store it privately.')}catch{$('personalCode').type='text';$('personalCode').select();flash('Select and copy your code')}
}
function securityPanel(){
    if(state.emailMode)return ''
 const trusted=!access
 return keyPanel()+`<details><summary>Account access</summary>
 <p>Changing the code invalidates the previous one on all devices.</p>
 ${trusted||!is('area')?'<button onclick="rotateCode()">Create new access code</button>':'<p>Only the original owner login can replace the Head code.</p>'}
 ${trusted?'<button onclick="revokeCode()">Disable access code</button>':''}
 </details>`
}
function rotateCode(){
 if(confirm('Replace your old code? Store the new code privately.'))sync({action:'rotate',newCode:makeCode()})
}
function revokeCode(){if(confirm('Disable code access on all devices?'))sync({action:'revoke'})}
async function apiRequest(payload){
 const headers={'X-Seva':'1','Content-Type':'application/json'}
 if(typeof window!=='undefined'&&window.sevaFirebase)headers.Authorization='Bearer '+await window.sevaFirebase.token()
 else if(access)headers['X-Seva-Code']=access
 return fetch('/api',{headers,method:'POST',body:JSON.stringify(payload||{}),cache:'no-store'})
}
let preloadPromise=null,preloadTimer=null,preloadDelay=1500
function schedulePreload(delay=0){
 clearTimeout(preloadTimer)
 preloadTimer=setTimeout(startPreload,delay)
}
function startPreload(){
 if(!state?.p||!state.partial||preloadPromise)return
 if(busy){schedulePreload(250);return}
 preloadPromise=sync(null,true,true).finally(()=>{
  preloadPromise=null
  if(state?.p&&state.partial){schedulePreload(preloadDelay);preloadDelay=Math.min(30000,preloadDelay*2)}
  else preloadDelay=1500
 })
}
async function sync(payload,quiet=false,preloading=false){
 // A user who saves while the background request is in flight must not lose the action.
 if(busy&&preloadPromise&&payload?.action){await preloadPromise;return sync(payload,quiet)}
 if(busy||!preloading&&quiet&&(!state?.p||tab===4||$('profileEditor')?.hidden===false||document.activeElement?.matches?.('input,select,textarea')))return
 busy=true
 try{
 const wasPartial=!!state?.partial
 const res=await apiRequest(payload||(!state?.p&&window.sevaFirebase?{view:'daily'}:undefined))
 if(!res.ok)throw Error()
 let x=await res.json();if(quiet&&!(preloading&&tab===0)&&x.p&&state?.p&&JSON.stringify(x.list)!==JSON.stringify(state.list)){quiet=false}
 if(x.reload)x=await (await apiRequest()).json()
 if(wasPartial&&!x.partial&&tab!==0)quiet=false
 if(x.invalid){remember('');issued='';db=null;draft={};tab=0;flash('Code not recognised. Check and retry.')}
 if(x.created&&!x.emailMode){issued=payload.newCode;remember(issued)}
 if(x.changed){issued=payload.newCode;if(access)remember(issued);tab=4;render();flash('Code changed. Save your new code.');return}
 if(x.revoked){issued='';render();flash('Code disabled');return}
 if(access&&(x.p||x.pending))remember(access)
 if(x.error){flash(x.error);return}
 const previousTasks=db?.tasks
 state=x
 $('accountActions').hidden=!(x.p||x.pending)
 if(!x.p){
 $('nav').innerHTML='';$('identity').textContent='Centre'
 $('page').innerHTML=x.pending?'<article><h2>'+(['rejected','suspended'].includes(x.status)?'Please contact the Head':'Approval pending')+'</h2><p>Your request is with the centre admin.</p><button onclick="sync()">Check approval</button></article>'+keyPanel():returnForm()+registration()+(x.emailMode?'<footer><button onclick="signOut()">Sign out</button></footer>':'<footer><a href="/signin-with-chatgpt?return_to=/" target="_top">Existing Head account</a></footer>')
 return
 }
 today=x.today;day=day||today;group=x.p.grp||roleTitle(x.p);db={days:rows(x.p.id),tasks:x.tasks,rules:x.rules}
 if(payload?.action==='entry')delete draft[payload.day]
 $('identity').textContent=roleTitle(x.p)
 if(!quiet||tab===3&&!$('page').contains(document.activeElement))render()
 else if(tab===2&&$('sevaTaskArea')){
  const signature=sevaListSignature(db.tasks)
  if(signature!==lastSevaSignature||JSON.stringify(previousTasks)!==JSON.stringify(db.tasks)){
   const open=[...$('sevaTaskArea').querySelectorAll('details[open][data-history]')].map(el=>el.dataset.history)
   $('sevaTaskArea').innerHTML=sevaTasks()
   for(const el of $('sevaTaskArea').querySelectorAll('details[data-history]'))if(open.includes(el.dataset.history))el.open=true
  }
 }
 if(payload)flash('Saved')
 if(!x.partial)notify()
 else schedulePreload()
 }catch(e){if(!preloading){flash('Connection unavailable. Please retry.');if(!state&&!payload)setTimeout(()=>sync(),3500)}}finally{busy=false}
}
function navigate(i){tab=i;render();if(state?.partial&&i!==0)startPreload()}
function render(){
 let labels=['Daily','Reports','Seva','Inbox','Team','Gallery']
 $('nav').innerHTML=labels.map((t,i)=>'<button class="'+(i===tab?'on':'')+'" onclick="navigate('+i+')">'+glyphs[[7,8,6,9,1,4][i]]+t+'</button>').join('')
 let head='<div class=row><h2>'+['Daily sadhana','Reports','Seva','Inbox','Centre team','Festival gallery'][tab]+'</h2>'+(tab<2?'<input aria-label="Date" type=date max="'+today+'" value="'+day+'" onchange="if(this.value&&this.value<=today){day=this.value;render()}">':'<button onclick="sync()">Refresh</button>')+'</div>'
 if(state.partial&&tab!==0){$('page').innerHTML=head+'<article class="loading-panel compact" role="status" aria-label="Loading '+labels[tab]+'"><div class=loading-lotus aria-hidden=true>🪷</div><div class=loading-greeting>Hare Krishna</div><div class=loading-dots aria-hidden=true><i></i><i></i><i></i></div></article>';return}
 $('page').innerHTML=head+[daily,reports,seva,inbox,team,gallery][tab](week())
 if(tab===0)calc()
 if(tab===3&&$('aspect'))ruleField()
}
function submitDay(e){e.preventDefault();sync({action:'entry',day,a:values()})}
const people=()=>state.list.filter(m=>m.assign).sort((a,b)=>Number(b.id===state.p.id)-Number(a.id===state.p.id))
const person=id=>esc(state.list.find(m=>m.id===id)?.name||'Member')
const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
let sevaMember='',sevaStatus='',sevaType='',lastSevaSignature=''
const sevaListSignature=tasks=>tasks.map(t=>t.id+':'+sevaTaskStatus(t)+':'+(sevaArchived(t)?1:0)).join('|')
function sevaTaskStatus(t,now=Date.now()){return t.done?'completed':Date.parse(t.due)<now?'overdue':'pending'}
function sevaTaskType(t){return t.id.startsWith('repeat:')?'recurring':'once'}
function sevaTasks(){
 const roster=people()
 if(sevaMember&&!roster.some(m=>m.id===sevaMember))sevaMember=''
 const options=(list,current)=>list.map(([v,n])=>'<option value="'+attr(v)+'" '+(current===v?'selected':'')+'>'+esc(n)+'</option>').join('')
 let html='<article><h2>Devotee-wise seva</h2><p class=sub>Completed tasks stay here for 24 hours, then move to Completed History.</p><div class=stack><label>Devotee<select onchange="sevaMember=this.value;render()">'+options([['','All visible devotees'],...roster.map(m=>[m.id,m.name])],sevaMember)+'</select></label><div class=row><label>Status<select onchange="sevaStatus=this.value;render()">'+options([['','All statuses'],['pending','Pending'],['completed','Completed'],['overdue','Overdue']],sevaStatus)+'</select></label><label>Seva type<select onchange="sevaType=this.value;render()">'+options([['','All types'],['recurring','Recurring'],['once','One-time']],sevaType)+'</select></label></div></div></article>'
 const now=Date.now()
 lastSevaSignature=sevaListSignature(db.tasks)
 for(const m of roster.filter(m=>!sevaMember||m.id===sevaMember)){
  const tasks=db.tasks.map((t,i)=>({t,i})).filter(x=>x.t.uid===m.id)
  const completed=tasks.filter(x=>x.t.done).length,overdue=tasks.filter(x=>sevaTaskStatus(x.t,now)==='overdue').length,pending=tasks.length-completed-overdue
  const filtered=tasks.filter(({t})=>(!sevaStatus||sevaTaskStatus(t,now)===sevaStatus)&&(!sevaType||sevaTaskType(t)===sevaType))
  const shown=filtered.filter(({t})=>!sevaArchived(t,now))
  const history=filtered.filter(({t})=>sevaArchived(t,now)).sort((a,b)=>b.t.completed_at-a.t.completed_at)
  const repeating=(state.recurring||[]).map((r,i)=>({r,i})).filter(x=>x.r.uid===m.id)
  html+='<article><h2>'+esc(m.name)+'</h2><p class=sub>'+tasks.length+' total · '+completed+' completed · '+pending+' pending · '+overdue+' overdue</p>'
  if(!sevaStatus&&sevaType!=='once'&&repeating.length)html+='<details><summary>Recurring schedules ('+repeating.length+')</summary>'+repeating.map(({r,i})=>'<div class="row line"><div><b>'+esc(r.name)+'</b><br>'+JSON.parse(r.days).map(d=>weekdays[d]).join(', ')+' · '+new Date(r.start).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'})+' IST</div>'+((r.uid===state.p.id||r.author===state.p.id||is('area'))?'<button onclick="stopRepeat('+i+')">Stop repeat</button>':'')+'</div>').join('')+'</details>'
  html+=shown.map(({t,i})=>'<div class="row line"><div><b>'+esc(t.name)+'</b><br>'+new Date(t.due).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+'<br>'+(sevaTaskType(t)==='recurring'?'Recurring':'One-time')+' · '+(t.done?'Completed':sevaTaskStatus(t,now)==='overdue'?'<span class=warn>Overdue</span>':'Pending')+'</div>'+(t.uid===state.p.id?'<button onclick="finish('+i+')">'+(t.done?'Reopen':'Complete')+'</button>':'')+'</div>').join('')||''
  if(!shown.length)html+='<p>No active matching seva.</p>'
  if(history.length)html+='<details data-history="'+attr(m.id)+'" '+(sevaStatus==='completed'?'open':'')+'><summary>Completed History ('+history.length+')</summary>'+history.map(({t})=>'<div class="line"><b>'+esc(t.name)+'</b><p class=sub>Due: '+new Date(t.due).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' · '+(sevaTaskType(t)==='recurring'?'Recurring':'One-time')+'</p><p class=sub>Completed: '+new Date(t.completed_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+'</p></div>').join('')+'</details>'
  html+='</article>'
 }
 return html
}
function seva(){return '<article><form class=stack onsubmit="newTask(event)"><label>Assign to<select id=assignee>'+people().map((m,i)=>'<option value="'+i+'">'+(m.id===state.p.id?'Myself':esc(m.name)+' · '+esc(roleTitle(m)))+'</option>').join('')+'</select></label><label>Seva<input id=task maxlength=100 required placeholder="Sunday hall setup"></label><label>Repeat<select id=repeatType onchange="repeatFields()"><option value=once>One-time</option><option value=daily>Daily</option><option value=weekly>Weekly / selected days</option></select></label><label id=repeatFields hidden>Repeat on<div class=repeat-days>'+[1,2,3,4,5,6,0].map(i=>'<label><input type=checkbox id=repeat'+i+'> '+weekdays[i]+'</label>').join('')+'</div></label><label>First due date and time (IST)<input id=due type=datetime-local required></label><button class=primary>Add seva</button></form></article><div id=sevaTaskArea>'+sevaTasks()+'</div>'}
function repeatFields(){$('repeatFields').hidden=$('repeatType').value!=='weekly'}
function stopRepeat(i){if(confirm('Stop repeat and cancel future pending occurrences? Completed seva is preserved.'))sync({action:'stopRepeat',id:state.recurring[i].id})}
function finish(i){let t=db.tasks[i];sync({action:'done',id:t.id,done:!t.done})}
function newTask(e){e.preventDefault();let b={action:'task',uid:people()[+$('assignee').value].id,name:$('task').value,due:new Date($('due').value+'+05:30').toISOString()};let type=$('repeatType').value;if(type==='daily')b.repeat=[0,1,2,3,4,5,6];if(type==='weekly'){b.repeat=[0,1,2,3,4,5,6].filter(i=>$('repeat'+i).checked);if(!b.repeat.length)return flash('Choose at least one day')}sync(b)}
function addRule(e){e.preventDefault();sync({action:'rule',i:+$('aspect').value,op:$('op').value,value:$('cut').value,n:+$('n').value,member:$('ruleMember').value})}
function notices(){
 let items=(state.alerts||[]).map(a=>person(a.subject)+' · '+(a.kind==='overdue'?'Seva overdue by 2+ hours · ':'Sadhana follow-up · ')+esc(a.detail))
 if(afterSadhanaDeadline()&&!db.days[today])items.push('Daily sadhana pending · '+fmt(today))
 if(is('area'))for(let m of state.manage)if(!m.active&&!['rejected','suspended'].includes(m.status))items.push('Awaiting approval · '+esc(m.name))
 for(let t of db.tasks){
  const mine=t.uid===state.p.id,delta=Date.parse(t.due)-Date.now()
  if(!t.done&&mine)items.push((delta<0?'Overdue':delta<7200000?'Due soon':'Assigned')+' · '+person(t.uid)+' · '+esc(t.name)+' · '+new Date(t.due).toLocaleString())
  if(t.done&&!sevaArchived(t)&&t.author===state.p.id&&!mine)items.push('Completed · '+person(t.uid)+' · '+esc(t.name))
 }
 for(let m of state.list)if(m.id!==state.p.id){
  let days=rows(m.id)
  if(is('leader')&&m.report&&(days[today]||afterSadhanaDeadline()))items.push(esc(m.name)+(days[today]?' · Submitted today':' · Not submitted today'))

 }
 return items
}
function inbox(){
 let items=notices()
 return '<article><button onclick="allowAlerts()">Enable device alerts</button> <button onclick="stopAlerts()">Turn off</button>'+ (items.map(t=>'<div class=line>'+t+'</div>').join('')||'<p>All caught up.</p>')+'</article>'+(is('facilitator')?ruleForm()+'<article><h2>Saved filters</h2>'+db.rules.map((r,i)=>'<div class="line row"><div>'+(r.member?person(r.member):'All my devotees')+' · '+names[r.i]+' '+(r.op==='gt'?'above ':'below ')+r.value+' · '+r.n+' day(s)<br>'+state.list.filter(m=>m.id!==state.p.id&&(!r.member||r.member===m.id)&&matches(rows(m.id),rows(m.id)[today]?today:shift(today,-1),r)).map(m=>esc(m.name)).join(', ')+'</div><button onclick="removeRule('+i+')">Remove</button></div>').join('')+'</article>':'')
}
function removeRule(i){sync({action:'unrule',id:db.rules[i].id})}
async function allowAlerts(){
 if(!('Notification'in window)||!navigator.serviceWorker)return flash('Use the inbox on this device')
 if(await Notification.requestPermission()!=='granted')return flash('Alerts not enabled')
 try{
  const sw=await navigator.serviceWorker.ready
  const {pub}=await (await apiRequest({action:'pushKey'})).json()
  const key=Uint8Array.from(atob(pub.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0))
  const sub=await sw.pushManager.getSubscription()||await sw.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
  const r=await (await apiRequest({action:'subscribe',endpoint:sub.endpoint})).json()
  if(!r.saved)throw Error()
  localStorage.setItem('ss-opt','push')
  flash('Device registered. Check for a test notification.')
 }catch{localStorage.setItem('ss-opt','yes');flash('Background alerts unavailable. Keep SevaSetu open.')}
}
async function stopAlerts(){
 localStorage.removeItem('ss-opt')
 try{
  const sub=await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription()
  if(sub){await sub.unsubscribe();await apiRequest({action:'unsubscribe',endpoint:sub.endpoint})}
  flash('Device alerts off')
 }catch{flash('Check browser notification settings')}
}
let old=''
async function notify(){
 let txt=notices().join('|')
 if(txt&&txt!==old&&'Notification'in window&&Notification.permission==='granted'&&localStorage.getItem('ss-opt')==='yes'&&navigator.serviceWorker){
 let sw=await navigator.serviceWorker.ready
 await sw.showNotification('SevaSetu',{body:'Open your inbox to review updates.',tag:'seva-inbox'})
 }
 old=txt
}
const titles={personal:'Personal',leader:'Group Leader',coordinator:'Class Coordinator',management:'Management',facilitator:'Facilitator',area:'Centre Head'}
const parentRoles={personal:'leader',leader:'coordinator',coordinator:'management'}
const roleTitle=m=>[m.grp,titles[m.roles||'personal']].filter(Boolean).join(' · ')
const profile=roleTitle
const findChoice=ref=>state.directory.find(m=>m.ref===ref)
const choose=(role,grp,self)=>state.directory.filter(m=>m.ref!==self&&m.role===role&&(!['leader','coordinator'].includes(role)||m.grp===grp))
function selector(label,key,role,grp,ref,self,optional=false){
 if(key.endsWith('new'))return `<label>${label}${optional?' (if available)':''}<input type=text maxlength=80 id="${key}" placeholder="Full name of ${titles[role]}" ${optional?'':'required'}></label>`
 const items=choose(role,grp,self)
 if(!items.length)return '<p class="sub">'+label+' · '+(optional?'Select later from Team, once a Group Leader is approved.':'No approved '+titles[role]+' yet. Please contact the Head.')+'</p>'+(optional?'':'<select aria-label="'+label+'" required><option value="">Waiting for approval</option></select>')
 const standard=items.map(m=>'<option value="'+m.ref+'" '+(m.ref===ref?'selected':'')+'>'+esc(m.name)+(role==='management'?' · '+m.grp:'')+'</option>').join('')
 return `<div><label>${label}<input placeholder="Search by name" type=search autocomplete=off oninput="narrow(this,'${key}')"></label><select ${optional&&key!=="guidenew"&&key!=="mine"&&!ref?"":"required"} aria-label="${label}" id="${key}"><option value="">Choose ${titles[role]}</option>${standard}</select></div>`
}
function narrow(input,key){
 const pick=$(key),q=input.value.trim().toLowerCase()
 for(const o of pick.options)o.hidden=!!o.value&&!o.text.toLowerCase().includes(q)
 if(pick.selectedOptions[0]?.hidden)pick.value=''
}
function assignment(i,m={}){
 const role=m.roles||'personal'
 return `<label>Serving As<select id="role${i}" onchange="changeServing('${i}')">${['facilitator','management','coordinator','leader','personal'].map(r=>'<option value="'+r+'" '+(r===role?'selected':'')+'>'+titles[r]+'</option>').join('')}</select></label>
 <div id="classBox${i}" ${role==='facilitator'?'hidden':''}><label>Class<select id="class${i}" onchange="changeServing('${i}')"><option ${m.grp==='DPS'?'selected':''}>DPS</option><option ${m.grp==='SPS'?'selected':''}>SPS</option></select></label></div>
 <div id="routes${i}" style="display:grid;gap:14px">${routeFields(i,role,m.grp||'DPS',m)}</div>`
}
function routeFields(i,role,grp,m){
 let out=parentRoles[role]?selector('Authority','auth'+i,parentRoles[role],grp,m.authority,m.ref):'<p>Authority · Centre Head</p>'
 if(role!=='facilitator')out+=selector('Facilitator','fac'+i,'facilitator',grp,m.facilitator,m.ref)
 if(['management','coordinator'].includes(role))out+=selector('Sadhana Group Leader','guide'+i,'leader',grp,m.guide,m.ref,true)
 if(role==='personal')out+='<small>Your Group Leader receives your daily submission status.</small>'
 return out
}
function changeServing(i){
 let role=$('role'+i).value
 $('classBox'+i).hidden=role==='facilitator'
 $('routes'+i).innerHTML=routeFields(i,role,$('class'+i).value,i==='new'?{}:state.manage[+i])
}
function selections(i){
 return {role:$('role'+i).value,grp:$('class'+i).value,authority:$('auth'+i)?.value,facilitator:$('fac'+i)?.value,guide:$('guide'+i)?.value}
}
function registration(){
 currentPhoto=''
 return `<article><h2>Hare Krishna!</h2><p class=sub>Register for IYFD Centre. The Head will review your request.</p>
 <form class=stack onsubmit="joinCentre(event)"><label>Full name<input required maxlength=80 autocomplete=name id=who></label>
 ${assignment('new')}
 <label>Contact number (optional)<input id=registerPhone type=tel maxlength=24 autocomplete=tel></label>
 <label>Photo (optional)<input type=file id=photoPicker accept="image/jpeg,image/png,image/webp" onchange="previewPhoto(this)"></label>
 <div><img hidden width=72 height=72 id=previewPhotoImg alt="Profile preview"><button type=button hidden id=clearPhoto onclick="setPhoto('');$('photoPicker').value=''">Remove photo</button></div>
 <div id=profileError class=warn role=alert></div>
 <small>Enter your authorities’ full names. The Head verifies all assignments. ${state.emailMode?'Sign in with the same verified email to check approval.':'Save your personal access code after submitting.'}} Only use a device you trust.</small>
 <button class=primary id=profileSubmit>Request approval</button></form></article>`
}
function joinCentre(e){
 e.preventDefault()
 if(!tempJoin&&!state.emailMode)tempJoin=makeCode()
 sync({action:'join',newCode:tempJoin,name:$('who').value,phone:$('registerPhone').value.trim(),photo:currentPhoto,email:'',...selections('new')})
}
function memberForm(m,i){
 if(m.id===state.p.id)return ''
 const status=m.active?'Approved':m.status||'pending'
 return `<details><summary>${esc(m.name)} · ${esc(profile(m))} · ${status}</summary>
 <form class=stack onsubmit="event.preventDefault();permit(${i},true)">
 ${m.signInEmail?'<p class=sub>Verified sign-in email: '+esc(m.signInEmail)+'</p>':''}
 ${!m.active&&m.team?'<p class=sub>'+esc(m.team)+'</p>':''}
 ${assignment(i,m)}
 <button class=primary>${m.active?'Save changes':'Approve'}</button>
 <button type=button onclick="permit(${i},false)">${m.active?'Suspend':'Reject'}</button>
 ${state.firebaseMode&&!m.active&&['pending','rejected'].includes(m.status||'pending')?'<button type=button onclick="accountAction('+i+',true)">Reset application</button>':''}
 ${state.firebaseMode?'<button type=button class=warn onclick="accountAction('+i+',false)">Delete SevaSetu account data</button>':''}</form></details>`
}
function accountAction(i,reset){
 const m=state.manage[i]
 if(!is('area')||!m||m.id===state.p.id)return
 const word=reset?'RESET':'DELETE'
 const text=reset?'Remove the pending application and profile. The devotee can sign in with the same email and apply again.':'Permanently remove SevaSetu profile, sadhana and assigned seva data. Tasks they assigned to other members remain. Firebase sign-in stays registered; remove it separately in Firebase if required.'
 if(prompt(text+'\n\n'+m.name+'\nType '+word+' to confirm.')!==word)return
 sync({action:reset?'resetApplication':'deleteAccountData',uid:m.id,confirm:word})
}
function transferPanel(){
 if(!state.firebaseMode||!is('area'))return ''
 const candidates=state.manage.filter(m=>m.active&&m.id!==state.p.id&&m.roles!=='area'&&m.signInEmail)
 return '<details><summary>Transfer Head role</summary><p>Give the Head role to an approved member with a verified email. You will become a pending Personal devotee in the selected class; the new Head must approve your authorities. Your existing records are retained. This transfers app authority, not Cloudflare or Firebase ownership.</p>'+
 (candidates.length?'<form class=stack onsubmit="transferHead(event)"><label>New Head<select id=newHead required><option value="">Choose member</option>'+candidates.map(m=>'<option value="'+attr(m.id)+'">'+esc(m.name)+' · '+esc(m.signInEmail)+'</option>').join('')+'</select></label><label>My new class<select id=formerHeadClass required><option value="">Choose class</option><option>DPS</option><option>SPS</option></select></label><label>Type TRANSFER<input id=transferConfirm required autocomplete=off></label><button class=primary>Transfer Head role</button></form>':'<p>Approve the new Head’s registration first.</p>')+'</details>'
}
function transferHead(e){
 e.preventDefault()
 const uid=$('newHead').value,m=state.manage.find(x=>x.id===uid),grp=$('formerHeadClass').value
 if(!is('area')||!m||$('transferConfirm').value!=='TRANSFER')return flash('Type TRANSFER to confirm.')
 if(!confirm('Transfer full Head control to '+m.name+' ('+m.signInEmail+')? You will lose Head access immediately and await their approval as a Personal devotee.'))return
 sync({action:'transferHead',uid,grp,confirm:'TRANSFER'})
}
function permit(i,active){
 sync({action:'approve',uid:state.manage[i].id,active,...selections(i)})
}
function links(){
 const p=state.p
 if(is('area'))return hierarchy()
 const who=ref=>esc(findChoice(ref)?.name||'Awaiting assignment')
 let out='<article><h2>My reporting</h2><p>Authority · '+(parentRoles[p.roles||'personal']?who(p.authority):titles.area)+'</p>'
 if(!is('facilitator'))out+='<p>Facilitator · '+who(p.facilitator)+'</p>'
 if(is('management')||is('coordinator')){
  if(choose('leader',p.grp,p.ref).some(m=>m.ref===p.guide))out+='<p>Sadhana Group Leader · '+who(p.guide)+'</p>'
  else out+='<form class=stack onsubmit="event.preventDefault();sync({action:\'guide\',guide:$(\'mine\').value})">'+selector('Sadhana Group Leader','mine','leader',p.grp,null,p.ref,true)+(choose('leader',p.grp,p.ref).length?'<button>Save Group Leader</button>':'')+'</form>'
 }
 return out+'</article>'
}
function hierarchy(){
 const live=state.manage.filter(m=>m.active&&m.id!==state.p.id)
 function branch(m){
  const children=live.filter(x=>parentRoles[x.roles||'personal']===m.roles&&x.authority===m.ref&&m.ref)
  let label=esc(m.name)+' · '+esc(profile(m))
  return children.length?'<details><summary>'+label+'</summary>'+children.map(branch).join('')+'</details>':'<p class=line>'+label+'</p>'
 }
 return '<details><summary>Seva hierarchy</summary>'+live.filter(m=>!parentRoles[m.roles||'personal']||!findChoice(m.authority)).map(branch).join('')+'</details><details><summary>Facilitator groups</summary>'+live.filter(m=>m.roles==='facilitator').map(f=>'<details><summary>'+esc(f.name)+'</summary>'+live.filter(m=>m.facilitator===f.ref).map(m=>'<p class=line>'+esc(m.name)+'</p>').join('')+'</details>').join('')+'</details>'
}
function profileCard(){
 const u=state.p, details=state.contact||{}
 const avatar=details.photo?'<img src="'+attr(details.photo)+'" alt="Profile photo" style="width:100%;height:100%;object-fit:cover">':esc(Array.from(u.name)[0].toUpperCase())
 return `<article><div class="row" style="flex-wrap:wrap;justify-content:flex-start;gap:14px">
 <div style="display:grid;place-items:center;width:60px;height:60px;border-radius:50%;background:#fae5cc;color:#70294d;overflow:hidden;font: bold 26px Georgia">${avatar}</div>
 <div style="flex:1;min-width:120px"><h2>${esc(u.name)}</h2><p class=sub>${esc(profile(u))}</p></div>
 <button id=editButton aria-expanded=false aria-controls=profileEditor onclick="editProfile(true)">Edit Profile</button></div>
 <div id=profileEditor hidden><form class=stack onsubmit="saveProfile(event)">
 <label>Display name<input required maxlength=80 autocomplete=name id=displayName value="${attr(u.name)}"></label>
 <label>Contact number (optional)<input type=tel maxlength=24 id=contactPhone autocomplete=tel value="${attr(details.phone||'')}"></label>
 <label>Contact email (optional)<input type=email maxlength=254 id=contactEmail autocomplete=email value="${attr(details.email||'')}"></label>
 <small>Your sign-in email and centre role stay the same. Only your name appears in team lists.</small>
 <label>Profile photo<input id=photoPicker type=file accept="image/jpeg,image/png,image/webp" onchange="previewPhoto(this)"></label>
 <div class=row><img id=previewPhotoImg alt="Selected photo" width=74 height=74 style="border-radius:50%;object-fit:cover" ${details.photo?'src="'+attr(details.photo)+'"':'hidden'}>
 <button type=button id=clearPhoto ${details.photo?'':'hidden'} onclick="setPhoto('');$('photoPicker').value=''">Remove photo</button></div>
 <div class=warn role=alert id=profileError></div>
 <button class=primary id=profileSubmit>Save Changes</button><button type=button onclick="editProfile(false)">Cancel</button></form></div></article>`
}
let currentPhoto='',photoVersion=0
function editProfile(open){
 photoVersion++
 if(!open){render();return}
 $('profileEditor').hidden=false;$('editButton').hidden=true
 currentPhoto=state.contact?.photo||''
 $('displayName').focus()
}
function setPhoto(data){
 currentPhoto=data
 $('previewPhotoImg').hidden=$('clearPhoto').hidden=!data
 if(data)$('previewPhotoImg').src=data
 else $('previewPhotoImg').removeAttribute('src')
}
async function previewPhoto(el){
 const file=el.files[0]
 if(!file)return
 const v=++photoVersion
 $('profileSubmit').disabled=true;$('clearPhoto').disabled=true;$('profileError').textContent=''
 let url
 try{
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)throw Error()
  url=URL.createObjectURL(file)
  const img=new Image();img.src=url;await img.decode()
  if(v!==photoVersion||!el.isConnected)return
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256
  let ctx=canvas.getContext('2d'),w=img.naturalWidth,h=img.naturalHeight,d=Math.min(w,h)
  ctx.fillStyle='#fff';ctx.fillRect(0,0,256,256);ctx.drawImage(img,(w-d)/2,(h-d)/2,d,d,0,0,256,256)
  setPhoto(canvas.toDataURL('image/jpeg',0.82))
 }catch(e){if(el.isConnected){el.value='';$('profileError').textContent='Choose a JPG, PNG or WebP file up to 12 MB.'}}
 finally{if(url)URL.revokeObjectURL(url);if(v===photoVersion&&el.isConnected){$('profileSubmit').disabled=false;$('clearPhoto').disabled=false}}
}
async function saveProfile(e){
 e.preventDefault()
 const name=$('displayName').value.trim(),phone=$('contactPhone').value.trim(),email=$('contactEmail').value.trim()
 if(!name){$('profileError').textContent='Enter your display name.';return}
 if(phone&&(!/^[+0-9 ().-]+$/.test(phone)||!/^\d{7,15}$/.test(phone.replace(/\D/g,'')))){$('profileError').textContent='Enter a contact number with 7–15 digits.';return}
 if(busy){flash('Please retry in a moment');return}
 const btn=$('profileSubmit');btn.disabled=true
 try{await sync({action:'profile',name,phone,email,photo:currentPhoto})}finally{btn.disabled=false}
}
function team(){
 return profileCard()+securityPanel()+backupPanel()+transferPanel()+links()+(is('area')?'<article><h2>Member access</h2>'+state.manage.map(memberForm).join('')+'</article>':'')+'<article><h2>Recent sadhana</h2>'+state.list.map(m=>{let d=rows(m.id);return '<details><summary>'+esc(m.name)+' · '+esc(profile(m))+'</summary>'+ (Object.keys(d).sort().reverse().slice(0,14).map(k=>'<div class=line><b>'+fmt(k)+' · '+total(d[k])+'/175</b><br>'+names.map((n,i)=>n+' '+d[k][i]).join(' · ')+'</div>').join('')||'<p>No submissions</p>')+'</details>'}).join('')+'</article>'
}
function gallery(){return (is('area')?'<article><form class=stack onsubmit="addAlbum(event)"><label>Festival<input id=festival required maxlength=80></label><label>Telegram album<input type=url id=url required placeholder="https://t.me/…"></label><button class=primary>Add album</button></form></article>':'')+(state.albums.map((a,i)=>'<article class=row><a target="_blank" rel="noopener noreferrer" href="'+attr(a.url)+'">'+esc(a.name)+'</a>'+(is('area')?'<button onclick="removeAlbum('+i+')">Remove</button>':'')+'</article>').join('')||'<article>No albums yet.</article>')}
function addAlbum(e){e.preventDefault();sync({action:'album',name:$('festival').value,url:$('url').value})}
function removeAlbum(i){sync({action:'unAlbum',id:state.albums[i].id})}
function saveFile(name,blob){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function backupPanel(){
 return is('area')?'<article><h2>Database & backups</h2><p>Head only · Includes private profiles and, in email mode, verified sign-in emails, reporting links, sadhana, sevas, filters and festival links. Access codes are excluded. Store securely.</p><button class=primary onclick="backup(this)">Download centre data · JSON</button></article>':''
}
async function backup(btn){
 const label=btn.textContent
 btn.disabled=true
 try{
  const snapshot={version:1,created:new Date().toISOString(),tables:{}}
  for(const table of ['members','reporting','profiles','entries','tasks','filters','albums','seva_recurring','seva_alerts',...(state.emailMode?[state.firebaseMode?'firebase_identities':'access_identities']:[])]){
       btn.textContent='Reading '+table+'…'
   let after=0,data=[]
   do{
    const r=await (await apiRequest({action:'backup',table,after})).json()
    data.push(...r.data.map(({cursor,...d})=>d));after=r.next
   }while(after)
   snapshot.tables[table]=data
  }
  saveFile('SevaSetu-'+today+'.json',new Blob([JSON.stringify(snapshot)],{type:'application/json'}))
 }catch{flash('Backup incomplete. Please retry.')}finally{btn.disabled=false;btn.textContent=label}
}
let period='Week',scope='',aspect=-1,reportData,reportVersion=0,rangeFrom='',rangeTo='',verticalMember=''
function reports(w){
 const version=++reportVersion
 const {from,to}=pastReportRange(period,day,today,rangeFrom,rangeTo)
 const yesterday=shift(today,-1)
 const roster=state.list
 if(scope&&!['DPS','SPS'].includes(scope))scope=''
 const authority=!!state.p.roles
 if(!authority)scope=''
 const options=(items,v)=>items.map(([k,n])=>'<option value="'+attr(String(k))+'" '+(k===v?'selected':'')+'>'+esc(n)+'</option>').join('')
 let html='<article id=analysis><div class=row><select aria-label="Period" onchange="period=this.value;render()">'+options([['Week','Weekly (Mon–Sun)'],['Month','Monthly'],['2','Last 2 days'],['5','Last 5 days'],['7','Last 7 days'],['30','Last 30 days'],['Custom','Custom range']],period)+'</select>'+(authority?'<select style="max-width:100%" aria-label="Horizontal report members" onchange="scope=this.value;render()">'+options([['','All visible members'],...['SPS','DPS'].filter(g=>roster.some(m=>m.grp===g)).map(g=>[g,g])],scope)+'</select><select aria-label="Chart activity" onchange="aspect=+this.value;render()">'+options([[-1,'Overall score'],...names.map((n,i)=>[i,n])],aspect)+'</select>':'')+'</div>'+(period==='Custom'?'<div class=row><label>From<input type=date id=rangeFrom max="'+yesterday+'" value="'+from+'"></label><label>To<input type=date id=rangeTo max="'+yesterday+'" value="'+to+'"></label><button onclick="setReportRange()">Apply</button></div>':'')+'<div id=summary>'
 if(from>to){reportData=null;html+='<p>No completed days in this period yet. Select an earlier date.</p>'}
 else if(from<shift(today,-96)){
  apiRequest({action:'report',from,to}).then(r=>r.json()).then(x=>{
   if(tab===1&&version===reportVersion)$('summary').innerHTML=reportBody(from,to,x.entries)
  }).catch(()=>{if(tab===1&&version===reportVersion)$('summary').textContent='Report unavailable. Please retry.'})
  html+='Loading…'
 }else html+=reportBody(from,to,state.entries)
 return html+'</div></article>'
}
function setReportRange(){const a=$('rangeFrom').value,b=$('rangeTo').value;if(!a||!b||a>b||b>=today||b>shift(a,89))return flash('Select a valid range, up to 90 days');rangeFrom=a;rangeTo=b;render()}
async function copyReport(i=-1,includeNames=false){
 const a=i<0?reportData.weekly:[reportData.weekly[i]]
 if(!a.length)return flash('No devotees in this group');const str=a.map(r=>(includeNames?[r[0],...r.slice(1,8)]:r.slice(1,8)).join('\t')).join('\n')
 try{await navigator.clipboard.writeText(str);flash('Scores copied')}catch{flash('Copy unavailable; download the weekly Excel instead')}
}
function weeklyTable(roster,days,map,from,to){
 roster=is('leader')&&!scope?roster.filter(m=>m.report):roster
 const count=days.length,max=25*count
 const records=roster.map(m=>{
  const entries=days.map(d=>map.get(m.id+'|'+d)).filter(Boolean),marks=rangeMarks(entries,count),pct=weeklyScores(entries,count)
  const overall=entries.length?round(sum(marks)/(max*7)*100):''
  return {m,entries,marks,pct,overall,total:entries.length?round(sum(marks)):''}
 })
 const weekly=records.map(r=>[r.m.name,...r.pct,r.overall,r.entries.length])
 const cell=(pct,mark,limit)=>'<td class="'+(pct===''?'':pct>=80?'pct-high':pct>=50?'pct-mid':'pct-low')+'">'+(pct===''?'—':'<b>'+pct+'%</b><br><small>'+mark+' / '+limit+'</small>')+'</td>'
 const body=records.map((r,i)=>'<tr><td><details><summary>'+esc(r.m.name)+'</summary><div class=detail-report>'+days.map(d=>{const a=map.get(r.m.id+'|'+d);return '<div>'+fmt(d)+' · '+(a?names.map((n,j)=>esc(n)+': '+esc(a[j])+' ('+score(j,a[j])+' marks)').join(' · '):'Not submitted')+'</div>'}).join('')+'</div></details></td>'+r.pct.map((n,j)=>cell(n,r.marks[j],max)).join('')+cell(r.overall,r.total,max*7)+'<td>'+r.entries.length+'/'+count+'</td><td><button onclick="copyReport('+i+')">Copy</button></td></tr>').join('')
 const title=period==='Week'?'Weekly':period==='Month'?'Monthly':'Selected period'
 return {weekly,html:'<h3>'+title+' percentages · '+fmt(from)+' – '+fmt(to)+'</h3><div class="row score-actions"><button class=primary onclick="copyReport()">Copy all score rows</button><button onclick="copyReport(-1,true)">Copy with names</button><button onclick="exportWeekly()">Score Excel</button></div><div class=sheet-scroll><table class=score-table><thead><tr><th>Devotee</th>'+names.map(n=>'<th>'+n+'</th>').join('')+'<th>Overall</th><th>Filed</th><th></th></tr></thead><tbody>'+body+'</tbody></table></div>'}
}
function exportWeekly(){saveFile('Sadhana-'+reportData.from+'-to-'+reportData.to+'.xlsx',excelBlob([['Devotee',...names,'Overall %','Days submitted'],...reportData.weekly]))}
function individualReport(){
 const data=reportData
 if(!data)return ''
 const eligible=state.list.filter(m=>state.p.roles||m.id===state.p.id)
 if(!eligible.some(m=>m.id===verticalMember))verticalMember=state.p.id
 const member=eligible.find(m=>m.id===verticalMember)||eligible[0]
 if(!member)return '<p>No accessible devotee.</p>'
 const dropdown=state.p.roles?'<label>Choose devotee<select aria-label="Individual devotee" onchange="selectVertical(this.value)">'+[...eligible].sort((a,b)=>Number(b.id===state.p.id)-Number(a.id===state.p.id)||a.name.localeCompare(b.name)).map(m=>'<option value="'+attr(m.id)+'" '+(m.id===member.id?'selected':'')+'>'+esc(m.id===state.p.id?'My Sadhana':m.name+' · '+roleTitle(m))+'</option>').join('')+'</select></label>':''
 return '<section class="individual-report"><h2>'+ (state.p.roles?'Individual Sadhana report':'My Sadhana report')+'</h2>'+dropdown+'<div id=verticalBody>'+verticalBody(member)+'</div></section>'
}
function selectVertical(id){
 if(!state.p.roles||!state.list.some(m=>m.id===id))return
 verticalMember=id
 const m=state.list.find(m=>m.id===id)
 if(reportData&&$('verticalBody'))$('verticalBody').innerHTML=verticalBody(m)
}
function verticalBody(member){
 // The independent dropdown can only read members returned by the authenticated API.
 const {days,map,from,to}=reportData
 if(!state.list.some(m=>m.id===member.id)||!state.p.roles&&member.id!==state.p.id)return ''
 const entries=days.map(d=>map.get(member.id+'|'+d)).filter(Boolean)
 const max=days.length*25,marks=rangeMarks(entries,days.length),pcts=weeklyScores(entries,days.length),scoreTotal=entries.length?round(sum(marks)):'',overall=entries.length?round(scoreTotal/(max*7)*100):''
 const mins=sum(entries.map(a=>+a[6]||0))
 const show=(v,x)=>v===''?'—':v+x
 const row=(label,mark,pct,limit,overallRow=false)=>'<tr'+(overallRow?' class=vertical-overall':'')+'><th scope=row>'+esc(label)+'</th><td>'+show(mark,' / '+limit)+'</td><td class="'+(pct===''?'':pct>=80?'pct-high':pct>=50?'pct-mid':'pct-low')+'"><b>'+show(pct,'%')+'</b></td></tr>'
 return '<div class=individual-hero><div class=badge>'+fmt(from)+' – '+fmt(to)+'</div><h3>'+esc(member.name)+'</h3><div class=individual-score>'+show(overall,'%')+'</div><p>'+entries.length+' / '+days.length+' days submitted · '+show(scoreTotal,' / '+max*7)+' marks</p><div class=meter><i style="width:'+Math.max(0,Number(overall)||0)+'%"></i></div></div><table class=vertical-scores><thead><tr><th>Activity</th><th>Marks</th><th>Score %</th></tr></thead><tbody>'+names.map((n,i)=>row(n,marks[i],pcts[i],max)).join('')+row('Overall',scoreTotal,overall,max*7,true)+'</tbody></table><p class=sub>Seva: '+mins+' / '+round(180*days.length/7)+' minutes. Missing entries earn no marks.</p><details><summary>Daily entries</summary>'+days.map(d=>{const a=map.get(member.id+'|'+d);return '<div class=line><b>'+fmt(d)+' · '+(a?total(a)+' / 175':'Not submitted')+'</b>'+(a?'<p class=sub>'+names.map((n,i)=>esc(n)+': '+esc(a[i])+' ('+score(i,a[i])+' marks)').join(' · ')+'</p>':'')+'</div>'}).join('')+'</details>'
}
function reportBody(from,to,entries){
 const roster=state.list.filter(m=>!scope||m.grp===scope||m.id===scope)
 const days=[]
 for(let d=from;d<=to&&d<today;d=shift(d,1))days.push(d)
 const map=new Map(entries.map(e=>[e.uid+'|'+e.day,JSON.parse(e.vals)]))
 const rows=[['Name','Class','Role','Day','Status','Score / 175',...names,'Sevas due','Completed']]
 let submitted=0,points=0
 const cards=roster.map(m=>{
  let count=0,marks=0,mins=0
  const bars=days.map(d=>{
   const a=map.get(m.id+'|'+d),n=a?total(a):0
   const tasks=state.tasks.filter(t=>t.uid===m.id&&new Date(Date.parse(t.due)+19800000).toISOString().slice(0,10)===d)
   if(a){count++;marks+=n;mins+=+a[6]}
   rows.push([m.name,m.grp,roleTitle(m),d,a?'Submitted':'Missing',a?n:'',...(a||names.map(()=>'')),m.assign?tasks.length:'',m.assign?tasks.filter(t=>t.done).length:''])
   const val=!a?'Missing':aspect<0?n+'/175':a[aspect]+(clock(aspect)?'':' min')
   const pct=!a?0:aspect<0?n/175:aspect===6?Math.min(1,a[6]*7/180):(score(aspect,a[aspect])||0)/25
   return '<button type=button style="padding:0;min-width:0;flex:1;height:100%;display:flex;align-items:end;background:#f5edf7;border:0" title="'+d+' · '+val+'" aria-label="'+d+' · '+val+'" onclick="flash(this.title)"><i style="width:100%;height:'+Math.max(6,pct*100)+'%;background:'+(a?'linear-gradient(#ffad57,#b24481)':'#baaec3')+';border-radius:5px"></i></button>'
  }).join('')
  submitted+=count;points+=marks
  return '<div class=line style="break-inside:avoid"><b>'+esc(m.name)+' · '+esc(m.grp||roleTitle(m))+'</b><p>'+count+'/'+days.length+' submitted · Avg '+(count?(marks/count).toFixed(1)+'/175':'—')+' · '+mins+' seva min</p><div style="display:flex;gap:3px;height:58px">'+bars+'</div></div>'
 }).join('')
 const table=state.p.roles?weeklyTable(roster,days,map,from,to):null
 reportData={rows,from,to,weekly:table?.weekly||[],days,map}
 const printStyle='<style>@media print{body *{visibility:hidden}#summary,#summary *{visibility:visible}#summary{position:absolute;top:0;left:0;width:100%;print-color-adjust:exact;-webkit-print-color-adjust:exact}#summary .row{display:none}}</style>'
 if(!state.p.roles)return individualReport()+'<div class=row><button class=primary onclick="exportSheet()">Excel · My entries</button><button onclick="window.print()">Print / PDF</button></div>'+printStyle
 return '<h2>Centre · '+(period==='Week'?'Weekly':period==='Month'?'Monthly':'Date range')+' report</h2><p>'+from+' to '+days.at(-1)+' · '+roster.length+' members</p><h3>'+submitted+' / '+days.length*roster.length+' submitted · Avg '+(submitted?(points/submitted).toFixed(1)+'/175':'—')+'</h3><div class=row><button class=primary onclick="exportSheet()">Excel · All fields</button><button onclick="window.print()">Print / PDF</button></div>'+(table?.html||'')+individualReport()+(state.p.roles?cards:'')+'<style>@media print{body *{visibility:hidden}#summary,#summary *{visibility:visible}#summary{position:absolute;top:0;left:0;width:100%;print-color-adjust:exact;-webkit-print-color-adjust:exact}#summary .row{display:none}}</style>'
}
function excelBlob(rows){
 const ns='http://schemas.openxmlformats.org/',rel=ns+'officeDocument/2006/relationships'
 const link=(type,path)=>'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+path+'"/></Relationships>'
 const files={
 '[Content_Types].xml':'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
 '_rels/.rels':link('officeDocument','xl/workbook.xml'),
 'xl/_rels/workbook.xml.rels':link('worksheet','worksheets/sheet1.xml'),
 'xl/workbook.xml':'<workbook xmlns="'+ns+'spreadsheetml/2006/main" xmlns:r="'+rel+'"><sheets><sheet name="Centre" sheetId="1" r:id="rId1"/></sheets></workbook>',
 'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="'+rows[0].length+'" width="19" customWidth="1"/></cols><sheetData>'+rows.map(row=>'<row>'+row.map(x=>typeof x==='number'?'<c><v>'+x+'</v></c>':'<c t="inlineStr"><is><t>'+esc(String(x).replace(/[\x00-\x1f]/g,' '))+'</t></is></c>').join('')+'</row>').join('')+'</sheetData><autoFilter ref="A1:'+String.fromCharCode(64+rows[0].length)+rows.length+'"/></worksheet>'
 }
 const enc=new TextEncoder(),local=[],dir=[],u=n=>[n&255,n>>>8&255],l=n=>[...u(n),...u(n>>>16)]
 let offset=0
 for(const [path,content] of Object.entries(files)){
  const data=enc.encode(content),name=enc.encode(path)
  let crc=-1
  for(let b of data){crc^=b;for(let i=0;i<8;i++)crc=crc>>>1^(crc&1?0xedb88320:0)}
  const fields=[20,0,0,0,0,0,0,0,33,0,...l(~crc),...l(data.length),...l(data.length),...u(name.length),0,0]
  local.push(Uint8Array.from([80,75,3,4,...fields,...name]),data)
  dir.push(80,75,1,2,20,0,...fields,...Array(10).fill(0),...l(offset),...name)
  offset+=30+name.length+data.length
 }
 const n=Object.keys(files).length
 return new Blob([...local,Uint8Array.from([...dir,80,75,5,6,0,0,0,0,...u(n),...u(n),...l(dir.length),...l(offset),0,0])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}
function exportSheet(){saveFile('Centre-'+reportData.from+'.xlsx',excelBlob(reportData.rows))}

if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{})
window.sevaRefresh=()=>sync();if(!window.sevaFirebaseMode)sync();setInterval(()=>{if(!document.hidden&&(!window.sevaFirebaseMode||state?.p))sync(null,true)},60000)
