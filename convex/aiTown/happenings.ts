// What follows from what has happened to something that outlives a command, one place for each kind of happening
// (town-gko.3): who is told, what the town's own log gets, the copy kept for the page, the board written up. The
// transitions (in chapter.ts, trades.ts) change their own state and answer with what happened, and know nothing of
// this. `Game.happened` runs it, in order; the player API's replay of queued commands does not. What a new day
// brings is laid out the same way in morning.ts.
import { ChapterHappened, ChapterTold, goodDaysOf } from './chapter';
import { distance } from '../util/geometry';
import { DebtHappened, playerFor } from './debts';
import { PostHappened, postTold } from './jobPosts';
import { JobHappened, jobTold, termsOf, toldOf } from './jobs';
import { KeptHappened, News, changeKept, keptItems } from './kept';
import { AllowedHappened, isAllowedNews, withAllowed } from './permissions';
import type { Player } from './player';
import type { Debt, DebtNews } from './debt';
import type { EventData } from './eventLog';
import type { Game } from './game';
import type { DeathHappened } from './dying';
import type { FeedHappened } from './feeding';
import type { LiftHappened } from './lifting';
import { parseGameId } from './ids';
import { playerName } from './names';
import { FLUTE_HEARD, MerchantHappened } from './merchant';
import type { TreatHappened } from './merchantCommands';
import type { MerchantTold } from './merchantWords';
import { POT_OF_TEA, WRAPPED_GIFT } from './treats';
import { areaName } from './areas';
import { usePlaced } from './upkeep';
import type { NotDone } from './refusals';
import type { Refunded } from './refunds';
import { SEATING_KINDS } from './seating';
import { TakingsTold, TookIn, withTakings } from './takings';
import { COINS, OfferHappened, endAsTold, tradesLeft } from './trades';
import { canSeePlayer, sameArea, seenFrom } from './vision';
import { WitheredHappened, withWithered, witheredAmong } from './withered';
import type { PutAway } from './putAway';
import type { PutDown, WorkHappened } from './work';

/** The engine refused a command that its player was answered is done (command.ts). */
type NotDoneHappened = { what: 'notDone'; playerId: string; character: string; notDone: NotDone };
/** Felled trees have grown back (trees.ts); `trees`: their ids. */
export type ForestHappened = { what: 'treesGrown'; trees: string[] };
/** The building they were in was taken down (takeDown.ts): they are in front of where it stood. */
export type PutOut = { what: 'putOut'; playerId: string; now: number; was: PutDown };
/** Nobody cared for what was put up for too long (building.ts), and it goes. */
export type PlacedHappened = { what: 'lapsed'; id: string };
/** Somebody took down what a character had left unused until it was anyone's (upkeep.ts). */
export type PulledDown = { what: 'pulledDown'; character: string; id: string; kind: string };
/** Something of someone's was taken down, by its name, as a new map has no ground for it. */
export type TakenDown = { what: 'takenDown'; name: string; owner: string };
export type Happened = MerchantHappened | TreatHappened | JobHappened | PostHappened | AllowedHappened | TookIn | Refunded | PulledDown | PutOut | TakenDown | PlacedHappened | ChapterHappened | OfferHappened | DebtHappened | KeptHappened | WorkHappened | ForestHappened | DeathHappened | LiftHappened | FeedHappened | WitheredHappened | NotDoneHappened | PutAway;
type Follows = { [What in Happened['what']]: (game: Game, happened: Extract<Happened, { what: What }>) => void };

/** Someone is told of the chapter: as it moves on, or what they missed as they come in (`chapterNews`). */
export function tellChapter(game: Game, playerId: string, told: ChapterTold) {
  game.recordEvent({ kind: 'chapter', playerId, ...told }, [playerId]);
}

/** News that came with houses, or later, which a CLI from then on shows in its own words; the rest came with debts. */
const OF_THEIRS: ReadonlySet<News['news']> = new Set(['built', 'lapsed', 'takings', 'withered', 'allowed', 'disallowed', 'job', 'putAway']);
type Hearer = Pick<Player, 'human' | 'knowsDebts' | 'knowsTakings'>;
/** Whether the CLI of someone in the town is told such news: what it would not show waits for one that does (town-r1r.4). */
const hears = (player: Hearer, { news }: Pick<News, 'news'>) => !!(OF_THEIRS.has(news) ? player.knowsTakings : player.knowsDebts);

/** Someone is told of a debt of theirs, of what is kept for them, or of what became of what is theirs: now, if they are in the town and their CLI is told of such, and else once both are so. */
export function tellNews(game: Game, character: string, told: News) {
  const { players, kept } = game.world;
  const player = playerFor({ players: () => players.values() }, character) as Player | undefined;
  if (player && hears(player, told)) sayNews(game, player, told);
  else changeKept(kept, character, { news: [...(kept.get(character)?.news ?? []), told] });
}

/** What someone in the town has not been told yet (`tellNews`), which they are now: all that their CLI is told of. */
export function takeNews(game: Game, player: Hearer): News[] {
  const { news = [] } = game.world.kept.get(player.human!) ?? {};
  const heard = news.filter((n) => hears(player, n));
  if (heard.length) changeKept(game.world.kept, player.human!, { news: news.filter((n) => !hears(player, n)) });
  return heard;
}

/** That a debt is overdue, if either of its two is still to be told so, is told of it as it is by then: last, or not at all. */
function reviseOverdue({ world: { kept } }: Game, { number, owes, owed, state, left }: Debt) {
  for (const { character } of [owes, owed]) {
    const news = kept.get(character)?.news ?? [];
    const waits = news.find((n) => n.news === 'overdue' && n.number === number);
    if (waits) changeKept(kept, character, { news: [...news.filter((n) => n !== waits), ...(state === 'overdue' ? [{ ...waits, count: left } as News] : [])] });
  }
}

/** Tells them. `withCoins`: and, of coins paid through the town, how many they hold now. */
export function sayNews(game: Game, player: Player, told: News, withCoins = true) {
  const { kept } = game.world;
  if (told.news === 'takenDown' || told.news === 'lapsed') {
    const { news, ...how } = told;
    game.recordEvent({ kind: news, playerId: player.id, ...how } as EventData, [player.id]);
    return;
  }
  if (told.news === 'built') {
    const { news, ...what } = told;
    game.recordEvent({ kind: news, playerId: player.id, ...what, mine: true }, [player.id]);
    return;
  }
  if (told.news === 'takings' || told.news === 'withered') {
    const { news, ...what } = told;
    game.recordEvent({ kind: news, playerId: player.id, ...what } as EventData, [player.id]);
    return;
  }
  if (told.news === 'job') {
    const { news, ...what } = told;
    game.recordEvent({ kind: news, playerId: player.id, ...what }, [player.id]);
    return;
  }
  if (told.news === 'putAway') {
    const { news, ...what } = told;
    // From now on they are told, away from the board, that something is kept for them; taken by then, it is no news.
    if (!keptItems(kept, player.human).length) return;
    changeKept(kept, player.human!, { told: true });
    game.recordEvent({ kind: news, playerId: player.id, ...what }, [player.id]);
    return;
  }
  if (isAllowedNews(told)) {
    game.recordEvent({ kind: 'allowed', playerId: player.id, ...told }, [player.id]);
    return;
  }
  const now: DebtNews = { ...told };
  if (now.news === 'paid' && now.through) {
    if (now.what === COINS) {
      if (withCoins) now.coins = player.coins ?? 0;
    } else if (keptItems(kept, player.human).some((i) => i.kind === now.what)) {
      now.kept = true;
      changeKept(kept, player.human!, { told: true });
    }
  }
  game.recordEvent({ kind: 'debt', playerId: player.id, ...now }, [player.id]);
}

/** A change that was asked for is not any more: whoever is still to be told of it, being away, is not. Answers with who that was. */
function dropAsked({ world: { kept } }: Game, of: 'job' | 'debt', number: number, characters: string[]) {
  const isAsk = (n: News) => (of === 'job' ? n.news === 'job' && n.how === 'changeAsked' : n.news === 'changeAsked') && 'number' in n && n.number === number;
  return characters.filter((character) => {
    const news = kept.get(character)?.news ?? [];
    const left = news.filter((n) => !isAsk(n));
    if (left.length < news.length) changeKept(kept, character, { news: left });
    return left.length < news.length;
  });
}

const playerOf = (game: Game, id: string) => game.world.players.get(parseGameId('players', id));

/** Whoever it is about is told; away, once they are back, unless it has been taken back, or given again, by then. */
function tellAllowed(game: Game, { what: news, permission: { owner, who, what } }: AllowedHappened) {
  const { kept } = game.world;
  const told = { news, with: owner.name, what };
  const waits = kept.get(who.character)?.news ?? [];
  const left = withAllowed(waits, told);
  if (left.length < waits.length) changeKept(kept, who.character, { news: left });
  else tellNews(game, who.character, told);
}

/** Everyone in the town is told of the merchant; and whoever sleeps, but for what is over as they wake. */
function tellMerchant(game: Game, told: MerchantTold) {
  const all = [...game.world.players.values()].filter((p) => p.human && !(told.what === 'night' && p.outCold)).map((p) => p.id);
  if (all.length) game.recordEvent({ kind: 'merchant', ...told }, all);
}
const calledIn = (game: Game, ids: string[]) => ids.map((id) => playerName(game.playerDescriptions, id));

/** Someone did something for one who had collapsed: both are lifted by it. */
function lookedAfter(game: Game, by: string, playerId: string) {
  const nameOf = (id: string) => playerName(game.playerDescriptions, id);
  playerOf(game, playerId)?.lookedAfterBy(nameOf(by));
  playerOf(game, by)?.lookedAfter(nameOf(playerId));
}

// The type checker asks for a row here for every kind.
const FOLLOWS: Follows = {
  putAway: (game, { what: news, character, ...how }) => tellNews(game, character, { news, ...how }),
  chapterBegan: (game, { day, days, score, held }) => {
    for (const { playerId } of held) tellChapter(game, playerId, { what: 'began', day, days, ...(score ? { score } : {}) });
    // The last one's final standings come down (town-3fb.6).
    game.writeBoard('start');
  },
  chapterLastDay: (game, { day, days, held }) => {
    for (const { playerId } of held) tellChapter(game, playerId, { what: 'lastDay', day, days });
  },
  chapterEnded: (game, { held }) => {
    for (const { playerId, coins, goodTime } of held) tellChapter(game, playerId, { what: 'ended', coins, ...(goodTime === undefined ? {} : { goodDays: goodDaysOf(goodTime) }) });
    game.writeBoard('end');
  },
  offerMade: (game, { offer: { id, from, to, give, want, job }, inPlaceOf }) => {
    game.recordEvent({ kind: 'tradeOffer', playerId: to, other: from, offer: id, give, want, ...(job ? { job } : {}), ...(inPlaceOf ? { inPlaceOf } : {}) }, [to]);
  },
  offerEnded: (game, { offer, end, newsTo, debts, job: taken, after }) => {
    const { left: _, ...made } = offer;
    game.endedOffers.push({ ...made, end });
    const { id, from, to, give, want, job, conversationId: talk } = offer;
    const of = job ? { job } : {};
    const characterOf = (playerId: string) => playerOf(game, playerId)?.human ?? '';
    const row = { offer: id, playerId: from, other: to, characters: [characterOf(from), characterOf(to)], ...(talk ? { conversationId: talk } : {}) };
    // The town's own log, told to nobody: with why exactly it failed.
    if (end.how === 'accepted') game.log({ kind: 'traded', ...row, gave: give, got: want, ...of });
    else game.log({ kind: 'offerEnded', ...row, give, want, ...of, end });
    for (const playerId of newsTo) {
      const other = playerId === from ? to : from;
      if (taken) {
        tellNews(game, characterOf(playerId), jobTold({ how: 'taken', job: taken }, playerId === from ? 'hirer' : 'worker'));
        continue;
      }
      if (end.how === 'accepted') {
        const [gave, got] = playerId === from ? [give, want] : [want, give];
        const mine = characterOf(playerId);
        const owed = debts?.map(({ number, owes, what, count, by }) => ({ number, mine: owes.character === mine, what, count, by: by! }));
        const stored = after?.[playerId === from ? 'from' : 'to'].intoStore;
        game.recordEvent({ kind: 'tradeDone', playerId, other, gave, got, coins: playerOf(game, playerId)?.coins ?? 0, ...(stored ? { stored } : {}), ...(owed ? { debts: owed } : {}) }, [playerId]);
      } else {
        game.recordEvent({ kind: 'tradeOver', playerId, other, mine: playerId === from, give, want, ...of, end: endAsTold(offer, end, playerId) }, [playerId]);
      }
    }
  },
  // The two are told as they are of the trade (`offerEnded`).
  debtMade: (game, { debt: { number, owes, owed, what, count, by, offer } }) => {
    game.log({ kind: 'debtMade', debt: number, characters: [owes.character, owed.character], what, count, by, offer });
  },
  debtPaid: (game, { debt, count, day, through, otherwise }) => {
    const { number, owes, owed, what, left, by } = debt;
    const way = { ...(through ? { through } : {}), ...(through && owed.gone ? { gone: true } : {}) };
    dropAsked(game, 'debt', number, [owes.character, owed.character]);
    game.log({ kind: 'debtPaid', debt: number, characters: [owes.character, owed.character], what, count, left, chapterDay: day, ...(through ? { through } : {}) });
    if (!owed.gone) tellNews(game, owed.character, { news: 'paid', number, with: owes.name, what, count, owed: left + count, by, day, ...way });
    // Answered already, unless it went otherwise than they were told.
    if (otherwise) tellNews(game, owes.character, { news: 'youPaid', number, with: owed.name, what, count, left, by, day, ...way });
    reviseOverdue(game, debt);
  },
  debtMoved: (game, { debt, was }) => {
    const { number, owes, owed, what, count, left, by, state } = debt;
    game.log({ kind: 'debtMoved', debt: number, characters: [owes.character, owed.character], what, count, left, by, was, state });
    reviseOverdue(game, debt);
    if (!debt.change) dropAsked(game, 'debt', number, [owes.character, owed.character]);
    if (state !== 'overdue' && state !== 'unpaid') return;
    if (!owes.gone) tellNews(game, owes.character, { news: state, number, with: owed.name, mine: true, what, count: left, by });
    if (!owed.gone) tellNews(game, owed.character, { news: state, number, with: owes.name, mine: false, what, count: left, by });
  },
  // As it is taken, the two are told as the offer is over (`offerEnded`).
  job: (game, happened) => {
    const { how, job, by } = happened;
    const { number, hirer, worker, work, done, change } = job;
    const terms = how === 'changeAsked' ? change?.terms : how === 'changed' ? termsOf(job) : undefined;
    game.log({ kind: 'jobMoved', job: number, characters: [hirer.character, worker.character], how, work, done, ...(by ? { by } : {}), ...(terms ? { terms } : {}) });
    const heard = change && how !== 'changeAsked' ? [] : dropAsked(game, 'job', number, [hirer.character, worker.character]);
    for (const side of toldOf(happened)) if (!job[side].gone && !(how === 'changeWithdrawn' && heard.includes(job[side].character))) tellNews(game, job[side].character, jobTold(happened, side));
  },
  // Taken, it is logged as the job it is now.
  jobPost: (game, happened) => {
    const { how, post } = happened;
    const { number, hirer, work } = post;
    if (how !== 'taken') game.log({ kind: 'jobMoved', job: number, characters: [hirer.character], how, work, done: 0 });
    if (happened.how === 'posted' || happened.how === 'cancelled') return;
    tellNews(game, hirer.character, happened.how === 'taken' ? jobTold({ how: 'taken', job: happened.job }, 'hirer') : postTold(happened));
  },
  // Let go, or outstanding again, it is logged as that by `debtMoved`.
  debtChange: (game, { how, debt, was, by }) => {
    const { number, owes, owed, what, left, forJob } = was;
    const to = how === 'changeAsked' ? debt.change : how === 'changed' ? debt : undefined;
    const terms = to && { to: { left: to.left, ...(to.by === undefined ? {} : { by: to.by }) } };
    game.log({ kind: 'debtChange', debt: number, characters: [owes.character, owed.character], how, by, what, left, ...(was.by === undefined ? {} : { day: was.by }), ...terms });
    const [me, other] = by === 'owes' ? [owes, owed] : [owed, owes];
    const heard = dropAsked(game, 'debt', number, [me.character, other.character]);
    if (other.gone || (how === 'changeWithdrawn' && heard.includes(other.character))) return;
    tellNews(game, other.character, {
      news: how, number, with: me.name, mine: by === 'owed', what, count: left, ...(was.by === undefined ? {} : { by: was.by }), ...(forJob ? { forJob } : {}), ...terms,
      ...(how === 'changeAsked' && was.change && was.change.from !== by ? { instead: true } : {}),
    });
  },
  allowed: tellAllowed,
  disallowed: tellAllowed,
  notDone: (game, { playerId, character, notDone }) => game.recordEvent({ kind: 'notDone', playerId, character, ...notDone }, [playerId]),
  // Whoever begins to fish or to cut a tree puts down what they were at.
  putDown: (game, { playerId, was: { eating, ...worked } }) => {
    const player = playerOf(game, playerId);
    if (eating) player?.tellAte(game, eating, 'stopped');
    if (Object.keys(worked).length) player?.tellWorked(game, worked, 'stopped');
  },
  // Whoever and whatever was on the ground of one is somewhere else now.
  treesGrown: (game) => game.rejoin('treeGrew'),
  lapsed: (game, { id }) => game.lapse(id),
  takenDown: (game, { name, owner }) => tellNews(game, owner, { news: 'takenDown', name }),
  // Who is there hears of it with what they are told next: it wakes nobody (salience.ts). Else one line of each kind waits for them, however many paid.
  tookIn: (game, { character, takings }) => {
    const { players, kept } = game.world;
    const player = playerFor({ players: () => players.values() }, character) as Player | undefined;
    if (player && hears(player, { news: 'takings' })) {
      game.recordEvent({ kind: 'takings', playerId: player.id, ...takings, there: true }, [player.id]);
      return;
    }
    const news = kept.get(character)?.news ?? [];
    const before = news.find((n): n is TakingsTold => n.news === 'takings' && n.for === takings.for);
    changeKept(kept, character, { news: [...news.filter((n) => n !== before), withTakings(before, takings)] });
  },
  // At once to one who is there, since their coins have changed.
  refunded: (game, { character, coins }) => {
    const takings = { for: 'refund' as const, coins };
    const player = playerFor({ players: () => game.world.players.values() }, character) as Player | undefined;
    if (player && hears(player, { news: 'takings' })) sayNews(game, player, { news: 'takings', ...takings });
    else FOLLOWS.tookIn(game, { what: 'tookIn', character, takings });
  },
  // One line waits, whoever is in the town: they are told as they next see its ground (`Player.noticeWithered`).
  withered: ({ world: { kept } }, { character, plots }) => {
    const news = kept.get(character)?.news ?? [];
    const before = witheredAmong(news);
    changeKept(kept, character, { news: [...news.filter((n) => n !== before), withWithered(before, plots)] });
  },
  pulledDown: (game, { character, id, kind }) => tellNews(game, character, { news: 'lapsed', thingId: id, what: kind, now: 'pulledDown' }),
  putOut: (game, { playerId, now, was: { eating, ...worked } }) => {
    const player = playerOf(game, playerId)!;
    if (eating) player.tellAte(game, eating, 'moved');
    if (Object.keys(worked).length) player.tellWorked(game, worked, 'moved');
    player.movedAside(game, now, 'takenDown');
  },
  // Who died is told first, and those who saw it; then what it ended is over, for them and for the others in it. They
  // are the same player as before, already somewhere else.
  died: (game, { playerId, now, from, was: { eating, ...worked }, dropped, lay, belt, coins, seat, used, of, gone }) => {
    const player = playerOf(game, playerId)!;
    game.died.add(playerId);
    const talking = !!game.world.activeConversation(player.id);
    const { position, human } = player;
    game.recordEvent({ kind: 'died', playerId, coins, at: position, ...(dropped ? { dropped } : {}), ...(belt ? { belt: belt.flatMap(({ kind, count }) => Array<string>(count).fill(kind)) } : {}), ...(talking ? { talking } : {}), ...(used ? { used } : {}), ...(of === 'hunger' ? {} : { of }), ...(gone ? { gone } : {}) }, [playerId]);
    if (human) game.log({ kind: 'death', playerId, character: human, coins, ...(dropped ? { what: dropped.kind, count: dropped.count } : {}) });
    for (const viewer of game.world.players.values()) {
      // Everyone is told of one in a hard winter (winterWork.ts).
      if (gone || viewer.id === playerId || !viewer.human || viewer.outCold || !sameArea(viewer, from) || !canSeePlayer(viewer.position, from.position)) continue;
      game.recordEvent({ kind: 'deathSeen', viewer: viewer.id, other: playerId, ...seenFrom(viewer.position, from.position) }, [viewer.id]);
    }
    if (eating) player.tellAte(game, eating, 'died');
    if (Object.keys(worked).length) player.tellWorked(game, worked, 'died');
    if (dropped) player.logPutDown(game, lay, dropped, true);
    for (const { lay, ...tools } of belt ?? []) player.logPutDown(game, lay, tools, true);
    for (const conversation of [...game.world.conversations.values()]) {
      if (conversation.participants.has(player.id)) conversation.memberGone(game, now, player, 'died');
      conversation.arrivalGone(game, now, player.id, 'died');
    }
    game.happened(tradesLeft(game, playerId, 'died'));
    if (seat) SEATING_KINDS[seat.kind]?.onLeave?.(game, player, 'died');
  },
  // Nobody can go on talking with someone who is carried off, but the one who carries them.
  lifted: (game, { by, playerId, now }) => {
    playerOf(game, playerId)?.endTalks(game, now, by);
    game.recordEvent({ kind: 'lifted', playerId, by, what: 'lifted' }, [playerId]);
  },
  // Laid in a bed, or brought indoors, they were helped: that lifts both.
  laidDown: (game, { by, playerId, bed }) => {
    const them = playerOf(game, playerId);
    const where = them?.inside === undefined ? undefined : areaName(game.worldMap.areas, them.inside);
    game.recordEvent({ kind: 'lifted', playerId, by, what: 'laidDown', ...(bed ? { bed: bed.kind } : {}), ...(where ? { where } : {}) }, [playerId]);
    if (bed) usePlaced(game.world, bed.id);
    if (bed || where) lookedAfter(game, by, playerId);
  },
  // Who is fed is told, and nobody else: who fed them was answered.
  fed: (game, { by, playerId, food, own }) => {
    const them = playerOf(game, playerId);
    if (!them) return;
    game.recordEvent({ kind: 'fed', playerId, by, food, ...(own ? { own } : {}), ...them.mealDone(game, food) }, [playerId]);
    lookedAfter(game, by, playerId);
  },
  merchantComing: (game) => tellMerchant(game, { what: 'coming' }),
  merchantSelling: (game, { at, also }) => tellMerchant(game, { what: 'selling', spot: at, ...(also ? { also } : {}) }),
  merchantNight: (game, { at }) => tellMerchant(game, { what: 'night', spot: at }),
  merchantPlays: (game, { at }) => {
    for (const viewer of game.world.players.values()) {
      if (!viewer.human || viewer.outCold || viewer.inside || distance(viewer.position, at) > FLUTE_HEARD) continue;
      game.recordEvent({ kind: 'merchantPlays', viewer: viewer.id, ...seenFrom(viewer.position, at) }, [viewer.id]);
    }
  },
  merchantLeaves: (game, { wares }) => game.log({ kind: 'merchantLeft', wares: wares.map(({ kind, price, brought, left }) => ({ what: kind, price, brought, left })) }),
  // Each feels it, by how often they have shared one lately; whoever poured or gave it as those it was for.
  teaPoured: (game, { by, with: others }) => {
    const all = [by, ...others];
    for (const id of all) {
      const names = calledIn(game, all.filter((other) => other !== id));
      const felt = playerOf(game, id)?.feelFood(POT_OF_TEA, 'sharedTea', names);
      game.recordEvent({ kind: 'treat', playerId: id, what: 'tea', treat: POT_OF_TEA, with: names, ...(id === by ? {} : { by: calledIn(game, [by])[0] }), ...felt }, [id]);
    }
  },
  giftGiven: (game, { by, to }) => {
    for (const [id, other, what, feeling] of [[to, by, 'got', 'gotGift'], [by, to, 'gave', 'gaveGift']] as const) {
      const names = calledIn(game, [other]);
      const felt = playerOf(game, id)?.feelFood(WRAPPED_GIFT, feeling, names);
      game.recordEvent({ kind: 'treat', playerId: id, what, treat: WRAPPED_GIFT, with: names, ...felt }, [id]);
    }
  },
  // They are told next to the board (`Player.noticeKept`).
  keptSpoiled: (game, { character, kind, count }) => game.log({ kind: 'keptLost', character, what: kind, count }),
};

export function follow(game: Game, happened: Happened) {
  (FOLLOWS[happened.what] as (game: Game, happened: Happened) => void)(game, happened);
}
