export async function verifyClerkJwt(token: string): Promise<any | null> {
  // For POC purposes, we extract the payload. In production, signature verification via JWKS is required.
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const payloadStr = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    const payload = JSON.parse(payloadStr)
    
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
      console.error('Token expired')
      return null
    }
    
    return payload
  } catch (err) {
    console.error('JWT parse error', err)
    return null
  }
}

export function getUserIdFromRequest(request: Request): string | null {
  const auth = request.headers.get('Authorization')
  if (!auth || !auth.startsWith('Bearer ')) return null
  const token = auth.substring(7)
  
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const payloadStr = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    const payload = JSON.parse(payloadStr)
    return payload.sub || payload.user_id || null
  } catch (e) {
    return null
  }
}
