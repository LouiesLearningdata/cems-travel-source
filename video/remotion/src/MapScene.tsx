import React from 'react'
import { AbsoluteFill, useCurrentFrame } from 'remotion'
import geo from './europe.json'
import { C, FONT, prog, fadeInOut } from './kit'

// Map-space coordinates (same projection as the site's Europe map; Swiss towns fitted from Barcelona/Lucerne/Vienna).
const P = { zurich: [428.48, 431.19], vienna: [494.58, 419.02], barcelona: [364.97, 494.87], stgallen: [435.46, 430.31] } as const
const routes = [
  { from: P.vienna, who: 'Xing', city: 'Vienna', mode: 'Bus', bend: -18, start: 12 },
  { from: P.barcelona, who: 'Haowen', city: 'Barcelona', mode: 'Flight', bend: -30, start: 22 },
  { from: P.stgallen, who: 'Zeming', city: 'St. Gallen', mode: 'Train', bend: -3, start: 32 },
]
const quad = (a: readonly number[], b: readonly number[], bend: number) => {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy)
  return { c: [mx - (dy / len) * bend, my + (dx / len) * bend] }
}
const at = (a: readonly number[], c: number[], b: readonly number[], t: number) => [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]]

export const MapScene: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame()
  // viewBox (16:9) eases from western/central Europe towards the Alps.
  const z = prog(f, 0, dur)
  const vw = 300 - 120 * z, vh = vw * 9 / 16, cx = 430 - 8 * z, cy = 448 - 10 * z
  const vb = [cx - vw / 2, cy - vh / 2, vw, vh]
  const toScreen = (p: readonly number[]) => [((p[0] - vb[0]) / vw) * 1920, ((p[1] - vb[1]) / vh) * 1080]
  const zs = toScreen(P.zurich)
  const pulse = (f % 40) / 40
  return (
    <AbsoluteFill style={{ background: '#E9EEF0', opacity: fadeInOut(f, dur, 10), fontFamily: FONT }}>
      <svg viewBox={vb.join(' ')} width={1920} height={1080} style={{ position: 'absolute' }}>
        {(geo as any).shapes.map((s: { name: string; d: string }) => (
          <path key={s.name} d={s.d} fill={s.name === 'Switzerland' ? '#E8D9B5' : '#CED9DA'} stroke="#FCFCF7" strokeWidth={vw / 900} />
        ))}
        {routes.map(r => {
          const { c } = quad(r.from, P.zurich, r.bend), t = prog(f, r.start, r.start + 55)
          const d = `M${r.from[0]},${r.from[1]} Q${c[0]},${c[1]} ${P.zurich[0]},${P.zurich[1]}`
          return <path key={r.who} d={d} fill="none" stroke={C.gold} strokeWidth={vw / 320} strokeDasharray="1" pathLength={1} strokeDashoffset={1 - t} strokeLinecap="round" />
        })}
      </svg>
      {routes.map(r => {
        const { c } = quad(r.from, P.zurich, r.bend), t = prog(f, r.start, r.start + 55)
        const [ox, oy] = toScreen(r.from), [px, py] = toScreen(at(r.from, c, P.zurich, t))
        const a = prog(f, r.start - 10, r.start + 4)
        const below = r.who === 'Zeming'
        return (
          <React.Fragment key={r.who}>
            <div style={{ position: 'absolute', left: ox - 9, top: oy - 9, width: 18, height: 18, borderRadius: 9, background: C.navy, opacity: a }} />
            <div style={{ position: 'absolute', left: Math.min(Math.max(ox + (below ? 70 : -20), 140), 1780), top: Math.min(Math.max(oy + (below ? 60 : -96), 200), 960), transform: below ? 'none' : 'translateX(-50%)', opacity: a, background: '#fff', borderRadius: 12, padding: '10px 18px', boxShadow: '0 8px 24px rgba(22,40,75,.18)', whiteSpace: 'nowrap' }}>
              <div style={{ fontSize: 28, fontWeight: 700, color: C.navy }}>{r.who}</div>
              <div style={{ fontSize: 20, color: C.muted }}>{r.city} · {r.mode}</div>
            </div>
            {t > 0 && t < 1 && <div style={{ position: 'absolute', left: px - 11, top: py - 11, width: 22, height: 22, borderRadius: 11, background: C.gold, border: '4px solid #fff' }} />}
          </React.Fragment>
        )
      })}
      <div style={{ position: 'absolute', left: zs[0] - 14, top: zs[1] - 14, width: 28, height: 28, borderRadius: 14, background: C.orange, border: '5px solid #fff', boxShadow: `0 0 0 ${pulse * 26}px rgba(232,105,46,${0.35 * (1 - pulse)})` }} />
      <div style={{ position: 'absolute', left: zs[0] - 190, top: zs[1] - 74, fontSize: 40, fontWeight: 700, color: C.navy, opacity: prog(f, 70, 85) }}>Zürich</div>
      <div style={{ position: 'absolute', left: 96, top: 80, opacity: prog(f, 4, 18) }}>
        <div style={{ fontSize: 24, letterSpacing: '.16em', fontWeight: 700, color: C.goldInk }}>AFTER EVERYONE ACCEPTED · THE AGENT PLANS THE MEET-UP</div>
        <div style={{ fontSize: 64, fontWeight: 700, color: C.navy, letterSpacing: '-.03em', marginTop: 6 }}>Who leaves from where, and how we meet in Zürich.</div>
      </div>
    </AbsoluteFill>
  )
}
