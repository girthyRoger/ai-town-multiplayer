// For tests only (not deployed, as its name has more than one dot): how the events of a hard winter are told.
import { HEALTH_CONTRACT } from '../contract';
import { EventData, RecordedEvent, tellEvent } from './eventLog';
import { guaranteed } from './salience';

/** What each is told as, in words. */
export const tellsAll = (events: RecordedEvent[]) =>
  events.map(({ data }) => tellEvent(1, { at: 0, data } as any, 'p:1', (playerId) => ({ playerId, name: playerId }), 0, { bandsOnly: true, contract: HEALTH_CONTRACT }).text as string);

const warmth = (was: string, state: string) => guaranteed({ kind: 'warmth', playerId: 'p:1', was, state } as EventData);
export const WAKES = {
  'warm cold': warmth('warm', 'cold'),
  'cold freezing': warmth('cold', 'freezing'),
  'freezing cold': warmth('freezing', 'cold'),
  'cold warm': warmth('cold', 'warm'),
  winterNews: guaranteed({ kind: 'winterNews', what: 'came' }),
};
