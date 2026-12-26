import type { ReactNode } from 'react';
import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { BOARD, BOOKSHELF } from '../../convex/aiTown/board.ts';
import { BOOKS } from '../../convex/aiTown/books.ts';
import { BUYERS, STAND, boughtToday, offers } from '../../convex/aiTown/buyers.ts';
import { coinsText } from '../../convex/aiTown/chapter.ts';
import { CONTAINERS, heldIn } from '../../convex/aiTown/containers.ts';
import { WINDMILL } from '../../convex/aiTown/crafting.ts';
import { boardDebtText } from '../../convex/aiTown/debtWords.ts';
import { Field, cellsText, doneBy, fieldParts } from '../../convex/aiTown/fields.ts';
import { FIRE_PIT, MAX_LOGS, OVEN, fireView } from '../../convex/aiTown/fires.ts';
import { listNames } from '../../convex/aiTown/names.ts';
import { RENTS } from '../../convex/aiTown/rents.ts';
import { CROPS, isBare, stageOf, waits } from '../../convex/aiTown/soil.ts';
import { WOOD, told } from '../../convex/aiTown/stacks.ts';
import { CHEST, STORES } from '../../convex/aiTown/stores.ts';
import type { PanelKind } from '../panels.ts';
import { CROP_PICTURES } from '../pictures.ts';
import { ServerGame } from '../hooks/serverGame.ts';
import { FIRE_FRAMES } from './Campfire.tsx';
import { Bar, Coins, Face, Frame, Inset, Slot } from './Panel.tsx';

// What a tap on a thing in the town, or on a field, opens (town-3fb.9, town-8lk.17). For watching only: nothing in them buys,
// sells or takes. Which things have one, and their titles, are in panels.ts.

type Props = { kind: string; worldId: Id<'worlds'>; game: ServerGame };

const VIEWS: Record<PanelKind, (props: Props) => ReactNode> = {
  [STAND]: Shop,
  [CHEST]: Storage,
  [BOARD]: Notices,
  [FIRE_PIT]: Campfire,
  [OVEN]: Oven,
  [WINDMILL]: Fee,
  [BOOKSHELF]: Books,
};

export function ThingPanel(props: Props & { kind: PanelKind }) {
  const View = VIEWS[props.kind];
  return <View {...props} />;
}

type FirePictures = { lit: string; out: string; w: number; h: number };
function Campfire({ game }: Props) {
  return <Fire game={game} kind={FIRE_PIT} pictures={{ lit: 'campfire-lit', out: 'campfire', w: FIRE_FRAMES.w, h: FIRE_FRAMES.h }} />;
}

function Oven(props: Props) {
  return (
    <div className="flex flex-col gap-2">
      <Fire game={props.game} kind={OVEN} pictures={{ lit: 'oven-lit', out: 'oven', w: 32, h: 32 }} />
      <Fee {...props} />
    </div>
  );
}

// The map's one fire pit (town-8lk.3), or its one oven. Its state is among the world's things, which the page is sent as they are.
function Fire({ game, kind, pictures }: { game: ServerGame; kind: string; pictures: FirePictures }) {
  const thing = game.worldMap.things.find((t) => t.kind === kind);
  if (!thing) return null;
  const { lit, logs, left, hours } = fireView(game.world.things, thing);
  const goods = Object.keys(CONTAINERS[kind]).flatMap((goodsKind) => (goodsKind === WOOD ? [] : { kind: goodsKind, count: heldIn(game.world.things, thing.id, goodsKind) }));
  const inIt = goods.filter(({ count }) => count > 0);
  return (
    <div className="flex flex-col gap-2">
      <Inset className="flex gap-3 items-center">
        <Frame name={lit ? pictures.lit : pictures.out} w={pictures.w} h={pictures.h} />
        <div className="flex-grow min-w-0">
          <div className="text-lg">{lit ? 'Burning' : 'Out'}</div>
          {lit && <Bar part={left} whole={MAX_LOGS} />}
          <p className="text-sm text-brown-200">{lit ? `Goes out in about ${hours} ${hours === 1 ? 'hour' : 'hours'}` : 'Needs wood to burn'}</p>
        </div>
      </Inset>
      <Inset label="Wood" className="flex gap-3 items-center">
        <Slot kind={WOOD} count={logs} />
        <p>{logs > 0 ? `${logs} of ${MAX_LOGS} logs` : 'No wood in it'}</p>
      </Inset>
      <Inset label="Ingredients" className="flex flex-wrap gap-2">
        {inIt.length === 0 && <p className="text-brown-200">Nothing in it.</p>}
        {inIt.map((g) => (
          <Slot key={g.kind} {...g} />
        ))}
      </Inset>
    </div>
  );
}

/** What a thing is rented for (town-0jt.3). Who has paid is not on the page: the server tells it to each for themselves. */
function Fee({ kind }: Props) {
  const { price, use } = RENTS[kind];
  return (
    <Inset label="Fee">
      <div className="flex justify-between items-center text-lg">
        A day to {use} here
        <Coins count={price} />
      </div>
      <p className="text-sm text-brown-200">Each pays for themselves, until morning</p>
    </Inset>
  );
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

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Whose a field is, which leads its panel (town-8lk.17), in the town or away. The page is still sent how those who left look,
 * a row for each time they came: the last is how they look now. Names are unique. A long name wraps: it is never cut.
 */
export function FieldOwner({ field, game }: { field: Field; game: ServerGame }) {
  const { owner } = field;
  const look = owner && [...game.playerDescriptions.values()].filter((d) => d.name === owner.name).pop()?.character;
  return (
    <Inset label="Owner" className="flex gap-3 items-center">
      {owner && <Face look={look} />}
      <div className="min-w-0">
        <h3 className="font-display text-3xl leading-none break-words">{owner?.name ?? 'Nobody'}</h3>
        <p className="mt-1 text-sm text-brown-200">{cellsText(field)}</p>
      </div>
    </Inset>
  );
}

/** A whole field, in the parts and words that `look` tells it in (fields.ts). */
export function FieldPanel({ field }: { field: Field }) {
  // A page left open from before a crop was added does not know its stages.
  const known = { ...field, plots: field.plots.filter(({ cell }) => isBare(cell) || cell.crop in CROPS) };
  return (
    <Inset className="flex flex-col gap-3">
      {fieldParts(known).map(({ count, what, crop, plots }, i) => {
        // Those that wait may have been watered by several, each cell by its last.
        const by = [...new Set(plots.flatMap(({ cell }) => ('by' in cell && cell.by ? doneBy(cell.by) : [])))];
        const [{ cell }] = plots;
        const last = waits(cell) ? 'last watered' : 'watered';
        const picture = crop ? CROP_PICTURES[crop] : undefined;
        return (
          <div key={i} className="flex gap-3 items-center">
            <Frame name={picture?.name ?? 'soil-bare'} at={isBare(cell) ? 0 : picture?.shows[stageOf(cell)]} w={16} h={16} />
            <div className="min-w-0">
              <div className="text-lg">
                {count} {what}
              </div>
              {crop && <p className="text-sm text-brown-200">{capital(crop) + (by.length ? `, ${last} by ${listNames(by)}` : '')}</p>}
            </div>
          </div>
        );
      })}
    </Inset>
  );
}

function Shop({ kind: buyer, worldId, game }: Props) {
  const market = useQuery(api.world.market, { worldId });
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

function Storage({ kind: store, worldId }: Props) {
  const all = useQuery(api.world.worldState, { worldId })?.stores;
  if (!all) return null;
  const stores = all.filter((s) => s.store === store).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  if (stores.length === 0) return <Inset>Nobody has put anything away.</Inset>;
  return (
    <div className="flex flex-col gap-2">
      {stores.map(({ name, look, items }, i) => (
        <Inset key={name ?? i} className="flex gap-3 items-center">
          <Face look={look} />
          <div className="min-w-0">
            <h3 className="font-display text-xl leading-none mb-2 truncate">{name ?? 'Someone'}</h3>
            {/* Only what there is: a store holds more kinds than fit in a panel (town-3fb.14). */}
            <div className="flex flex-wrap gap-2">
              {Object.keys(STORES[store].holds).map((kind) => {
                const item = items.find((it) => it.kind === kind);
                return item && <Slot key={kind} kind={kind} count={item.count} stale={item.freshness === 'stale'} />;
              })}
            </div>
          </div>
        </Inset>
      ))}
    </div>
  );
}

const WRITTEN_UP = { morning: 'as of this morning', start: 'as of the start of the chapter', end: "at the chapter's end", now: 'as of earlier today' };

// As it is written up, so as characters read it: the coins on it may be older than those on a sheet.
function Notices({ worldId }: Props) {
  const sections = useQuery(api.world.market, { worldId })?.board;
  if (!sections) return null;
  return (
    <>
      {sections.map((section) =>
        section.kind === 'standings' ? (
          <div key="standings" className="ui-paper">
            <h3>{section.day ? `Day ${section.day} of ${section.days}` : 'Coins'}</h3>
            {section.standings.map((s) => (
              <div key={s.name} className="flex justify-between items-center gap-2 py-0.5">
                <span className="truncate">
                  {s.place}. {s.name}
                </span>
                <Coins count={s.coins} />
              </div>
            ))}
            <p className="text-center text-sm mt-1">{section.asOf ? WRITTEN_UP[section.asOf] : 'Nothing is written up yet.'}</p>
          </div>
        ) : (
          <div key="debts" className="ui-paper">
            <h3>Debts</h3>
            {section.debts.length === 0 && <p className="text-center text-sm">No debts this chapter.</p>}
            {section.debts.map((d) => (
              <p key={d.number} className={d.state === 'overdue' || d.state === 'unpaid' ? 'ui-late' : undefined}>
                {boardDebtText(d)}
              </p>
            ))}
          </div>
        ),
      )}
    </>
  );
}
