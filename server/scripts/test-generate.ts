/** T5 集成测试：真实调用大纲生成（LLM + 天气 + Wikimedia） */
import { generateOutline } from '../src/agent/itineraryAgent.js';

async function main() {
  const start = Date.now();
  const outline = await generateOutline({
    destination: '巴塞罗那',
    startDate: '2026-10-01',
    endDate: '2026-10-03',
    goals: '第一次去西班牙，喜欢高迪建筑和美食，节奏不要太赶',
    guide: {
      title: '巴塞罗那攻略',
      spots: [
        { name: '圣家堂', reason: '提前官网订票' },
        { name: '奎尔公园', reason: '看日落' },
      ],
      foods: [{ name: '波盖利亚市场', reason: '海鲜' }],
      route_hints: ['Day1 圣家堂', 'Day2 奎尔公园'],
      tips: ['周一闭馆多'],
      notes: '',
    },
    members: [
      {
        name: '小明',
        arrival_time: '2026-10-01 10:00',
        arrival_method: 'flight',
        arrival_place: '巴塞罗那机场 T1',
        departure_time: '2026-10-03 20:00',
        departure_method: 'flight',
        departure_place: '巴塞罗那机场 T1',
        interests: ['高迪建筑', '足球'],
        notes: '',
      },
      {
        name: '小红',
        arrival_time: '2026-10-01 15:00',
        arrival_method: 'train',
        arrival_place: '巴塞罗那桑茨车站',
        departure_time: '2026-10-03 18:00',
        departure_method: 'flight',
        departure_place: '巴塞罗那机场 T2',
        interests: ['美食', '购物'],
        notes: '',
      },
    ],
    lodging: [
      {
        name: 'Hotel Casa Bonay',
        address: '巴塞罗那 Eixample 区，Carrer de Mallorca 附近',
        check_in: '2026-10-01',
        check_out: '2026-10-03',
        members: [],
        notes: '含早餐',
      },
    ],
  });
  console.log(`耗时: ${((Date.now() - start) / 1000).toFixed(1)}s`);
  console.log('title:', outline.title);
  console.log('days:', outline.days.length, outline.days.map((d) => `${d.date}[${d.weather.source}] places=${d.places.length}`).join(' | '));
  const firstPlace = outline.days[0]?.places[0];
  console.log('首个地点:', JSON.stringify(firstPlace)?.slice(0, 250));
  const imgCount = outline.days.flatMap((d) => d.places).filter((p) => p.image_url).length;
  const badImg = outline.days
    .flatMap((d) => d.places)
    .filter((p) => p.image_url && !/upload\.wikimedia\.org|thumb\.wikimedia\.org/.test(p.image_url!));
  console.log(`带图地点: ${imgCount}，非法域名图片: ${badImg.length}`);
  console.log('meeting_plan:', JSON.stringify(outline.meeting_plan).slice(0, 400));
}

main().catch((e) => {
  console.error('失败:', e);
  process.exit(1);
});
