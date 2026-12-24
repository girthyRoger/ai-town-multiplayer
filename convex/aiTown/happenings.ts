// What follows from what has happened to something that outlives a command, one place for each kind of happening
// (town-gko.3): who is told, what the town's own log gets, the copy kept for the page, the board written up. The
// transitions (in chapter.ts, trades.ts) change their own state and answer with what happened, and know nothing of
// this. `Game.happened` runs it, in order; the player API's replay of queued commands does not. What a new day
// brings is laid out the same way in morning.ts.
import type { ChapterHappened, ChapterTold } from './chapter';
import type { Game } from './game';
import { parseGameId } from './ids';
import { OfferHappened, endAsTold } from './trades';

export type Happened = ChapterHappened | OfferHappened;
type Follows = { [What in Happened['what']]: (game: Game, happened: Extract<Happened, { what: What }>) => void };

/** Someone is told of the chapter: as it moves on, or what they missed as they come in (`chapterNews`). */
export function tellChapter(game: Game, playerId: string, told: ChapterTold) {
  game.recordEvent({ kind: 'chapter', playerId, ...told }, [playerId]);
}

const playerOf = (game: Game, id: string) => game.world.players.get(parseGameId('players', id));

// The type checker asks for a row here for every kind.
const FOLLOWS: Follows = {
  chapterBegan: (game, { day, days, held }) => {
    for (const { playerId } of held) tellChapter(game, playerId, { what: 'began', day, days });
    // The last one's final standings come down (town-3fb.6).
    game.writeBoard('start');
  },
  chapterLastDay: (game, { day, days, held }) => {
    for (const { playerId } of held) tellChapter(game, playerId, { what: 'lastDay', day, days });
  },
  chapterEnded: (game, { held }) => {
    for (const { playerId, coins } of held) tellChapter(game, playerId, { what: 'ended', coins });
    game.writeBoard('end');
  },
  offerMade: (game, { offer: { id, from, to, give, want }, inPlaceOf }) => {
    game.recordEvent({ kind: 'tradeOffer', playerId: to, other: from, offer: id, give, want, ...(inPlaceOf ? { inPlaceOf } : {}) }, [to]);
  },
  offerEnded: (game, { offer, end, newsTo }) => {
    const { left: _, ...made } = offer;
    game.endedOffers.push({ ...made, end });
    const { id, from, to, give, want, conversationId: talk } = offer;
    const characterOf = (playerId: string) => playerOf(game, playerId)?.human ?? '';
    const row = { offer: id, playerId: from, other: to, characters: [characterOf(from), characterOf(to)], ...(talk ? { conversationId: talk } : {}) };
    // The town's own log, told to nobody: with why exactly it failed.
    if (end.how === 'accepted') game.log({ kind: 'traded', ...row, gave: give, got: want });
    else game.log({ kind: 'offerEnded', ...row, give, want, end });
    for (const playerId of newsTo) {
      const other = playerId === from ? to : from;
      if (end.how === 'accepted') {
        const [gave, got] = playerId === from ? [give, want] : [want, give];
        game.recordEvent({ kind: 'tradeDone', playerId, other, gave, got, coins: playerOf(game, playerId)?.coins ?? 0 }, [playerId]);
      } else {
        game.recordEvent({ kind: 'tradeOver', playerId, other, mine: playerId === from, give, want, end: endAsTold(offer, end, playerId) }, [playerId]);
      }
    }
  },
};

export function follow(game: Game, happened: Happened) {
  (FOLLOWS[happened.what] as (game: Game, happened: Happened) => void)(game, happened);
}
