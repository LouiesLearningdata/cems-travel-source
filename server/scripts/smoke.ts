/**
 * T1 冒烟测试：验证 LKEAP OpenAI 兼容端点连通性 + hy4-preview 文本与多模态（图片输入）能力。
 * 用法：cd server && npm run smoke [-- --image scripts/fixtures/test-guide.png]
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { Context } from '@earendil-works/pi-ai';
import { complete, getLkeapModel } from '../src/llm.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const imageIdx = args.indexOf('--image');
const imagePath = imageIdx >= 0 ? args[imageIdx + 1] : join(__dirname, 'fixtures', 'test-guide.png');

async function smokeText() {
  console.log('--- 冒烟 1：文本对话 ---');
  const context: Context = {
    systemPrompt: '你是一个测试助手，只输出 JSON。',
    messages: [
      {
        role: 'user',
        content: '请输出 JSON：{"ok": true, "city": "巴塞罗那"}，不要输出其他内容。',
        timestamp: Date.now(),
      },
    ],
  };
  const { text } = await complete(context, { timeoutMs: 60_000 });
  console.log('[返回]', text.trim());
  if (!text.includes('ok')) throw new Error('文本冒烟失败：返回不含预期内容');
  console.log('[通过] 文本对话 OK');
}

async function smokeImage() {
  console.log('--- 冒烟 2：多模态（图片输入）---');
  if (!existsSync(imagePath)) {
    console.warn(`[跳过] 测试图片不存在: ${imagePath}`);
    return;
  }
  const base64 = readFileSync(imagePath).toString('base64');
  const ext = imagePath.toLowerCase().endsWith('.jpg') || imagePath.toLowerCase().endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
  const context: Context = {
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: '请用一句话描述这张图片里的文字或内容。' },
          { type: 'image', data: base64, mimeType: ext },
        ],
        timestamp: Date.now(),
      },
    ],
  };
  const { text } = await complete(context, { timeoutMs: 90_000 });
  console.log('[返回]', text.trim());
  // T1 冒烟结论（2026-09-07 实测）：hy4-preview 无视觉能力（base64 与远程 URL 均无法识别图片）。
  // 请求链路本身连通即视为通过；模型对图片的自述（"看不到图片"）即多模态降级依据，
  // 按技术方案 8.1 预案：截图通道降级为文字粘贴引导。
  if (!text.trim()) throw new Error('多模态冒烟失败：请求链路异常（返回为空且非模型自述）');
  const noVision = /无法|看不到|不能.*图片|无法查看/i.test(text);
  console.log(noVision ? '[结论] hy4-preview 不支持图片识别（已按预案降级截图通道）' : '[通过] 图片输入 OK');
}

async function main() {
  const model = getLkeapModel();
  console.log(`模型: ${model.provider}/${model.id} @ ${model.baseUrl}`);
  await smokeText();
  await smokeImage();
  console.log('\n=== T1 冒烟全部通过 ===');
}

main().catch((error) => {
  console.error('\n=== 冒烟失败 ===');
  console.error(error);
  process.exit(1);
});
