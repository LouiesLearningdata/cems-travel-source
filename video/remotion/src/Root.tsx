import React from 'react'
import { Composition } from 'remotion'
import { SwissTrip, TOTAL } from './Video'
import { SwissRecap, RECAP_TOTAL } from './Recap'
import { WeatherAha, WEATHER_TOTAL, MeetupPlan, MEET_TOTAL, MeetAlong, MEETALONG_TOTAL } from './Shorts'

export const Root: React.FC = () => <>
  <Composition id="SwissTrip" component={SwissTrip} durationInFrames={TOTAL} fps={30} width={1920} height={1080} />
  <Composition id="WeatherAha" component={WeatherAha} durationInFrames={WEATHER_TOTAL} fps={30} width={1920} height={1080} />
  <Composition id="MeetupPlan" component={MeetupPlan} durationInFrames={MEET_TOTAL} fps={30} width={1920} height={1080} />
  <Composition id="SwissRecap" component={SwissRecap} durationInFrames={RECAP_TOTAL} fps={30} width={1080} height={1920} />
  <Composition id="SwissRecapWide" component={SwissRecap} durationInFrames={RECAP_TOTAL} fps={30} width={1920} height={1080} />
  <Composition id="MeetAlong" component={MeetAlong} durationInFrames={MEETALONG_TOTAL} fps={30} width={1920} height={1080} />
</>
