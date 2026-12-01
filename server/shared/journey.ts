import type { Place, PlanItem, ScheduleDetails, TripData, WeatherReview } from './travel.js';
import type { TransportTicket } from './transportTickets.js';

export const journeyStages = ['basics','preferences','places','transport','review'] as const;
export type JourneyStage = typeof journeyStages[number];
export const journeyDirections = ['nature','mixed','culture'] as const;
export const journeyMobility = ['public','car','flexible'] as const;
export const journeyBudgetStyles = ['economy','balanced','flexible'] as const;

export type JourneyFields = Partial<Pick<TripData,'departure'|'startDate'|'endDate'|'travelerCount'|'pace'|'budget'|'currency'|'interests'|'needs'>> & {
  city?:string;
  country?:string;
  localTransport?:typeof journeyMobility[number];
  budgetStyle?:typeof journeyBudgetStyles[number];
  transportMode?:ScheduleDetails['transportMode'];
  returnTo?:string;
  stayArea?:string;
};
export interface JourneyPlaceChoice {
  name:string;
  choice:'must'|'want'|'skip'|'remove'|'keep';
  date?:string;
  start?:string;
}
export interface JourneyTurn {
  reply:string;
  fields:JourneyFields;
  choices:JourneyPlaceChoice[];
  stage?:JourneyStage;
  action:'continue'|'recommend'|'research'|'generate';
}
export interface JourneyResearch {
  tickets:TransportTicket[];
  weather:WeatherReview|null;
  places:Place[];
  areas:{name:string;kind:'area'|'landmark';places:string[]}[];
  recommendation:'train'|'flight'|null;
  insights:{role:'transport'|'weather'|'places';text:string}[];
  summary?:string;
}
export interface JourneyDraft {
  baseVersion:number;
  items:PlanItem[];
  warnings:string[];
  reason:string;
  recommendedMode?:'train'|'flight';
  stayArea?:string;
}
