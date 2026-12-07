/**
 * The prompts already forbid internal ids in user-facing replies, but models still write “(ID 118)” or “ID 117”.
 * This removes those references deterministically before the reply reaches the user.
 */
export function hideInternalIds(text: string): string {
  return text
    .replace(/\s*[（(]\s*(?:ID|id|Id|编号)\s*[:：#]?\s*[\w-]{1,40}\s*[)）]/g, '')
    .replace(/\b(?:item\s+)?ID\s*[:#]?\s*\d{1,12}\b\s*/g, '')
    .replace(/ {2,}/g, ' ')
    .replace(/ ([,.;:，。；：])/g, '$1');
}
