import { useEffect, useRef, useState } from 'react'
import type { Room } from 'livekit-client'
import { useBoard, type Stroke } from './store'
import { view } from './Board'

export type LiveRole = { teacher: boolean; key: string }
type Student = { id: string; name: string; hand: boolean; speaks: boolean }
type Message = { add: Record<number, Stroke>; ids: number[]; frame: number[]; full?: boolean }

async function call(body: object) {
  const { server } = await (await fetch('./live.json', { cache: 'no-store' })).json()
  if (!server) throw new Error('adresse du service absente de live.json')
  const r = await fetch(server, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body) })
  if (!r.ok) throw new Error(r.status === 403 ? 'mot de passe ou code refusé' : `service d’accès (${r.status})`)
  return r
}

export default function Live({ role, onClose }: { role: LiveRole; onClose: () => void }) {
  const [status, setStatus] = useState('Connexion…')
  const [name, setName] = useState(() => { try { return localStorage.getItem('prenom') ?? '' } catch { return '' } })
  const [joined, setJoined] = useState(role.teacher)
  const [muted, setMuted] = useState(false)
  const [hand, setHand] = useState(false)
  const [allowed, setAllowed] = useState(false)
  const [mic, setMic] = useState(false)
  const [open, setOpen] = useState(false)
  const [students, setStudents] = useState<Student[]>([])
  const hands = useRef(new Set<string>())
  const free = useRef(false)
  const refresh = useRef(() => {})

  const grant = async (id: string, allow: boolean) => {
    hands.current.delete(id); refresh.current()
    await call({ motDePasse: role.key, parole: { identite: id, autorise: allow } }).catch((e) => window.alert(e.message))
  }
  const everyone = (allow: boolean) => {
    free.current = allow; setOpen(allow); hands.current.clear()
    room.current?.remoteParticipants.forEach((p) => void grant(p.identity, allow))
  }
  const room = useRef<Room | null>(null)

  useEffect(() => {
    if (!joined) return
    let over = false
    const stops: (() => void)[] = []
    let saved: Pick<ReturnType<typeof useBoard.getState>, 'strokes' | 'page' | 'hidden' | 'past' | 'future'> | null = null
    const before = { ...view }
    const start = async () => {
      await new Promise((ok) => setTimeout(ok, 300)) // laisse le tableau local se charger
      const [{ Room, RoomEvent, Track }, { url, token }] = await Promise.all([import('livekit-client'), call(role.teacher ? { motDePasse: role.key } : { code: role.key, nom: name }).then((r) => r.json() as Promise<{ url: string; token: string }>)])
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
      const count = () => {
        setStatus(`En direct · ${r.remoteParticipants.size} élève(s)`)
        setStudents([...r.remoteParticipants.values()].map((p) => ({ id: p.identity, name: p.name || p.identity,
          hand: hands.current.has(p.identity), speaks: !!p.permissions?.canPublish })))
      }
      refresh.current = count
      // tout le monde entend les micros ouverts
      r.on(RoomEvent.TrackSubscribed, (track) => { if (track.kind === Track.Kind.Audio) document.body.append(track.attach()) })
        .on(RoomEvent.TrackUnsubscribed, (track) => { track.detach().forEach((e) => e.remove()); document.querySelectorAll('audio').forEach((a) => { if (!a.srcObject && !a.src) a.remove() }) })
        .on(RoomEvent.AudioPlaybackStatusChanged, () => setMuted(!r.canPlaybackAudio))

      if (role.teacher) {
        r.on(RoomEvent.ParticipantConnected, (p) => { count(); if (free.current) void grant(p.identity, true) })
          .on(RoomEvent.ParticipantDisconnected, (p) => { hands.current.delete(p.identity); count() })
          .on(RoomEvent.ParticipantPermissionsChanged, count)
          .on(RoomEvent.DataReceived, (data, who, __, topic) => {
            if (topic === 'hello' && who) send(who.identity)
            if (topic === 'hand' && who) { hands.current[decoder.decode(data) === '1' ? 'add' : 'delete'](who.identity); count() }
          })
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
          .on(RoomEvent.ParticipantPermissionsChanged, (_, p) => {
            if (p !== r.localParticipant) return
            const can = !!p.permissions?.canPublish
            setAllowed(can); setHand(false)
            if (!can) { setMic(false); void p.setMicrophoneEnabled(false).catch(() => {}) }
          })
          // le formateur est parti : on se déconnecte pour ne pas consommer de minutes
          .on(RoomEvent.ParticipantDisconnected, (p) => { if (p.identity === 'prof') { setStatus('Le cours est terminé'); r.disconnect() } })
      }
      await r.connect(url, token)
      void r.startAudio().catch(() => setMuted(true))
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
  }, [joined])

  const raise = () => {
    void room.current?.localParticipant.publishData(new TextEncoder().encode(hand ? '0' : '1'), { topic: 'hand', reliable: true })
    setHand(!hand)
  }
  const toggleMic = () => room.current?.localParticipant.setMicrophoneEnabled(!mic).then(() => setMic(!mic))
    .catch(() => window.alert('Micro inaccessible : autorisez-le dans le navigateur.'))
  const join = () => {
    if (!name.trim()) return
    try { localStorage.setItem('prenom', name.trim()) } catch { /* stockage indisponible */ }
    setJoined(true)
  }

  const bar = <div className="live">
    {!joined ? <>
      <input value={name} maxLength={24} placeholder="Votre prénom" aria-label="Votre prénom" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && join()} />
      <button onClick={join}>Rejoindre</button>
    </> : <span>{status}</span>}
    {muted && <button onClick={() => { void room.current?.startAudio(); setMuted(false) }}>🔊 Activer le son</button>}
    {!role.teacher && joined && (allowed
      ? <button aria-pressed={mic} onClick={toggleMic}>{mic ? '🎤 Couper mon micro' : '🎤 Parler'}</button>
      : <button aria-pressed={hand} onClick={raise}>{hand ? '✋ Baisser la main' : '✋ Lever la main'}</button>)}
    <button onClick={onClose}>{role.teacher ? 'Terminer' : 'Quitter'}</button>
    {role.teacher && <div className="people">
      <button onClick={() => everyone(!open)}>{open ? 'Couper tous les micros' : 'Micros libres'}</button>
      {students.filter((p) => p.hand || p.speaks).map((p) => <button key={p.id} onClick={() => grant(p.id, !p.speaks)}>
        {p.speaks ? `🎤 ${p.name} · retirer` : `✋ ${p.name} · donner la parole`}</button>)}
    </div>}
  </div>
  return role.teacher ? bar : <div className="player">{bar}</div>
}
