import { bedOf } from '../../convex/aiTown/rest.ts';
import type { ReactNode } from 'react';
import clsx from 'clsx';
import { useSteadyQuery } from '../hooks/useSteadyQuery.ts';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { BOOKS } from '../../convex/aiTown/books.ts';
import { Stage, piecesOf, stageOf as stageOfSite } from '../../convex/aiTown/building.ts';
import { BUILDS } from '../../convex/aiTown/builds.ts';
import { BUYERS, boughtToday, offers } from '../../convex/aiTown/buyers.ts';
import { coinsText } from '../../convex/aiTown/chapter.ts';
import { homeWordOf } from '../../convex/aiTown/comfort.ts';
import { isBed } from '../../convex/aiTown/furniture.ts';
import { CURES, curedIn, readyIn } from '../../convex/aiTown/curing.ts';
import { CONTAINERS, heldIn, inSalt } from '../../convex/aiTown/containers.ts';
import { boardDebtText } from '../../convex/aiTown/debtWords.ts';
import { boardJobText, boardPostText } from '../../convex/aiTown/jobWords.ts';
import { Field, cellsText, doneBy } from '../../convex/aiTown/fields.ts';
import { MAX_LOGS, burnsLogs, fireView } from '../../convex/aiTown/fires.ts';
import { tableFood } from '../../convex/aiTown/tableFood.ts';
import { capital, listNames } from '../../convex/aiTown/names.ts';
import type { Placed } from '../../convex/aiTown/placed.ts';
import { RENTS, isByNight } from '../../convex/aiTown/rents.ts';
import type { Order, Ware } from '../../convex/aiTown/shelves.ts';
import { CROPS, Planted, growingOver, isBare, stageOf, waits } from '../../convex/aiTown/soil.ts';
import { SALT, STACK_KINDS, WOOD, freshness, isOneThing, told } from '../../convex/aiTown/stacks.ts';
import { isShelter, strawOf } from '../../convex/aiTown/shelter.ts';
import { ThingDef } from '../../convex/aiTown/things.ts';
import { HOUSE_WOOD, isRunDown, woodWanted } from '../../convex/aiTown/publicHouse.ts';
import { WORN_OUT } from '../../convex/aiTown/wear.ts';
import { KILLS, STOPS, deadText } from '../../convex/aiTown/winter.ts';
import type { WinterSection } from '../../convex/aiTown/board.ts';
import { buildingStage, isBuilding, materialsOf, ownerOf } from '../buildings.ts';
import { shelvesOn } from '../counters.ts';
import { PanelPart, panelOf } from '../panels.ts';
import { CROP_PICTURES } from '../pictures.ts';
import { ServerGame } from '../hooks/serverGame.ts';
import { Bar, Coins, Face, Frame, Inset, Label, Slot, Socket, Steps, Under } from './Panel.tsx';

// What a tap on a thing in the town, or on a field, opens (town-3fb.9, town-8lk.17). For watching only: nothing in them buys,
// sells or takes. A line in one says only what shows nowhere else: not in the picture on the map, the title, or another row.
// Which things have one, and their titles, are in panels.ts.

type Props = { thing: ThingDef; worldId: Id<'worlds'>; game: ServerGame };

const PARTS: Record<PanelPart, (props: Props) => ReactNode> = {
  stand: Shop,
  board: Board,
  books: Books,
  owner: WhoseItIs,
  progress: Progress,
  materials: Materials,
  abandoned: Abandoned,
  wear: Wear,
  fire: Fire,
  holds: Holds,
  food: FoodSetOut,
  fee: Fee,
  sleeper: Sleeper,
  stored: Storage,
  counter: Counter,
  rock: Rock,
  bench: Bench,
  curing: Curing,
  straw: Straw,
  home: Home,
  wares: Wares,
};

/** What is in the panel of a thing of a kind that has one (panels.ts). */
export function ThingPanel(props: Props) {
  return (
    <div className="flex flex-col gap-2">
      {panelOf(props.thing.kind)!.shows.map((part) => {
        const Part = PARTS[part];
        return <Part key={part} {...props} />;
      })}
    </div>
  );
}

const nameOf = (game: ServerGame, id: string) => game.playerDescriptions.get(id as never)?.name ?? 'Someone';

// ---------------------------------------------------------------------------
// Fires, and what is used
// ---------------------------------------------------------------------------

/** The wood in a fire (town-8lk.3), and for how long it burns. That it does, and that it is out, is to be seen. Its state is among the world's things, which the page is sent as they are. */
function Fire({ game, thing }: Props) {
  if (!burnsLogs(thing.kind)) return null;
  const { lit, left, hours } = fireView(game.world.things, thing);
  return (
    <Inset label="Wood">
      {lit ? <><Bar part={left} whole={MAX_LOGS} /><p>Goes out in about {hours} {hours === 1 ? 'hour' : 'hours'}</p></> : 'None in it'}
    </Inset>
  );
}

/** What was put into a thing to be made into something, the wood of its fire left out. */
function Holds({ game, thing }: Props) {
  const takes = CONTAINERS[thing.kind] as Record<string, number> | undefined;
  if (!takes) return null;
  const goods = Object.keys(takes)
    .filter((kind) => kind !== WOOD || !burnsLogs(thing.kind))
    .map((kind) => ({ kind, count: heldIn(game.world.things, thing.id, kind) }));
  return (
    <Inset label="Ingredients">
      <GoodsRow goods={goods} none="Nothing in it." />
    </Inset>
  );
}

/** What is in a barrel where salt keeps food (town-0jt.7): what is ready, what is in salt, and until when, and what waits. */
function Curing({ game, thing }: Props) {
  const { things } = game.world;
  const makes = curedIn(thing.kind);
  if (!makes) return null;
  const { of } = CURES[makes];
  const curing = things.get(thing.id)?.curing ?? [];
  const count = inSalt(things, thing.id);
  const waiting = [of, SALT].map((kind) => ({ kind, count: heldIn(things, thing.id, kind) }));
  return (
    <>
      <Inset label="Ready">
        <GoodsRow goods={[{ kind: makes, count: heldIn(things, thing.id, makes) }]} none="None yet." />
      </Inset>
      {count > 0 && (
        <Inset label="In salt">
          <GoodsRow goods={[{ kind: of, count }]} none="" />
          <p>{`All ready in ${readyIn(curing[curing.length - 1].left)}.`}</p>
        </Inset>
      )}
      {waiting.some((g) => g.count > 0) && (
        <Inset label="Waiting">
          <GoodsRow goods={waiting} none="" />
        </Inset>
      )}
    </>
  );
}

/** What is set out on a table, for anyone. */
function FoodSetOut({ game, thing }: Props) {
  return (
    <Inset label="On the table">
      <GoodsRow goods={tableFood(game.world.things, thing).map((f) => ({ ...f, stale: freshness(f) === 'stale' }))} none="No food." />
    </Inset>
  );
}

/** Goods side by side, those there are some of; or, in words, that there are none. */
function GoodsRow({ goods, none }: { goods: Array<{ kind: string; count: number; stale?: boolean }>; none: string }) {
  const some = goods.filter(({ count }) => count > 0);
  if (!some.length) return <p className="text-brown-200">{none}</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {some.map((g) => (
        <Slot key={g.kind} {...g} />
      ))}
    </div>
  );
}

/**
 * What a thing is used for by the day, or a bed by the night (town-0jt.3, town-r1r.4): what stands in someone's building, at the price
 * they ask, and without one by them alone, of which nothing is said; what the town has, at the town's. Who has paid is not on the page: the server tells it
 * to each for themselves.
 */
function Fee({ thing: { id, kind }, game }: Props) {
  const put = game.world.placed.get(id);
  const price = put ? put.price : (RENTS[kind] as { price?: number } | undefined)?.price;
  if (price === undefined) return null;
  const [time, until] = isByNight(kind) ? ['A night', undefined] : ['A day', 'Each pays for themselves, until morning'];
  return (
    <Inset label="Fee">
      <div className="flex justify-between items-center text-lg">
        {time} here
        <Coins count={price} />
      </div>
      {until && <p className="text-sm text-brown-200">{until}</p>}
    </Inset>
  );
}

/** Who lies in a bed, asleep or collapsed (town-mzt.2): of its owner, who is named above, only that they do (town-p59.17). */
function Sleeper({ thing: { id }, game }: Props) {
  const sleeper = [...game.world.players.values()].find((p) => bedOf(p) === id);
  if (!sleeper) return null;
  const how = sleeper.sleep ? 'Asleep in it' : 'Collapsed, lying in it';
  if (sleeper.human && sleeper.human === ownerOf(game.world.placed, id)?.character) return <Inset>{how}</Inset>;
  return (
    <Inset label={how}>
      <Whose name={nameOf(game, sleeper.id)} look={game.playerDescriptions.get(sleeper.id)?.character} />
    </Inset>
  );
}

/** A rock that was mined (town-beo.6). What it takes to mine one and what it gives is in the books, and not here. */
function Rock() {
  return <Inset>The ore comes back after a while</Inset>;
}

/**
 * What is for sale on a counter and wanted there, at a price each (town-beo.21): on that of a building its owner's, who is named above;
 * on the public building's, which is for anyone, each character's under their name.
 */
function Counter({ thing: { id }, worldId, game }: Props) {
  const sent = useSteadyQuery(api.world.countersNow, { worldId });
  if (!sent) return null;
  const shelves = shelvesOn(sent, id, game.world.clock);
  const owner = ownerOf(game.world.placed, id)?.name;
  if (!shelves.length) return <Inset>{game.world.placed.has(id) ? 'Nothing for sale or wanted' : 'Anyone may sell here'}</Inset>;
  return (
    <>
      {shelves.map(({ name, wares, orders }) => (
        <Inset key={name} className="flex flex-col gap-3">
          {name !== owner && <Whose name={name} look={lookOf(game, name)} />}
          <Priced label="For sale" lines={wares} />
          <Priced label="Wanted" lines={orders} />
        </Inset>
      ))}
    </>
  );
}

/** Goods at a price each, those of a kind in a line: what is there for sale, or how many are still wanted. */
function Priced({ label, lines }: { label: string; lines: Array<Ware | Order> }) {
  if (!lines.length) return null;
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex flex-col gap-2">
        {lines.map((line) => (
          <div key={line.kind} className="flex gap-3 justify-between items-center">
            {'items' in line ? <Goods goods={line.items.map((item) => ({ ...item, freshness: freshness(item) }))} /> : <Slot kind={line.kind} count={line.left} />}
            <span className="flex gap-2 items-center shrink-0">
              <Coins count={line.price} /> each
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** What the visiting merchant sells (town-3fb.18), and how much of it is left. Who has bought is not on the page. */
function Wares({ game }: Props) {
  const wares = game.world.merchant?.visit?.wares;
  if (!wares) return null;
  return (
    <>
      <Under>visiting merchant</Under>
      <Inset className="flex flex-col gap-2">
        {wares.map(({ kind, price, left }) => (
          <div key={kind} className="flex gap-3 items-center">
            <Slot kind={kind} count={left} />
            <div className="flex flex-grow justify-between items-center min-w-0 text-lg leading-tight">
              {capital(kind)}
              {left ? <Coins count={price} /> : <span className="text-sm text-brown-200">Sold out</span>}
            </div>
          </div>
        ))}
      </Inset>
    </>
  );
}

/** A workbench is for anyone (town-8lk.21), and once it is nobody's, theirs to take down as well. */
function Bench({ thing: { id }, game }: Props) {
  return <Inset>{ownerOf(game.world.placed, id) ? 'Anyone can make tools and furniture here' : 'Anyone can make tools and furniture here, or take it down'}</Inset>;
}

/** The bookshelf (town-0jt.2). Who has bought a book is not on the page either. */
function Books() {
  return (
    <div className="flex flex-col gap-2">
      {Object.entries(BOOKS).map(([book, { title, price }]) => (
        <Inset key={book} className="flex gap-3 items-center">
          <Frame name={`book-${book}`} w={16} h={16} />
          <div className="flex-grow min-w-0 text-lg truncate">{title}</div>
          <Coins count={price} />
        </Inset>
      ))}
    </div>
  );
}

/**
 * How someone looks, by their name, in the town or away. The page is still sent how those who left look, a row for each time
 * they came: the last is how they look now. Names are unique.
 */
const lookOf = (game: ServerGame, name: string) => [...game.playerDescriptions.values()].filter((d) => d.name === name).pop()?.character;

/** Whose a part of a panel is, where several have one each. */
const Whose = ({ name, look }: { name: string; look?: string | null }) => (
  <div className="flex gap-3 items-center">
    <Face look={look} />
    <h3 className="min-w-0 font-display text-xl leading-none break-words">{name}</h3>
  </div>
);

/** Whose something is, which leads its panel (town-8lk.17). A long name wraps: it is never cut. */
function Owner({ owner, game, children }: { owner?: { name: string }; game: ServerGame; children?: ReactNode }) {
  return (
    <Inset label="Owner" className="flex gap-3 items-center">
      {owner && <Face look={lookOf(game, owner.name)} />}
      <div className="min-w-0">
        <h3 className="font-display text-3xl leading-none break-words">{owner?.name ?? 'Nobody'}</h3>
        {children && <p className="mt-1 text-sm text-brown-200">{children}</p>}
      </div>
    </Inset>
  );
}

export const FieldOwner = ({ field, game }: { field: Field; game: ServerGame }) => (
  <Owner owner={field.owner} game={game}>
    {cellsText(field)}
  </Owner>
);

// ---------------------------------------------------------------------------
// What players put up (epics town-p59, town-beo)
// ---------------------------------------------------------------------------

// The card of a site, of a building, and of what is in one: whose it is, and then only what is not to be seen on the map. What a
// site looks like by now, and that a building is abandoned, is in its picture.

/** Of what someone put up, whose it is. A campfire is nobody's from the start, and what the map has is the town's: of neither is anything said. */
function WhoseItIs({ thing: { id }, game }: Props) {
  const put = game.world.placed.get(id);
  const canBeOwned = put && (put.area !== undefined || BUILDS[put.kind]?.owned);
  return canBeOwned ? <Owner owner={ownerOf(game.world.placed, id)} game={game} /> : null;
}

/** A building, or a shelter, that nobody has. */
function Abandoned({ thing: { id }, game }: Props) {
  const put = game.world.placed.get(id);
  return put && buildingStage(put) === 'overgrown' ? <Inset>{isShelter(put.kind) ? 'Anyone may sleep here, or take it down' : 'Anyone may take it down'}</Inset> : null;
}

/** How good a home a building is as it stands now (town-eno.27), in its word; nothing of one that is no home, nor of a workshop with no bed above it (town-1cf.2). */
function Home({ thing: { id }, game }: Props) {
  const word = homeWordOf(game.world.placed, game.world.things, id);
  const isEmptyAbove = word === 'bare' && !!BUILDS[game.world.placed.get(id)!.kind].upper && ![...game.world.placed.values()].some((p) => p.area === id && isBed(p.kind));
  return word && !isEmptyAbove ? <Inset label="Home">{capital(word)}</Inset> : null;
}

/** How much is left of what wears: a bar with no number, as of a tool. Nothing shows of what is as new, which has no `wear`. */
function Wear({ thing: { id }, game }: Props) {
  const wear = game.world.things.get(id)?.wear;
  if (wear === undefined) return null;
  return (
    <Inset label="Condition">
      <Bar part={WORN_OUT - wear} whole={WORN_OUT} />
    </Inset>
  );
}

/** The public house, which is not a thing of its own but while it is run-down (publicHouse.ts): its condition, and what that means. */
export function PublicHousePanel({ game: { world } }: { game: ServerGame }) {
  const wanted = woodWanted(world.things);
  return (
    <Inset label="Condition">
      <Bar part={HOUSE_WOOD - wanted} whole={HOUSE_WOOD} />
      <p className="mt-2">{isRunDown(world.things) ? `Run-down: it holds no heat. ${wanted} of ${HOUSE_WOOD} wood still wanted.` : 'In good repair: warmer while its stove is lit.'}</p>
    </Inset>
  );
}

/** The straw of a straw bed or a lean-to (town-4rn.19): how much of it is left, or that there is none. */
function Straw({ thing: { id }, game }: Props) {
  const straw = strawOf(game.world.placed, id);
  if (!straw) return <Inset label="Straw">None in it</Inset>;
  return (
    <Inset label="Straw">
      <Bar part={WORN_OUT - (game.world.things.get(straw.id)?.wear ?? 0)} whole={WORN_OUT} />
    </Inset>
  );
}

// In the order in which something goes up.
const STAGES: Stage[] = ['marked', 'frame', 'walls', 'standing'];

/** How far a site is: a bar in as many steps as it has stages, and no words, as its picture shows which. */
function Progress({ thing: { id }, game }: Props) {
  const put = game.world.placed.get(id);
  // What has no pieces of work has no stages.
  if (!put?.site || !piecesOf(put.kind)) return null;
  return (
    <Inset label="Progress">
      <Steps done={STAGES.indexOf(stageOfSite(put)) + 1} of={STAGES.length} />
    </Inset>
  );
}

/** What is at a site: what waits to be built in, and what is built in, each piece in one of them. Never how much is still to come, which is in the books. */
function Materials({ thing: { id }, game }: Props) {
  const site = game.world.placed.get(id)?.site;
  if (!site) return null;
  const { waiting, builtIn } = materialsOf(site);
  return (
    <>
      <Inset label="Waiting on site">
        <GoodsRow goods={waiting} none="Nothing waiting" />
      </Inset>
      <Inset label="Built in">
        <GoodsRow goods={builtIn} none="Nothing yet" />
      </Inset>
    </>
  );
}

/**
 * A whole field (town-8lk.78): each crop once, with how many of its cells wait for water, and a picture of each of its stages, seed
 * to ripe, over how many are at it, dark where none are; then the bare soil, and who watered what grows.
 */
export function FieldPanel({ field: { plots } }: { field: Field }) {
  const cells = plots.map(({ cell }) => cell);
  const bare = cells.filter(isBare);
  const over = bare.filter(growingOver).length;
  const by = [...new Set(cells.flatMap((cell) => ('by' in cell && cell.by ? doneBy(cell.by) : [])))];
  return (
    <>
      {/* By the crops this page knows: one left open from before a crop was added does not know its stages. */}
      {Object.keys(CROPS).map((crop) => (
        <CropCells key={crop} crop={crop} cells={cells.filter((cell): cell is Planted => !isBare(cell) && cell.crop === crop)} />
      ))}
      {(bare.length > 0 || by.length > 0) && (
        <Inset className="text-sm text-brown-200">
          {bare.length > 0 && <p>{`${bare.length} bare${over ? `, ${over} of them growing over` : ''}`}</p>}
          {by.length > 0 && <p>Watered by {listNames(by)}</p>}
        </Inset>
      )}
    </>
  );
}

/** One crop of a field. */
function CropCells({ crop, cells }: { crop: string; cells: Planted[] }) {
  if (!cells.length) return null;
  const waiting = cells.filter(waits).length;
  const picture = CROP_PICTURES[crop];
  return (
    <Inset>
      <div className="mb-2 flex justify-between items-baseline gap-2">
        <span className="text-lg leading-tight">{capital(crop)}</span>
        {waiting > 0 && <span className="text-sm text-[#8fc7ee]">{`${waiting} ${waiting === 1 ? 'waits' : 'wait'} for water`}</span>}
      </div>
      <div className="flex gap-1.5">
        {CROPS[crop].stages.map(({ word }) => {
          const count = cells.filter((cell) => stageOf(cell) === word).length;
          return (
            <div key={word} title={`${count} ${word}`} className={clsx('flex flex-col items-center gap-1', !count && 'brightness-[.4]')}>
              <Frame name={picture?.name ?? 'soil-bare'} at={picture?.shows[word]} w={16} h={16} />
              <b className={clsx('font-display text-xl leading-none font-normal', word === 'ripe' && 'text-[#f6cf4a]')}>{count}</b>
            </div>
          );
        })}
      </div>
    </Inset>
  );
}

function Shop({ thing: { kind: buyer }, worldId, game }: Props) {
  const market = useSteadyQuery(api.world.market, { worldId });
  const sales = market?.sales.filter((s) => s.buyer === buyer) ?? [];
  return (
    <>
      {/* In one inset, and close together: the stand buys more kinds than fit in a panel otherwise. */}
      <Inset className="flex flex-col gap-1.5">
        {offers(boughtToday(game.world.bought, game.world.clock), buyer).map(({ kind, price, wants }) => (
          <div key={kind} className="flex gap-3 items-center">
            <Slot kind={kind} />
            <div className="flex-grow min-w-0">
              <div className="flex justify-between items-center text-lg leading-tight capitalize">
                {kind}
                <Coins count={price} />
              </div>
              <Bar part={wants} whole={BUYERS[buyer].buys[kind].limit} />
              <p className="text-sm leading-tight text-brown-200">{wants > 0 ? `Wants ${wants} more today` : 'Has all it wants today'}</p>
            </div>
          </div>
        ))}
      </Inset>
      {market && (
        <Inset label="Sold today">
          {sales.length === 0 && <p className="text-brown-200">Nothing yet.</p>}
          {sales.map((s) => (
            <p key={`${s.name}-${s.what}`}>
              {s.name} sold {told({ kind: s.what, count: s.count })} for {coinsText(s.coins)}
            </p>
          ))}
        </Inset>
      )}
    </>
  );
}

/** What is in a chest: the town's, where each has a store of their own, or one in a house, which is its owner's alone until nobody has the house (town-mzt.2). */
function Storage({ thing: { id, kind }, worldId, game }: Props) {
  const isPlaced = game.world.placed.has(id);
  const towns = useSteadyQuery(api.world.worldState, isPlaced ? 'skip' : { worldId })?.stores;
  const all = useSteadyQuery(api.world.storedIn, isPlaced ? { worldId, store: id } : 'skip') ?? towns?.filter((s) => s.store === kind);
  if (!all) return null;
  const owner = ownerOf(game.world.placed, id)?.name;
  const stores = [...all].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  if (!stores.length) return <Inset>{isPlaced ? 'Nothing in it' : 'Nobody has put anything away.'}</Inset>;
  return (
    <>
      {stores.map(({ name, look, items }, i) => (
        <Inset key={name ?? i} className="flex flex-col gap-2">
          {/* An owner is named above. */}
          {(!owner || name !== owner) && <Whose name={name ?? 'Someone'} look={look} />}
          <Goods goods={items} />
        </Inset>
      ))}
    </>
  );
}

const KINDS = Object.keys(STACK_KINDS);
type Good = { kind: string; count: number; freshness?: string; wear?: number };
const MOST_APART = 5;
/** Goods in the order of their kinds, only those that there are, as they can be of more kinds than fit in a panel (town-3fb.14). Each tool, or piece of furniture, is by itself, the least worn first, but for many worn alike: a chest has no limit. */
function Goods({ goods }: { goods: Good[] }) {
  const sorted = [...goods].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.wear ?? 0) - (b.wear ?? 0));
  return (
    <div className="flex flex-wrap gap-2">
      {sorted.flatMap(({ kind, count, freshness: looks, wear }, i) =>
        isOneThing(kind) ? (count > MOST_APART ? [count] : Array<number>(count).fill(1)).map((many, n) => <Socket key={`${i}-${n}`} item={{ kind, count: many, wear }} />) : [<Slot key={i} kind={kind} count={count} stale={looks === 'stale'} />],
      )}
    </div>
  );
}

const WRITTEN_UP = { morning: 'as of this morning', start: 'as of the start of the chapter', end: "at the chapter's end", now: 'as of earlier today' };

const WINTER_STOCK = [
  ['food', 'Food, in meals'],
  ['wood', 'Firewood'],
  ['warmBeds', 'Warm beds'],
] as const;

/** The hard winter (town-eno.39): what the town has of what it needs, and what the winter does. How to get ready is on the board that characters read. */
function WinterPaper({ section: { text, lines, stock, need, asOf, dead } }: { section: WinterSection }) {
  return (
    <div className="ui-paper">
      <h3>The hard winter</h3>
      <p>{text}</p>
      {need && stock && asOf && (
        <div className="my-2">
          {WINTER_STOCK.map(([what, name]) => (
            <div key={what} className="flex justify-between items-center gap-2 py-0.5">
              {name}
              <span className="whitespace-nowrap">
                <b className="font-display text-2xl leading-none font-normal">{stock[what]}</b> of {need[what]}
              </span>
            </div>
          ))}
          <p className="text-center text-sm mt-1">{WRITTEN_UP[asOf]}</p>
        </div>
      )}
      {(need ? [STOPS, KILLS, ...(dead ? [deadText(dead)] : [])] : lines).map((line) => (
        <p key={line} className="mt-1 break-words">
          {line}
        </p>
      ))}
    </div>
  );
}

// As it is written up, so as characters read it: the coins on it may be older than those on a sheet.
function Board({ worldId }: Props) {
  const market = useSteadyQuery(api.world.market, { worldId });
  if (!market) return null;
  return (
    <>
      {market.board.map((section) =>
        section.kind === 'day' ? (
          <div key="day" className="ui-paper">
            <h3 className="!mb-0">{section.day ? `Day ${section.day} of ${section.days}` : section.text}</h3>
          </div>
        ) : section.kind === 'winter' ? (
          <WinterPaper key="winter" section={section} />
        ) : section.kind === 'publicHouse' ? (
          <div key="publicHouse" className="ui-paper">
            <h3>Public house</h3>
            <p>{section.text}</p>
          </div>
        ) : section.kind === 'standings' ? (
          <div key="standings" className="ui-paper">
            <h3>{section.day ? `Day ${section.day} of ${section.days}` : 'Coins'}</h3>
            {section.standings.map((s) => (
              <div key={s.name} className="flex justify-between items-center gap-2 py-0.5">
                <span className="truncate">
                  {s.place}. {s.name}
                </span>
                {'coins' in s && <Coins count={s.coins} />}
              </div>
            ))}
            <p className="text-center text-sm mt-1">{section.asOf ? WRITTEN_UP[section.asOf] : 'Nothing is written up yet.'}</p>
          </div>
        ) : section.kind === 'merchant' ? (
          <div key="merchant" className="ui-paper">
            <h3>Visiting merchant</h3>
            {section.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        ) : section.kind === 'trades' ? (
          <div key="trades" className="ui-paper">
            <h3>Trades</h3>
            {section.lines.map((line) => (
              <p key={line} className="break-words">
                {line}
              </p>
            ))}
          </div>
        ) : section.kind === 'jobsToTake' ? (
          <div key="jobsToTake" className="ui-paper">
            <h3>Jobs to take</h3>
            {/* In their hirers' own words where they are in quotes: shown as the plain text they are. */}
            {section.jobs.map((j) => (
              <p key={j.number} className="break-words">
                {boardPostText(j)}
              </p>
            ))}
          </div>
        ) : section.kind === 'jobs' ? (
          <div key="jobs" className="ui-paper">
            <h3>Jobs</h3>
            {section.jobs.map((j) => (
              <p key={j.number} className={`break-words ${j.overdue || j.state === 'unfinished' ? 'ui-late' : ''}`}>
                {boardJobText(j)}
              </p>
            ))}
          </div>
        ) : (
          <div key="debts" className="ui-paper">
            <h3>Debts</h3>
            {section.debts.map((d) => (
              <p key={d.number} className={d.state === 'overdue' || d.state === 'unpaid' ? 'ui-late' : undefined}>
                {boardDebtText(d)}
              </p>
            ))}
          </div>
        ),
      )}
      {/* In their writers' own words (town-8lk.40): shown as the plain text they are. */}
      <div className="ui-paper">
        <h3>Notices</h3>
        {market.notices.length === 0 && <p className="text-center text-sm">No notices are up.</p>}
        {market.notices.map(({ name, title, text }) => (
          <p key={name} className="py-1 break-words">
            <b>{name}:</b> {title}
            {title && text && <br />}
            {text}
          </p>
        ))}
      </div>
    </>
  );
}
