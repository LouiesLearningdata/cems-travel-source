import { createApp, ref, computed, onMounted, onBeforeUnmount } from 'vue';
import template from './app-template.html?raw';
import './styles.css';
import { geography } from './map-data.js';

const icons = {
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z"/>',
  map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 4h1m6 0h1m-8 3h1"/>',
  book: '<path d="M12 5C8 2 4 3 3 4v16c4-2 7-1 9 1 2-2 5-3 9-1V4c-3-1-6-1-9 1Zm0 0v16"/>',
  bag: '<rect x="5" y="6" width="14" height="15" rx="3"/><path d="M9 6V3h6v3M9 10v7m6-7v7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5v1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  heart: '<path d="M20 5c-3-3-6-1-8 1-2-2-5-4-8-1-5 5 3 11 8 15 5-4 13-10 8-15Z"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4V3Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
  cloud: '<path d="M7 18a5 5 0 1 1 1-10 6 6 0 0 1 11 2 4 4 0 0 1-1 8H7Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  train: '<rect x="5" y="3" width="14" height="16" rx="4"/><path d="M5 11h14M12 3v8m-5 4h1m8 0h1M8 19l-2 3m10-3 2 3"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="m8 21 3-7 4 3v4M6 12l3-5 4 2 2 4h4m-8 1 2-5"/>',
  coffee: '<path d="M4 8h12v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm12 1h2a3 3 0 1 1 0 6h-2M7 3v2m4-2v2M2 22h18"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4v14H3V7Z"/><circle cx="12" cy="13" r="4"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8"/>',
  wallet: '<path d="M20 7H5a2 2 0 0 1 0-4h13v4m2 0v14H5a2 2 0 0 1-2-2V5m17 7h-6v5h6m-3-2.5h.1"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7a3.5 3.5 0 0 0-5-5L4 14v6Z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 11 6-4m-6 6 6 4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="2"/><path d="m3 18 6-6 4 4 3-3 5 5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6 6-2Z"/>',
  undo: '<path d="m9 4-6 6 6 6M3 10h11a6 6 0 0 1 0 12"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
};
const Icon = {
  props: ['name', 'size'],
  template: '<svg :width="size || 20" :height="size || 20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="paths"></svg>',
  computed: { paths() { return icons[this.name] || icons.compass; } },
};
const destinations = [
  { id: 'barcelona', zh: '巴塞罗那', en: 'Barcelona', country: '西班牙', image: 'barcelona.jpg', days: '3 天城市漫游', duration: 3, tag: '建筑与海风', author: 'Lin', school: 'CEMS 同学', title: '把高迪、海风和小巷，装进一个周末。', description: '从奎尔公园的马赛克长椅，到哥特区的小巷。跟着同学的路线，把时间留给真正想看的地方。', cost: '€220', color: '#C66D4D', lat: 41.39, lon: 2.17 },
  { id: 'swiss', zh: '瑞士', en: 'Switzerland', country: '瑞士', image: 'swiss.jpg', days: '4 天湖山之旅', duration: 4, tag: '湖山与铁路', author: 'Mia', school: 'CEMS 同学', title: '把城市的节奏，换成山谷的风。', description: '卢塞恩、因特拉肯与劳特布伦嫩。一段慢一点的湖山旅行，让火车窗外的风景也成为行程的一部分。', cost: 'CHF 480', color: '#4E806D', lat: 46.82, lon: 8.22 },
  { id: 'vienna', zh: '维也纳', en: 'Vienna', country: '奥地利', image: 'vienna.jpg', days: '2 天文化周末', duration: 2, tag: '艺术与咖啡', author: 'Alex', school: 'CEMS 同学', title: '在音乐与咖啡之间，给周末留点空白。', description: '美术馆、城市漫步和一家想再坐一会儿的咖啡馆。把熟悉这座城市的同学的建议，变成自己的周末。', cost: '€180', color: '#A67C3D', lat: 48.21, lon: 16.37 },
];
const EuropeMap = {
  components: { Icon },
  props: ['selected', 'compact'],
  emits: ['select'],
  setup() {
    return { geography, destinations, zoom: ref(1), point: (id) => ({ left: geography.points[id][0] / 10 + '%', top: geography.points[id][1] / 6.2 + '%' }) };
  },
  template: '<section class="europe-map" aria-label="欧洲精选目的地地图"><div class="map-top"><span><Icon name="globe" :size="16"/>欧洲旅行地图</span><span class="map-state"><i></i>已准备目的地 · 原型示例</span></div><div class="map-drawing" :style="{transform: \'scale(\' + zoom + \')\'}"><svg class="country-map" viewBox="0 0 1000 620" role="img" aria-label="欧洲地图，首批展示巴塞罗那、瑞士和维也纳"><path v-for="(m,i) in geography.meridians" :key="\'m\'+i" :d="m" class="meridian"/><path v-for="s in geography.shapes" :key="s.name" :d="s.d" class="country-shape" :class="{\'ready-country\':s.name===\'Switzerland\'}"/><text v-for="label in geography.labels" :key="label.name" :x="label.x" :y="label.y" class="country-label">{{label.name}}</text><text x="140" y="395" class="sea-label">北 大 西 洋</text><text x="530" y="590" class="sea-label">地 中 海</text></svg><button v-for="d in destinations" :key="d.id" class="map-pin" :class="[d.id,{selected:selected===d.id}]" :style="point(d.id)" @click="$emit(\'select\',d.id)" :aria-label="\'查看\'+d.zh+\'攻略\'"><span class="pin-dot"></span><span class="pin-name">{{d.zh}}<small>{{d.id===\'swiss\' ? \'国家专题\' : \'城市攻略\'}}</small></span></button></div><div class="map-bottom"><span><i class="legend-dot"></i>已准备好内容 <span class="legend-muted">其余地区逐步完善</span></span><div class="map-zoom"><button @click="zoom=Math.max(1,zoom-.15)" aria-label="缩小地图">−</button><button @click="zoom=1" aria-label="重置欧洲地图"><Icon name="compass" :size="16"/></button><button @click="zoom=Math.min(1.45,zoom+.15)" aria-label="放大地图">+</button></div></div></section>',
};
const CityMap = {
  props: ['items', 'active', 'today'],
  emits: ['select'],
  computed: {
    line() { return (this.items || []).map((p) => p.x + ',' + p.y).join(' '); },
    blocks() {
      const result = [];
      for (let row = 0; row < 8; row++) for (let col = 0; col < 9; col++) result.push({ x: 20 + col * 74, y: 20 + row * 70, key: row + '-' + col });
      return result;
    },
  },
  template: '<div class="city-map"><svg viewBox="0 0 700 580" role="img" aria-label="行程路线示意图"><rect width="700" height="580" fill="var(--map-ground)"/><g transform="rotate(-20 350 290)"><rect v-for="b in blocks" :key="b.key" :x="b.x" :y="b.y" width="57" height="53" rx="10" class="city-block"/><path d="M-100 230H800M-100 245H800" class="city-avenue"/><path d="M50-50V650M60-50V650" class="city-avenue"/></g><path d="M540 0C490 160 610 250 700 280V0Z" class="city-park"/><path d="M0 550Q200 460 420 550T750 500V700H0Z" class="city-water"/><text x="493" y="96" class="city-label">格拉西亚</text><text x="275" y="165" class="city-label">扩展区</text><text x="90" y="420" class="city-label">巴塞罗那</text><text x="440" y="552" class="sea-label">地 中 海</text><polyline :points="line" fill="none" stroke="white" stroke-width="10" stroke-linejoin="round"/><polyline :points="line" fill="none" stroke="var(--ink)" stroke-width="4" stroke-linejoin="round" stroke-dasharray="7 6"/><g v-for="(p,i) in items" :key="p.id" class="route-node" :class="{active:active===i}" role="button" tabindex="0" :aria-label="p.name" @click="$emit(\'select\',i)" @keydown.enter="$emit(\'select\',i)"><circle :cx="p.x" :cy="p.y" r="18" fill="var(--ink)" stroke="white" stroke-width="4"/><text :x="p.x" :y="p.y+5" text-anchor="middle" fill="white" font-size="13" font-weight="700">{{i+1}}</text><rect :x="p.x+23" :y="p.y-17" :width="p.name.length*13+20" height="32" rx="7" fill="white"/><text :x="p.x+33" :y="p.y+4" class="route-label">{{p.short || p.name}}</text></g></svg><div class="route-map-label"><Icon name="walk" :size="15"/>步行路线示意</div><div class="route-map-bottom"><span>地图与行程联动</span><button class="icon-btn" @click="$emit(\'select\',0)" aria-label="定位第一站"><Icon name="compass"/></button></div></div>',
  components: { Icon },
};

createApp({
  template,
  components: { Icon, EuropeMap, CityMap },
  setup() {
    const params = new URLSearchParams(location.search);
    const variants = [
      { key: 'A', name: '旅行地图册', english: 'Atlas', note: '地图引导 · 有序探索', font: 'Manrope', colors: ['#172554', '#F2B63D', '#EAF1F5', '#FFFFFF'] },
      { key: 'B', name: '旅行杂志', english: 'Dispatch', note: '摄影叙事 · 同学经验', font: 'DM Sans', colors: ['#16284B', '#C79235', '#FAF8F1', '#E6EBF0'] },
      { key: 'C', name: '旅行俱乐部', english: 'Club', note: '同行连接 · 轻松出发', font: 'Bricolage Grotesque', colors: ['#142A46', '#FFD25A', '#EEF5FA', '#FFFFFF'] },
    ];
    const screens = [
      { id: 'map', label: '欧洲地图', icon: 'globe' },
      { id: 'guide', label: '目的地攻略', icon: 'book' },
      { id: 'planner', label: '行程工作台', icon: 'calendar' },
      { id: 'today', label: '旅行中', icon: 'compass' },
      { id: 'expenses', label: '旅行费用', icon: 'wallet' },
      { id: 'memories', label: '旅行手记', icon: 'image' },
      { id: 'brand', label: 'Logo 与设计系统', icon: 'grid' },
    ];
    const variant = ref(variants.some((v) => v.key === params.get('variant')) ? params.get('variant') : 'A');
    const screen = ref(screens.some((s) => s.id === params.get('screen')) ? params.get('screen') : 'map');
    const selected = ref(destinations.some((d) => d.id === params.get('destination')) ? params.get('destination') : 'barcelona');
    const destination = computed(() => destinations.find((d) => d.id === selected.value));
    const currentVariant = computed(() => variants.find((v) => v.key === variant.value));
    const query = ref('');
    const filter = ref('全部目的地');
    const filteredDestinations = computed(() => destinations.filter((d) => (!query.value || (d.zh + d.en + d.tag).toLowerCase().includes(query.value.toLowerCase())) && (filter.value !== '周末短途' || d.duration <= 3) && (filter.value !== '自然放空' || d.id === 'swiss') && (filter.value !== '城市文化' || d.id !== 'swiss')));
    const saved = ref(new Set());
    const toast = ref('');
    let toastTimer;
    const day = ref(1);
    const focusStop = ref(0);
    const addOpen = ref(false);
    const newPlace = ref('');
    const days = ref({
      1: [
        { id: 'sagrada', name: '圣家堂', short: '圣家堂', time: '09:30', duration: '约 2 小时', type: '建筑', note: '把上午留给光线。门票与开放时间出发前核实。', x: 420, y: 180, locked: true, icon: 'pin' },
        { id: 'casa', name: '巴特罗之家', short: '巴特罗之家', time: '12:00', duration: '约 1.5 小时', type: '建筑', note: '沿格拉西亚大道慢慢走，午餐留一点弹性。', x: 290, y: 300, locked: false, icon: 'camera' },
        { id: 'cafe', name: '街角咖啡与午餐', short: '街角咖啡', time: '14:00', duration: '约 1 小时', type: '休息', note: '留一段不赶路的时间。', x: 210, y: 340, locked: false, icon: 'coffee' },
        { id: 'park', name: '奎尔公园', short: '奎尔公园', time: '16:00', duration: '约 2 小时', type: '风景', note: '需要上坡，按体力决定停留时间。', x: 385, y: 78, locked: false, icon: 'sun' },
      ],
      2: [
        { id: 'gothic', name: '哥特区漫步', time: '10:00', duration: '约 2 小时', type: '街区', note: '给小巷和临时发现留点时间。', x: 250, y: 350, locked: false, icon: 'walk' },
        { id: 'museum', name: '博物馆时光', time: '13:30', duration: '约 2 小时', type: '艺术', note: '按当天兴趣选择，出发前核实开放时间。', x: 380, y: 370, locked: false, icon: 'book' },
        { id: 'beach', name: '海边看日落', time: '17:00', duration: '约 1.5 小时', type: '海滨', note: '天气允许时，去海边走一走。', x: 440, y: 475, locked: false, icon: 'sun' },
      ],
      3: [
        { id: 'market', name: '市场里的早餐', time: '09:00', duration: '约 1 小时', type: '美食', note: '最后一天慢慢开始。', x: 220, y: 350, locked: false, icon: 'coffee' },
        { id: 'montjuic', name: '蒙锥克山', time: '11:00', duration: '约 2 小时', type: '风景', note: '上山交通与返程时间出发前核实。', x: 120, y: 440, locked: false, icon: 'pin' },
      ],
    });
    const items = computed(() => days.value[day.value]);
    const preview = ref(false);
    const adjusted = ref(false);
    const todayItems = computed(() => adjusted.value ? days.value[1].map((p) => p.id === 'park' ? { ...p, name: '咖啡馆与附近散步', short: '轻松散步', x: 200, y: 375 } : p) : days.value[1]);
    const adjustmentText = ref('走得有点累，下午想轻松一点。');
    const expenseForm = ref({ title: '咖啡与午餐', amount: '24.80', currency: 'EUR', category: '餐饮' });
    const expenses = ref([
      { title: '午餐与咖啡', amount: 24.8, currency: 'EUR', category: '餐饮', date: '第 1 天', paidBy: '我', icon: 'coffee' },
      { title: '市内交通', amount: 12, currency: 'EUR', category: '交通', date: '第 1 天', paidBy: '我', icon: 'train' },
      { title: '住宿', amount: 68, currency: 'EUR', category: '住宿', date: '第 1 天', paidBy: '我', icon: 'bag' },
    ]);
    const expenseTotal = computed(() => expenses.value.filter((e) => e.currency === 'EUR').reduce((sum, e) => sum + e.amount, 0).toFixed(2));
    const receiptDemo = ref(false);
    const draftText = ref('');
    const diaryEntries = ref([{ title: '山谷比想象中安静', body: '下了火车，才发现今天最好的安排，是给自己留了一个没有安排的下午。', date: '第 2 天', place: '劳特布伦嫩', image: 'swiss.jpg' }]);
    const uploadedImage = ref('');
    const fileInput = ref(null);
    const shareOpen = ref(false);
    const shareAudience = ref('同行人');
    const mobileMenu = ref(false);
    const controlsOpen = ref(false);
    const ledgerTab = ref('全部支出');
    const favoriteGuide = computed(() => saved.value.has(selected.value));
    function sync() {
      const next = new URLSearchParams({ variant: variant.value, screen: screen.value, destination: selected.value });
      history.replaceState({}, '', location.pathname + '?' + next);
      document.documentElement.dataset.variant = variant.value;
    }
    function notify(message) {
      toast.value = message;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.value = ''; }, 3500);
    }
    function go(id) { screen.value = id; mobileMenu.value = false; controlsOpen.value = false; sync(); window.scrollTo({ top: 0, behavior: 'instant' }); }
    function chooseVariant(key) { variant.value = key; controlsOpen.value = false; sync(); }
    function cycle(amount) {
      const i = variants.findIndex((v) => v.key === variant.value);
      chooseVariant(variants[(i + amount + variants.length) % variants.length].key);
    }
    function selectDestination(id) { selected.value = id; sync(); }
    function openGuide(id) { selectDestination(id); go('guide'); }
    function bookmark() {
      const next = new Set(saved.value);
      if (next.has(selected.value)) next.delete(selected.value); else next.add(selected.value);
      saved.value = next;
      notify(next.has(selected.value) ? '已加入想去清单 · 仅本次演示保存' : '已从想去清单移除');
    }
    function copyRoute() {
      day.value = 1;
      selected.value = 'barcelona';
      go('planner');
      notify('已创建巴塞罗那示例旅行，可以调整和锁定地点');
    }
    function reorder(index, move) {
      const target = index + move;
      const list = items.value;
      if (target < 0 || target >= list.length) return;
      if (list[index].locked || list[target].locked) { notify('已锁定的地点会保留当前位置'); return; }
      [list[index], list[target]] = [list[target], list[index]];
      focusStop.value = target;
    }
    function addPlace() {
      if (!newPlace.value.trim()) return;
      items.value.push({ id: 'custom-' + Date.now(), name: newPlace.value.trim(), time: '待安排', duration: '自行安排', type: '自定义', note: '手动添加的示例地点。', x: 160, y: 200, locked: false, icon: 'pin' });
      newPlace.value = '';
      addOpen.value = false;
      notify('已添加到当前示例行程');
    }
    function confirmAdjustment() {
      adjusted.value = true;
      preview.value = false;
      notify('已应用轻松版下午安排，可以撤销');
    }
    function confirmExpense() {
      const amount = Number(expenseForm.value.amount);
      if (!expenseForm.value.title.trim() || !Number.isFinite(amount) || amount <= 0) { notify('请填写说明和大于零的金额'); return; }
      expenses.value.unshift({ ...expenseForm.value, amount, date: '第 1 天', paidBy: '我', icon: expenseForm.value.category === '餐饮' ? 'coffee' : 'wallet' });
      receiptDemo.value = false;
      notify('费用已加入示例账本 · 未写入真实数据');
    }
    function addDiary() {
      if (!draftText.value.trim()) { notify('先写下一段想留下的旅行记忆'); return; }
      diaryEntries.value.unshift({ title: '新的一页', body: draftText.value.trim(), date: '今天', place: '我的旅行', image: uploadedImage.value || 'barcelona.jpg' });
      draftText.value = '';
      notify('旅行手记已留在本次演示中');
    }
    function readFile(event) {
      const file = event.target.files?.[0];
      if (!file) return;
      if (uploadedImage.value) URL.revokeObjectURL(uploadedImage.value);
      uploadedImage.value = URL.createObjectURL(file);
      notify('照片已添加到手记草稿');
    }
    async function share() {
      notify('分享预览已设为“' + shareAudience.value + '” · 原型不会发布内容');
      shareOpen.value = false;
    }
    function onKey(event) {
      if (/INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || event.target.isContentEditable) return;
      if (event.key === 'ArrowRight') cycle(1);
      if (event.key === 'ArrowLeft') cycle(-1);
      if (event.key === 'Escape') { shareOpen.value = false; mobileMenu.value = false; }
    }
    onMounted(() => { sync(); window.addEventListener('keydown', onKey); });
    onBeforeUnmount(() => { window.removeEventListener('keydown', onKey); clearTimeout(toastTimer); if (uploadedImage.value) URL.revokeObjectURL(uploadedImage.value); });
    return {
      variants, screens, variant, screen, currentVariant, destinations, destination, selected, query, filter, filteredDestinations,
      saved, favoriteGuide, toast, day, items, days, todayItems, focusStop, addOpen, newPlace, preview, adjusted, adjustmentText,
      expenseForm, expenses, expenseTotal, receiptDemo, draftText, diaryEntries, uploadedImage, fileInput,
      shareOpen, shareAudience, mobileMenu, controlsOpen, ledgerTab,
      go, chooseVariant, cycle, selectDestination, openGuide, bookmark, copyRoute, notify, reorder, addPlace,
      confirmAdjustment, confirmExpense, addDiary, readFile, share,
      asset: (name) => './assets/' + name,
      photo: (entry) => entry.startsWith('blob:') ? entry : './assets/' + entry,
    };
  },
}).mount('#app');
