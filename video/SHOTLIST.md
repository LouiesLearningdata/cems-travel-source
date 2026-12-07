# Swiss trip video · shot list (v2)

Target: ~100 s, 1920×1080, 30 fps, English captions + music, no voice-over.
Visual system: Dispatch brand — navy #16284B, paper #FAF8F1, gold #C79235, green #36715F, DM Sans.
Agent screens = real CEMS Travel UI recorded with Playwright on local preview (desktop for planning, phone frame in-trip).
Travellers: Zeming, Haowen, Xing. Classmates met at First: K同学, S同学.

| # | Time | Beat | Material (video/assets/supplied unless noted) |
|---|---|---|---|
| S0 | 0–5 | Title "Three cities. One Swiss trip." | clip-7d013e05.mp4 (sea of clouds) as background |
| S1 | 5–30 | Agent planning: create trip → companion transport (bus Vienna, flight Barcelona, train St. Gallen) → 5-day draft → Group gear card (Haowen drone, Xing camera, Zeming poles) | site recording (new card A) |
| S2 | 30–41 | Map: three lines converge on Zürich, 8 Oct → Day 1 rain | motion graphic + lungern-umbrella-group.jpg |
| S3a | 41–50 | 9 Oct 22:15 weather alert: Interlaken 11.9 mm / 0.3 h sun vs Zermatt 0 mm / 7.1 h; train 07:59 → 10:17 → Review route change | site recording (new card B); real source: agent-interlaken-vs-zermatt-2215.png |
| S3b | 50–58 | 10 Oct 12:30 Zermatt: hourly refresh, best window 19–20 | phone recording (new hourly card); real source: agent-zermatt-hourly-1230-hd.png |
| S3c | 58–68 | AHA: fog (hikers, fence) → wipe → Matterhorn (clouds, clear) → hero on rock | zermatt-fog-hikers-full, zermatt-fog-fence-full, matterhorn-clouds-full, matterhorn-clear-full, matterhorn-rock-hero |
| S4 | 68–84 | 12 Oct classmates alert "K同学 · S同学" (tag New feature · now live) → message bubbles → five at First → Bachalpsee | phone recording (new card C) + first-five-group.jpg, first-bachalpsee-reflection.jpg |
| S5 | 84–95 | Memories: five journals fan out | journal-8…12.webp / outputs/swiss-journal |
| S6 | 95–100 | Logo + "Plan together. Adapt on the way. Remember it all." + footnote: classmate alerts launched after this trip | motion graphic |

Real-agent screenshots (22:15, 12:30) may also appear briefly as "what the agent actually said that day" insets.

## Preview of new cards
video/preview/new-cards.html → new-cards.png

## Code changes (done, local preview verified)
- Weather: server/shared/hourlyWeather.ts (insights, day verdicts), server/src/tools/weather.ts getHourlyWeather (forecast / Open-Meteo archived forecast for past dates, GMT→trip time zone), client/netlify/functions/route-weather.mts `hourly=1&tz=`.
- Cards: client/src/travel/WeatherAlertCard.vue, HourlyWeatherCard.vue (in today's itinerary + companion weather answer), GroupGearCard.vue, ClassmatesNearbyCard.vue; inserted in client/src/views/TravelWorkspaceView.vue overview.
- Gear data: groupGear on TripData + validGroupGear (server/shared/travel.ts).
- Encounters page prefilled from "Say hi" (client/src/views/EncountersView.vue).
- Replay clock (local preview only): client/src/utils/clock.ts `?now=`.
- Tests: client/tests/hourly-weather.test.mjs.

## Recording
Start: `node --import ./server/node_modules/tsx/dist/loader.mjs video/scripts/serve-demo.mts` (repo root) → links in video/.demo-data/links.json.
Screens so far: video/preview/shots/*.png, overview: video/preview/real-pages.png
