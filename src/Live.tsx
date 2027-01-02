import { useEffect, useRef, useState } from 'react'
import type { Room } from 'livekit-client'
import { useBoard, type Stroke } from './store'
import { view } from './Board'

export type LiveRole = { teacher: boolean; key: string }
type Message = { add: Record<number, Stroke>; ids: number[]; frame: number[]; full?: boolean }

async function access(role: LiveRole) {
  const { server } = await (await fetch('./live.json', { cache: 'no-store' })).json()
  if (!server) throw new Error('adresse du service absente de live.json')
  const r = await fetch(server, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(role.teacher ? { motDePasse: role.key } : { code: role.key }) })
  if (!r.ok) throw new Error(r.status === 403 ? 'mot de passe ou code refusé' : `service d’accès (${r.status})`)
  return r.json() as Promise<{ url: string; token: string }>
}

export default function Live({ role, onClose }: { role: LiveRole; onClose: () => void }) {
  const [status, setStatus] = useState('Connexion…')
  const [muted, setMuted] = useState(true)
  const room = useRef<Room | null>(null)

  useEffect(() => {
    let over = false
    const stops: (() => void)[] = []
    let saved: Pick<ReturnType<typeof useBoard.getState>, 'strokes' | 'page' | 'hidden' | 'past' | 'future'> | null = null
    const before = { ...view }
    const start = async () => {
      await new Promise((ok) => setTimeout(ok, 300)) // laisse le tableau local se charger
      const [{ Room, RoomEvent, Track }, { url, token }] = await Promise.all([import('livekit-client'), access(role)])
      if (over) return
      const { strokes, page, hidden, past, future } = useBoard.getState()
      saved = { strokes, page, hidden, past, future }
      const r = (room.current = new Room())
      const encoder = new TextEncoder(), decoder = new TextDecoder()
      const ids = new Map<Stroke, number>(), sent = new Set<number>(), known: Record<number, Stroke> = {}
      let queue = Promise.resolve(), last = '', synced = false
      const frame = () => [(innerWidth / 2 - view.x) / view.z, (innerHeight / 2 - view.y) / view.z, innerWidth / view.z, innerHeight / view.z].map(Math.round)

      // formateur : envoie seulement les nouveaux traits, ou tout à un nouvel arrivant
      const send = (to?: string) => {
        const s = useBoard.getState()
        const list = s.strokes.filter((k) => (k.page ?? 0) === s.page && !s.hidden.includes(k.layer ?? 0))
        const add: Record<number, Stroke> = {}
        const order = list.map((k) => {
          if (!ids.has(k)) ids.set(k, ids.size)
          const id = ids.get(k)!
          if (to || !sent.has(id)) add[id] = k
          return id
        })
        const message: Message = { add, ids: order, frame: frame(), full: !!to }
        const signature = order.join() + '|' + message.frame.join()
        if (!to && signature === last) return
        if (!to) { last = signature; Object.keys(add).forEach((id) => sent.add(+id)) }
        queue = queue.then(() => r.localParticipant.sendText(JSON.stringify(message), { topic: 'board', destinationIdentities: to ? [to] : undefined }))
          .then(() => {}).catch(() => setStatus('Envoi interrompu'))
      }
      const count = () => setStatus(`En direct · ${r.remoteParticipants.size} élève(s)`)

      if (role.teacher) {
        r.on(RoomEvent.ParticipantConnected, count).on(RoomEvent.ParticipantDisconnected, count)
          .on(RoomEvent.DataReceived, (_, who, __, topic) => { if (topic === 'hello' && who) send(who.identity) })
      } else {
        r.registerTextStreamHandler('board', (reader, info) => {
          if (info.identity !== 'prof') return
          const text = reader.readAll()
          queue = queue.then(async () => {
            const m = JSON.parse(await text) as Message
            Object.assign(known, m.add)
            if (m.full) synced = true
            const [cx, cy, w, h] = m.frame
            view.z = Math.min(innerWidth / w, innerHeight / h); view.x = innerWidth / 2 - cx * view.z; view.y = innerHeight / 2 - cy * view.z
            useBoard.setState({ strokes: m.ids.flatMap((i) => (known[i] ? [{ ...known[i], page: 0, layer: 0 }] : [])), page: 0, hidden: [], past: [], future: [], selected: null })
          }).catch(() => {})
        })
        r.on(RoomEvent.DataReceived, (data, who, _, topic) => { if (topic === 'laser' && who?.identity === 'prof') useBoard.setState({ laser: JSON.parse(decoder.decode(data)) }) })
          .on(RoomEvent.TrackSubscribed, (track) => { if (track.kind === Track.Kind.Audio) document.body.append(track.attach()) })
          .on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((e) => e.remove()))
          // le formateur est parti : on se déconnecte pour ne pas consommer de minutes
          .on(RoomEvent.ParticipantDisconnected, (p) => { if (p.identity === 'prof') { setStatus('Le cours est terminé'); r.disconnect() } })
      }
      await r.connect(url, token)
      if (over) return void r.disconnect()
      if (role.teacher) {
        await r.localParticipant.setMicrophoneEnabled(true).catch(() => window.alert('Micro inaccessible : les élèves ne vous entendront pas.'))
        let laser = '', time = 0
        stops.push(useBoard.subscribe((s) => {
          send()
          const now = JSON.stringify(s.laser)
          if (now !== laser && (!s.laser || Date.now() - time > 60)) {
            laser = now; time = Date.now()
            void r.localParticipant.publishData(encoder.encode(now), { topic: 'laser', reliable: !s.laser }).catch(() => {})
          }
        }))
        const timer = setInterval(() => send(), 500) // déplacement et zoom
        stops.push(() => clearInterval(timer))
        send(); count()
      } else {
        // redemande le tableau complet tant qu'il n'est pas arrivé
        const hello = () => {
          if (!synced && r.remoteParticipants.has('prof')) void r.localParticipant.publishData(encoder.encode('1'), { topic: 'hello', reliable: true }).catch(() => {})
          if (r.state === 'connected') setStatus(r.remoteParticipants.has('prof') ? 'En direct' : 'En attente du formateur…')
        }
        r.on(RoomEvent.ParticipantDisconnected, () => { synced = false })
        const timer = setInterval(hello, 1500)
        stops.push(() => clearInterval(timer))
        r.on(RoomEvent.Disconnected, () => clearInterval(timer))
        hello()
      }
    }
    start().catch((e) => setStatus(`Connexion impossible : ${e?.message ?? e}`))
    return () => {
      over = true
      stops.forEach((s) => s())
      void room.current?.disconnect()
      if (!role.teacher && saved) { Object.assign(view, before); useBoard.setState({ ...saved, strokes: [...saved.strokes], laser: null }) }
    }
  }, [])

  const bar = <div className="live">
    <span>{status}</span>
    {!role.teacher && muted && <button onClick={() => { void room.current?.startAudio(); setMuted(false) }}>🔊 Activer le son</button>}
    <button onClick={onClose}>{role.teacher ? 'Terminer' : 'Quitter'}</button>
  </div>
  return role.teacher ? bar : <div className="player">{bar}</div>
}
