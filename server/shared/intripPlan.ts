import { z } from 'zod'

const itemId = z.number().int().positive()
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const place = {
  name: z.string().trim().min(1).max(300),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  placeId: z.string().max(300).optional(),
}

export const inTripPlanEditSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('add_to_today'), ...place }),
  z.object({ type: z.literal('replace_stop'), itemId, ...place }),
  z.object({ type: z.literal('move_stop'), itemId, date }),
  z.object({ type: z.literal('make_next'), itemId }),
  z.object({ type: z.literal('set_visit_status'), itemId, status: z.enum(['visited', 'skipped', 'pending']) }),
])

export const inTripActionSchema = z.union([
  inTripPlanEditSchema,
  z.object({ type: z.literal('focus_place'), ...place }),
  z.object({ type: z.literal('suggest_next_step'), ...place, optionId: z.enum(['walk', 'transit', 'car']).optional() }),
])

export type InTripPlanEdit = z.infer<typeof inTripPlanEditSchema>
export type InTripAction = z.infer<typeof inTripActionSchema>
export type InTripVisitStatus = 'pending' | 'visited' | 'skipped'

export interface InTripPlanStop {
  id: number
  name: string
  lat?: number | null
  lon?: number | null
  visited: boolean
  status?: InTripVisitStatus
  category?: string
  duration?: string
}

export interface InTripPlanContext {
  editable: boolean
  startDate: string
  endDate: string
  localTime?: string
}
