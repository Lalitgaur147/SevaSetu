const names=['To bed','Wake up','Day sleep','Japa','Pathan','Sravan','Seva'],units=['Previous night','Morning','Minutes','Completion time','Minutes','Minutes','Minutes'],clock=i=>[0,1,3].includes(i)
const round=n=>Math.round(n*100)/100
function numeric(i,v){
 let n=clock(i)?+v.slice(0,2)*60 + +v.slice(3):Number(v)
 return i===0&&n<720?n+1440:n
}
function score(i,v){
 if(v==null||v==='')return null
 const n=numeric(i,v)
 if(i===6)return round(25*Math.min(1,n*7/180))
 if(i>=4)return n>=25?25:n>=20?20:n>=10?15:n>=5?10:n>0?5:0
 const lower=[[1335,1350,1365,1380,1395],[285,300,315,330,345],[60,75,90,105,120,135],[435,570,780,1140,1260,1380]][i]
 return 25-5*lower.filter(x=>i===3&&x!==1380?n>=x:n>x).length
}
const sevaPct=m=>Math.min(100,m/180*100)
const sum=a=>a.reduce((x,y)=>x+y,0),total=a=>round(sum(a.map((v,i)=>score(i,v)||0))),pad=n=>String(n).padStart(2,'0')
function shift(day,n){let d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function matches(db,day,rule){
 let {i,op,value,n}=rule
 for(let k=0;k<n;k++){let v=db[shift(day,-k)]?.[i];if(v==null||v===''||!(op==='gt'?numeric(i,v)>numeric(i,value):numeric(i,v)<numeric(i,value)))return false}return true
}
function rangeMarks(entries,count){
 if(!entries.length||!count)return names.map(()=>'')
 const max=count*25
 return [...names.slice(0,6).map((_,i)=>round(sum(entries.map(a=>score(i,a[i])||0)))),round(Math.min(max,sum(entries.map(a=>+a[6]||0))*25*7/180))]
}
function weeklyScores(entries,count=7){
 const marks=rangeMarks(entries,count)
 return marks.map(n=>n===''?'':round(n/(25*count)*100))
}
function pastReportRange(period,day,today,customFrom='',customTo=''){
 const yesterday=shift(today,-1),end=day>yesterday?yesterday:day
 let from,to
 if(period==='Week'){
  from=shift(day,-((new Date(day+'T12:00Z').getUTCDay()+6)%7))
  to=shift(from,6)
 }else if(period==='Month'){
  from=day.slice(0,7)+'-01'
  to=shift(from,new Date(Date.UTC(+day.slice(0,4),+day.slice(5,7),0)).getUTCDate()-1)
 }else if(period==='Custom'){
  from=customFrom||shift(end,-6);to=customTo||end
 }else{
  to=end;from=shift(to,1-Number(period))
 }
 if(to>yesterday)to=yesterday
 return {from,to}
}
const afterSadhanaDeadline=(now=Date.now())=>new Date(now+19800000).getUTCHours()>=20

// Completed rows leave the active list exactly 24 hours after completion.
const sevaArchived=(task,now=Date.now())=>!!task.done&&Number.isFinite(task.completed_at)&&now-task.completed_at>=86400000
