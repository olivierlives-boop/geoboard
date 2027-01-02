// Service d'accès (Cloudflare Worker). Secrets : LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET,
// MOT_DE_PASSE (formateur), CODE_CLASSE (élèves)
const ORIGINES = ['https://olivierlives-boop.github.io', 'https://localhost', 'http://localhost:4173']

const b64 = (data) => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const part = (o) => b64(new TextEncoder().encode(JSON.stringify(o)))

async function jeton(env, identite, formateur) {
  const now = Math.floor(Date.now() / 1000)
  const corps = part({ alg: 'HS256', typ: 'JWT' }) + '.' + part({
    iss: env.LIVEKIT_API_KEY, sub: identite, nbf: now - 10, exp: now + 3 * 3600,
    video: { room: 'classe', roomJoin: true, canSubscribe: true, canPublish: formateur, canPublishData: true },
  })
  const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.LIVEKIT_API_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return corps + '.' + b64(await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(corps)))
}

export default {
  async fetch(request, env) {
    const origine = request.headers.get('Origin')
    const headers = { 'Access-Control-Allow-Origin': ORIGINES.includes(origine) ? origine : ORIGINES[0],
      'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
    if (request.method === 'OPTIONS') return new Response(null, { headers })
    if (request.method !== 'POST') return new Response('Service GéoBoard', { headers })
    const { motDePasse, code } = await request.json().catch(() => ({}))
    const formateur = !!env.MOT_DE_PASSE && motDePasse === env.MOT_DE_PASSE
    if (!formateur && !(env.CODE_CLASSE && code === env.CODE_CLASSE)) return new Response('Refusé', { status: 403, headers })
    const identite = (formateur ? 'prof' : 'eleve-' + crypto.randomUUID().slice(0, 8))
    return Response.json({ url: env.LIVEKIT_URL, token: await jeton(env, identite, formateur) }, { headers })
  },
}
