// 30-second vertical recap of the Swiss trip (8–12 Oct 2026), styled after the Swiss Journal posters.
// Cuts sit on the beat of public/music-30.wav (122 bpm). Edit SHOTS / DAYS below to change content.
import React from 'react'
import {
  AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, interpolate, spring, staticFile,
  useCurrentFrame, useVideoConfig, Easing,
} from 'remotion'

const FPS = 30
const BEAT = (60 / 122) * FPS // 14.75 frames
const b2f = (b: number) => Math.round(b * BEAT)
const useL = () => { const { width, height } = useVideoConfig(); return width > height }

const INK = '#1E3B2C'
const PAPER = '#F2EDE1'
const TAG = '#EFE6D2'
const RED = '#C8102E'
const SERIF = '"JournalSerif", Georgia, serif'
const HAND = '"JournalHand", "Bradley Hand", cursive'

const Fonts = () => <style>{`
  @font-face{font-family:"JournalHand";src:url(${staticFile('recap/hand.ttf')})}
  @font-face{font-family:"JournalSerif";src:url(${staticFile('recap/serif-bold.ttf')});font-weight:700}
  @font-face{font-family:"JournalSerif";src:url(${staticFile('recap/serif.ttf')});font-weight:400}
`}</style>

type Shot = {
  src: string; video?: boolean; portrait?: boolean
  label: string; note: string; beats: number
  rot?: number; focus?: string; sticker?: string; pushIn?: boolean
}
type Day = {
  n: string; date: string; title: string; place: string; weather: string; temp: string; icon: 'rain' | 'cloud' | 'fog'
  shots: Shot[]
}

const DAYS: Day[] = [
  {
    n: '01', date: '08 OCT', title: 'Lakes, clouds & rain', place: 'Zürich → Rigi → Lungern', weather: 'Rain & low cloud', temp: '9–17°C', icon: 'rain',
    shots: [
      { src: 'IMG_1968.mp4', video: true, label: 'LAKE LUCERNE / 13:21', note: 'Forecast: rain. We went anyway.', beats: 2, rot: -2 },
      { src: 'IMG_1979.mp4', video: true, label: 'LAKE LUCERNE / 14:19', note: 'Clouds hugging the hills.', beats: 2, rot: 2.5 },
      { src: 'IMG_2027.mp4', video: true, label: 'LUNGERN / 17:28', note: 'One umbrella, three of us.', beats: 3, rot: -1.5 },
    ],
  },
  {
    n: '02', date: '09 OCT', title: 'Villages & mountain trains', place: 'Lauterbrunnen → Mürren → Grindelwald', weather: 'Sun & low cloud', temp: '9–14°C', icon: 'cloud',
    shots: [
      { src: 'd2-lauterbrunnen.jpg', portrait: true, label: 'LAUTERBRUNNEN / 11:24', note: 'Waterfall valley, first stop.', beats: 2, rot: 2, focus: '50% 60%' },
      { src: 'd2-cows.jpg', portrait: true, label: 'MÜRREN / 13:37', note: 'The locals. Unbothered.', beats: 2, rot: -2.5, focus: '50% 85%', pushIn: true },
      { src: 'IMG_2140.mp4', video: true, label: 'GIMMELWALD / 14:28', note: 'Walked down from Mürren.', beats: 2, rot: 1.5 },
      { src: 'd2-scheidegg.jpg', label: 'KLEINE SCHEIDEGG / 17:11', note: 'View: 100% fog.', beats: 2, rot: -1.5 },
    ],
  },
  {
    n: '03', date: '10 OCT', title: 'Sunnegga & the Matterhorn', place: 'Interlaken → Zermatt → Sunnegga', weather: 'Sun, cloud & trail fog', temp: '4–12°C', icon: 'fog',
    shots: [
      { src: 'd3-hike.jpg', portrait: true, label: 'SUNNEGGA HIKE / 14:59', note: 'Up into the fog…', beats: 2, rot: -2, focus: '50% 55%' },
      { src: 'IMG_2191.mp4', video: true, label: 'ABOVE THE CLOUDS / 15:16', note: '…and out above it.', beats: 2, rot: 2, sticker: '+1 FRIEND  a solo road-tripper gave us a ride' },
      { src: 'd3-matterhorn-view.jpg', portrait: true, label: 'MATTERHORN VIEW / 16:24', note: 'There it is.', beats: 2, rot: -1.5, pushIn: true },
      { src: 'd3-phone.jpg', portrait: true, label: 'ZERMATT / 17:35', note: 'Postcard vs. today: it wore a hat.', beats: 2, rot: 2.5 },
      { src: 'd3-sunset.jpg', portrait: true, label: 'ZERMATT SUNSET / 19:15', note: 'Sunset shoot #1.', beats: 2, rot: -2 },
    ],
  },
  {
    n: '04', date: '11 OCT', title: 'Lake Brienz & dusk', place: 'Brienz → Zermatt', weather: 'Sun & cloud', temp: '1–11°C', icon: 'cloud',
    shots: [
      { src: 'IMG_2277.mp4', video: true, label: 'LAKE BRIENZ / 11:25', note: 'Turquoise water, windy hair.', beats: 2, rot: 1.5 },
      { src: 'd4-church.jpg', portrait: true, label: 'ZERMATT / 18:09', note: 'Church spire vs. Matterhorn.', beats: 2, rot: -2 },
      { src: 'd4-night-group.jpg', label: 'ZERMATT AT NIGHT / 19:32', note: 'Sunset shoot #2. Still smiling.', beats: 2, rot: 2 },
    ],
  },
  {
    n: '05', date: '12 OCT', title: 'Sunrise, First & home', place: 'Zermatt → First → Zürich', weather: 'Early fog, then sun', temp: '2–12°C', icon: 'fog',
    shots: [
      { src: 'd5-fog.jpg', portrait: true, label: 'ZERMATT / 07:06', note: 'Sunrise? Where’s the mountain?', beats: 2, rot: -2 },
      { src: 'd5-golden.jpg', portrait: true, label: 'MATTERHORN / 08:25', note: 'Worth the wait.', beats: 2, rot: 2, pushIn: true },
      { src: 'd5-first-group.jpg', label: 'FIRST / 15:00', note: 'Bumped into CEMS classmates!', beats: 2, rot: -1.5, focus: '50% 40%' },
      { src: 'd5-gondola.jpg', label: 'FIRST GONDOLA / 16:10', note: 'Last ride down. Next: Zürich.', beats: 2, rot: 1.5 },
    ],
  },
]

const INTRO_BEATS = 4
const TITLE_BEATS = 2
const OUTRO_BEATS = 8
const dayBeats = (d: Day) => TITLE_BEATS + d.shots.reduce((s, x) => s + x.beats, 0)
const TOTAL_BEATS = INTRO_BEATS + DAYS.reduce((s, d) => s + dayBeats(d), 0) + OUTRO_BEATS
export const RECAP_TOTAL = b2f(TOTAL_BEATS)

// ——— small pieces ———
const Paper: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: PAPER }}>
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 30% 20%, rgba(255,255,255,.55), transparent 60%), radial-gradient(ellipse at 80% 90%, rgba(150,120,70,.10), transparent 55%)',
    }} />
    <Mountains />
    {children}
  </AbsoluteFill>
)

const Mountains: React.FC<{ opacity?: number }> = ({ opacity = 0.16 }) => {
  const L = useL()
  return (
  <svg width={L ? 1920 : 1080} height={L ? 356 : 200} viewBox="0 0 1080 200" style={{ position: 'absolute', left: 0, top: L ? 760 : 1640, opacity }}>
    <path d="M0 170 L120 90 L180 130 L290 40 L380 120 L450 80 L560 150 L660 60 L720 100 L800 30 L900 120 L980 80 L1080 140" fill="none" stroke={INK} strokeWidth={3} strokeLinejoin="round" />
    <path d="M290 40 L310 70 L330 62 L350 90 M800 30 L820 62 L842 55 L860 84 M660 60 L676 84" fill="none" stroke={INK} strokeWidth={2} />
    {[60, 210, 520, 940, 1010].map((x, i) => <path key={i} d={`M${x} 190 L${x + 14} 150 L${x + 28} 190 Z M${x + 4} 172 L${x + 14} 140 L${x + 24} 172 Z`} fill={INK} />)}
  </svg>
  )
}

const WeatherIcon: React.FC<{ kind: Day['icon']; size?: number }> = ({ kind, size = 74 }) => {
  const f = useCurrentFrame()
  return (
    <svg width={size} height={size} viewBox="0 0 100 100">
      {kind !== 'rain' && <g>
        <circle cx={64} cy={36} r={16} fill="#F2B632" />
        {[...Array(8)].map((_, i) => { const a = (i / 8) * Math.PI * 2 + f / 40; return <line key={i} x1={64 + Math.cos(a) * 22} y1={36 + Math.sin(a) * 22} x2={64 + Math.cos(a) * 30} y2={36 + Math.sin(a) * 30} stroke="#F2B632" strokeWidth={4} strokeLinecap="round" /> })}
      </g>}
      <path d="M22 72 Q14 72 14 62 Q14 50 28 50 Q32 36 48 38 Q60 40 62 52 Q76 50 78 62 Q80 72 68 72 Z" fill="#fff" stroke={INK} strokeWidth={3} />
      {kind === 'rain' && [26, 42, 58].map((x, i) => { const o = ((f * 2 + i * 9) % 24); return <line key={i} x1={x} y1={78 + o * 0.6} x2={x - 3} y2={86 + o * 0.6} stroke="#4A7BA7" strokeWidth={4} strokeLinecap="round" opacity={1 - o / 24} /> })}
      {kind === 'fog' && [80, 90].map((y, i) => <line key={i} x1={20 + i * 8} y1={y} x2={78 - i * 4} y2={y} stroke={INK} strokeWidth={3} strokeLinecap="round" opacity={0.5} />)}
    </svg>
  )
}

const RouteBar: React.FC<{ active: number }> = ({ active }) => {
  const f = useCurrentFrame()
  const p = spring({ frame: f, fps: FPS, config: { damping: 18 } })
  const L = useL()
  const x0 = L ? 110 : 140, x1 = L ? 590 : 940, step = (x1 - x0) / 4
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: L ? 950 : 1770 }}>
      <svg width={L ? 700 : 1080} height={110}>
        <line x1={x0} y1={30} x2={x1} y2={30} stroke={INK} strokeWidth={3} strokeDasharray="2 10" strokeLinecap="round" opacity={0.5} />
        <line x1={x0} y1={30} x2={x0 + step * (active - 1 + p) - (p < 1 ? step : 0) * 0} y2={30} stroke={INK} strokeWidth={5} strokeLinecap="round" />
        {[0, 1, 2, 3, 4].map(i => {
          const on = i <= active
          const cur = i === active
          return <g key={i}>
            <circle cx={x0 + step * i} cy={30} r={cur ? 15 + 3 * Math.sin(f / 5) : 11} fill={on ? INK : PAPER} stroke={INK} strokeWidth={3} />
            <text x={x0 + step * i} y={80} textAnchor="middle" fontFamily={SERIF} fontWeight={700} fontSize={24} fill={INK} opacity={cur ? 1 : 0.45} letterSpacing={2}>{`DAY 0${i + 1}`}</text>
          </g>
        })}
      </svg>
    </div>
  )
}

const Header: React.FC<{ day: Day }> = ({ day }) => {
  const L = useL()
  return (
  <div style={{ position: 'absolute', left: L ? 90 : 64, right: L ? 1220 : 64, top: L ? 90 : 70 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 18, fontFamily: SERIF, fontWeight: 700, color: INK, fontSize: 30, letterSpacing: '.22em' }}>
      SWISS JOURNAL / DAY {day.n}
      <div style={{ flex: 1, height: 2, background: INK, opacity: 0.6 }} />
    </div>
    <div style={{ fontFamily: SERIF, fontWeight: 700, color: INK, fontSize: L ? 72 : 68, letterSpacing: '-.02em', lineHeight: 1.05, marginTop: L ? 22 : 12 }}>{day.title}</div>
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, marginTop: L ? 22 : 14, fontFamily: SERIF, color: INK, fontSize: 28 }}>
      <WeatherIcon kind={day.icon} size={58} />
      <span style={{ fontWeight: 700, letterSpacing: '.08em' }}>{day.date} 2026</span>
      {!L && <span style={{ opacity: 0.4 }}>|</span>}
      <span>{day.weather} · {day.temp}</span>
    </div>
  </div>
  )
}

const Tape: React.FC<{ x: string; rot: number }> = ({ x, rot }) => (
  <div style={{ position: 'absolute', top: -26, left: x, width: 150, height: 46, background: 'rgba(230,214,178,.82)', transform: `rotate(${rot}deg)`, boxShadow: '0 1px 3px rgba(0,0,0,.12)' }} />
)

const PhotoCard: React.FC<{ shot: Shot; dur: number; under?: number }> = ({ shot, dur, under = 0 }) => {
  const f = useCurrentFrame()
  const enter = spring({ frame: f, fps: FPS, config: { damping: 14, stiffness: 140, mass: 0.7 } })
  const L = useL()
  const w = L ? (shot.portrait ? 600 : 1040) : (shot.portrait ? 780 : 940)
  const h = L ? (shot.portrait ? 800 : 780) : (shot.portrait ? 1040 : 705)
  const top = L ? (1080 - h) / 2 - 10 : 330 + (1080 - h) / 2 + (shot.portrait ? 0 : -20)
  const cx = L ? 1290 : 540
  const rot = (shot.rot ?? 0) + (1 - enter) * 9
  const y = (1 - enter) * -160
  const zoom = interpolate(f, [0, dur + 30], shot.pushIn ? [1.0, 1.14] : [1.06, 1.0], { extrapolateRight: 'clamp' })
  const dim = under > 0 ? 0.25 : 0
  const media = shot.video
    ? <OffthreadVideo src={staticFile('recap/' + shot.src)} muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})` }} />
    : <Img src={staticFile('recap/' + shot.src)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: shot.focus ?? '50% 50%', transform: `scale(${zoom})` }} />
  return (
    <div style={{
      position: 'absolute', left: cx - w / 2 - 18, top: top - 18, width: w + 36, padding: 18, paddingBottom: 18,
      background: '#FFFDF7', boxShadow: '0 18px 40px rgba(40,30,10,.28), 0 2px 6px rgba(0,0,0,.15)',
      transform: `translateY(${y}px) rotate(${rot}deg)`, opacity: Math.min(1, enter * 2),
    }}>
      <Tape x="42%" rot={-3 + (shot.rot ?? 0)} />
      <div style={{ width: w, height: h, overflow: 'hidden', position: 'relative', background: '#ccc' }}>
        {media}
        <AbsoluteFill style={{ background: `rgba(242,237,225,${dim})` }} />
      </div>
      {under === 0 && <div style={{
        position: 'absolute', left: 44, bottom: 44, background: TAG, padding: '10px 20px', fontFamily: SERIF, fontWeight: 700, fontSize: 28, letterSpacing: '.06em', color: INK,
        boxShadow: '0 2px 5px rgba(0,0,0,.2)', transform: `rotate(${-(shot.rot ?? 0) * 0.5}deg)`,
        opacity: interpolate(f, [6, 12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
      }}>{shot.label}</div>}
    </div>
  )
}

const Note: React.FC<{ text: string }> = ({ text }) => {
  const f = useCurrentFrame()
  const L = useL()
  const chars = Math.floor(interpolate(f, [2, 2 + Math.min(12, text.length * 0.35)], [0, text.length], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }))
  return (
    <div style={{ position: 'absolute', left: L ? 90 : 60, right: L ? 1260 : 60, top: L ? 560 : 1598, textAlign: L ? 'left' : 'center', fontFamily: HAND, fontSize: L ? 66 : 62, lineHeight: 1.2, color: INK, transform: 'rotate(-1.5deg)' }}>
      {text.slice(0, chars)}
      <span style={{ opacity: 0 }}>{text.slice(chars)}</span>
    </div>
  )
}

const Sticker: React.FC<{ text: string }> = ({ text }) => {
  const f = useCurrentFrame()
  const s = spring({ frame: f - 8, fps: FPS, config: { damping: 9, stiffness: 160 } })
  const [big, ...rest] = text.split('  ')
  const L = useL()
  return (
    <div style={{
      position: 'absolute', right: L ? 30 : 40, top: L ? 40 : 360, width: 330, padding: '18px 22px', background: '#FCE07A', color: INK,
      transform: `rotate(${6}deg) scale(${s})`, boxShadow: '0 8px 20px rgba(0,0,0,.25)', textAlign: 'center',
    }}>
      <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 46, letterSpacing: '.04em' }}>{big}</div>
      <div style={{ fontFamily: HAND, fontSize: 32, lineHeight: 1.15, marginTop: 4 }}>{rest.join(' ')}</div>
    </div>
  )
}

const DayTitle: React.FC<{ day: Day; dur: number }> = ({ day, dur }) => {
  const f = useCurrentFrame()
  const a = spring({ frame: f, fps: FPS, config: { damping: 15 } })
  const out = interpolate(f, [dur - 5, dur], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: out }}>
      <div style={{ fontFamily: SERIF, fontWeight: 700, color: INK, fontSize: 34, letterSpacing: '.3em', opacity: a }}>{day.date} 2026</div>
      <div style={{ fontFamily: SERIF, fontWeight: 700, color: INK, fontSize: 250, lineHeight: 1, letterSpacing: '-.04em', transform: `scale(${0.6 + 0.4 * a})`, opacity: a }}>
        <span style={{ fontSize: 90, letterSpacing: '.1em', verticalAlign: 'middle' }}>DAY </span>{day.n}
      </div>
      <div style={{ fontFamily: HAND, color: INK, fontSize: 64, marginTop: 10, opacity: interpolate(f, [5, 12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) }}>{day.place}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 34, fontFamily: SERIF, fontSize: 32, color: INK, opacity: a }}>
        <WeatherIcon kind={day.icon} size={90} /> {day.weather} · {day.temp}
      </div>
    </AbsoluteFill>
  )
}

const DayScene: React.FC<{ day: Day; index: number }> = ({ day, index }) => {
  const titleDur = b2f(TITLE_BEATS)
  let cursor = TITLE_BEATS
  const starts = day.shots.map(s => { const st = cursor; cursor += s.beats; return st })
  const f = useCurrentFrame()
  const headerIn = interpolate(f, [titleDur - 2, titleDur + 6], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return (
    <Paper>
      <Sequence durationInFrames={titleDur}><DayTitle day={day} dur={titleDur} /></Sequence>
      <div style={{ opacity: headerIn, transform: `translateY(${(1 - headerIn) * -20}px)` }}><Header day={day} /></div>
      {day.shots.map((s, i) => {
        const from = b2f(starts[i])
        const end = b2f(cursor)
        const nextFrom = i + 1 < day.shots.length ? b2f(starts[i + 1]) : end
        return (
          <Sequence key={s.src} from={from} durationInFrames={end - from}>
            <StackedCard shot={s} ownDur={nextFrom - from} />
          </Sequence>
        )
      })}
      {day.shots.map((s, i) => {
        const from = b2f(starts[i])
        const to = i + 1 < day.shots.length ? b2f(starts[i + 1]) : b2f(cursor)
        return <Sequence key={'n' + s.src} from={from} durationInFrames={to - from}>
          <Note text={s.note} />
          {s.sticker && <Sticker text={s.sticker} />}
        </Sequence>
      })}
      <RouteBar active={index} />
    </Paper>
  )
}

// a card stays on the pile (dimmed, no label) after the next one lands on top
const StackedCard: React.FC<{ shot: Shot; ownDur: number }> = ({ shot, ownDur }) => {
  const f = useCurrentFrame()
  return <PhotoCard shot={shot} dur={ownDur} under={f >= ownDur + 4 ? 1 : 0} />
}

// ——— intro & outro ———
const STOPS: [string, number, number][] = [
  ['Zürich', 640, 820], ['St. Gallen', 820, 760], ['Rigi', 600, 990], ['Lucerne', 450, 930], ['Lungern', 400, 1090],
  ['Interlaken', 300, 1200], ['Mürren', 200, 1350], ['Grindelwald', 430, 1330], ['Zermatt', 270, 1600], ['Brienz', 520, 1170], ['First', 600, 1420],
]
const ROUTE = [0, 1, 2, 3, 4, 5, 6, 7, 5, 8, 9, 8, 10] // then a curved return First → Zürich
const SEG = ROUTE.slice(1).map((r, i) => Math.hypot(STOPS[r][1] - STOPS[ROUTE[i]][1], STOPS[r][2] - STOPS[ROUTE[i]][2]))
const SEG_TOTAL = SEG.reduce((a, b) => a + b, 0)
const reachedAt = (k: number) => SEG.slice(0, k).reduce((a, b) => a + b, 0) / SEG_TOTAL // fraction of main route when stop k is reached
const MAIN_END = 0.86

const Intro: React.FC = () => {
  const f = useCurrentFrame()
  const dur = b2f(INTRO_BEATS)
  const draw = interpolate(f, [4, dur - 6], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.quad) })
  const pts = ROUTE.map(i => STOPS[i])
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[1]} ${p[2]}`).join(' ')
  const mainDraw = Math.min(1, draw / MAIN_END)
  const backDraw = interpolate(draw, [MAIN_END, 1], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const back = `M${STOPS[10][1]} ${STOPS[10][2]} Q 980 1080 ${STOPS[0][1]} ${STOPS[0][2]}`
  const t = spring({ frame: f, fps: FPS, config: { damping: 14 } })
  const out = interpolate(f, [dur - 4, dur], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const L = useL()
  return (
    <Paper>
      <AbsoluteFill style={{ opacity: out }}>
        <div style={{ position: 'absolute', top: L ? 250 : 120, left: L ? 120 : 0, right: L ? undefined : 0, textAlign: L ? 'left' : 'center', transform: `translateY(${(1 - t) * -40}px)`, opacity: t }}>
          <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 34, letterSpacing: '.35em', color: INK }}>08 – 12 OCTOBER 2026</div>
          <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: L ? 170 : 150, letterSpacing: '-.03em', color: INK, lineHeight: 1, marginTop: L ? 16 : 0 }}>Swiss<br />Journal</div>
          <div style={{ fontFamily: HAND, fontSize: 50, color: INK, marginTop: 14 }}>5 days · 15 stops ·{L ? <br /> : ' '}1 Matterhorn obsession</div>
        </div>
        <svg width={L ? 1920 : 1080} height={L ? 1080 : 1920} style={{ position: 'absolute', left: 0, top: 0 }}>
          <g transform={L ? 'translate(980 -560) scale(0.88)' : undefined}>
          <path d={d} fill="none" stroke={INK} strokeWidth={6} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - mainDraw} strokeLinecap="round" strokeLinejoin="round" />
          <path d={back} fill="none" stroke={INK} strokeWidth={5} opacity={0.6} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - backDraw} strokeLinecap="round" />
          {STOPS.map(([name, x, y], i) => {
            const seen = reachedAt(ROUTE.findIndex(r => r === i))
            const o = interpolate(mainDraw, [seen - 0.05, seen + 0.001], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
            return <g key={name} opacity={o}>
              <circle cx={x} cy={y} r={13} fill={i === 8 ? RED : INK} stroke={PAPER} strokeWidth={4} />
              <text x={i === 6 || i === 0 ? x - 22 : x + 22} y={y + 10} textAnchor={i === 6 || i === 0 ? 'end' : 'start'} fontFamily={HAND} fontSize={38} fill={INK}>{name}</text>
            </g>
          })}
          </g>
        </svg>
        <div style={{ position: 'absolute', ...(L ? { left: 130, top: 820 } : { right: 90, top: 1300 }), width: 96, height: 96, background: RED, transform: `rotate(8deg) scale(${t})`, boxShadow: '0 4px 10px rgba(0,0,0,.25)' }}>
          <div style={{ position: 'absolute', left: 38, top: 18, width: 20, height: 60, background: '#fff' }} />
          <div style={{ position: 'absolute', left: 18, top: 38, width: 60, height: 20, background: '#fff' }} />
        </div>
      </AbsoluteFill>
    </Paper>
  )
}

const STATS: [string, string][] = [['5', 'days'], ['15', 'stops'], ['3', 'Matterhorn shoots'], ['1', 'road-trip friend'], ['2', 'CEMS classmates met']]

const Outro: React.FC = () => {
  const f = useCurrentFrame()
  const dur = b2f(OUTRO_BEATS)
  const split = b2f(4)
  const zoom = interpolate(f, [0, split + 10], [1.12, 1.0], { extrapolateRight: 'clamp' })
  const lakeOut = interpolate(f, [split - 4, split + 4], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const fadeEnd = interpolate(f, [dur - 12, dur], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const L = useL()
  return (
    <AbsoluteFill style={{ background: PAPER, opacity: fadeEnd }}>
      {/* part 1: the lake + trip in numbers */}
      <AbsoluteFill style={{ opacity: lakeOut }}>
        <Img src={staticFile('recap/d5-bachalpsee.jpg')} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '55% 50%', transform: `scale(${zoom})` }} />
        <AbsoluteFill style={{ background: L ? 'linear-gradient(90deg, rgba(10,25,40,.72) 0%, rgba(10,25,40,.35) 40%, rgba(10,25,40,0) 65%)' : 'linear-gradient(180deg, rgba(10,25,40,.55) 0%, rgba(10,25,40,.05) 45%, rgba(10,25,40,.6) 100%)' }} />
        <div style={{ position: 'absolute', top: L ? 150 : 150, left: L ? 120 : 0, right: L ? undefined : 0, textAlign: L ? 'left' : 'center', fontFamily: SERIF, fontWeight: 700, color: '#fff', fontSize: 40, letterSpacing: '.3em' }}>THE TRIP IN NUMBERS</div>
        <div style={{ position: 'absolute', top: L ? 260 : 1060, left: L ? 40 : 80, right: 80 }}>
          {STATS.map(([n, label], i) => {
            const s = spring({ frame: f - 4 - i * 5, fps: FPS, config: { damping: 14 } })
            return <div key={label} style={{ display: 'flex', alignItems: 'baseline', gap: 26, color: '#fff', opacity: s, transform: `translateX(${(1 - s) * -60}px)`, marginBottom: 10 }}>
              <span style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 104, width: 120, textAlign: 'right' }}>{n}</span>
              <span style={{ fontFamily: HAND, fontSize: 60 }}>{label}</span>
            </div>
          })}
        </div>
      </AbsoluteFill>
      {/* part 2: the five journal pages fan out */}
      <Sequence from={split}>
        <Fan />
      </Sequence>
    </AbsoluteFill>
  )
}

const Fan: React.FC = () => {
  const f = useCurrentFrame()
  const cards = [1, 2, 3, 4, 5]
  const t = spring({ frame: f - 10, fps: FPS, config: { damping: 14 } })
  const L = useL()
  const cx = L ? 1340 : 540, top0 = L ? 210 : 480
  return (
    <Paper>
      {cards.map((n, i) => {
        const s = spring({ frame: f - i * 3, fps: FPS, config: { damping: 13, stiffness: 120 } })
        const ang = (i - 2) * 9 * s
        const x = (i - 2) * 108 * s
        return <div key={n} style={{
          position: 'absolute', left: cx - 170 + x, top: top0 + Math.abs(i - 2) * 30 * s, width: 340, height: 604,
          transform: `rotate(${ang}deg)`, transformOrigin: '50% 120%', boxShadow: '0 14px 30px rgba(0,0,0,.3)', background: '#fff', padding: 8,
        }}>
          <Img src={staticFile(`journals/day${n}.jpg`)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      })}
      <div style={{ position: 'absolute', top: L ? 330 : 170, left: L ? 120 : 0, right: L ? undefined : 0, textAlign: L ? 'left' : 'center', fontFamily: SERIF, fontWeight: 700, color: INK, fontSize: 34, letterSpacing: '.3em', opacity: t }}>SWISS JOURNAL · 5 DAYS</div>
      <div style={{ position: 'absolute', top: L ? 400 : 1310, left: L ? 120 : 0, right: L ? undefined : 0, textAlign: L ? 'left' : 'center', opacity: t, transform: `translateY(${(1 - t) * 30}px)` }}>
        <div style={{ fontFamily: SERIF, fontWeight: 700, color: INK, fontSize: L ? 84 : 92, lineHeight: 1.05, letterSpacing: '-.02em' }}>Until next time,<br />Switzerland.</div>
        <div style={{ fontFamily: HAND, color: INK, fontSize: 52, marginTop: 22 }}>See you on the next trail.</div>
      </div>
    </Paper>
  )
}

export const SwissRecap: React.FC = () => {
  const { durationInFrames } = useVideoConfig()
  let cursor = INTRO_BEATS
  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <Fonts />
      <Audio src={staticFile('music-30.wav')} volume={f => interpolate(f, [durationInFrames - 30, durationInFrames], [0.9, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })} />
      <Sequence durationInFrames={b2f(INTRO_BEATS)}><Intro /></Sequence>
      {DAYS.map((d, i) => {
        const from = b2f(cursor); cursor += dayBeats(d)
        return <Sequence key={d.n} from={from} durationInFrames={b2f(cursor) - from}><DayScene day={d} index={i} /></Sequence>
      })}
      <Sequence from={b2f(cursor)}><Outro /></Sequence>
    </AbsoluteFill>
  )
}
