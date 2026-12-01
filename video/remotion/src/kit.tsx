import React from 'react'
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'

export const C = { navy: '#16284B', paper: '#FAF8F1', gold: '#C79235', goldInk: '#73521F', green: '#36715F', ink: '#16284B', muted: '#5C677B', orange: '#E8692E', stage: '#E9E6DC' }
export const FONT = '"DM Sans", "Noto SC", system-ui, sans-serif'

export const Fonts: React.FC = () => (
  <style>{`
    @font-face{font-family:"DM Sans";src:url(${staticFile('dm-sans.ttf')}) format("truetype");font-weight:100 1000}
    @font-face{font-family:"Noto SC";src:url(${staticFile('noto-sc.woff2')}) format("woff2")}
  `}</style>
)

const ease = Easing.bezier(0.33, 0, 0.2, 1)
/** 0→1 over [from,to] frames with an ease */
export const prog = (f: number, from: number, to: number) => interpolate(f, [from, to], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease })
export const fadeInOut = (f: number, dur: number, edge = 10) => interpolate(f, [0, edge, dur - edge, dur], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })

/** Lower-third caption: gold kicker + headline. */
export const Caption: React.FC<{ kicker?: string; text: string; dur: number; dark?: boolean; delay?: number; align?: 'left' | 'center' }> = ({ kicker, text, dur, dark, delay = 6, align = 'left' }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig()
  const s = spring({ frame: f - delay, fps, config: { damping: 200 } })
  const out = interpolate(f, [dur - 10, dur], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return (
    <div style={{ position: 'absolute', left: align === 'center' ? 0 : 96, right: align === 'center' ? 0 : undefined, bottom: 84, textAlign: align, opacity: s * out, transform: `translateY(${(1 - s) * 24}px)`, fontFamily: FONT }}>
      <div style={{ display: 'inline-block', textAlign: 'left', background: dark ? 'rgba(22,40,75,.82)' : 'rgba(250,248,241,.94)', padding: '20px 30px 22px', borderRadius: 14, borderLeft: `6px solid ${C.gold}`, maxWidth: 1250, boxShadow: '0 10px 40px rgba(0,0,0,.18)' }}>
        {kicker && <div style={{ fontSize: 21, letterSpacing: '.16em', fontWeight: 700, color: dark ? '#E8C47A' : C.goldInk, marginBottom: 6 }}>{kicker}</div>}
        <div style={{ fontSize: 42, fontWeight: 600, letterSpacing: '-.02em', color: dark ? '#fff' : C.ink, lineHeight: 1.18 }}>{text}</div>
      </div>
    </div>
  )
}

/** Chapter title card on paper. */
export const Chapter: React.FC<{ n: string; title: string; sub: string; dur: number }> = ({ n, title, sub, dur }) => {
  const f = useCurrentFrame()
  const a = prog(f, 0, 14), o = fadeInOut(f, dur, 8)
  return (
    <AbsoluteFill style={{ background: C.paper, fontFamily: FONT, justifyContent: 'center', paddingLeft: 180, opacity: o }}>
      <div style={{ fontSize: 30, letterSpacing: '.2em', color: C.gold, fontWeight: 700, transform: `translateX(${(1 - a) * -40}px)` }}>{n}</div>
      <div style={{ fontSize: 108, fontWeight: 700, color: C.navy, letterSpacing: '-.04em', marginTop: 8, transform: `translateX(${(1 - a) * -60}px)`, opacity: a }}>{title}</div>
      <div style={{ width: 160 * a, height: 6, background: C.gold, margin: '26px 0 22px' }} />
      <div style={{ fontSize: 38, color: C.muted, opacity: prog(f, 8, 22) }}>{sub}</div>
    </AbsoluteFill>
  )
}

/** A desktop screenshot inside a browser frame on the paper stage, with slow zoom/pan from→to (scale, x%, y%). */
export const Browser: React.FC<{ src: string; dur: number; from?: [number, number, number]; to?: [number, number, number]; children?: React.ReactNode }> = ({ src, dur, from = [1, 50, 0], to = [1.06, 50, 10], children }) => {
  const f = useCurrentFrame(), p = prog(f, 0, dur)
  const s = from[0] + (to[0] - from[0]) * p, x = from[1] + (to[1] - from[1]) * p, y = from[2] + (to[2] - from[2]) * p
  const enter = prog(f, 0, 14)
  return (
    <AbsoluteFill style={{ background: C.stage, opacity: fadeInOut(f, dur, 8) }}>
      <div style={{ position: 'absolute', left: 120, top: 70, width: 1680, height: 1050 - 60, borderRadius: 18, overflow: 'hidden', background: '#fff', boxShadow: '0 30px 80px rgba(22,40,75,.22)', transform: `translateY(${(1 - enter) * 30}px)` }}>
        <div style={{ height: 44, background: '#EFEDE6', display: 'flex', alignItems: 'center', gap: 9, paddingLeft: 18, borderBottom: '1px solid #DFDFD8' }}>
          {['#E46E5E', '#E8B54A', '#6CB46C'].map(c => <div key={c} style={{ width: 14, height: 14, borderRadius: 7, background: c }} />)}
          <div style={{ marginLeft: 22, background: '#fff', borderRadius: 8, padding: '5px 18px', fontFamily: FONT, fontSize: 17, color: C.muted, width: 520 }}>cems-travel · Switzerland with friends</div>
        </div>
        <div style={{ position: 'absolute', top: 44, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
          <Img src={staticFile(src)} style={{ width: '100%', transformOrigin: `${x}% ${y}%`, transform: `scale(${s})` }} />
          {children}
        </div>
      </div>
    </AbsoluteFill>
  )
}

/** Phone frame with a screenshot that can scroll (translate as % of image height). */
export const Phone: React.FC<{ src: string; scrollFrom?: number; scrollTo?: number; dur: number; x?: number }> = ({ src, scrollFrom = 0, scrollTo = 0, dur, x = 660 }) => {
  const f = useCurrentFrame(), p = prog(f, 12, dur - 20)
  const enter = prog(f, 0, 16)
  return (
    <div style={{ position: 'absolute', left: x, top: 40 + (1 - enter) * 60, width: 470, height: 1000, borderRadius: 64, background: C.navy, padding: 16, boxShadow: '0 30px 90px rgba(22,40,75,.35)', opacity: enter }}>
      <div style={{ width: '100%', height: '100%', borderRadius: 50, overflow: 'hidden', background: C.paper, position: 'relative' }}>
        <Img src={staticFile(src)} style={{ width: '100%', transform: `translateY(${-(scrollFrom + (scrollTo - scrollFrom) * p)}%)` }} />
      </div>
    </div>
  )
}

/** Full-bleed photo with Ken Burns. */
export const Photo: React.FC<{ src: string; dur: number; zoom?: [number, number]; origin?: string; fit?: 'cover' | 'contain'; bg?: string }> = ({ src, dur, zoom = [1.04, 1.14], origin = '50% 50%', fit = 'cover', bg = '#000' }) => {
  const f = useCurrentFrame()
  const s = zoom[0] + (zoom[1] - zoom[0]) * prog(f, 0, dur)
  return (
    <AbsoluteFill style={{ background: bg, opacity: fadeInOut(f, dur, 8) }}>
      {fit === 'contain' && <Img src={staticFile(src)} style={{ position: 'absolute', width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(40px) brightness(.7)', transform: 'scale(1.2)' }} />}
      <Img src={staticFile(src)} style={{ position: 'absolute', width: '100%', height: '100%', objectFit: fit, transform: `scale(${s})`, transformOrigin: origin }} />
    </AbsoluteFill>
  )
}

/** A card (element screenshot) floating on the stage, scaled to width w. */
export const Card: React.FC<{ src: string; w: number; x: number; y: number; delay?: number; dur: number; tilt?: number; children?: React.ReactNode }> = ({ src, w, x, y, delay = 0, dur, tilt = 0, children }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig()
  const s = spring({ frame: f - delay, fps, config: { damping: 18, mass: 0.8 } })
  const out = interpolate(f, [dur - 8, dur], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: w, opacity: Math.min(1, s) * out, transform: `translateY(${(1 - s) * 40}px) scale(${0.96 + 0.04 * s}) rotate(${tilt}deg)`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 24px 70px rgba(22,40,75,.22)', background: '#fff' }}>
      <Img src={staticFile(src)} style={{ width: '100%', display: 'block' }} />
      {children}
    </div>
  )
}

/** Click pulse at (x%, y%) of its parent, starting at frame `at`. */
export const Click: React.FC<{ x: number; y: number; at: number }> = ({ x, y, at }) => {
  const f = useCurrentFrame()
  if (f < at - 18) return null
  const move = prog(f, at - 18, at), ring = prog(f, at, at + 16)
  return (
    <div style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', width: 70 * ring + 10, height: 70 * ring + 10, left: -(35 * ring + 5), top: -(35 * ring + 5), borderRadius: '50%', border: `4px solid ${C.gold}`, opacity: 1 - ring }} />
      <svg width="34" height="40" viewBox="0 0 24 28" style={{ position: 'absolute', left: -4 + (1 - move) * 60, top: -2 + (1 - move) * 50 }}>
        <path d="M2 2 L2 22 L8 17 L12 26 L16 24 L12 15 L20 15 Z" fill="#fff" stroke={C.navy} strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

/** Small corner tag, e.g. "New feature · now live". */
export const Tag: React.FC<{ text: string; delay?: number; top?: number; right?: number; dark?: boolean }> = ({ text, delay = 10, top = 60, right = 80, dark }) => {
  const f = useCurrentFrame(), a = prog(f, delay, delay + 12)
  return <div style={{ position: 'absolute', top, right, opacity: a, transform: `translateY(${(1 - a) * -12}px)`, fontFamily: FONT, background: dark ? 'rgba(22,40,75,.85)' : C.gold, color: '#fff', fontWeight: 700, fontSize: 22, letterSpacing: '.08em', padding: '10px 20px', borderRadius: 30 }}>{text}</div>
}

/** Persistent disclosure strip at the top of a scene. */
export const Note: React.FC<{ text: string; dur: number; dark?: boolean }> = ({ text, dur, dark }) => {
  const f = useCurrentFrame(), a = prog(f, 6, 18) * interpolate(f, [dur - 10, dur], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return <div style={{ position: 'absolute', left: 96, top: 46, opacity: a, fontFamily: FONT, fontSize: 24, color: dark ? '#fff' : C.navy, background: dark ? 'rgba(22,40,75,.82)' : 'rgba(255,255,255,.92)', border: `2px solid ${C.gold}`, borderRadius: 30, padding: '10px 22px' }}>{text}</div>
}
