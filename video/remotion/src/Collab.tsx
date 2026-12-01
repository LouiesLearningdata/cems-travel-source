import React from 'react'
import { AbsoluteFill, Img, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { C, Caption, Card, Click, FONT, Tag, fadeInOut, prog } from './kit'

const Stage: React.FC<{ dur: number; bg?: string; children: React.ReactNode }> = ({ dur, bg = C.stage, children }) => {
  const f = useCurrentFrame()
  return <AbsoluteFill style={{ background: bg, opacity: fadeInOut(f, dur, 8), fontFamily: FONT }}>{children}</AbsoluteFill>
}
const pop = (f: number, at: number, fps: number) => spring({ frame: f - at, fps, config: { damping: 18 } })
const Check: React.FC<{ on: boolean }> = ({ on }) => (
  <span style={{ display: 'inline-grid', placeItems: 'center', width: 28, height: 28, borderRadius: 14, background: on ? C.green : '#D9D6CB', color: '#fff', fontSize: 18, fontWeight: 700, marginRight: 14, flex: 'none' }}>{on ? '✓' : '·'}</span>
)

/** Haowen asks the group agent; tool steps tick; recommendation card; Post & email. Simulated in the site's assistant style. */
export const AgentChat: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig()
  const steps = [
    ['Read 3 timetables from the group calendar', 25],
    ['Searched: Switzerland in October · season, crowds, mountain railways', 40],
    ['Compared 5 Octobers of weather in Interlaken (Open-Meteo, 2021–25)', 55],
    ['Found a window when all three are free: Thu 8 – Mon 12 Oct', 70],
  ] as const
  const reply = 90, clickAt = 250, done = 266
  // keep the newest content in view
  const scroll = Math.max(0, prog(f, reply + 40, reply + 90) * 300 + prog(f, done - 10, done + 20) * 150)
  return (
    <Stage dur={dur}>
      <div style={{ position: 'absolute', left: 360, top: 40, width: 1200, height: 1000, borderRadius: 22, overflow: 'hidden', background: C.paper, boxShadow: '0 30px 90px rgba(22,40,75,.25)' }}>
        <div style={{ background: C.navy, color: '#fff', padding: '26px 36px', display: 'flex', alignItems: 'center', gap: 18 }}>
          <Img src={staticFile('cems-travel-inverse.svg')} style={{ height: 40 }} />
          <div><div style={{ fontSize: 30, fontWeight: 700 }}>Group agent</div><div style={{ fontSize: 20, opacity: .75 }}>CEMS 瑞士小队 · Haowen, Zeming, Xing</div></div>
        </div>
        <div style={{ position: 'absolute', top: 96, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
        <div style={{ padding: '30px 40px', transform: `translateY(${-scroll}px)` }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', opacity: pop(f, 6, fps) }}>
            <div style={{ maxWidth: 820 }}>
              <div style={{ fontSize: 20, color: C.muted, textAlign: 'right', marginBottom: 6 }}>Haowen</div>
              <div style={{ background: '#E9E6DC', borderRadius: 18, padding: '20px 26px', fontSize: 30, lineHeight: 1.35, color: C.navy }}>I want to go to Switzerland with Zeming and Xing. Check our three timetables, the weather and the best season: when in October should we go?</div>
            </div>
          </div>
          <div style={{ marginTop: 26 }}>
            {steps.map(([text, at]) => (
              <div key={text} style={{ display: 'flex', alignItems: 'center', fontSize: 24, color: C.navy, margin: '10px 0', opacity: prog(f, at - 12, at - 4) }}><Check on={f >= at} />{text}</div>
            ))}
          </div>
          <div style={{ marginTop: 22, background: '#fff', borderRadius: 18, border: '1px solid #DFDFD8', borderLeft: `6px solid ${C.gold}`, padding: '24px 30px', opacity: prog(f, reply, reply + 14), transform: `translateY(${(1 - prog(f, reply, reply + 14)) * 20}px)` }}>
            <div style={{ fontSize: 20, letterSpacing: '.14em', fontWeight: 700, color: C.goldInk }}>RECOMMENDATION</div>
            <div style={{ fontSize: 44, fontWeight: 700, color: C.navy, margin: '6px 0 14px', letterSpacing: '-.02em' }}>Go Thu 8 – Mon 12 October.</div>
            {[
              ['All three of you are free', 'No classes 8–12 Oct; 13–16 Oct is exam week.', reply + 20],
              ['Driest mid-October window', '2.6 mm rain a day on average, vs 5.4 mm in 1–7 Oct.', reply + 34],
              ['Early autumn', 'Autumn colours, quieter than summer, mountain railways still running.', reply + 48],
            ].map(([h, d, at]) => (
              <div key={h as string} style={{ display: 'flex', gap: 16, padding: '12px 0', borderTop: '1px solid #EEECE5', opacity: prog(f, at as number, (at as number) + 12) }}>
                <span style={{ color: C.green, fontSize: 28, fontWeight: 700 }}>✓</span>
                <div><div style={{ fontSize: 28, fontWeight: 700, color: C.navy }}>{h}</div><div style={{ fontSize: 24, color: C.muted }}>{d}</div></div>
              </div>
            ))}
            <div style={{ fontSize: 27, color: C.navy, marginTop: 16, opacity: prog(f, reply + 70, reply + 84) }}>Want me to post it on the group calendar and email Zeming and Xing?</div>
            <div style={{ display: 'flex', gap: 14, marginTop: 16, opacity: prog(f, reply + 80, reply + 94), position: 'relative' }}>
              <div style={{ position: 'relative', background: f >= clickAt ? C.green : C.orange, color: '#fff', fontWeight: 700, fontSize: 24, padding: '14px 24px', borderRadius: 10 }}>
                {f >= clickAt ? 'Posted and emailed' : 'Post to calendar and email everyone'}
                <Click x={60} y={60} at={clickAt} />
              </div>
              <div style={{ border: '1px solid #DFDFD8', fontWeight: 700, fontSize: 24, padding: '14px 24px', borderRadius: 10, color: C.navy, background: '#fff' }}>Not yet</div>
            </div>
          </div>
          <div style={{ marginTop: 18, opacity: prog(f, done, done + 12) }}>
            {['Proposal “瑞士深度旅行 · 8–12 Oct” posted to the group calendar', 'Email sent to Zeming and Xing'].map(x => (
              <div key={x} style={{ display: 'flex', alignItems: 'center', fontSize: 24, color: C.navy, margin: '8px 0' }}><Check on />{x}</div>
            ))}
          </div>
        </div>
        </div>
      </div>
      <Tag text="SIMULATED" delay={6} top={60} right={80} dark />
      <Caption kicker="1 OCT · HAOWEN ASKS THE GROUP AGENT" text="Timetables, weather and season in one question." dur={dur} delay={20} />
    </Stage>
  )
}

/** Zeming's inbox with the agent's email. Generic mail client, simulated. */
export const Email: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), s = pop(f, 4, fps)
  return (
    <Stage dur={dur}>
      <div style={{ position: 'absolute', left: 260, top: 70, width: 1400, height: 860, borderRadius: 20, background: '#fff', overflow: 'hidden', boxShadow: '0 30px 90px rgba(22,40,75,.22)', display: 'flex', transform: `translateY(${(1 - s) * 40}px)`, opacity: Math.min(1, s) }}>
        <div style={{ width: 420, background: '#F4F3EE', borderRight: '1px solid #E3E1DA', padding: '26px 0' }}>
          <div style={{ padding: '0 26px 18px', fontSize: 26, fontWeight: 700, color: C.navy }}>Inbox · zeming@…</div>
          <div style={{ background: '#fff', borderLeft: `5px solid ${C.gold}`, padding: '18px 24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 20, color: C.navy, fontWeight: 700 }}><span>CEMS Travel Agent</span><span style={{ fontWeight: 400, color: C.muted }}>20:14</span></div>
            <div style={{ fontSize: 21, color: C.navy, marginTop: 4 }}>Haowen proposes Switzerland · 8–12 Oct</div>
            <div style={{ fontSize: 18, color: C.muted, marginTop: 4 }}>All three of you are free…</div>
          </div>
          {['Course update · Strategy', 'Library reminder'].map(x => <div key={x} style={{ padding: '18px 24px', fontSize: 20, color: C.muted, borderTop: '1px solid #E3E1DA' }}>{x}</div>)}
        </div>
        <div style={{ flex: 1, padding: '40px 56px', opacity: prog(f, 14, 26) }}>
          <div style={{ fontSize: 36, fontWeight: 700, color: C.navy }}>Haowen proposes: Switzerland · Thu 8 – Mon 12 Oct 2026</div>
          <div style={{ fontSize: 20, color: C.muted, margin: '10px 0 26px' }}>From CEMS Travel Agent · to Zeming, Xing</div>
          <div style={{ fontSize: 26, lineHeight: 1.55, color: C.navy }}>
            Hi Zeming,<br />Haowen asked the group agent when the three of you could go to Switzerland. The agent checked your timetables, five years of October weather and the season.<br />
            <b>Suggested dates: Thu 8 – Mon 12 October.</b> You have no classes then, and it is the driest mid-October window.
          </div>
          <div style={{ display: 'inline-block', marginTop: 30, background: C.navy, color: '#fff', fontSize: 24, fontWeight: 700, padding: '16px 28px', borderRadius: 10, position: 'relative' }}>Open the group calendar to respond<Click x={70} y={60} at={dur - 26} /></div>
        </div>
      </div>
      <Tag text="SIMULATED" delay={6} top={60} right={80} dark />
      <Caption kicker="EVERYONE IS EMAILED" text="Zeming and Xing get the proposal by email." dur={dur} delay={16} />
    </Stage>
  )
}

/** Haowen shares the agent's answer in the friends' group chat. Generic chat, simulated. */
export const GroupShare: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig()
  const msgs = [
    { who: 'Haowen', me: false, at: 4, body: <>The agent says <b>8–12 Oct</b> works for all of us. Check your email and accept on the calendar!</> },
    { who: 'Haowen', me: false, at: 18, body: <div style={{ borderLeft: `5px solid ${C.gold}`, paddingLeft: 16 }}><div style={{ fontSize: 18, letterSpacing: '.12em', color: C.goldInk, fontWeight: 700 }}>CEMS TRAVEL · GROUP AGENT</div><div style={{ fontWeight: 700 }}>Go Thu 8 – Mon 12 October</div><div style={{ fontSize: 22, color: C.muted }}>All free · driest mid-October window · early autumn</div></div> },
    { who: 'Xing', me: false, at: 36, body: <>Accepted ✓</> },
    { who: 'Zeming', me: true, at: 52, body: <>Me too, accepting now.</> },
  ]
  return (
    <Stage dur={dur} bg={C.paper}>
      <div style={{ position: 'absolute', left: 560, top: 40, width: 800, fontSize: 20, color: C.muted, textAlign: 'center' }}>Swiss trip · 3 members</div>
      <div style={{ position: 'absolute', left: 520, top: 110, width: 880 }}>
        {msgs.map(m => {
          const s = pop(f, m.at, fps)
          return (
            <div key={m.at} style={{ display: 'flex', justifyContent: m.me ? 'flex-end' : 'flex-start', marginBottom: 22, opacity: Math.min(1, s), transform: `translateY(${(1 - s) * 24}px)` }}>
              <div style={{ maxWidth: 680 }}>
                <div style={{ fontSize: 20, color: C.muted, margin: '0 10px 6px', textAlign: m.me ? 'right' : 'left' }}>{m.who}</div>
                <div style={{ fontSize: 30, lineHeight: 1.35, padding: '18px 24px', borderRadius: 22, background: m.me ? C.navy : '#fff', color: m.me ? '#fff' : C.navy, boxShadow: '0 8px 26px rgba(22,40,75,.1)' }}>{m.body}</div>
              </div>
            </div>
          )
        })}
      </div>
      <Tag text="SIMULATED" delay={6} top={60} right={80} dark />
      <Caption kicker="AND IN OUR GROUP CHAT" text="Haowen shares the agent's answer with everyone." dur={dur} delay={20} />
    </Stage>
  )
}

/** Real group calendar (simulated timetables) and the proposal acceptance. */
export const Calendar: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame()
  const hl = prog(f, 30, 46)
  return (
    <Stage dur={dur}>
      <Card src="ui/g1-calendar-oct.png" w={1180} x={370} y={40} dur={dur}>
        {/* 8–12 Oct sit in rows 2–3 of the month grid */}
        <div style={{ position: 'absolute', left: '57%', top: '37.5%', width: '42%', height: '11.5%', border: `5px solid ${C.gold}`, borderRadius: 10, opacity: hl }} />
        <div style={{ position: 'absolute', left: '1%', top: '49%', width: '28.5%', height: '14%', border: `5px solid ${C.gold}`, borderRadius: 10, opacity: hl }} />
      </Card>
      <Caption kicker="GROUP CALENDAR · SIMULATED TIMETABLES" text="Everyone's classes in one view: 8–12 Oct is free for all three." dur={dur} delay={14} />
    </Stage>
  )
}

export const Accept: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame(), swap = 55
  return (
    <Stage dur={dur}>
      <Card src={f < swap ? 'ui/g2-proposal-pending.png' : 'ui/g3-proposal-accepted.png'} w={1500} x={210} y={110} dur={dur}>
        <Click x={6.1} y={70.6} at={swap - 4} />
      </Card>
      <div style={{ position: 'absolute', right: 120, top: 70, fontSize: 30, fontWeight: 700, color: f < swap ? C.muted : C.green, fontFamily: FONT, opacity: prog(f, swap, swap + 12) }}>3 of 3 in · trip confirmed</div>
      <Caption kicker="ZEMING ACCEPTS · XING ALREADY IN" text="One click each: the group commits to the dates." dur={dur} delay={10} />
    </Stage>
  )
}
