import { z } from 'zod';

const place = z.string().trim().min(1).max(120).regex(/^[\p{L}\p{M}\p{N} .,'’()/-]+$/u);
const booking = z.object({
  kind: z.literal('booking'), destination: place,
  checkIn: z.string().date(), checkOut: z.string().date(),
  adults: z.number().int().min(1).max(30), rooms: z.number().int().min(1).max(30),
  bookerCountry: z.string().regex(/^[A-Za-z]{2}$/), locale: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
}).strict();
const rail = z.object({
  kind: z.literal('trainline'), origin: place, destination: place,
  outboundDateTime: z.string().datetime({ offset: true }),
  mode: z.enum(['journeys', 'timetables']),
}).strict();
export type PartnerSearch = z.infer<typeof booking> | z.infer<typeof rail>;
export type BookingSearch = z.infer<typeof booking>;

export function mentionsBookingCom(message: string) {
  return /booking\.com|[缤繽]客|(?:用|在|通过|查|搜)\s*booking\b|\bbooking\s*(?:上|查|搜|找|酒店|住宿)|\b(?:on|via|using) booking\b/i.test(message);
}

export function parsePartnerSearch(value: unknown): PartnerSearch {
  const parsed = z.discriminatedUnion('kind', [booking, rail]).safeParse(value);
  if (!parsed.success) throw new Error('请核对查询地点、日期、人数或列车出发时间的时区。');
  const query = parsed.data;
  if (query.kind === 'booking' && (query.checkOut <= query.checkIn || query.rooms > query.adults)) {
    throw new Error('退房须晚于入住，每间房至少一位成人。');
  }
  if (query.kind === 'trainline' && query.origin.toLowerCase() === query.destination.toLowerCase()) {
    throw new Error('请选择不同的起点站和终点站。');
  }
  return query;
}
