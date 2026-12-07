import { ref } from 'vue'

/** The tab bar's centre "Ask Sense" button. Assistants return focus here when they close. */
export const ASK_SENSE_BUTTON_ID = 'ask-sense'
/** Bumped by the Ask Sense button. Whichever assistant the page has (global drawer or trip companion) opens on change. */
export const askSenseRequest = ref(0)
export function askSense() { askSenseRequest.value++ }
export function focusAskSense() { document.getElementById(ASK_SENSE_BUTTON_ID)?.focus() }
