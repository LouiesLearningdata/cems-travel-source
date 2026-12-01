/** T4 增强：截图通道端到端测试（GLM-4V-Flash 转写 → hy4-preview 解析） */
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { parseGuideScreenshots } from '../src/agent/guideParser.js';
import { visionTranscribe, GUIDE_SCREENSHOT_OBJECTIVE } from '../src/tools/vision.js';

/** 用 macOS 自带工具生成一张攻略截图（模拟小红书笔记长图） */
function makeTestScreenshot(): string {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { font-family: "PingFang SC", sans-serif; width: 600px; padding: 30px; background: #fff; }
    h1 { font-size: 24px; color: #d43; }
    p, li { font-size: 16px; line-height: 1.8; color: #333; }
  </style></head><body>
    <h1>巴塞罗那3日游超全攻略｜第一次去必看</h1>
    <p>姐妹们！巴塞罗那真的太好逛了，高迪的建筑绝美！</p>
    <p><b>Day1 市区经典线：</b>圣家堂（一定要提前官网订票！下午4点光线最好）→ 巴特罗之家 →晚上兰布拉大道散步</p>
    <p><b>Day2 高迪公园线：</b>奎尔公园看日落（记得提前预约）→ 格拉西亚大道购物 → 晚上波盖利亚市场吃海鲜Tapas</p>
    <p><b>Day3 山海线：</b>蒙锥克山城堡看全景 → 巴塞罗内塔海滩晒太阳</p>
    <p><b>美食推荐：</b>Quimet Quimet小酒馆的montadito必点！La Pepita的牛排三明治超好吃！</p>
    <p><b>避雷提示：</b>热门景点周一闭馆的多；地铁买T-casual卡10次更划算；注意扒手！</p>
  </body></html>`;
  const htmlPath = '/tmp/guide-test.html';
  const pngPath = '/tmp/guide-test.png';
  writeFileSync(htmlPath, html);
  // macOS 截图 HTML：用 Chrome headless（若有）或退化为 rtf->pdf->png；这里用 qlmanage 简化
  try {
    execSync(
      `/Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --headless --disable-gpu --screenshot=${pngPath} --window-size=660,900 "file://${htmlPath}" 2>/dev/null`
    );
  } catch {
    execSync(`/usr/bin/safaridriver 2>/dev/null || true`);
    // 兜底：textutil + sips 无法渲染 HTML，直接用系统 webkit 截图
    execSync(
      `osascript -e 'tell application "Google Chrome" to activate' 2>/dev/null || true`
    );
  }
  return pngPath;
}

async function main() {
  console.log('--- 1. 生成测试截图 ---');
  const pngPath = makeTestScreenshot();
  const base64 = readFileSync(pngPath).toString('base64');
  console.log('截图大小:', Math.round(base64.length / 1024), 'KB(base64)');

  console.log('\n--- 2. 视觉转写（GLM-4V-Flash）---');
  const vision = await visionTranscribe(base64, 'image/png', GUIDE_SCREENSHOT_OBJECTIVE);
  console.log('available:', vision.available, vision.error ? `| ${vision.error}` : '');
  if (vision.available) {
    console.log('转写前 400 字:\n', vision.text.slice(0, 400));
  } else {
    console.log('视觉模型不可用，终止');
    process.exit(1);
  }

  console.log('\n--- 3. 截图通道完整解析（视觉转写 → LLM 结构化）---');
  const result = await parseGuideScreenshots([{ base64, mimeType: 'image/png' }]);
  if (result.success) {
    console.log('✅ 解析成功');
    console.log('title:', result.guide.title);
    console.log('spots:', result.guide.spots.map((s) => s.name).join('、'));
    console.log('foods:', result.guide.foods.map((f) => f.name).join('、'));
    console.log('tips:', result.guide.tips.join('；'));
  } else {
    console.log('❌ 解析失败:', result.reason, '|', result.fallback_hint);
    process.exit(1);
  }
}

main();
