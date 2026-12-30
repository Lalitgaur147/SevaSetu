import { jwtVerify, importX509 } from 'jose'
const CERT_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
let certificates = null, expires = 0, lastFetch = 0
async function googleKey(header) {
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 256) throw new Error('Invalid token header')
        const now = Date.now()
    if (!certificates || now >= expires || (!Object.hasOwn(certificates, header.kid) && now - lastFetch >= 30000)) {
        const response = await fetch(CERT_URL)
        if (!response.ok) throw new Error('Certificate fetch failed')
            const data = await response.json()
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid certificates')
            const maxAge = Number((response.headers.get('cache-control') || '').match(/max-age=(\d+)/i)?.[1] || 0)
        certificates = data; lastFetch = Date.now(); expires = lastFetch + Math.min(maxAge, 86400) * 1000
    }
    if (!Object.hasOwn(certificates, header.kid) || typeof certificates[header.kid] !== 'string') throw new Error('Unknown signing key')
        return importX509(certificates[header.kid], 'RS256')
}
export async function verifyFirebaseToken(token, projectId, resolveKey = googleKey) {
    if (typeof token !== 'string' || !token || token.length > 8192 || typeof projectId !== 'string' || !projectId || projectId.length > 128 || projectId.includes('/')) throw new Error('Invalid configuration or token')
        const { payload } = await jwtVerify(token, resolveKey, { algorithms: ['RS256'], issuer: `https://securetoken.google.com/${projectId}`, audience: projectId, requiredClaims: ['exp', 'iat', 'auth_time', 'sub'] })
    const now = Math.floor(Date.now() / 1000)
    if (payload.aud !== projectId || !Number.isInteger(payload.iat) || payload.iat <= 0 || payload.iat > now || !Number.isInteger(payload.auth_time) || payload.auth_time <= 0 || payload.auth_time > payload.iat) throw new Error('Invalid token claims')
        if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128 || payload.email_verified !== true || typeof payload.email !== 'string' || !payload.email.trim() || payload.email.length > 320) throw new Error('Verified email required')
            return { uid: payload.sub, email: payload.email.trim().toLowerCase(), authTime: payload.auth_time }
        
}