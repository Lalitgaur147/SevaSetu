import {initializeApp} from 'firebase/app'
import {getAuth,onAuthStateChanged,createUserWithEmailAndPassword,signInWithEmailAndPassword,sendEmailVerification,sendPasswordResetEmail,signOut,reload,GoogleAuthProvider,signInWithPopup} from 'firebase/auth'
const page=()=>document.getElementById('page')
const field=id=>document.getElementById(id)
let auth,loadedUid,wantedUid,working=false,config
const status=message=>{const node=field('authStatus');if(node)node.textContent=message}
const safeError=e=>({
 'auth/invalid-credential':'Email or password not recognised.',
 'auth/weak-password':'Choose a password of at least 8 characters.',
 'auth/email-already-in-use':'Account already exists. Sign in or reset your password.',
 'auth/too-many-requests':'Too many requests. Try again later.',
 'auth/operation-not-allowed':'This sign-in method is not enabled.',
 'auth/network-request-failed':'Network unavailable. Please retry.',
 'auth/popup-closed-by-user':'Google sign-in cancelled.'
}[e?.code]||'Could not complete sign-in. Please retry.')
async function act(fn){if(working)return;working=true;try{await fn()}catch(e){status(safeError(e))}finally{working=false}}
function signedOut(){
 loadedUid=null
 document.getElementById('nav').innerHTML=''
 document.getElementById('accountActions').hidden=true
 document.getElementById('identity').textContent='Badarpur'
 page().innerHTML='<article><h2>Welcome to SevaSetu</h2><form class="stack" id="authForm"><label>Email<input type="email" id="authEmail" autocomplete="email" required></label><label>Password<input type="password" id="authPassword" autocomplete="current-password" required minlength="8"></label><button class="primary">Sign in</button><button type="button" id="authCreate">Create account</button><button type="button" id="authReset">Forgot password?</button>'+(config.google?'<button type="button" id="authGoogle">Continue with Google</button>':'')+'<p id="authStatus" role="status"></p></form></article>'
 const email=()=>field('authEmail').value.trim(),pass=()=>field('authPassword').value
 field('authForm').onsubmit=e=>{e.preventDefault();act(()=>signInWithEmailAndPassword(auth,email(),pass()))}
 field('authCreate').onclick=()=>act(async()=>{if(!field('authForm').reportValidity())return;const created=await createUserWithEmailAndPassword(auth,email(),pass());await sendEmailVerification(created.user);status('Verification email sent. Check your inbox and spam folder.')})
 field('authReset').onclick=()=>act(async()=>{if(!field('authEmail').reportValidity())return;await sendPasswordResetEmail(auth,email());status('If this account exists, a password reset email will arrive.')})
 if(config.google)field('authGoogle').onclick=()=>act(()=>signInWithPopup(auth,new GoogleAuthProvider()))
}
function verifyScreen(){
 page().innerHTML='<article><h2>Verify your email</h2><p>Open the verification email from Firebase, then return here.</p><div class="stack"><button class="primary" id="verified">I have verified my email</button><button id="resend">Resend verification email</button><button id="authExit">Sign out</button><p id="authStatus" role="status"></p></div></article>'
 field('verified').onclick=()=>act(async()=>{await reload(auth.currentUser);if(auth.currentUser.emailVerified){await auth.currentUser.getIdToken(true);await show(auth.currentUser)}else status('Email still unverified. Open the verification link first.')})
 field('resend').onclick=()=>act(async()=>{await sendEmailVerification(auth.currentUser);status('Email sent. Check your inbox.')})
 field('authExit').onclick=()=>window.sevaFirebase.signOut()
}
async function show(user){
 wantedUid=user?.uid||null
 if(!user){signedOut();return}
 if(!user.emailVerified){verifyScreen();return}
 if(loadedUid===user.uid)return
 const uid=user.uid
 await user.getIdToken()
 if(wantedUid!==uid)return
 loadedUid=uid
 await window.sevaRefresh()
}
async function init(){
 try{
  config=window.sevaFirebaseConfig||await (await fetch('/firebase-config',{cache:'no-store'})).json()
  if(!config.apiKey||!config.projectId||!config.appId)throw Error()
  auth=getAuth(initializeApp(config))
  window.sevaFirebase={token:async()=>{if(!auth.currentUser?.emailVerified)throw Error('Sign in required');return auth.currentUser.getIdToken()}, signOut:async()=>{await signOut(auth);location.replace('/')}}
  onAuthStateChanged(auth,user=>show(user).catch(()=>status('Session unavailable. Refresh to retry.')))
 }catch{page().innerHTML='<article><h2>Sign-in unavailable</h2><p>Firebase configuration is incomplete. Please contact the Head.</p><button onclick="location.reload()">Retry</button></article>'}
}
init()
