import type { Place } from '../../../server/shared/travel'

export const placeCategories = {
  nature: { label: '自然景观', english: 'Natural landscapes', color: '#287657' },
  mixed: { label: '城市风景', english: 'City scenery', color: '#326AA3' },
  culture: { label: '历史文化', english: 'History & culture', color: '#A65328' },
} satisfies Record<Place['category'], { label: string; english: string; color: string }>
