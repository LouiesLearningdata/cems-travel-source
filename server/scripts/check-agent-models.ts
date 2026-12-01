/** Read-only provider check: no accounts, trip records, tool execution or database writes. */
import { config } from '../src/config.js';
import { complete, completeSubagent, agentModelRouting } from '../src/llm.js';
import { runMainAgent } from '../src/agent/mainAgent.js';
import { parseAssistantResult } from '../shared/assistant.js';
import { extractJson } from '../src/utils/http.js';

if (!config.llm.apiKey) throw new Error('Configure the server API key before running this check.');
console.log(JSON.stringify({ configuredRouting: agentModelRouting() }));
for (const [role, invoke] of process.argv.includes('--orchestration') ? [] : [['main', complete], ['subagent', completeSubagent]] as const) {
  const started = Date.now();
  try {
    const result = await invoke({ messages: [{ role: 'user', content: 'Reply with OK only.', timestamp: Date.now() }] }, { timeoutMs: 60000 });
    const passed = result.text.trim() === 'OK';
    console.log(JSON.stringify({ role, passed, returnedModel: result.raw.model, latencyMs: Date.now() - started }));
    if (!passed) process.exitCode = 1;
  } catch (error) {
    // Do not print raw provider exceptions: they may contain headers or credentials.
    console.log(JSON.stringify({ role, passed: false, error: error instanceof Error ? error.name : 'Error', code: error && typeof error === 'object' && 'code' in error ? error.code : 'provider_error', latencyMs: Date.now() - started }));
    process.exitCode = 1;
  }
}

if (process.argv.includes('--orchestration')) {
  const originalFetch = globalThis.fetch, models: string[] = [];
  globalThis.fetch = async (input, init) => {
    if (typeof init?.body === 'string') {
      const body = JSON.parse(init.body) as { model?: string };
      if (body.model) models.push(body.model);
    }
    return originalFetch(input, init);
  };
  const started = Date.now();
  try {
    const result = await runMainAgent({
      systemPrompt: '这是只读模型联调。第一轮必须用 delegate 派发 decision 子任务，分析用户提供的候选。收到 specialist_result 后只返回 JSON {"reply":"中文分析摘要","actions":[],"tool_calls":[]}。不调用其他工具、不请求账号、不保存计划。',
      messages: [{ role: 'user', timestamp: Date.now(), content: JSON.stringify({ request: '比较以下两个候选的每人预算影响，指出缺口。', synthetic: true, members: [{ name: 'A', budget: 300 }, { name: 'B', budget: 200 }], options: [{ name: 'Lake', costs: { A: 180, B: 190 } }, { name: 'Mountain', costs: { A: 260, B: 240 } }], currency: 'EUR', missing: ['实际交通时刻和可订库存'], instruction: '候选来自合成测试输入，不是供应商报价或真实旅行。' }) }],
    });
    const parsed = parseAssistantResult(extractJson(result.text));
    const expected = [config.llm.model, config.llm.subagentModel, config.llm.model];
    const passed = JSON.stringify(models) === JSON.stringify(expected) && parsed.reply.length > 0 && !parsed.actions.length && !parsed.tool_calls.length && !parsed.planning;
    console.log(JSON.stringify({ orchestration: true, passed, requestedModels: models, returnedModel: result.raw.model, latencyMs: Date.now() - started }));
    if (!passed) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ orchestration: true, passed: false, requestedModels: models, error: error instanceof Error ? error.name : 'Error', latencyMs: Date.now() - started }));
    process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; }
}
