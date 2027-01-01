// What players are told of counters (town-beo.21): in `look`, on the board, as they deal at one, and why they can't.
import { carriedBy, nutrientsText } from './nutrients';
import type { Actor } from './actor';
import { areaName } from './areas';
import { cellText } from './cells';
import { coinsText } from './chapter';
import { BuyPlan, FetchPlan, FillPlan, Market, StockPlan, UnstockPlan, UnwantPlan, WantPlan, isForAnyone, isMarket, keeperOf, planBuy, planFill, planStock, planUnstock, planUnwant, planWant } from './counters';
import { COUNTER } from './fittings';
import { itemsText } from './kept';
import { capital, listNames } from './names';
import { NOTHING as carryingNothing, beltFull, full, oneKind, only } from './refusals';
import { PUBLIC_HOUSE } from './publicHouse';
import { Order, Shelf, Shelves, Ware, countFor, shelvesOf } from './shelves';
import { Carrying, areSeveral, isOneThing, some, told } from './stacks';
import { countOf, eachTold } from './tally';
import type { Teller } from './tellers';
import { toolIs } from './toolWords';
import { isTool } from './tools';
import type { ThingDef } from './things';

type No<Plan> = Plan & { ok: false };

/** "3 bread (fresh)", "2 copper axes (1 nearly worn out)" */
const goodsText = (items: Carrying[]) => (isOneThing(items[0].kind) ? eachTold(items) : itemsText(items));
const each = (price: number) => `${coinsText(price)} each`;
const wareText = ({ items, price }: Ware) => `${goodsText(items)} at ${each(price)}`;
const orderText = ({ kind, left, price }: Order) => `${told({ kind, count: left })} at ${each(price)}`;

/** What a counter's shelves come to, in sentences: "For sale: 5 planks at 2 coins each." `by`: whose each is; absent: all are one character's. */
function dealsOn(shelves: Shelf[], by?: (shelf: Shelf) => string): string[] {
  const all = <T,>(of: (shelf: Shelf) => T[], text: (one: T) => string) => shelves.flatMap((s) => of(s).map((one) => `${text(one)}${by ? ` (${by(s)})` : ''}`));
  const [sold, wanted] = [all((s) => s.wares, wareText), all((s) => s.orders, orderText)];
  return [...(sold.length ? [`For sale: ${sold.join('; ')}.`] : []), ...(wanted.length ? [`Wanted: ${wanted.join('; ')}.`] : [])];
}

/** What is on a counter to who stands at it, as data: what `buy`, `sell` and `collect` can name. `who`: whose it is; `price`: of each. */
type Priced = { kind: string; count: number; told: string; /** What food carries (nutrients.ts). */ carries?: string; price: number; who: string; mine?: true };
export type CounterView = { forSale: Priced[]; wanted: Priced[]; waiting: Array<Pick<Priced, 'kind' | 'count' | 'told' | 'carries'>> };
const waitingFor = (shelves: Shelf[], { human }: Pick<Actor, 'human'>) => shelves.find((s) => s.who.character === human)?.waiting ?? [];
const viewOf = (shelves: Shelf[], { human }: Pick<Actor, 'human'>, waiting: Carrying[]): CounterView => {
  const goods = (kind: string, count: number) => ({ kind, count, told: told({ kind, count }), ...(carriedBy(kind) ? { carries: nutrientsText(carriedBy(kind)!) } : {}) });
  const whose = ({ who }: Shelf) => ({ who: who.name, ...(who.character === human ? { mine: true as const } : {}) });
  return {
    forSale: shelves.flatMap((s) => s.wares.map((w) => ({ ...goods(w.kind, countFor(w)), price: w.price, ...whose(s) }))),
    wanted: shelves.flatMap((s) => s.orders.map((o) => ({ ...goods(o.kind, o.left), price: o.price, ...whose(s) }))),
    waiting: [...new Set(waiting.map((i) => i.kind))].map((kind) => goods(kind, countOf(waiting, kind))),
  };
};
/** What is on the counter that someone has just dealt at, for the reply. */
export function counterNow({ counters }: Pick<Market, 'counters'>, { counter }: Pick<Shelf, 'counter'>, who: Pick<Actor, 'human'>): { counter: CounterView } {
  const shelves = shelvesOf(counters, counter);
  return { counter: viewOf(shelves, who, waitingFor(shelves, who)) };
}

/** A counter in `look`: all that is on it to who stands in reach, and what they can do there now. */
export const tellCounter: Teller = (thing, { viewer, placed, counters, inReach, hands }) => {
  const owner = keeperOf(placed, thing);
  const [market, mine] = [isMarket(placed, thing), !!owner && owner.character === viewer.human];
  const whose = market ? 'A market counter, where anyone may sell one kind of goods and ask for one.' : !owner ? "Nobody's counter: its building is abandoned." : mine ? 'Your counter.' : `${owner.name}'s counter.`;
  if (!inReach) return { text: `${whose} What is for sale and wanted there is told next to it.`, actions: [] };
  const here: Market = { things: [thing], placed, counters };
  const shelves = shelvesOf(counters, thing.id);
  const deals = dealsOn(shelves, !market ? undefined : ({ who }) => (who.character === viewer.human ? 'yours' : who.name));
  const forAnyone = isForAnyone(placed, thing);
  const waiting = shelves.filter((s) => forAnyone || s.who.character === viewer.human).flatMap((s) => s.waiting);
  const kinds = [...new Set(shelves.flatMap((s) => s.wares.map((w) => w.kind)))];
  const can = {
    ...Object.fromEntries(kinds.map((kind) => [`buy ${kind}`, planBuy(here, viewer, kind).ok])),
    sell: planFill(here, viewer).ok,
    // At a price of one coin, which whoever could do either could ask or pay.
    stock: planStock(here, viewer, 1, 1).ok,
    'stock none': planUnstock(here, viewer).ok,
    want: planWant(here, viewer, 'wood', 1, 1).ok,
    'want none': planUnwant(here, viewer).ok,
    collect: waiting.length > 0,
  };
  return {
    text: [whose, ...(deals.length || forAnyone ? deals : ['Nothing is for sale there or wanted.']), ...(waiting.length ? [`${forAnyone ? 'Left there, for anyone' : 'Waiting there for you'}: ${itemsText(waiting)}.`] : [])].join(' '),
    counter: viewOf(shelves, viewer, waiting),
    actions: hands ? Object.keys(can).filter((action) => can[action as keyof typeof can]) : [],
  };
};

// ---------------------------------------------------------------------------
// The board
// ---------------------------------------------------------------------------

/** A counter on which something is for sale or wanted: whose building it is in, and the cell to go to. */
export type CounterAt = { name: string; at: { x: number; y: number }; shelves: Shelf[]; shared: boolean };
export type CountersSection = { kind: 'counters'; text: string; lines: string[] };

type Mapped = { things?: ThingDef[]; areas?: Parameters<typeof areaName>[0]; places?: Array<{ id: string; name: string }> };
/** Every counter where something is for sale or wanted; of one in a room, the cell is that of the door that leads there. */
export function countersAt({ things = [], areas, places = [] }: Mapped, placed: Market['placed'], counters: Shelves): CounterAt[] {
  return things.filter((t) => t.kind === COUNTER).flatMap((thing) => {
    const shelves = shelvesOf(counters, thing.id).filter((s) => s.wares.length || s.orders.length);
    if (!shelves.length) return [];
    const door = thing.area === undefined ? undefined : things.find((t) => t.leads === thing.area && t.area === undefined);
    const [[x, y]] = (door ?? thing).cells;
    const building = thing.area ?? placed.get(thing.id)?.area;
    const name = places.find((p) => p.id === building)?.name ?? areaName(areas, building);
    return [{ name, at: { x, y }, shelves, shared: isMarket(placed, thing) }];
  });
}
export const countersSection = (counters: CounterAt[]): CountersSection => ({
  kind: 'counters',
  text: counters.length ? 'For sale and wanted at counters, whether their owners are there or away:' : 'Nothing is for sale or wanted at any counter.',
  lines: counters.map(({ name, at, shelves, shared }) => `${capital(name)}, ${cellText(at)}: ${dealsOn(shelves, shared ? ({ who }) => who.name : undefined).join(' ')}`),
});

// ---------------------------------------------------------------------------
// Done
// ---------------------------------------------------------------------------

export const stockedText = ({ kind, count, price, shelf }: StockPlan & { ok: true }) => {
  const there = countFor(shelf.wares.find((w) => w.kind === kind)!);
  return `You put ${told({ kind, count })} up for sale at ${each(price)}.${there > count ? ` With what was there, ${told({ kind, count: there })} ${areSeveral(kind, there) ? 'are' : 'is'} for sale at that price.` : ''}`;
};
export const unstockedText = ({ items }: UnstockPlan & { ok: true }) => `You took ${itemsText(items)} off sale. Next to the counter, town collect takes it into your arms.`;
export const wantedText = ({ kind, count, price, cost, back }: WantPlan & { ok: true }) =>
  `You ask for ${told({ kind, count })} at ${each(price)}. ${capital(coinsText(cost))} ${cost === 1 ? 'is' : 'are'} set aside for that${back ? `, and the ${coinsText(back)} of your last order for ${some(kind)} ${back === 1 ? 'is' : 'are'} yours again` : ''}.`;
export const unwantedText = ({ back }: UnwantPlan & { ok: true }) => `You called off what you asked for. ${capital(coinsText(back))} that ${back === 1 ? 'was' : 'were'} set aside ${back === 1 ? 'is' : 'are'} yours again.`;
export const boughtText = ({ kind, count, cost, shelf }: BuyPlan & { ok: true }, asked: number) =>
  `You bought ${told({ kind, count })} from ${shelf.who.name} for ${coinsText(cost)}.${count < asked ? ' You have no room for more.' : ''}${isTool(kind) ? ` ${toolIs(kind)}` : ''}`;
export const filledText = ({ kind, count, paid, unsold, shelf }: FillPlan & { ok: true }) =>
  `You brought ${told({ kind, count })} that ${shelf.who.name} asked for, and were paid ${coinsText(paid)}.${unsold ? ` No more ${areSeveral(kind, 0) ? 'are' : 'is'} wanted at that price.` : ''}`;
export const collectedText = ({ kind, taken, onto, shelf: { waiting } }: FetchPlan & { ok: true }) =>
  `You collected ${told({ kind, count: taken })}.${onto ? ` The ${kind} is on your belt.` : ''}${waiting.length ? ` Still waiting for you here: ${itemsText(waiting)}.` : ''}`;

// ---------------------------------------------------------------------------
// Refused
// ---------------------------------------------------------------------------

const MARKET = `In ${PUBLIC_HOUSE} there is a counter for anyone.`;
const NO_COUNTER = "There's no counter within reach.";
const places = (count: number, of: string) => `You have ${count === 1 ? `one kind ${of} on this counter already, and there is a place for one` : `${count} kinds ${of} on this counter already, and there is a place for no more`}`;
const roomText = (kind: string, room: number) => (room ? `This counter has room for only ${told({ kind, count: room })} more.` : `This counter has no room for more ${some(kind)}.`);
const BAD_PRICE = 'A price is a whole number of coins, 1 or more.';
type NotMine = { reason: 'noCounter' | 'abandoned' } | { reason: 'notYours'; owner: { name: string } };
function notMine(plan: NotMine): string {
  switch (plan.reason) {
    case 'noCounter':
      return NO_COUNTER;
    case 'abandoned':
      return `This building is abandoned, and its counter is nobody's. ${MARKET}`;
    case 'notYours':
      return `This is ${plan.owner.name}'s counter. Only ${plan.owner.name} sells and asks for goods here. ${MARKET}`;
  }
}

export function stockRefusal(plan: No<StockPlan> | No<UnstockPlan>): string {
  switch (plan.reason) {
    case 'noCounter':
    case 'abandoned':
    case 'notYours':
      return notMine(plan);
    case 'nothing':
      return 'You have nothing for sale here.';
    case 'empty':
      return carryingNothing;
    case 'badPrice':
      return BAD_PRICE;
    case 'spills':
      return `${capital(some(plan.holding.kind))} can't be left on a counter.`;
    case 'tooMany':
      return only(plan.holding);
    case 'places':
      return `${places(plan.places, 'for sale')}. town stock none takes what is there off sale.`;
    case 'full':
      return roomText(plan.kind, plan.room);
  }
}

export function wantRefusal(plan: No<WantPlan> | No<UnwantPlan>): string {
  switch (plan.reason) {
    case 'noCounter':
    case 'abandoned':
    case 'notYours':
      return notMine(plan);
    case 'nothing':
      return 'You have not asked for anything here.';
    case 'badPrice':
      return BAD_PRICE;
    case 'badCount':
      return 'Say how many you want: a whole number, 1 or more.';
    case 'spills':
      return `${capital(some(plan.kind))} can't be left on a counter.`;
    case 'places':
      return `${places(plan.places, 'wanted')}. town want none calls that off.`;
    case 'full':
      return roomText(plan.kind, plan.room);
    case 'coins':
      return `That comes to ${coinsText(plan.cost)}, which are set aside as you ask, and you have ${plan.coins ? `only ${coinsText(plan.coins)}` : 'none'}.`;
  }
}

export function buyRefusal(plan: No<BuyPlan> | { reason: 'dearer'; kind: string; price: number }): string {
  switch (plan.reason) {
    case 'noCounter':
      return NO_COUNTER;
    case 'notSold':
      return `Nobody else sells ${some(plan.kind)} at this counter.`;
    case 'tooMany':
      return `Only ${told({ kind: plan.kind, count: plan.there })} ${areSeveral(plan.kind, plan.there) ? 'are' : 'is'} for sale at that price here.`;
    case 'dearer':
      return `The price of ${some(plan.kind)} is ${each(plan.price)} here now.`;
    case 'coins':
      return `That costs ${coinsText(plan.cost)}, and you have ${plan.coins ? `only ${coinsText(plan.coins)}` : 'none'}.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
    case 'beltFull':
      return beltFull(plan.holding);
  }
}

export function fillRefusal(plan: No<FillPlan> | { reason: 'cheaper'; kind: string; price: number } | { reason: 'fewer'; kind: string; left: number }): string {
  switch (plan.reason) {
    case 'noCounter':
      return NO_COUNTER;
    case 'empty':
      return carryingNothing;
    case 'notWanted':
      return `Nobody else wants ${some(plan.holding.kind)} at this counter.`;
    case 'tooMany':
      return only(plan.holding);
    case 'stale':
      return `Nobody takes stale ${some(plan.holding.kind)}.`;
    case 'cheaper':
      return `Only ${coinsText(plan.price)} is paid for one here now.`;
    case 'fewer':
      return `Only ${told({ kind: plan.kind, count: plan.left })} ${areSeveral(plan.kind, plan.left) ? 'are' : 'is'} still wanted here.`;
  }
}

export function fetchRefusal(plan: No<FetchPlan>, kind?: string): string {
  switch (plan.reason) {
    case 'nothing':
      return 'Nothing waits for you at a counter within reach.';
    case 'none':
      return `No ${kind} waits for you here.`;
    case 'which':
      return `More than one kind of thing waits for you here: ${itemsText(plan.items)}. Say which: ${listNames([...new Set(plan.items.map((i) => `town collect ${i.kind}`))])}.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
    case 'beltFull':
      return beltFull(plan.holding);
    case 'tooMany':
      return `Only ${told(plan.there)} ${areSeveral(plan.there.kind, plan.there.count) ? 'wait' : 'waits'} for you here.`;
  }
}
