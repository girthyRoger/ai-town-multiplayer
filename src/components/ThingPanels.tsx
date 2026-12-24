import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { BOARD } from '../../convex/aiTown/board.ts';
import { BUYERS, STAND, boughtToday, isBuyer, offers } from '../../convex/aiTown/buyers.ts';
import { coinsText } from '../../convex/aiTown/chapter.ts';
import { boardDebtText } from '../../convex/aiTown/debtWords.ts';
import { CHEST, STORES, isStore } from '../../convex/aiTown/stores.ts';
import { ServerGame } from '../hooks/serverGame.ts';
import { Bar, Coins, Face, Inset, Slot } from './Panel.tsx';

// What a tap on a thing in the town opens (town-3fb.9): the stand, the chest and the notice board. For
// watching only: nothing in them buys, sells or takes.

/** The kinds of thing with a panel, and what it is titled. */
export const PANEL_TITLES: Record<string, string> = { [STAND]: 'The stand', [CHEST]: 'The chest', [BOARD]: 'Notice board' };

type Props = { kind: string; worldId: Id<'worlds'>; game: ServerGame };

export function ThingPanel(props: Props) {
  if (isBuyer(props.kind)) return <Shop {...props} />;
  if (isStore(props.kind)) return <Storage {...props} />;
  return <Notices {...props} />;
}

function Shop({ kind: buyer, worldId, game }: Props) {
  const market = useQuery(api.world.market, { worldId });
  const sales = market?.sales.filter((s) => s.buyer === buyer) ?? [];
  return (
    <>
      <div className="flex flex-col gap-2">
        {offers(boughtToday(game.world.bought, game.world.clock), buyer).map(({ kind, price, wants }) => (
          <Inset key={kind} className="flex gap-3 items-center">
            <Slot kind={kind} />
            <div className="flex-grow min-w-0">
              <div className="flex justify-between items-center text-lg capitalize">
                {kind}
                <Coins count={price} />
              </div>
              <Bar part={wants} whole={BUYERS[buyer].buys[kind].limit} />
              <p className="text-sm text-brown-200">{wants > 0 ? `Wants ${wants} more today` : 'Has all it wants today'}</p>
            </div>
          </Inset>
        ))}
      </div>
      {market && (
        <Inset label="Sold today">
          {sales.length === 0 && <p className="text-brown-200">Nothing yet.</p>}
          {sales.map((s) => (
            <p key={`${s.name}-${s.what}`}>
              {s.name} sold {s.count} {s.what} for {coinsText(s.coins)}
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
            <div className="flex gap-2">
              {Object.keys(STORES[store].holds).map((kind) => {
                const item = items.find((it) => it.kind === kind);
                return <Slot key={kind} kind={kind} count={item?.count ?? 0} stale={item?.freshness === 'stale'} />;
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
