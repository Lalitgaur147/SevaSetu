import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const read=f=>readFileSync(f,'utf8')
const icon=f=>JSON.stringify(readFileSync(f+'.png').toString('base64'))
const firebaseClient=read('worker/firebase-client.bundle.js')
const assetVersion=createHash('sha256').update(firebaseClient).update(readFileSync('icon192.png')).update(readFileSync('icon.png')).digest('hex').slice(0,16)
const html=read('template.html').replace('/*SCORING*/',()=>read('logic.js').trim()).replace('/*APP*/',()=>read('ui.js'))
writeFileSync('worker/index.js','const assetVersion='+JSON.stringify(assetVersion)+';\nconst firebaseClient='+JSON.stringify(firebaseClient)+';\nconst icon='+icon('icon')+',smallIcon='+icon('icon192')+',html='+JSON.stringify(html)+';\n'+read('logic.js')+'\n'+read('firebase-token.js')+'\n'+read('server.js'))
