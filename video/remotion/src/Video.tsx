import React from 'react'
import { AbsoluteFill, Audio, Img, interpolate, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig, spring } from 'remotion'
import { Browser, C, Caption, Card, Chapter, Click, FONT, Fonts, Note, Phone, Photo, Tag, fadeInOut, prog } from './kit'
import { MapScene } from './MapScene'
import { AgentChat, Email, GroupShare, Calendar, Accept } from './Collab'

const Title: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: '#000', opacity: interpolate(f, [dur - 10, dur], [1, 0], { extrapolateLeft: 'clamp' }) }}>
      <OffthreadVideo src={staticFile('clouds.mp4')} muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.05 + 0.05 * prog(f, 0, dur)})` }} />
      <AbsoluteFill style={{ background: 'linear-gradient(180deg,rgba(22,40,75,.25),rgba(22,40,75,.7))' }} />
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', fontFamily: FONT, color: '#fff', textAlign: 'center' }}>
        <Img src={staticFile('cems-travel-inverse.svg')} style={{ height: 70, opacity: prog(f, 6, 24), marginBottom: 34 }} />
        <div style={{ fontSize: 112, fontWeight: 700, letterSpacing: '-.04em', opacity: prog(f, 18, 38), transform: `translateY(${(1 - prog(f, 18, 38)) * 30}px)` }}>Three cities.</div>
        <div style={{ fontSize: 112, fontWeight: 700, letterSpacing: '-.04em', color: '#F0D08C', opacity: prog(f, 34, 54), transform: `translateY(${(1 - prog(f, 34, 54)) * 30}px)` }}>One Swiss trip.</div>
        <div style={{ fontSize: 32, marginTop: 30, opacity: prog(f, 60, 80), letterSpacing: '.04em' }}>How our AI travel teammate planned, adapted and remembered · 8–12 Oct 2026</div>
      </AbsoluteFill>
    </AbsoluteFill>
  )
}

const Stage: React.FC<{ children: React.ReactNode; dur: number; bg?: string }> = ({ children, dur, bg = C.stage }) => {
  const f = useCurrentFrame()
  return <AbsoluteFill style={{ background: bg, opacity: fadeInOut(f, dur, 8) }}>{children}</AbsoluteFill>
}

const Gear: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), swap = 55
  return (
    <Stage dur={dur}>
      <Card src={swap > f ? 'ui/d4-gear-before.png' : 'ui/d5-gear-after.png'} w={1400} x={260} y={70} dur={dur}>
        <Click x={4.7} y={58} at={swap - 4} />
      </Card>
      <Caption kicker="GROUP GEAR" text="Who brings what: Haowen the drone, Xing the camera, Zeming the poles." dur={dur} delay={10} />
    </Stage>
  )
}

const Alert: React.FC<{ dur: number }> = ({ dur }) => (
  <Stage dur={dur}>
    <Card src="ui/w1-alert-card.png" w={1240} x={340} y={90} dur={dur}>
      <Click x={17} y={76} at={dur - 30} />
    </Card>
    <Caption kicker="FRI 9 OCT · 22:15" text="The agent checks tomorrow: rain in Interlaken, sun in Zermatt." dur={dur} delay={12} />
  </Stage>
)

const RealChat: React.FC<{ dur: number; src: string; w: number; kicker: string; text: string }> = ({ dur, src, w, kicker, text }) => (
  <Stage dur={dur} bg={C.navy}>
    <Card src={src} w={w} x={(1920 - w) / 2} y={60} dur={dur} />
    <Caption kicker={kicker} text={text} dur={dur} dark delay={10} />
  </Stage>
)

const Hourly: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame()
  const rows: [string, string, string, string][] = [
    ['16:00', 'Mid-level cloud drops', 'The summit comes out', C.green],
    ['17:00', 'Rain chance drops to 0%', 'No umbrella for the walk down', C.navy],
    ['19:00–20:00', 'Mid & high cloud 0%', 'Clear upper sky for sunset', C.goldInk],
  ]
  return (
    <Stage dur={dur}>
      <Card src="ui/h2-hourly-card.png" w={600} x={150} y={38} dur={dur} />
      <div style={{ position: 'absolute', left: 840, top: 120, width: 960, fontFamily: FONT, opacity: prog(f, 16, 32) }}>
        <div style={{ fontSize: 24, letterSpacing: '.16em', fontWeight: 700, color: C.goldInk }}>SAT 10 OCT · 12:30 · ZERMATT</div>
        <div style={{ fontSize: 58, fontWeight: 700, color: C.navy, letterSpacing: '-.03em', lineHeight: 1.1, marginTop: 12 }}>Re-pulled on the spot, layer by layer.</div>
        {rows.map(([time, what, why, color], k) => (
          <div key={time} style={{ display: 'grid', gridTemplateColumns: '230px 1fr', borderTop: '2px solid #D9D6CB', padding: '24px 0', opacity: prog(f, 40 + k * 22, 56 + k * 22), transform: `translateX(${(1 - prog(f, 40 + k * 22, 56 + k * 22)) * 30}px)` }}>
            <strong style={{ fontSize: 38, color }}>{time}</strong>
            <div><div style={{ fontSize: 36, fontWeight: 600, color: C.navy }}>{what}</div><div style={{ fontSize: 28, color: C.muted, marginTop: 4 }}>{why}</div></div>
          </div>
        ))}
      </div>
    </Stage>
  )
}

const Wipe: React.FC<{ dur: number }> = ({ dur }) => {
  // Fog → Matterhorn reveal with a vertical wipe.
  const f = useCurrentFrame(), w = prog(f, 25, 55)
  return (
    <AbsoluteFill style={{ background: '#000', opacity: fadeInOut(f, dur, 8) }}>
      <AbsoluteFill style={{ display: 'flex', flexDirection: 'row' }}>
        {['photos/zermatt-fog-hikers-full.jpg', 'photos/zermatt-fog-fence-full.jpg'].map(s => <Img key={s} src={staticFile(s)} style={{ width: '50%', height: '100%', objectFit: 'cover' }} />)}
      </AbsoluteFill>
      <AbsoluteFill style={{ clipPath: `inset(0 ${100 - w * 100}% 0 0)`, display: 'flex', flexDirection: 'row' }}>
        {['photos/matterhorn-clouds-full.jpg', 'photos/matterhorn-clear-full.jpg'].map(s => <Img key={s} src={staticFile(s)} style={{ width: '50%', height: '100%', objectFit: 'cover', transform: `scale(${1.02 + 0.04 * prog(f, 25, dur)})` }} />)}
      </AbsoluteFill>
      <div style={{ position: 'absolute', left: `${w * 100}%`, top: 0, bottom: 0, width: 6, background: '#fff', opacity: w > 0 && w < 1 ? 1 : 0 }} />
      {f < 29 && <Tag text="BEFORE 4 PM · MID CLOUD ON THE PEAK" delay={4} top={60} right={1380} dark />}
      <Tag text="AFTER 4 PM · MID CLOUD DROPS" delay={55} top={60} right={80} />
    </AbsoluteFill>
  )
}

const Bubbles: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig()
  const msgs = [{ me: true, who: 'Zeming', text: 'Hi! Saw you’re in Grindelwald today. We’re heading up to First.', at: 8 }, { me: false, who: 'K同学', text: 'We’re at First too! Let’s meet at the top.', at: 32 }]
  return (
    <Stage dur={dur} bg={C.paper}>
      <div style={{ position: 'absolute', left: 560, top: 170, width: 800, fontFamily: FONT }}>
        {msgs.map(m => {
          const s = spring({ frame: f - m.at, fps, config: { damping: 16 } })
          return (
            <div key={m.at} style={{ display: 'flex', justifyContent: m.me ? 'flex-end' : 'flex-start', marginBottom: 34, opacity: Math.min(1, s), transform: `translateY(${(1 - s) * 30}px)` }}>
              <div style={{ maxWidth: 620 }}>
                <div style={{ fontSize: 22, color: C.muted, margin: '0 10px 8px', textAlign: m.me ? 'right' : 'left' }}>{m.who}</div>
                <div style={{ fontSize: 38, lineHeight: 1.3, padding: '24px 30px', borderRadius: 26, background: m.me ? C.navy : '#fff', color: m.me ? '#fff' : C.navy, boxShadow: '0 10px 30px rgba(22,40,75,.12)' }}>{m.text}</div>
              </div>
            </div>
          )
        })}
      </div>
      <Tag text="RE-ENACTED" delay={6} top={60} right={80} dark /><Note text="First used on our Iceland trip · replayed on the Swiss case for this demo" dur={dur} />
      <Caption kicker="WE USED THE NAMES TO REACH OUT" text="A quick message — and we went up together." dur={dur} delay={50} />
    </Stage>
  )
}

const Journals: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig()
  return (
    <Stage dur={dur} bg={C.paper}>
      {[1, 2, 3, 4, 5].map((d, i) => {
        const s = spring({ frame: f - 8 - i * 12, fps, config: { damping: 15 } })
        const spread = prog(f, 70, 110)
        const rot = (i - 2) * 7 * (1 - spread), x = 960 - 190 + (i - 2) * (120 + 240 * spread), y = 90 + Math.abs(i - 2) * 30 * (1 - spread)
        return <Img key={d} src={staticFile(`journals/day${d}.jpg`)} style={{ position: 'absolute', left: x, top: y + (1 - s) * 500, width: 380, borderRadius: 8, boxShadow: '0 20px 50px rgba(22,40,75,.25)', transform: `rotate(${rot}deg) scale(${0.9 + 0.1 * s})`, opacity: Math.min(1, s) }} />
      })}
      <Caption kicker="AFTER THE TRIP" text="Our photos became a journal for every day." dur={dur} delay={30} />
    </Stage>
  )
}

const Close: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: C.navy, color: '#fff', fontFamily: FONT, justifyContent: 'center', alignItems: 'center', textAlign: 'center', opacity: interpolate(f, [0, 12, dur - 20, dur], [0, 1, 1, 0]) }}>
      <Img src={staticFile('cems-travel-inverse.svg')} style={{ height: 90, opacity: prog(f, 6, 24) }} />
      {['Plan together.', 'Adapt on the way.', 'Remember it all.'].map((l, i) => (
        <div key={l} style={{ fontSize: 76, fontWeight: 700, letterSpacing: '-.03em', marginTop: i ? 4 : 50, color: i === 2 ? '#F0D08C' : '#fff', opacity: prog(f, 20 + i * 14, 34 + i * 14), transform: `translateY(${(1 - prog(f, 20 + i * 14, 34 + i * 14)) * 24}px)` }}>{l}</div>
      ))}
      <div style={{ position: 'absolute', bottom: 60, fontSize: 21, color: 'rgba(255,255,255,.65)', maxWidth: 1500, lineHeight: 1.5, opacity: prog(f, 60, 80) }}>
        Real trip, real photos, 8–12 Oct 2026. Interface recorded on CEMS Travel with this trip’s data. Weather: Open-Meteo archived forecast; journals use MeteoSwiss station references.
        <br />The classmates alert was built and first used on our Iceland trip; for this demo it is replayed on the Swiss case. The meetup at First was real.<br />The group-agent chat, emails and group chat are simulated; timetables are demo data.
      </div>
    </AbsoluteFill>
  )
}

type Scene = [number, (dur: number) => React.ReactNode]
const scenes: Scene[] = [
  [120, d => <Title dur={d} />],
  [50, d => <Chapter n="01" title="Plan together" sub="Before the trip · find a time, gather the group, design the route" dur={d} />],
  [330, d => <AgentChat dur={d} />],
  [90, d => <Email dur={d} />],
  [100, d => <GroupShare dur={d} />],
  [110, d => <Calendar dur={d} />],
  [105, d => <Accept dur={d} />],
  [165, d => <MapScene dur={d} />],
  [120, d => <><Browser src="ui/d2-itinerary-all.png" dur={d} from={[1, 0, 40]} to={[1.18, 0, 75]} /><Caption kicker="AI ITINERARY" text="The agent drafts a five-day route across Switzerland." dur={d} /></>],
  [105, d => <><Browser src="ui/d3-day-zermatt.png" dur={d} from={[1.05, 0, 60]} to={[1.2, 0, 85]} /><Caption kicker="EVERY STOP" text="Each stop with an intro, sources, timing and a map." dur={d} /></>],
  [120, d => <Gear dur={d} />],
  [70, d => <><Photo src="photos/lungern-umbrella-group.jpg" dur={d} origin="50% 30%" /><Caption kicker="DAY 1 · LUCERNE & LUNGERN" text="Rain from the first day." dur={d} dark /></>],
  [50, d => <Chapter n="02" title="Adapt on the way" sub="During the trip · weather-aware route changes" dur={d} />],
  [140, d => <Alert dur={d} />],
  [95, d => <RealChat dur={d} src="photos/agent-interlaken-vs-zermatt-2215.png" w={760} kicker="WHAT OUR AGENT TOLD US · 22:15" text="Why Zermatt is the right call: 0 mm rain, 7.1 h of sun." />],
  [105, d => <><Browser src="ui/w3-saved.png" dur={d} from={[1, 0, 0]} to={[1.08, 0, 15]} /><Caption kicker="ONE TAP · CONFIRMED" text="The agent swaps the two days: Zermatt moves to Saturday." dur={d} /></>],
  [200, d => <Hourly dur={d} />],
  [110, d => <RealChat dur={d} src="photos/agent-zermatt-cloud-layers-1233.png" w={820} kicker="WHAT OUR AGENT TOLD US · 12:33" text="Mid-level cloud falls after 16:00. Mid and high cloud hit 0% at 19:00–20:00." />],
  [105, d => <><Wipe dur={d} /><Caption kicker="SUNNEGGA · 10 OCT" text="Mid-level cloud dropped after 4 pm, and the summit came out." dur={d} dark delay={20} /></>],
  [75, d => <><Photo src="photos/matterhorn-rock-hero.jpg" dur={d} zoom={[1.0, 1.06]} origin="50% 60%" fit="contain" /><Caption kicker="16:10 · AS FORECAST" text="Nothing between us and the summit." dur={d} dark /></>],
  [90, d => <><Photo src="photos/matterhorn-sunset-1915.jpg" dur={d} zoom={[1.0, 1.06]} origin="50% 30%" fit="contain" /><Caption kicker="19:15 · MID & HIGH CLOUD 0%" text="The evening window the agent picked: last light on the Matterhorn." dur={d} dark /></>],
  [50, d => <Chapter n="03" title="Meet along the way" sub="Built and first used on our Iceland trip · replayed here on the Swiss case" dur={d} />],
  [125, d => <Stage dur={d}><Card src="ui/c1-classmates-card.png" w={1400} x={260} y={130} dur={d}><Click x={7.6} y={83} at={d - 30} /></Card><Tag text="NEW FEATURE · NOW LIVE" delay={20} /><Note text="First used on our Iceland trip · replayed on the Swiss case for this demo" dur={d} /><Caption kicker="MON 12 OCT · GRINDELWALD" text="Another CEMS group is here today: K同学 and S同学." dur={d} delay={12} /></Stage>],
  [75, d => <><Browser src="ui/c2-encounters.png" dur={d} from={[1, 0, 30]} to={[1.12, 0, 60]} /><Note text="First used on our Iceland trip · replayed on the Swiss case for this demo" dur={d} /><Caption kicker="PRIVACY FIRST" text="Contact details are shared only when both say yes." dur={d} /></>],
  [100, d => <Bubbles dur={d} />],
  [90, d => <><Photo src="photos/first-five-group.jpg" dur={d} origin="50% 40%" /><Caption kicker="FIRST · 12 OCT · 15:00 · THE MEETUP WAS REAL" text="Three became five." dur={d} dark /></>],
  [45, d => <Photo src="photos/first-bachalpsee-reflection.jpg" dur={d} zoom={[1.0, 1.08]} />],
  [50, d => <Chapter n="04" title="Remember it all" sub="After the trip · journals, ratings and memories" dur={d} />],
  [165, d => <Journals dur={d} />],
  [135, d => <Close dur={d} />],
]
export const TOTAL = scenes.reduce((s, [d]) => s + d, 0)

export const SwissTrip: React.FC = () => {
  let at = 0
  const f = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: C.navy }}>
      <Fonts />
      <Audio src={staticFile('music.wav')} volume={interpolate(f, [TOTAL - 60, TOTAL], [0.9, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })} />
      {scenes.map(([dur, render], i) => {
        const from = at; at += dur
        return <Sequence key={i} from={from} durationInFrames={dur}>{render(dur)}</Sequence>
      })}
    </AbsoluteFill>
  )
}
