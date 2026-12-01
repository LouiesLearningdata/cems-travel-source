import { computed } from 'vue'
import { locale } from '@/i18n'
import { EUROPE_COUNTRY_CODES } from '../../../server/shared/coordination'
export const countryChoices = computed(() => {
  const names = new Intl.DisplayNames([locale.value], { type: 'region' })
  return [...EUROPE_COUNTRY_CODES].map(code => ({ code, name: names.of(code) || code })).sort((a,b) => a.name.localeCompare(b.name))
})
