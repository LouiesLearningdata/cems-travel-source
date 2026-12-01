import { t, registerMessages } from './index'
import { legacyMessages } from './legacy-messages'

registerMessages(legacyMessages)

/** Interpolate explicit interface templates without changing user-authored values. */
export function translateTemplate(source: string, values: unknown[]): string {
  return t(source).replace(/\{(\d+)\}/g, (match, index: string) => Number(index) < values.length ? String(values[Number(index)] ?? '') : match)
}
