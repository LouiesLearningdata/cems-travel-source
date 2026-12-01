import { onMounted, onUnmounted, ref } from 'vue'
import { localDate } from '@/utils/tripTiming'
import { appNow } from '@/utils/clock'
/** Midnight, foregrounding and a resumed laptop all update without reloading the app. */
export function useToday() {
  const today=ref(localDate(appNow()))
  const update=()=>{today.value=localDate(appNow())}
  let timer:ReturnType<typeof setInterval>|undefined
  onMounted(()=>{update();timer=setInterval(update,30000);window.addEventListener('focus',update);document.addEventListener('visibilitychange',update)})
  onUnmounted(()=>{clearInterval(timer);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update)})
  return today
}
