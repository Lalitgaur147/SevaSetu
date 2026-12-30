import assert from 'node:assert/strict'
import { SignJWT, generateKeyPair } from 'jose'
import { verifyFirebaseToken } from './firebase-token.js'
const project = 'test-project', now = Math.floor(Date.now() / 1000)
const key = await generateKeyPair('RS256'), other = await generateKeyPair('RS256')
const base = { iss: `https://securetoken.google.com/${project}`, aud: project, sub: 'member-A', iat: now - 5, auth_time: now - 10, exp: now + 300, email: 'Member@Example.org', email_verified: true }
const sign = (claims = base, privateKey = key.privateKey, header = { alg: 'RS256', kid: 'test' }) => new SignJWT(claims).setProtectedHeader(header).sign(privateKey)
const resolver = async header => { assert.equal(header.alg, 'RS256'); assert.equal(header.kid, 'test'); return key.publicKey }
const verify = token => verifyFirebaseToken(token, project, resolver)
assert.deepEqual(await verify(await sign()), { uid: 'member-A', email: 'member@example.org', authTime: base.auth_time })
await assert.rejects(verify(await sign(base, other.privateKey)))
await assert.rejects(verify(await sign(base, key.privateKey, { alg: 'RS256', kid: 'wrong' })))
await assert.rejects(verify(await new SignJWT(base).setProtectedHeader({ alg: 'HS256', kid: 'test' }).sign(new Uint8Array(32))))
for (const changes of [{ iss: 'https://securetoken.google.com/other' }, { aud: 'other' }, { aud: [project, 'other'] }, { exp: now - 1 }, { iat: now + 100 }, { auth_time: now + 100 }, { sub: '' }, { sub: undefined }, { email_verified: false }, { email: undefined }, { email: '' }]) await assert.rejects(verify(await sign({ ...base, ...changes })))
    await assert.rejects(verifyFirebaseToken('', project, resolver))
    await assert.rejects(verifyFirebaseToken(await sign(), '', resolver))
    const originalFetch = globalThis.fetch
    let calls = 0
    globalThis.fetch = async url => { calls++; assert.equal(url, 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'); return new Response(JSON.stringify({ test: 'not a certificate' }), { headers: { 'cache-control': 'public, max-age=3600' } }) }
    try { await assert.rejects(verifyFirebaseToken(await sign(), project)); await assert.rejects(verifyFirebaseToken(await sign(base, key.privateKey, { alg: 'RS256', kid: 'unknown' }), project)); assert.equal(calls, 1) } finally { globalThis.fetch = originalFetch }
    console.log('Firebase token signature, claims and fail-closed key tests passed')
    