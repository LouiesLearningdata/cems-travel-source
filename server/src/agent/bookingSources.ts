import { travelSourceLinks } from '../../shared/travelSearch.js';

/** Keep actual supplier links; if a model invents a Ctrip URL, show the primary supplier's answer. */
export function retainBookingSources(reply: string, observations: { tool: string; ok: boolean; data?: unknown }[], locale: string | undefined, maxLength: number): string {
  const primary: string[] = [];
  for (const observation of observations) {
    if (observation.tool !== 'search_travel_info' || !observation.ok || !observation.data || typeof observation.data !== 'object') continue;
    const data = observation.data as Record<string, unknown>;
    const check = data.bookingCheck as { status?: string; text?: unknown } | undefined;
    if (data.primarySource === 'ctrip-wendao' && check?.status === 'completed' && typeof check.text === 'string' && check.text.trim()) primary.push(check.text);
  }
  if (!primary.length) return reply;
  const supplierText = primary.join('\n\n'), links = travelSourceLinks(supplierText, 100);
  const allowed = new Set(links);
  const invented = travelSourceLinks(reply, 100).some(link => {
    const hostname = new URL(link).hostname;
    return /(^|\.)(?:ctrip\.com|trip\.com|c-ctrip\.com)$/.test(hostname) && !allowed.has(link);
  });
  let result = invented ? (locale === 'en-US' ? 'Ctrip Wendao response:\n\n' : '携程问道返回：\n\n') + supplierText : reply;
  const references = links.slice(0, 3);
  const footer = references.length && !references.some(link => result.includes(link))
    ? '\n\n' + (locale === 'en-US' ? 'Source: Ctrip Wendao' : '来源：携程问道') + '\n' + references.map(link => '- ' + link).join('\n') : '';
  if (result.length + footer.length > maxLength) {
    const ending = '\n…\n' + (locale === 'en-US' ? 'Source: Ctrip Wendao' : '来源：携程问道') + '\n' + references.map(link => '- ' + link).join('\n');
    result = result.slice(0, Math.max(0, maxLength - ending.length)) + ending;
    return result;
  }
  return result + footer;
}
