// Two 30-second shorts for the judges: (A) proactive weather re-planning, (B) proactive meet-up planning.
import React from 'react'
import { AbsoluteFill, Audio, Img, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import geo from './europe.json'
import { C, Caption, Click, FONT, Fonts, Photo, Tag, fadeInOut, prog } from './kit'

type Scene = [number, (dur: number) => React.ReactNode]
const total = (s: Scene[]) => s.reduce((n, [d]) => n + d, 0)
const Reel: React.FC<{ scenes: Scene[] }> = ({ scenes }) => {
  const f = useCurrentFrame(), T = total(scenes)
  let at = 0
  return (
    <AbsoluteFill style={{ background: C.navy }}>
      <Fonts />
      <Audio src={staticFile('music-30.wav')} volume={interpolate(f, [T - 40, T], [0.95, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })} />
      {scenes.map(([dur, render], i) => { const from = at; at += dur; return <Sequence key={i} from={from} durationInFrames={dur}>{render(dur)}</Sequence> })}
    </AbsoluteFill>
  )
}
const pop = (f: number, at: number, fps: number) => spring({ frame: f - at, fps, config: { damping: 16, mass: 0.7 } })

/** Big place label in the top-left: "SWITZERLAND · 1 / 3". */
const PlaceTag: React.FC<{ place: string; n: string; dark?: boolean; kicker?: string }> = ({ place, n, dark, kicker }) => {
  const f = useCurrentFrame(), a = prog(f, 0, 10)
  return (
    <div style={{ position: 'absolute', left: 96, top: 54, fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 16, opacity: a, transform: `translateX(${(1 - a) * -30}px)` }}>
      <div style={{ background: C.gold, color: '#fff', fontWeight: 800, fontSize: 26, letterSpacing: '.12em', padding: '10px 20px', borderRadius: 8 }}>{place}</div>
      <div style={{ color: dark ? 'rgba(255,255,255,.7)' : C.muted, fontWeight: 700, fontSize: 24, letterSpacing: '.1em' }}>{n}</div>
      {kicker && <div style={{ color: dark ? '#fff' : C.navy, fontWeight: 700, fontSize: 24, letterSpacing: '.08em', marginLeft: 10 }}>{kicker}</div>}
    </div>
  )
}

/** A real agent screenshot on navy with a highlight box (fractions of the image) that draws in. */
const Shot: React.FC<{ src: string; w: number; ratio: number; dur: number; hl?: [number, number, number, number]; hlAt?: number; y?: number; zoom?: number }> = ({ src, w, ratio, dur, hl, hlAt = 20, y = 150, zoom = 1.06 }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), s = pop(f, 0, fps), h = prog(f, hlAt, hlAt + 10)
  const z = 1 + (zoom - 1) * prog(f, 0, dur)
  return (
    <div style={{ position: 'absolute', left: (1920 - w) / 2, top: y, width: w, height: w * ratio, borderRadius: 18, overflow: 'hidden', background: '#fff', boxShadow: '0 30px 90px rgba(0,0,0,.35)', opacity: Math.min(1, s), transform: `translateY(${(1 - s) * 50}px) scale(${z})` }}>
      <Img src={staticFile(src)} style={{ width: '100%', display: 'block' }} />
      {hl && <div style={{ position: 'absolute', left: `${hl[0]}%`, top: `${hl[1]}%`, width: `${hl[2]}%`, height: `${hl[3]}%`, border: `6px solid ${C.orange}`, borderRadius: 12, opacity: h, transform: `scale(${1.08 - 0.08 * h})`, boxShadow: `0 0 0 9999px rgba(22,40,75,${0.28 * h})` }} />}
    </div>
  )
}

/* ───────────── A · WEATHER ───────────── */

const Hook: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), n = pop(f, 10, fps)
  return (
    <AbsoluteFill style={{ background: '#000', fontFamily: FONT, opacity: interpolate(f, [dur - 8, dur], [1, 0], { extrapolateLeft: 'clamp' }) }}>
      <Img src={staticFile('photos/zermatt-fog-hikers-full.jpg')} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'brightness(.45)', transform: `scale(${1.04 + 0.05 * prog(f, 0, dur)})` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 140, textAlign: 'center', color: '#fff', fontSize: 30, letterSpacing: '.2em', fontWeight: 700, opacity: prog(f, 0, 8) }}>FRI 9 OCT · 22:15 · NOBODY ASKED</div>
      <div style={{ position: 'absolute', left: 460, top: 230, width: 1000, background: 'rgba(250,248,241,.97)', borderRadius: 30, padding: '30px 36px', boxShadow: '0 30px 80px rgba(0,0,0,.45)', opacity: Math.min(1, n), transform: `translateY(${(1 - n) * -140}px)` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 24, color: C.muted, fontWeight: 600 }}>
          <Img src={staticFile('cems-travel.svg')} style={{ height: 34 }} /><b style={{ color: C.navy }}>CEMS Travel agent</b><span style={{ marginLeft: 'auto' }}>now</span>
        </div>
        <div style={{ fontSize: 44, fontWeight: 800, color: C.navy, marginTop: 16, letterSpacing: '-.02em' }}>Tomorrow: rain in Interlaken.</div>
        <div style={{ fontSize: 44, fontWeight: 800, color: C.green, letterSpacing: '-.02em' }}>Zermatt is clear. Swap the days?</div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 150, textAlign: 'center', color: '#fff', fontSize: 92, fontWeight: 800, letterSpacing: '-.04em', opacity: prog(f, 34, 46), transform: `translateY(${(1 - prog(f, 34, 46)) * 30}px)` }}>
        The agent noticed <span style={{ color: '#F0D08C' }}>first.</span>
      </div>
    </AbsoluteFill>
  )
}

const OnStage: React.FC<{ dur: number; children: React.ReactNode; bg?: string }> = ({ dur, children, bg = C.navy }) => {
  const f = useCurrentFrame()
  return <AbsoluteFill style={{ background: bg, opacity: fadeInOut(f, dur, 6), fontFamily: FONT }}>{children}</AbsoluteFill>
}

/** Fog → Matterhorn wipe, fast. */
const Reveal: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), w = prog(f, 26, 50)
  return (
    <AbsoluteFill style={{ background: '#000', opacity: fadeInOut(f, dur, 6) }}>
      <AbsoluteFill style={{ display: 'flex', flexDirection: 'row' }}>
        {['photos/sw-fog-hikers.jpg', 'photos/sw-fog-fence.jpg'].map(s => <Img key={s} src={staticFile(s)} style={{ width: '50%', height: '100%', objectFit: 'cover' }} />)}
      </AbsoluteFill>
      <AbsoluteFill style={{ clipPath: `inset(0 ${100 - w * 100}% 0 0)`, display: 'flex', flexDirection: 'row' }}>
        {[['photos/sw-matterhorn-rays.jpg', '50% 35%'], ['photos/sw-matterhorn-clear.jpg', '50% 40%']].map(([s, o]) => <div key={s} style={{ width: '50%', height: '100%', overflow: 'hidden' }}><Img src={staticFile(s)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: o, transform: `scale(${1.02 + 0.05 * prog(f, 26, dur)})` }} /></div>)}
      </AbsoluteFill>
      <div style={{ position: 'absolute', left: `${w * 100}%`, top: 0, bottom: 0, width: 8, background: '#fff', opacity: w > 0 && w < 1 ? 1 : 0 }} />
      {f < 30 && <Tag text="12:30 · FOG" delay={0} top={60} right={1560} dark />}
      <Tag text="AFTER 16:00 · AS FORECAST" delay={50} top={60} right={80} />
    </AbsoluteFill>
  )
}

const BeforeAfter: React.FC<{ dur: number; before: string; after: string; delay?: number }> = ({ dur, before, after, delay = 18 }) => {
  const f = useCurrentFrame(), a = prog(f, delay, delay + 10), b = prog(f, delay + 14, delay + 24)
  return (
    <div style={{ position: 'absolute', right: 96, top: 54, display: 'flex', alignItems: 'center', gap: 14, fontFamily: FONT, fontSize: 28, fontWeight: 700 }}>
      <div style={{ opacity: a, color: 'rgba(255,255,255,.75)', textDecoration: b > 0.5 ? 'line-through' : 'none', background: 'rgba(255,255,255,.1)', padding: '10px 18px', borderRadius: 10 }}>{before}</div>
      <div style={{ opacity: b, color: '#F0D08C', fontSize: 34 }}>→</div>
      <div style={{ opacity: b, color: '#fff', background: C.green, padding: '10px 18px', borderRadius: 10, transform: `scale(${0.9 + 0.1 * b})` }}>{after}</div>
    </div>
  )
}

const EndCard: React.FC<{ dur: number; lines: [string, string]; sub: string; foot: string }> = ({ dur, lines, sub, foot }) => {
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: C.navy, color: '#fff', fontFamily: FONT, justifyContent: 'center', alignItems: 'center', textAlign: 'center', opacity: interpolate(f, [0, 8], [0, 1], { extrapolateRight: 'clamp' }) }}>
      {lines.map((l, i) => (
        <div key={l} style={{ fontSize: 96, fontWeight: 800, letterSpacing: '-.04em', color: i ? '#F0D08C' : '#fff', opacity: prog(f, 4 + i * 10, 16 + i * 10), transform: `translateY(${(1 - prog(f, 4 + i * 10, 16 + i * 10)) * 24}px)` }}>{l}</div>
      ))}
      <div style={{ fontSize: 34, marginTop: 26, color: 'rgba(255,255,255,.8)', opacity: prog(f, 22, 34) }}>{sub}</div>
      <Img src={staticFile('cems-travel-inverse.svg')} style={{ height: 64, marginTop: 50, opacity: prog(f, 28, 40) }} />
      <div style={{ position: 'absolute', bottom: 40, fontSize: 19, color: 'rgba(255,255,255,.55)', maxWidth: 1600, lineHeight: 1.5, opacity: prog(f, 30, 42) }}>{foot}</div>
    </AbsoluteFill>
  )
}

/** Plose result: Dolomite peaks, then the sunset from the same ridge. */
const Plose: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), x = prog(f, dur * 0.45, dur * 0.6)
  return (
    <AbsoluteFill style={{ background: '#000', opacity: fadeInOut(f, dur, 6) }}>
      <Img src={staticFile('photos/plose-peaks.jpg')} style={{ position: 'absolute', width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 60%', transform: `scale(${1.03 + 0.06 * prog(f, 0, dur)})` }} />
      <Img src={staticFile('photos/plose-sunset.jpg')} style={{ position: 'absolute', width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 55%', opacity: x, transform: `scale(${1.08 - 0.05 * prog(f, dur * 0.45, dur)})` }} />
      <PlaceTag place="DOLOMITES" n="2 / 3" dark />
      <Tag text={x < 0.5 ? 'PLOSE · PEAKS IN VIEW' : 'PLOSE · SUNSET'} delay={4} top={54} right={80} />
      <Caption kicker="PLOSE · AS FORECAST" text="0 mm rain. Peaks in view, all the way to sunset." dur={dur} dark delay={6} />
    </AbsoluteFill>
  )
}

/** Tenerife result: two night-sky frames side by side. */
const Stars: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: '#000', opacity: fadeInOut(f, dur, 6), display: 'flex', flexDirection: 'row' }}>
      {['photos/teide-milkyway.jpg', 'photos/teide-stars-trees.jpg'].map((s, i) => (
        <div key={s} style={{ width: '50%', height: '100%', overflow: 'hidden', opacity: prog(f, i * 10, i * 10 + 12) }}>
          <Img src={staticFile(s)} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'brightness(1.35) contrast(1.1)', transform: `scale(${1.04 + 0.06 * prog(f, 0, dur)})` }} />
        </div>
      ))}
      <PlaceTag place="TENERIFE" n="3 / 3" dark />
      <Caption kicker="TEIDE · THAT NIGHT" text="Zero cloud. The Milky Way, right on schedule." dur={dur} dark delay={8} />
    </AbsoluteFill>
  )
}

export const weatherScenes: Scene[] = [
  [66, d => <Hook dur={d} />],
  [72, d => <OnStage dur={d}>
    <Shot src="photos/crop-2215.png" w={1000} ratio={340 / 700} dur={d} y={210} hl={[62, 42, 34, 55]} hlAt={16} />
    <PlaceTag place="SWITZERLAND" n="1 / 3" dark />
    <Caption kicker="ONE TAP · DAYS SWAPPED" text="Zermatt: 0 mm rain, 7 h of sun. We moved it to Saturday." dur={d} dark delay={8} />
  </OnStage>],
  [48, d => <><Photo src="photos/sw-fog-hikers.jpg" dur={d} zoom={[1.0, 1.06]} fit="contain" /><PlaceTag place="SWITZERLAND" n="1 / 3" dark /><Caption kicker="SAT 12:30 · ZERMATT" text="Arrived in thick fog. Did we get it wrong?" dur={d} dark delay={4} /></>],
  [78, d => <OnStage dur={d}>
    <Shot src="photos/crop-1233.png" w={620} ratio={1030 / 830} dur={d} y={40} hl={[59.8, 35.9, 19.8, 45.6]} hlAt={14} zoom={1.03} />
    <PlaceTag place="SWITZERLAND" n="1 / 3" dark />
    <Caption kicker="12:33 · THE AGENT RE-CHECKS, HOUR BY HOUR" text="Mid-level cloud clears after 16:00. Stay." dur={d} dark delay={6} />
  </OnStage>],
  [108, d => <><Reveal dur={d} /><Caption kicker="16:10 · SUNNEGGA" text="Fog gone. The Matterhorn, exactly on time." dur={d} dark delay={48} /></>],
  [48, d => <><Photo src="photos/matterhorn-sunset-1915.jpg" dur={d} zoom={[1.0, 1.08]} origin="50% 30%" fit="contain" /><Caption kicker="19:15 · MID & HIGH CLOUD 0%" text="And the sunset window it picked." dur={d} dark delay={4} /></>],
  [96, d => <OnStage dur={d}>
    <Shot src="photos/crop-dolomites.png" w={1060} ratio={696 / 1152} dur={d} y={170} hl={[46.5, 35.7, 42.7, 39.5]} hlAt={22} />
    <PlaceTag place="DOLOMITES" n="2 / 3" dark />
    <BeforeAfter dur={d} before="Hide in town" after="Add Plose mountain" delay={40} />
    <Caption kicker="20:16 · THE AGENT CORRECTS ITSELF" text="New forecast: 0 mm rain, 37–41 km visibility. We went up." dur={d} dark delay={10} />
  </OnStage>],
  [84, d => <Plose dur={d} />],
  [96, d => <OnStage dur={d}>
    <Shot src="photos/crop-tenerife.png" w={1100} ratio={505 / 1180} dur={d} y={200} hl={[2.3, 43.2, 95.2, 18.6]} hlAt={22} />
    <PlaceTag place="TENERIFE" n="3 / 3" dark />
    <BeforeAfter dur={d} before="Any night" after="Book tonight’s tour" delay={40} />
    <Caption kicker="14:11 · BEST OF THREE NIGHTS" text="0% cloud on Teide and the darkest moon. We booked the stargazing tour." dur={d} dark delay={10} />
  </OnStage>],
  [84, d => <Stars dur={d} />],
  [120, d => <EndCard dur={d} lines={['3 trips. 3 changes.', 'Before we even asked.']} sub="CEMS Travel watches the weather, so your plan doesn't break." foot="Real trips and photos: Switzerland 8–12 Oct, the Dolomites and Tenerife (2026). Agent messages are real screenshots; times shown are local." />],
]
export const WEATHER_TOTAL = total(weatherScenes)
export const WeatherAha: React.FC = () => <Reel scenes={weatherScenes} />

/* ───────────── B · MEET-UP ───────────── */

const P = {
  zurich: [428.48, 431.19], vienna: [494.58, 419.02], barcelona: [364.97, 494.87], stgallen: [435.46, 430.31],
  venice: [456.26, 449.0], brixen: [453.01, 436.35],
} as const
type Pt = readonly number[]
type Route = { from: Pt; to: Pt; who?: string; mode: string; time?: string; start: number; bend: number; lx: number; ly: number; color?: string }
const ctrl = (a: Pt, b: Pt, bend: number) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [(a[0] + b[0]) / 2 - (dy / l) * bend, (a[1] + b[1]) / 2 + (dx / l) * bend] }
const qAt = (a: Pt, c: number[], b: Pt, t: number) => [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]]
const ICON: Record<string, string> = { Bus: '🚌', Flight: '✈︎', Train: '🚆' }

const Map: React.FC<{ routes: Route[]; dest: Pt; destName: string; destTime: string; destAt: number; highlight: string[]; destOff?: [number, number] }> = ({ routes, dest, destName, destTime, destAt, highlight, destOff = [30, -112] }) => {
  const f = useCurrentFrame()
  // Action sits in the right ~55% of the frame; the chat card covers the left.
  const vw = 295, vh = vw * 9 / 16
  const vb = [215, 373]
  const S = (p: Pt) => [((p[0] - vb[0]) / vw) * 1920, ((p[1] - vb[1]) / vh) * 1080]
  const [dx, dy] = S(dest), pulse = (f % 36) / 36, da = prog(f, destAt, destAt + 12)
  return (
    <AbsoluteFill style={{ background: '#E4EAEC' }}>
      <svg viewBox={`${vb[0]} ${vb[1]} ${vw} ${vh}`} width={1920} height={1080} style={{ position: 'absolute' }}>
        {(geo as any).shapes.map((s: { name: string; d: string }) => <path key={s.name} d={s.d} fill={highlight.includes(s.name) ? '#E8D9B5' : '#CBD6D8'} stroke="#FCFCF7" strokeWidth={vw / 900} />)}
        {routes.map((r, i) => {
          const c = ctrl(r.from, r.to, r.bend), t = prog(f, r.start, r.start + 40)
          return <path key={i} d={`M${r.from[0]},${r.from[1]} Q${c[0]},${c[1]} ${r.to[0]},${r.to[1]}`} fill="none" stroke={r.color ?? C.gold} strokeWidth={vw / 300} strokeDasharray={r.mode === 'Flight' ? undefined : undefined} pathLength={1} style={{ strokeDasharray: 1, strokeDashoffset: 1 - t }} strokeLinecap="round" />
        })}
      </svg>
      {routes.map((r, i) => {
        const c = ctrl(r.from, r.to, r.bend), t = prog(f, r.start, r.start + 40), [ox, oy] = S(r.from), [px, py] = S(qAt(r.from, c, r.to, t))
        const a = prog(f, r.start - 8, r.start + 4)
        return (
          <React.Fragment key={i}>
            <div style={{ position: 'absolute', left: ox - 9, top: oy - 9, width: 18, height: 18, borderRadius: 9, background: C.navy, opacity: a }} />
            <div style={{ position: 'absolute', left: ox + r.lx, top: oy + r.ly, opacity: a, transform: `translateY(${(1 - a) * 12}px)`, background: '#fff', borderRadius: 12, padding: '10px 18px', boxShadow: '0 8px 24px rgba(22,40,75,.18)', whiteSpace: 'nowrap', fontFamily: FONT }}>
              {r.who && <div style={{ fontSize: 28, fontWeight: 800, color: C.navy }}>{r.who}</div>}
              <div style={{ fontSize: 22, color: C.navy, fontWeight: 600 }}>{ICON[r.mode]} {r.mode}</div>
              {r.time && <div style={{ fontSize: 20, color: C.muted }}>{r.time}</div>}
            </div>
            {t > 0 && t < 1 && <div style={{ position: 'absolute', left: px - 12, top: py - 12, width: 24, height: 24, borderRadius: 12, background: C.gold, border: '4px solid #fff' }} />}
          </React.Fragment>
        )
      })}
      <div style={{ position: 'absolute', left: dx - 16, top: dy - 16, width: 32, height: 32, borderRadius: 16, background: C.orange, border: '5px solid #fff', boxShadow: `0 0 0 ${pulse * 30}px rgba(232,105,46,${0.4 * (1 - pulse)})` }} />
      <div style={{ position: 'absolute', left: dx + destOff[0], top: dy + destOff[1], opacity: da, transform: `scale(${0.85 + 0.15 * da})`, transformOrigin: 'left bottom', background: C.navy, color: '#fff', borderRadius: 14, padding: '12px 22px', fontFamily: FONT, boxShadow: '0 12px 30px rgba(22,40,75,.3)' }}>
        <div style={{ fontSize: 32, fontWeight: 800 }}>{destName}</div>
        <div style={{ fontSize: 24, color: '#F0D08C', fontWeight: 700 }}>{destTime}</div>
      </div>
    </AbsoluteFill>
  )
}

type Msg = { who: string; agent?: boolean; at: number; body: React.ReactNode }
const Chat: React.FC<{ title: string; msgs: Msg[] }> = ({ title, msgs }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), e = prog(f, 0, 12)
  return (
    <div style={{ position: 'absolute', left: 60, top: 140, width: 820, bottom: 60, borderRadius: 22, background: 'rgba(250,248,241,.97)', boxShadow: '0 30px 90px rgba(22,40,75,.28)', overflow: 'hidden', fontFamily: FONT, opacity: e, transform: `translateX(${(1 - e) * -60}px)` }}>
      <div style={{ background: C.navy, color: '#fff', padding: '18px 28px', display: 'flex', alignItems: 'center', gap: 16 }}>
        <Img src={staticFile('cems-travel-inverse.svg')} style={{ height: 32 }} />
        <div style={{ fontSize: 24, fontWeight: 700 }}>{title}</div>
      </div>
      <div style={{ padding: '22px 26px' }}>
        {msgs.map(m => {
          const s = pop(f, m.at, fps)
          if (f < m.at - 2) return null
          return (
            <div key={m.at} style={{ display: 'flex', justifyContent: m.agent ? 'flex-start' : 'flex-end', marginBottom: 16, opacity: Math.min(1, s), transform: `translateY(${(1 - s) * 22}px)` }}>
              <div style={{ maxWidth: 680 }}>
                <div style={{ fontSize: 18, color: m.agent ? C.goldInk : C.muted, fontWeight: 700, letterSpacing: m.agent ? '.1em' : 0, margin: '0 6px 5px', textAlign: m.agent ? 'left' : 'right' }}>{m.who}</div>
                <div style={{ fontSize: 27, lineHeight: 1.35, padding: '15px 20px', borderRadius: 18, color: C.navy, background: m.agent ? '#fff' : '#E3DFD3', borderLeft: m.agent ? `5px solid ${C.gold}` : undefined, boxShadow: '0 6px 20px rgba(22,40,75,.08)' }}>{m.body}</div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** A real ticket screenshot that pops onto the map as proof. */
const Proof: React.FC<{ src: string; w: number; x: number; y: number; at: number; label: string }> = ({ src, w, x, y, at, label }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), s = pop(f, at, fps)
  if (f < at - 2) return null
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: w, opacity: Math.min(1, s), transform: `translateY(${(1 - s) * 30}px) rotate(-2deg)`, fontFamily: FONT }}>
      <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '.12em', color: '#fff', background: C.green, display: 'inline-block', padding: '6px 14px', borderRadius: '8px 8px 0 0' }}>{label}</div>
      <div style={{ borderRadius: '0 12px 12px 12px', overflow: 'hidden', boxShadow: '0 16px 40px rgba(22,40,75,.3)', background: '#fff' }}><Img src={staticFile(src)} style={{ width: '100%', display: 'block' }} /></div>
    </div>
  )
}

const Split: React.FC<{ dur: number; place: string; n: string; kicker: string; children: React.ReactNode }> = ({ dur, place, n, kicker, children }) => {
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ opacity: fadeInOut(f, dur, 6), fontFamily: FONT }}>
      {children}
      <PlaceTag place={place} n={n} kicker={kicker} />
      <Tag text="RE-ENACTED ON CEMS TRAVEL" delay={8} top={54} right={60} dark />
    </AbsoluteFill>
  )
}

const MeetHook: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame()
  const dots: [Pt, string][] = [[P.vienna, 'Vienna'], [P.barcelona, 'Barcelona'], [P.stgallen, 'St. Gallen']]
  const vw = 320, vh = vw * 9 / 16, vb = [430 - vw / 2, 455 - vh / 2]
  const S = (p: Pt) => [((p[0] - vb[0]) / vw) * 1920, ((p[1] - vb[1]) / vh) * 1080]
  return (
    <AbsoluteFill style={{ background: '#E4EAEC', fontFamily: FONT, opacity: interpolate(f, [dur - 6, dur], [1, 0], { extrapolateLeft: 'clamp' }) }}>
      <svg viewBox={`${vb[0]} ${vb[1]} ${vw} ${vh}`} width={1920} height={1080} style={{ position: 'absolute' }}>
        {(geo as any).shapes.map((s: { name: string; d: string }) => <path key={s.name} d={s.d} fill="#CBD6D8" stroke="#FCFCF7" strokeWidth={vw / 900} />)}
      </svg>
      {dots.map(([p, name], i) => {
        const [x, y] = S(p), a = prog(f, 4 + i * 7, 12 + i * 7), pulse = ((f + i * 12) % 30) / 30
        return <React.Fragment key={name}>
          <div style={{ position: 'absolute', left: x - 14, top: y - 14, width: 28, height: 28, borderRadius: 14, background: C.orange, border: '5px solid #fff', opacity: a, boxShadow: `0 0 0 ${pulse * 26}px rgba(232,105,46,${0.4 * (1 - pulse)})` }} />
          <div style={{ position: 'absolute', left: x + 24, top: y + (name === 'St. Gallen' ? 4 : -50), fontSize: 30, fontWeight: 800, color: C.navy, opacity: a }}>{name}</div>
        </React.Fragment>
      })}
      <div style={{ position: 'absolute', left: 96, top: 90, opacity: prog(f, 10, 22), transform: `translateY(${(1 - prog(f, 10, 22)) * 20}px)` }}>
        <div style={{ fontSize: 100, fontWeight: 800, color: C.navy, letterSpacing: '-.04em', lineHeight: 1 }}>3 friends. 3 cities.</div>
        <div style={{ fontSize: 100, fontWeight: 800, color: C.orange, letterSpacing: '-.04em', lineHeight: 1.05 }}>Who leaves when?</div>
      </div>
    </AbsoluteFill>
  )
}

const b = (s: string) => <b style={{ color: C.navy }}>{s}</b>

const SwissPlan: React.FC<{ dur: number }> = ({ dur }) => (
  <Split dur={dur} place="SWITZERLAND" n="1 / 2" kicker="XING'S BUDGET SETS THE PLAN">
    <Map dest={P.zurich} destName="Zürich HB" destTime="Thu 8 Oct · meet ~10:00" destAt={150} highlight={['Switzerland']}
      routes={[
        { from: P.vienna, to: P.zurich, who: 'Xing', mode: 'Bus', time: 'Wed 23:15 → 09:35', start: 70, bend: -22, lx: -200, ly: -150 },
        { from: P.barcelona, to: P.zurich, who: 'Haowen', mode: 'Flight', time: 'VY6246 · 06:45 → 08:45', start: 160, bend: -26, lx: 30, ly: -120 },
        { from: P.stgallen, to: P.zurich, who: 'Zeming', mode: 'Train', time: 'Youth group day pass', start: 230, bend: -4, lx: 30, ly: 40 },
      ]} />
    <Chat title="Trip agent · Switzerland" msgs={[
      { who: 'Xing', at: 8, body: <>Class until Wednesday. The cheapest way is an overnight bus from Vienna, so I'll take that.</> },
      { who: 'CEMS AGENT', agent: true, at: 52, body: <>FlixBus {b('Wed 23:15 → Zürich 09:35')}. I'll build the meet-up around it: {b('Zürich HB, Thu ~10:00.')}</> },
      { who: 'CEMS AGENT', agent: true, at: 140, body: <>Haowen: {b('VY6246 Barcelona 06:45 → 08:45')}, 12 min train to HB.</> },
      { who: 'CEMS AGENT', agent: true, at: 214, body: <>Zeming: {b('youth group day pass')}, St. Gallen → Zürich HB in about an hour.</> },
    ]} />
    <Proof src="photos/crop-xing-bus.png" w={430} x={1440} y={610} at={290} label="BOOKED · XING" />
    <Proof src="photos/crop-haowen-flight.png" w={430} x={1180} y={830} at={302} label="BOOKED · HAOWEN" />
  </Split>
)

const DoloPlan: React.FC<{ dur: number }> = ({ dur }) => (
  <Split dur={dur} place="DOLOMITES" n="2 / 2" kicker="ZEMING'S BUS SETS THE PLAN">
    <Map dest={P.brixen} destName="Brixen Youth Hostel" destTime="Everyone meets ~21:00" destAt={240} highlight={['Italy']} destOff={[-420, -40]}
      routes={[
        { from: P.stgallen, to: P.brixen, who: 'Zeming', mode: 'Bus', time: '10:55 → 20:57 · ¥423', start: 96, bend: -10, lx: -300, ly: -130 },
        { from: P.barcelona, to: P.venice, who: 'Haowen', mode: 'Flight', time: 'Barcelona → Venice', start: 170, bend: 26, lx: 30, ly: -120 },
        { from: P.vienna, to: P.venice, who: 'Xing', mode: 'Flight', time: 'Vienna → Venice', start: 182, bend: 14, lx: -200, ly: -150 },
        { from: P.venice, to: P.brixen, mode: 'Train', time: 'Half a day in Venice', start: 222, bend: -8, lx: 30, ly: 10, color: C.green },
      ]} />
    <Chat title="Trip agent · Dolomites" msgs={[
      { who: 'CEMS AGENT', agent: true, at: 8, body: <>Zeming → Brixen: {b('direct FlixBus, 10:55 → 20:57')}, one change, ¥423. Or fly via Venice with more transfers.</> },
      { who: 'Zeming', at: 74, body: <>Bus. No airports.</> },
      { who: 'CEMS AGENT', agent: true, at: 110, body: <>Then Haowen and Xing {b('fly cheap to Venice')}, enjoy {b('half a day there')}, and take an evening train to Brixen. Everyone meets at {b('Brixen Youth Hostel, ~21:00')}.</> },
    ]} />
    <Proof src="photos/ticket-flixbus-stgallen-brixen.jpg" w={540} x={1310} y={760} at={60} label="FOUND · FASTEST" />
  </Split>
)

export const meetScenes: Scene[] = [
  [66, d => <MeetHook dur={d} />],
  [360, d => <SwissPlan dur={d} />],
  [354, d => <DoloPlan dur={d} />],
  [120, d => <EndCard dur={d} lines={['Cheapest or fastest,', 'it plans who leaves when.']} sub="One person's choice, and the agent fits everyone else around it." foot="Real trips: Switzerland 8–12 Oct and the Dolomites (2026). Tickets shown are the real bookings; the planning chats are re-enacted on CEMS Travel." />],
]
export const MEET_TOTAL = total(meetScenes)
export const MeetupPlan: React.FC = () => <Reel scenes={meetScenes} />

/* ───────────── C · MEET ALONG THE WAY (Iceland) ───────────── */

/** Real UI card with an optional swap to an "after" image, highlight box and click pulse (all in % of the image). */
const UiCard: React.FC<{ src: string; after?: string; swapAt?: number; w: number; ratio: number; x?: number; y: number; hl?: [number, number, number, number]; hlAt?: number; click?: [number, number, number] }> = ({ src, after, swapAt = 1e9, w, ratio, x, y, hl, hlAt = 16, click }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), s = pop(f, 0, fps), h = prog(f, hlAt, hlAt + 10)
  return (
    <div style={{ position: 'absolute', left: x ?? (1920 - w) / 2, top: y, width: w, height: w * ratio, borderRadius: 18, overflow: 'hidden', background: '#fff', boxShadow: '0 30px 90px rgba(0,0,0,.35)', opacity: Math.min(1, s), transform: `translateY(${(1 - s) * 50}px)` }}>
      <Img src={staticFile(f < swapAt || !after ? src : after)} style={{ width: '100%', display: 'block' }} />
      {hl && <div style={{ position: 'absolute', left: `${hl[0]}%`, top: `${hl[1]}%`, width: `${hl[2]}%`, height: `${hl[3]}%`, border: `5px solid ${C.orange}`, borderRadius: 12, opacity: h, transform: `scale(${1.06 - 0.06 * h})` }} />}
      {click && <Click x={click[0]} y={click[1]} at={click[2]} />}
    </div>
  )
}

const IceHook: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), n = pop(f, 8, fps)
  return (
    <AbsoluteFill style={{ background: '#000', fontFamily: FONT, opacity: interpolate(f, [dur - 6, dur], [1, 0], { extrapolateLeft: 'clamp' }) }}>
      <Img src={staticFile('photos/is-aurora-group.jpg')} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'brightness(.35) blur(10px)', transform: `scale(${1.05 + 0.04 * prog(f, 0, dur)})` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 130, textAlign: 'center', color: '#fff', fontSize: 30, letterSpacing: '.2em', fontWeight: 700, opacity: prog(f, 0, 8) }}>THU 5 NOV · REYKJAVÍK · TRAVELLING SOLO</div>
      <div style={{ position: 'absolute', left: 460, top: 220, width: 1000, background: 'rgba(250,248,241,.97)', borderRadius: 30, padding: '30px 36px', boxShadow: '0 30px 80px rgba(0,0,0,.45)', opacity: Math.min(1, n), transform: `translateY(${(1 - n) * -140}px)` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 24, color: C.muted, fontWeight: 600 }}>
          <Img src={staticFile('cems-travel.svg')} style={{ height: 34 }} /><b style={{ color: C.navy }}>CEMS Travel · Classmates nearby</b><span style={{ marginLeft: 'auto' }}>17:40</span>
        </div>
        <div style={{ fontSize: 40, fontWeight: 800, color: C.navy, marginTop: 16, letterSpacing: '-.02em', whiteSpace: 'nowrap' }}>Another CEMS group is in Reykjavík today: K同学</div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 150, textAlign: 'center', color: '#fff', fontSize: 92, fontWeight: 800, letterSpacing: '-.04em', opacity: prog(f, 30, 42), transform: `translateY(${(1 - prog(f, 30, 42)) * 30}px)` }}>
        Alone in Iceland? <span style={{ color: '#F0D08C' }}>Not for long.</span>
      </div>
    </AbsoluteFill>
  )
}

/** Zeming's private WeChat message to K同学 (re-enacted, WeChat-style bubbles). */
const WeChatDM: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig()
  const msgs = [
    { me: true, at: 8, text: 'Saw on CEMS you’re in Iceland too! Any plans tonight?' },
    { me: false, at: 36, text: 'Chasing the aurora tonight, we booked a tour. Join us?' },
    { me: true, at: 62, text: 'I’m in! 🙌' },
  ]
  return (
    <OnStage dur={dur} bg="#EDEDED">
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 110, background: '#F7F7F7', borderBottom: '1px solid #DADADA', display: 'grid', placeItems: 'center', fontSize: 38, fontWeight: 600, color: '#111' }}>K同学</div>
      <div style={{ position: 'absolute', left: 360, right: 360, top: 170 }}>
        {msgs.map(m => {
          const s = pop(f, m.at, fps)
          if (f < m.at - 2) return null
          return (
            <div key={m.at} style={{ display: 'flex', flexDirection: m.me ? 'row-reverse' : 'row', alignItems: 'flex-start', gap: 22, marginBottom: 30, opacity: Math.min(1, s), transform: `translateY(${(1 - s) * 22}px)` }}>
              <div style={{ width: 84, height: 84, borderRadius: 12, background: m.me ? C.navy : C.green, color: '#fff', display: 'grid', placeItems: 'center', fontSize: 34, fontWeight: 700, flex: 'none' }}>{m.me ? 'Z' : 'K'}</div>
              <div style={{ maxWidth: 820, fontSize: 40, lineHeight: 1.35, padding: '22px 28px', borderRadius: 14, background: m.me ? '#95EC69' : '#fff', color: '#111' }}>{m.text}</div>
            </div>
          )
        })}
      </div>
      <Tag text="PRIVATE CHAT · RE-ENACTED" delay={4} top={30} right={60} dark />
      <Caption kicker="THU 5 NOV · I MESSAGED THEM MYSELF" text="All I knew: they were in Iceland too." dur={dur} delay={14} />
    </OnStage>
  )
}

const Dinner: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: '#000', opacity: fadeInOut(f, dur, 6), display: 'flex', flexDirection: 'row' }}>
      <div style={{ width: '64%', height: '100%', overflow: 'hidden' }}><Img src={staticFile('photos/is-dinner-selfie.jpg')} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.03 + 0.05 * prog(f, 0, dur)})` }} /></div>
      <div style={{ width: '36%', height: '100%', overflow: 'hidden', opacity: prog(f, 8, 18) }}><Img src={staticFile('photos/is-dinner-table.jpg')} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.08 - 0.05 * prog(f, 0, dur)})` }} /></div>
      <Caption kicker="SUN 8 NOV · 21:00 · THE SLOT IT FOUND" text="Five of us, one dinner." dur={dur} dark delay={6} />
    </AbsoluteFill>
  )
}

export const meetAlongScenes: Scene[] = [
  [54, d => <IceHook dur={d} />],
  [66, d => <OnStage dur={d}>
    <UiCard src="ui/i1-card-nov5.png" w={1300} ratio={845 / 2360} y={150} hl={[1.2, 14, 50, 38]} hlAt={12} />
    <Caption kicker="CLASSMATES NEARBY · NO DETAILS SHARED" text="Just a name and a place: K同学 is in Reykjavík too." dur={d} dark delay={8} />
  </OnStage>],
  [90, d => <WeChatDM dur={d} />],
  [54, d => <><Photo src="photos/is-aurora-group.jpg" dur={d} zoom={[1.0, 1.07]} origin="50% 40%" /><Caption kicker="THU 5 NOV · THAT NIGHT" text="The aurora, together." dur={d} dark delay={6} /></>],
  [60, d => <OnStage dur={d}>
    <UiCard src="ui/i4-accepted-crop.png" w={780} ratio={1035 / 1010} y={36} hl={[5, 5, 30, 8.5]} hlAt={10} />
    <Caption kicker="BOTH SAID YES · PLANS MATCHED ON CEMS" text="Then we agreed to match our plans." dur={d} dark delay={6} />
  </OnStage>],
  [90, d => <OnStage dur={d}>
    <UiCard src="ui/i5-free-before.png" after="ui/i6-free-after.png" swapAt={56} w={1300} ratio={1220 / 2360} y={70} hl={[1.5, 56.2, 97, 10.6]} hlAt={12} click={[91, 61.5, 54]} />
    <Caption kicker="SAT 7 NOV · BOTH SCHEDULES, MATCHED" text="Free together: Sunday 21:00 in Reykjavík. Added." dur={d} dark delay={8} />
  </OnStage>],
  [42, d => <OnStage dur={d}>
    <UiCard src="photos/is-wechat-menu.png" w={500} ratio={1510 / 924} y={40} x={710} />
    <Caption kicker="REAL GROUP CHAT · 7 NOV" text="Menu: lamb hotpot + sour fish soup." dur={d} dark delay={4} />
  </OnStage>],
  [60, d => <Dinner dur={d} />],
  [42, d => <><Photo src="photos/is-snaefellsnes.jpg" dur={d} zoom={[1.0, 1.07]} origin="50% 50%" /><Caption kicker="MON 9 NOV · DAY TRIP WITH K同学" text="Snæfellsnes, together." dur={d} dark delay={4} /></>],
  [42, d => <EndCard dur={d} lines={['Travel solo.', 'Find your people.']} sub="See who's nearby. Match plans only when you both agree." foot="Real trip and photos, Iceland 5–9 Nov 2026. Cards recorded on CEMS Travel with this trip's data; the private chat is re-enacted, the group chat is real." />],
]
export const MEETALONG_TOTAL = total(meetAlongScenes)
export const MeetAlong: React.FC = () => <Reel scenes={meetAlongScenes} />
