/** 测试 Wikimedia 中英文查询命中率 */
import { searchImages } from '../src/tools/images.js';

async function main() {
  const queries = ['巴塞罗那 诺坎普球场', '诺坎普球场', 'Camp Nou', 'Sagrada Familia', '圣家堂', 'Park Güell', '奎尔公园'];
  for (const q of queries) {
    const r = await searchImages(q);
    console.log(`${q} => ${r.images.length ? r.images[0].slice(0, 90) : '(无)'}`);
  }
}

main();
