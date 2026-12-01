/** T6 测试：对话微调 */
import { adjustOutline, type Outline } from '../src/agent/itineraryAgent.js';

const outline: Outline = {
  title: '巴塞罗那2日游',
  destination: '巴塞罗那',
  summary: '经典路线',
  days: [
    {
      date: '2026-10-01',
      theme: '高迪建筑',
      weather: { summary: '晴', source: 'climate' },
      places: [
        { name: '圣家堂', search_query: 'Sagrada Familia', description: '高迪代表作', visit_duration: '2小时', tips: '提前订票', image_url: 'https://upload.wikimedia.org/wikipedia/commons/0/0d/Sagrada_Familia_03.jpg', lat: 41.4036, lon: 2.1744, address: 'C/ de Mallorca, 401, Barcelona', mountain_trail_id: null },
      ],
      notes: '',
    },
    {
      date: '2026-10-02',
      theme: '老城漫步',
      weather: { summary: '多云', source: 'climate' },
      places: [
        { name: '哥特区', search_query: 'Gothic Quarter Barcelona', description: '老城区', visit_duration: '3小时', tips: '', image_url: null, lat: 41.3833, lon: 2.1764, address: '', mountain_trail_id: null },
      ],
      notes: '',
    },
  ],
  meeting_plan: { summary: '机场汇合', members: [], route_hint: '' },
  generated_at: new Date().toISOString(),
  model: 'hy4-preview',
};

async function main() {
  const result = await adjustOutline({
    outline,
    instruction: '第二天改成博物馆主题（加毕加索博物馆），晚上加一顿海鲜饭，其余不变',
    history: [],
  });
  console.log('reply:', result.reply);
  if (result.outline) {
    const d2 = result.outline.days.find((d) => d.date === '2026-10-02');
    console.log('第二天主题:', d2?.theme);
    console.log('第二天地点:', d2?.places.map((p) => p.name).join('、'));
    console.log('第二天备注:', d2?.notes);
    console.log('第一天未变:', JSON.stringify(result.outline.days[0].places[0].name));
    console.log('圣家堂图片保留:', result.outline.days[0].places[0].image_url);
  }
}

main().catch((e) => {
  console.error('失败:', e);
  process.exit(1);
});
