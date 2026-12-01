<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '@/i18n'
import { readyDestinations } from '@/data/cems-destinations'
import TravelIcon from '@/components/common/TravelIcon.vue'
import WelcomeTripDemo from '@/components/welcome/WelcomeTripDemo.vue'

const photoBase = `${import.meta.env.BASE_URL}brand/welcome-photos/`
const photos = [
  { file: 'val-di-funes.jpg', location: ['多洛米蒂 · 富内斯山谷', 'Val di Funes, Dolomites'], detail: ['富内斯山谷的草坡、村庄和雪峰', 'Meadows, a village and snowy peaks in Val di Funes'], position: '49% 52%' },
  { file: 'tenerife.jpg', location: ['西班牙 · 特内里费', 'Tenerife, Spain'], detail: ['晚霞下的特内里费海岸和白色山城', 'White buildings along the Tenerife coast at sunset'], position: '62% 60%' },
  { file: 'dolomites-ridge.jpg', location: ['多洛米蒂 · 刀锋山', 'Seceda, Dolomites'], detail: ['云层下覆雪的多洛米蒂刀锋山山脊', 'The snow-covered Seceda ridge beneath the clouds'], position: '56% 46%' },
  { file: 'swiss-first.jpg', location: ['瑞士 · First 山', 'First, Switzerland'], detail: ['三位旅行者站在瑞士 First 山区的高山湖旁', 'Three travelers by an alpine lake near First in Switzerland'], position: '50% 68%' },
  { file: 'montenegro.jpg', location: ['黑山', 'Montenegro'], detail: ['从空中俯瞰黑山海岸的红顶老城与港口', 'An aerial view of red roofs and a marina on the Montenegro coast'], position: '55% 53%' },
] as const
const selectedPhoto = ref(0)
const heroPhoto = computed(() => photos[selectedPhoto.value])

const planningProblems = [
  {
    icon: 'calendar',
    title: ['课表和同伴时间难对齐', 'Finding dates that work for everyone'],
    detail: ['课表、作业和考试各有安排。朋友如果在不同城市，还要找到大家都能出发、又赶得及返校的时间。', 'Everyone has classes, assignments and exams. When friends are in different cities, you also need dates that let everyone get away and make it back for class.'],
  },
  {
    icon: 'train',
    title: ['跨城市路线要一段段拼', 'Making every connection work'],
    detail: ['飞机、火车、巴士可能都要坐。便宜的航班如果接不上末班车，还得重排行程或多住一晚。', 'A trip across several cities might mean taking flights, trains and buses. If a cheap flight lands after the last train leaves, you may have to change your plans or stay an extra night.'],
  },
  {
    icon: 'book',
    title: ['换个地方，交通规则就要重查', 'Checking local transport rules at every stop'],
    detail: ['上车前要不要验票？通票包不包这段车？火车需要订座吗？每换一个城市或运营商，都可能有不同答案。', 'Do you validate the ticket before boarding? Does your pass cover this leg? Do you need a seat reservation? The answers vary by city and operator.'],
  },
  {
    icon: 'bed',
    title: ['航班和酒店得一起比较', 'Finding flights and hotels that fit together'],
    detail: ['机票要看价格和抵达时间，酒店还得考虑离车站多远、能不能晚到入住，以及会不会耽误第二天的路线。', 'Flight prices and arrival times matter. So does whether your hotel is close to the station, allows late check-in and works with the next day’s route.'],
  },
] as const

const knowledgeBases = [
  {
    icon: 'train',
    title: ['交通知识库', 'Transport knowledge base'],
    detail: ['查当地购票 App、乘车规则，以及换乘要预留多久。', 'Find local ticketing apps, boarding rules and how much time to allow for connections.'],
  },
  {
    icon: 'sun',
    title: ['旅行知识库', 'Destination and season knowledge base'],
    detail: ['按目的地和季节查看天气特点、景点开放情况和季节性停运提醒。', 'Check typical weather, seasonal opening times and service closures by destination.'],
  },
  {
    icon: 'bag',
    title: ['应急知识库', 'Disruption knowledge base'],
    detail: ['航班、列车或旅行团延误或取消时，查下一步该做什么。', 'Know what to do when a flight, train or tour is delayed or canceled.'],
  },
  {
    icon: 'book',
    title: ['交换院校知识库', 'Exchange university knowledge base'],
    detail: ['查看已收录院校的排课方式、学期假和出勤提醒，结合自己的课表安排旅行。', 'Use available guidance on teaching schedules, breaks and attendance to plan around your own timetable.'],
  },
] as const

const planSteps = [
  ['读取三位成员的出发城市和可出行时间', 'Check where each of the three travelers starts and when they can travel'],
  ['比较各自的去程，推荐集合地点和时间', 'Compare routes into Switzerland and suggest where and when to meet'],
  ['查询交通班次、天气预报和住宿选项', 'Look up transport schedules, weather forecasts and places to stay'],
  ['结合天气和住宿位置，安排每日路线和备选方案', 'Plan each day around the forecast and where the group is staying, with backup options'],
] as const

function showSection(id: string) {
  const section = document.getElementById(id)
  if (!section) return
  section.focus({ preventScroll: true })
  section.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
</script>

<template>
  <div class="landing">
    <section class="welcome-hero" aria-labelledby="welcome-heading">
      <img :key="heroPhoto.file" :src="photoBase + heroPhoto.file" :alt="t(heroPhoto.detail[0], heroPhoto.detail[1])"
        :style="{ objectPosition: heroPhoto.position }" fetchpriority="high" class="hero-photo" />
      <div class="welcome-width hero-inner">
        <div class="hero-content">
          <h1 id="welcome-heading">
            {{ t('这个交换学期，', 'This exchange semester,') }}<br />
            {{ t('与朋友们一起探索世界！', 'explore the world with friends!') }}
          </h1>
          <p>{{ t('你们只管出发，剩下的交给CEMS Travel', 'Just go. Leave the rest to CEMS Travel.') }}</p>
          <div class="hero-actions">
            <RouterLink class="welcome-button primary" to="/travel/new">{{ t('开始规划', 'Start planning') }} <TravelIcon name="arrow" :size="17" /></RouterLink>
            <button type="button" class="welcome-button secondary" aria-controls="welcome-planning-problems" @click="showSection('welcome-planning-problems')">
              {{ t('看看旅行怎么安排', 'See how to plan your trip') }} <TravelIcon name="down" :size="17" />
            </button>
          </div>
        </div>
        <div class="hero-gallery">
          <p aria-live="polite"><TravelIcon name="pin" :size="16" />{{ t(heroPhoto.location[0], heroPhoto.location[1]) }}</p>
          <div class="hero-thumbnails" role="group" :aria-label="t('交换旅行实拍', 'Photos from our exchange trips')">
            <button v-for="(photo, index) in photos" :key="photo.file" type="button" :aria-label="t(photo.location[0], photo.location[1])"
              :aria-pressed="selectedPhoto === index" @click="selectedPhoto = index">
              <img :src="photoBase + 'thumbs/' + photo.file" :style="{ objectPosition: photo.position }" alt="" width="80" height="53" decoding="async" />
            </button>
          </div>
        </div>
      </div>
    </section>

    <section id="welcome-planning-problems" class="welcome-problems" aria-labelledby="problems-heading" tabindex="-1">
      <div class="welcome-width problems-inner">
        <div class="problems-intro">
          <p class="section-label">{{ t('交换旅行为什么难安排', 'Why exchange trips are hard to plan') }}</p>
          <h2 id="problems-heading">{{ t('交换只有四个月。你给想去的地方留了几个周末？', 'Four months on exchange. How many weekends are left for the places you want to see?') }}</h2>
          <p class="section-description">{{ t('上课、作业和考试占掉不少时间。好不容易凑出一个周末，找路线、查规则、比机票和住宿，又占掉一个晚上。', 'Classes, assignments and exams fill the calendar. When a weekend finally opens up, finding routes, checking rules and comparing flights and stays can take another evening.') }}</p>
        </div>
        <ul class="problem-list">
          <li v-for="problem in planningProblems" :key="problem.icon">
            <TravelIcon :name="problem.icon" :size="24" />
            <h3>{{ t(problem.title[0], problem.title[1]) }}</h3>
            <p>{{ t(problem.detail[0], problem.detail[1]) }}</p>
          </li>
        </ul>
      </div>
    </section>

    <section class="welcome-solution" aria-labelledby="solution-heading">
      <div class="welcome-width solution-inner">
        <div class="solution-copy">
          <p class="section-label">CEMS Travel Agent</p>
          <h2 id="solution-heading">{{ t('一次对话，把整趟旅行安排在一起。', 'One conversation to plan the whole trip.') }}</h2>
          <p class="section-description">{{ t('Agent 会结合团队里的出发城市、课表空档、预算和旅行偏好，整理出一份大家都能核对的行程。', 'The Agent uses your group’s starting cities, availability around classes, budget and travel preferences to put together an itinerary everyone can review.') }}</p>
          <button type="button" class="welcome-button primary" aria-controls="welcome-demo" @click="showSection('welcome-demo')">
            {{ t('看 Agent 实际怎么做', 'See the Agent in action') }} <TravelIcon name="down" :size="17" />
          </button>
        </div>
        <section class="exchange-resources" aria-labelledby="exchange-resources-heading">
          <p class="section-label">{{ t('往届交换生资源', 'Insights from past exchange students') }}</p>
          <h3 id="exchange-resources-heading">{{ t('从你的交换学校出发', 'Start from your exchange university') }}</h3>
          <ul>
            <li>
              <TravelIcon name="calendar" :size="21" />
              <div>
                <RouterLink to="/semester">{{ t('找适合旅行的时间', 'Find time to travel') }} <TravelIcon name="arrow" :size="16" /></RouterLink>
                <p>{{ t('参考往届交换生的排课经验，结合你自己的课表和考试，找出适合旅行的周末或假期，再确定出发和返校时间。', 'Use past students’ scheduling tips alongside your own classes and exams to find a weekend or break that works, then decide when to leave and return.') }}</p>
              </div>
            </li>
            <li>
              <TravelIcon name="map" :size="21" />
              <div>
                <RouterLink to="/world-map">{{ t('参考学长姐实走路线', 'Explore trips shared by past students') }} <TravelIcon name="arrow" :size="16" /></RouterLink>
                <p>{{ t('在交换地图上看看学长姐从哪里出发、去了哪些地方，参考他们的路线和行程安排。', 'See where past exchange students started and what they visited, and use their itineraries to plan your own.') }}</p>
              </div>
            </li>
          </ul>
        </section>
        <section class="agent-knowledge" aria-labelledby="agent-knowledge-heading">
          <h3 id="agent-knowledge-heading">{{ t('Agent 的四个知识库', 'Four knowledge bases behind the Agent') }}</h3>
          <ul class="knowledge-list">
            <li v-for="base in knowledgeBases" :key="base.icon">
              <TravelIcon :name="base.icon" :size="21" />
              <h4>{{ t(base.title[0], base.title[1]) }}</h4>
              <p>{{ t(base.detail[0], base.detail[1]) }}</p>
            </li>
          </ul>
        </section>
      </div>
    </section>

    <WelcomeTripDemo id="welcome-demo" class="welcome-width" tabindex="-1">
      <template #planning-example>
        <div class="solution-example">
          <div class="example-question">
            <TravelIcon name="message" :size="20" />
            <div>
              <h3>{{ t('你可以这样说', 'What you can ask') }}</h3>
              <p>{{ t('「根据我们团队的信息，帮我们生成瑞士的旅行攻略。」', '“Use our group’s information to plan a trip to Switzerland for us.”') }}</p>
            </div>
          </div>
          <div class="example-answer">
            <h3>{{ t('Agent 会怎么安排', 'How the Agent plans the trip') }}</h3>
            <ul>
              <li v-for="[chinese, english] in planSteps" :key="english"><TravelIcon name="check" :size="16" />{{ t(chinese, english) }}</li>
            </ul>
          </div>
        </div>
      </template>
    </WelcomeTripDemo>

    <section class="welcome-closing" aria-labelledby="closing-heading">
      <div class="welcome-width closing-inner">
        <h2 id="closing-heading">{{ t('想好下一站了吗？', 'Ready for your next trip?') }}</h2>
        <RouterLink class="welcome-button primary" to="/travel/new">{{ t('开始规划', 'Start planning') }} <TravelIcon name="arrow" :size="17" /></RouterLink>
      </div>
    </section>

    <footer class="welcome-footer">
      <div class="welcome-width footer-inner">
        <RouterLink class="footer-brand" to="/welcome">CEMS Travel</RouterLink>
        <nav class="destination-links" :aria-label="t('目的地指南', 'Destination guides')">
          <RouterLink v-for="destination in readyDestinations" :key="destination.id" :to="'/destinations/' + destination.id">{{ t(destination.name, destination.english) }}</RouterLink>
          <RouterLink to="/world-map">{{ t('打开交换地图', 'Open the exchange map') }} <TravelIcon name="arrow" :size="15" /></RouterLink>
        </nav>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.landing {
  --welcome-navy: #10242e;
  --welcome-gold: #e3bf7e;
  --welcome-display: Georgia, 'Songti SC', 'Noto Sans SC', serif;
  color: var(--tt-ink);
}
.welcome-width { width: min(100% - 2 * clamp(20px,5vw,72px), 1248px); margin-inline: auto; }
.welcome-hero { position: relative; isolation: isolate; background: var(--welcome-navy); color: #fffdf6; overflow: hidden; }
.hero-photo, .welcome-hero::after { position: absolute; inset: 0; width: 100%; height: 100%; }
.hero-photo { object-fit: cover; z-index: -2; }
.welcome-hero::after {
  content: ''; z-index: -1;
  background: linear-gradient(90deg, rgb(7 21 28 / .86), rgb(9 24 33 / .51) 47%, transparent 83%),
    linear-gradient(0deg, rgb(7 21 28 / .8), transparent 30%);
}
.hero-inner { position: relative; display: grid; align-items: center; min-height: clamp(620px, 88svh, 960px); padding-block: 125px 122px; }
.hero-content h1, .problems-intro h2, .solution-copy h2, .closing-inner h2 { margin: 0; font-family: var(--welcome-display); font-weight: 600; letter-spacing: -.042em; }
.hero-content h1 { max-width: 1100px; color: inherit; font-size: clamp(2.7rem,5.6vw,5.9rem); line-height: 1.12; }
.hero-content > p { max-width: 510px; margin: 24px 0 30px; color: #eef1f0; font-size: clamp(1rem,1.75vw,1.22rem); line-height: 1.65; }
.hero-actions { display: flex; flex-wrap: wrap; gap: 12px; }
.welcome-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 10px 18px; border: 1px solid transparent; border-radius: 5px; font-size: .9rem; font-weight: 750; white-space: nowrap; cursor: pointer; transition: background var(--tt-transition-fast), border-color var(--tt-transition-fast); }
.welcome-button.primary { color: #1b282d; background: var(--welcome-gold); }
.welcome-button.primary:hover { background: #f1d29b; }
.welcome-button.secondary { border-color: rgb(255 255 255 / .65); color: #fffdf6; background: rgb(12 29 35 / .28); }
.welcome-button.secondary:hover { background: rgb(12 29 35 / .66); border-color: #fff; }
.hero-gallery { position: absolute; right: 0; bottom: 27px; display: grid; justify-items: end; gap: 7px; }
.hero-gallery > p { display: flex; align-items: center; gap: 7px; margin: 0; font-size: .81rem; color: #fffdf6; }
.hero-thumbnails { display: flex; gap: 7px; }
.hero-thumbnails button { display: block; width: 70px; height: 44px; padding: 2px; overflow: hidden; border: 1px solid #fff8df75; border-radius: 4px; background: #13242c70; cursor: pointer; }
.hero-thumbnails button:hover, .hero-thumbnails button:focus-visible { border-color: #fffdf6; }
.hero-thumbnails button[aria-pressed='true'] { border: 2px solid var(--welcome-gold); }
.hero-thumbnails img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 2px; }
.welcome-problems { background: var(--tt-bg); scroll-margin-top: 12px; }
.welcome-problems:focus { outline: none; }
.problems-inner, .solution-inner { display: grid; align-items: start; gap: clamp(24px,6vw,83px); padding-block: clamp(52px,7vw,105px); }
.problems-inner { grid-template-columns: minmax(0,.92fr) minmax(0,1.35fr); }
.section-label { margin: 0 0 12px; color: var(--tt-accent-ink); font-size: .81rem; font-weight: 750; }
.problems-intro h2, .solution-copy h2 { font-size: clamp(2.05rem,4vw,3.7rem); line-height: 1.18; text-wrap: balance; }
.section-description { max-width: 56ch; margin: 17px 0 0; color: var(--tt-text-secondary); font-size: clamp(.92rem,1.25vw,1.06rem); line-height: 1.75; }
.problem-list { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 0 22px; list-style: none; padding: 0; margin: 0; }
.problem-list li { min-width: 0; padding: 15px 0 18px; border-top: 1px solid var(--tt-border); }
.problem-list svg { display: block; margin: 0 0 8px; color: var(--tt-accent-ink); }
.problem-list h3 { margin: 0; font-size: clamp(.98rem,1.45vw,1.18rem); line-height: 1.35; }
.problem-list p { margin: 7px 0 0; color: var(--tt-text-secondary); font-size: .88rem; line-height: 1.65; }
.welcome-solution { background: var(--welcome-navy); color: #fffdf6; }
.solution-inner { grid-template-columns: minmax(0,1fr) minmax(0,1fr); align-items: center; row-gap: clamp(32px,4.8vw,63px); }
.solution-copy h2, .closing-inner h2 { color: inherit; }
.solution-copy .section-label { color: var(--welcome-gold); }
.solution-copy .section-description { color: #d9e5e6; }
.solution-copy .welcome-button { margin-top: 22px; }
.exchange-resources { padding: clamp(18px,3vw,33px); border-radius: 8px; background: #fff6e4; color: #233746; }
.exchange-resources .section-label { margin-bottom: 6px; color: #845a28; }
.exchange-resources h3, .agent-knowledge h3 { margin: 0; color: inherit; font-size: clamp(1.25rem,2.35vw,1.82rem); line-height: 1.25; }
.exchange-resources ul { display: grid; gap: 12px; margin: 15px 0 0; padding: 0; list-style: none; }
.exchange-resources li { display: flex; align-items: flex-start; gap: 10px; padding-top: 12px; border-top: 1px solid #23374629; }
.exchange-resources li > svg { flex-shrink: 0; margin-top: 2px; color: #845a28; }
.exchange-resources a { display: inline-flex; align-items: center; gap: 5px; color: inherit; font-size: .95rem; font-weight: 750; }
.exchange-resources a:hover, .exchange-resources a:focus-visible { text-decoration: underline; text-underline-offset: 3px; }
.exchange-resources li p, .knowledge-list p { margin: 5px 0 0; font-size: .87rem; line-height: 1.6; }
.agent-knowledge { grid-column: 1 / -1; }
.knowledge-list { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 14px; margin: 14px 0 0; padding: 0; list-style: none; }
.knowledge-list li { padding: clamp(12px,1.7vw,20px); border: 1px solid #ffffff36; border-radius: 7px; background: #18323d; }
.knowledge-list svg { display: block; margin-bottom: 7px; color: var(--welcome-gold); }
.knowledge-list h4 { margin: 0; color: inherit; font-size: .98rem; line-height: 1.35; }
.knowledge-list p { color: #d9e5e6; }
.solution-example { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1.35fr); overflow: hidden; border: 1px solid var(--tt-border); border-radius: 8px; background: var(--welcome-navy); color: #fffdf6; }
.example-question { display: flex; align-items: flex-start; gap: 10px; padding: clamp(14px,2vw,22px); background: #fff6e4; color: #233746; }
.example-question svg { margin-top: 2px; flex-shrink: 0; color: #845a28; }
.example-question h3, .example-answer h3 { margin: 0 0 5px; color: inherit; font-size: .92rem; }
.example-question p { margin: 0; font-size: .9rem; line-height: 1.65; }
.example-answer { padding: clamp(14px,2vw,22px); }
.example-answer ul { display: grid; gap: 8px; margin: 9px 0 0; padding: 0; list-style: none; }
.example-answer li { display: flex; align-items: flex-start; gap: 7px; color: #e4edeb; font-size: .87rem; line-height: 1.45; }
.example-answer svg { flex-shrink: 0; color: var(--welcome-gold); }
.welcome-closing { margin-top: clamp(46px,7vw,104px); background: var(--welcome-navy); color: #fffdf6; }
.closing-inner { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; padding-block: clamp(32px,5.2vw,68px); }
.closing-inner h2 { font-size: clamp(1.9rem,4vw,3.45rem); line-height: 1.15; }
.welcome-footer { background: var(--tt-surface); }
.footer-inner { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding-block: 22px; }
.footer-brand { color: var(--tt-ink); font-size: .91rem; font-weight: 750; }
.destination-links { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 16px; }
.destination-links a { display: inline-flex; gap: 5px; align-items: center; min-height: 30px; color: var(--tt-text-secondary); font-size: .8rem; }
.destination-links a:hover { color: var(--tt-ink); text-decoration: underline; }
@media (max-width: 820px) {
  .hero-inner { min-height: min(780px,max(610px,86svh)); }
  .hero-content h1 { font-size: clamp(1.95rem,8.4vw,3.1rem); }
  .welcome-hero::after { background: linear-gradient(90deg,rgb(7 21 28 / .89),rgb(9 24 33 / .56) 68%,rgb(7 21 28 / .18)),linear-gradient(0deg,rgb(7 21 28 / .82),transparent 33%); }
  .problems-inner,.solution-inner,.solution-example { grid-template-columns: minmax(0,1fr); }
  .knowledge-list { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .section-description { margin-top: 12px; }
}
@media (max-width: 440px) {
  .hero-actions { gap: 7px; }
  .welcome-button { gap: 5px; padding-inline: 9px; }
  .hero-gallery { bottom: 21px; }
  .hero-thumbnails button { width: clamp(44px,calc((100vw - 68px) / 5),58px); }
  .problem-list { grid-template-columns: minmax(0,1fr); }
  .problem-list li { padding-block: 12px; }
  .knowledge-list { gap: 8px; }
}
</style>
