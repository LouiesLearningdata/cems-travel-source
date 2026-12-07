import { ref } from 'vue'
import { THEME_KEY } from '@/constants'

/** Light or dark appearance, shared by the Me menu and the app shell. */
export const isDark = ref(false)
function apply() { document.documentElement.setAttribute('data-theme', isDark.value ? 'dark' : 'light') }
export function initTheme() { isDark.value = localStorage.getItem(THEME_KEY) === 'dark'; apply() }
export function setDark(dark: boolean) { isDark.value = dark; apply(); localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light') }
