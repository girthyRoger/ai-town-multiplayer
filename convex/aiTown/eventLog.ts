// The event log (town-s9n, town-c3a): everything that happens to a player, recorded by the server
// when it happens, numbered per player.
//
// Two stores:
// - `gameEvents`: the game's history. Each event once, with the players involved and the players
//   told. Append-only and never vacuumed (see crons.ts).
// - `playerEvents`: each player's own numbered list, one small row per event they are told about,
//   pointing at the history row. Trimmed to about the last PLAYER_EVENTS_KEPT.
// A player's list is keyed by their token for CLI players (so it carries on when they rejoin with
// a new engine id), else by their engine player id.
//
// Engine events are recorded by the game objects while a step runs (Game.recordEvent) and written
// by Game.saveDiff in the same transaction as the state they describe; messages are written by
// the mutation that stores them. So nothing that happens between two checks is lost.
//
// Reading goes through `listen`: one listener per player at a time (a lease the listener renews
// while it runs), and one cursor (the last event delivered) kept on the server.

import { Infer, v } from 'convex/values';
import type { DatabaseReader, DatabaseWriter } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import type { Point } from '../util/types';
import { canSeePlayer, nearestCell, shownDoing, viewFrom, visiblePlayerIds } from './vision';
import { playerName, SOMEONE, TOWN_VOICE } from './names';
import { GoesOn, comingText } from './meeting';
import { fadingCount, hasMemoriesOf, hasOpenCommitmentOf, readTownClock } from '../playerMemory/core';
import type { AfterLeave, ConversationState, EndReason } from './conversationState';
import type { SerializedWorld } from './world';
import { hungerState } from './hunger';
import { CAME_ROUND_TEXT, Changed, CollapseCause, collapsedText, HealthState, conditionText, healthText, isWorse } from './body';
import { diedText } from './dying';
import { wasFedText } from './feeding';
import { layText } from './lifting';
import { BODY_CONTRACT, COINS_CONTRACT, DEALS_CONTRACT, DRAUGHTS_CONTRACT, DREAM_CONTRACT, ECONOMY_CONTRACT, EPIC_CONTRACT, FARMING_CONTRACT, FEELINGS_CONTRACT, FISHING_CONTRACT, FOODS_CONTRACT, HOMES_CONTRACT, MERCHANT_CONTRACT, MOOD_CONTRACT, NEW_TOWN_CONTRACT, WORK_SPEED_CONTRACT, REST_CONTRACT, WOOD_CONTRACT, FIRE_CONTRACT, HEALTH_CONTRACT, NOTICES_CONTRACT, TITLES_CONTRACT, SAWMILL_CONTRACT, TOOLS_CONTRACT, USED_TO_CONTRACT, UNVERSIONED_CLI_CONTRACT, knows, PRACTICE_CONTRACT, PLANS_CONTRACT } from '../contract';
import { isSentToBooks } from './bookOf';
import { BREAD, COOKED_FISH, Carrying, armsSpoiledText, droppedText, knowsStack, toldTo } from './stacks';
import { CraftEndReason, ateText, bakedText, caughtText, choppedText, cookedFoodText, cookedText, doingSince, fishedText, milledText } from './crafting';
import type { StopEatingReason } from './things';
import { cellText } from './cells';
import { knowsGround, whereIs } from './telling';
import type { Direction } from './vision';
import { FarmEndReason, Passed, harvestedText, plantedText, tilledByCellsText, tilledText, wateredText } from './farming';
import { Clock, PhaseId, phaseDef, timeOfDay } from './clock';
import type { SleepSpotId, WokeUpReason } from './rest';
import { Worn, wornText } from './foodWear';
import { FeelingKind, MoodWord, UsedTo, effectOfText, feelingText, gotUsedToText, lowers, moodFell, moodText, oldFeelingText } from './mood';
import { BaseScore, deliverNovelty, noteHere, peekNovelty } from './salience';
import { decideWake, Scored, summarise, WakeSummary } from './wake';
import { End, Side, Terms, ToldEnd, knowsTerms, offerText, overText, owesLater, tradedText } from './trades';
import { spoiledText } from './stores';
import { loadMap } from './loadMap';
import { toolBrokeText, toolWornText } from './belt';
import { Lapsed, MOVED_ASIDE, builtText, lapsedText } from './builds';
import { TREE_GREW } from './trees';
import { ChapterTold, chapterDay, chapterText, countsText } from './chapter';
import type { Waiting } from './board';
import type { DebtChange, DebtNews, DebtState, DebtTerms } from './debt';
import type { DebtSide } from './debts';
import type { Overdue } from './debts';
import { COUNTER } from './fittings';
import { debtToldText } from './debtWords';
import type { JobHow, JobSide, JobTerms, JobTold, JobWork } from './job';
import { jobToldText } from './jobWords';
import { AllowedTold, allowedToldText } from './permissions';
import { MerchantTold, PLAYS_TEXT, TreatTold, UNDER_TEXT, merchantText, treatText } from './merchantWords';
import { PutAwayTold, TakenDownTold, keptSpoiledText, putAwayText, takenDownText } from './kept';
import type { Share } from './putBy';
import { BoardNews, boardNewsText } from './boardNews';
import { endingText } from './notices';
import { counterSpoiledText } from './shelves';
import { DraughtsNews, DraughtsTold, draughtsNewsText, draughtsText } from './draughts';
import { WaitCondition, WaitEndReason, waitEndedText, waitText } from './commitment';
import { NotDone, inWordsOf, notDoneText } from './refusals';
import type { JoinEndReason, MemberGoneReason } from './group';
import { Spirits, spiritsText } from './workSpeed';
import { Takings, withTakings } from './takings';
import { takingsText } from './takingsWords';
import { Withered, witheredText } from './withered';
import { newTradeText } from './practice';
import { WinterNews, winterNewsText, winterOnBoard, winterOnToday } from './winter';
import { Cause, WarmthState, warmthText } from './cold';
import { Trade, WORKS, WorkKind } from './works';

/** How many events each player's own list keeps; older ones are trimmed (the history keeps all). */
export const PLAYER_EVENTS_KEPT = 500;
/** A listener that has not renewed its lease for this long is gone. */
export { LISTENER_LEASE } from './lease';
import { LISTENER_LEASE } from './lease';
import type { NetWorth, worthNow } from './worth';
// A one-shot started this soon after the stream woke the player is told so, rather than waiting
// for something newer: the player may not have seen that wake yet (town-hld.23).
export const STREAM_JUST_WOKE = 10_000;
/** Most events returned by one read. */
const READ_LIMIT = 100;

// The town's own log (town-3fb.10): what is recorded in the history for the host's report
// (playtestReport.ts) and told to nobody. `character`: the player's, as the engine id changes with each
// visit. Each is recorded with the town's day (`logged`, Game.log).
type Doer = { playerId: string; character: string };
export type LogData =
  // A sale to a kind of buyer (town-3fb.3), and one refused as it had bought all it wants that day.
  // `gone`: the share of the day gone; `left`: how many it still wants after the sale; `unsold`: how many
  // of those offered it did not want.
  | (Doer & { kind: 'sold'; buyer: string; what: string; count: number; coins: number; gone: number; left: number; unsold?: number })
  | (Doer & { kind: 'saleRefused'; buyer: string; what: string; count: number; gone: number })
  // A trade made (town-3fb.5), and an offer that came to nothing, with how it ended. `playerId` made the
  // offer; `characters`: both, in that order.
  | { kind: 'traded'; offer: string; playerId: string; other: string; characters: string[]; conversationId?: string; gave: Side; got: Side; job?: JobTerms }
  | { kind: 'offerEnded'; offer: string; playerId: string; other: string; characters: string[]; conversationId?: string; give: Side; want: Side; job?: JobTerms; end: End }
  // What became of a job (town-g8u.22): `job`, its number in the chapter; `characters`: the hirer, and the worker; `by`: which of them did it;
  // `terms`: what they ask to change it to, or it is now (town-g8u.24).
  | { kind: 'jobMoved'; job: number; characters: string[]; how: JobHow | 'posted' | 'cancelled'; work: JobWork; done: number; by?: JobSide; terms?: JobTerms }
  // A deal at a counter (town-beo.21): `playerId` bought there, or brought what was asked for; `characters`: theirs, and whose the wares or the order were.
  | { kind: 'dealt'; playerId: string; characters: string[]; counter: string; gave: Side; got: Side }
  // A debt written down (town-g8u.1): `debt`, its number in the chapter; `characters`: who owes, and whom; `by`:
  // the day of the chapter; `offer`: the trade it came from.
  | { kind: 'debtMade'; debt: number; characters: string[]; what: string; count: number; by?: number; offer: string }
  // A payment on one (town-g8u.2): how much, and what is still owed; and one becoming something else. `chapterDay`:
  // the day of the chapter; `through`: the town (town-g8u.3).
  | { kind: 'debtPaid'; debt: number; characters: string[]; what: string; count: number; left: number; chapterDay: number; through?: boolean }
  | { kind: 'debtMoved'; debt: number; characters: string[]; what: string; count: number; left: number; by?: number; was: DebtState; state: DebtState }
  // What one of its two, `by`, did about a change to one (town-g8u.24): `left` and `day` are what was owed, and by when, before it; `to`: what they ask for, or it is now.
  | { kind: 'debtChange'; debt: number; characters: string[]; how: DebtChange; by: DebtSide; what: string; left: number; day?: number; to?: DebtTerms }
  // Out of what the town keeps for them, `left` of it still kept; and bread it kept that has spoiled (town-g8u.3).
  | (Doer & { kind: 'collected'; what: string; count: number; left: number })
  | { kind: 'keptLost'; character: string; what: string; count: number }
  // Into and out of their own store (town-3fb.4).
  | (Doer & { kind: 'storePut' | 'storeTaken'; store: string; what: string; count: number })
  // A thing's fee paid for the day (town-0jt.3); `thing`: its kind; `to`: the character whose it is, if not the town's (town-r1r.4).
  | (Doer & { kind: 'rented'; thing: string; coins: number; to?: string })
  // One of the visiting merchant's treats bought (town-3fb.18); one shared, and with which characters; and what was left of each as they set off.
  | (Doer & { kind: 'treatBought'; what: string; coins: number; /** Absent: one. */ count?: number })
  | (Doer & { kind: 'treatShared'; what: string; with: string[] })
  | { kind: 'merchantLeft'; wares: Array<{ what: string; price: number; brought: number; left: number }> }
  // A book bought, and one read (town-0jt.2).
  | (Doer & { kind: 'bookBought'; book: string; coins: number })
  | (Doer & { kind: 'bookRead'; book: string })
  // The board was read (town-3fb.6); `thing`: the kind of thing it was read on.
  | (Doer & { kind: 'boardRead'; thing: string })
  // A stack laid on the ground, `unasked` when they fell asleep or left; and one, or some of it, taken from
  // there, or `eaten` there. `from`: who had put it there (putBy.ts).
  | (Doer & { kind: 'putDown'; what: string; count: number; unasked?: boolean })
  | (Doer & { kind: 'pickedUp'; what: string; count: number; from: Share[]; eaten?: boolean })
  // Bread done at an oven, and who had put the flour and the water for it there.
  | (Doer & { kind: 'loafBaked'; oven: string; count: number; flour: Share[]; water: Share[] })
  // Caught at a fishing spot (town-8lk.1).
  // Berries picked off a bush (town-eno.9).
  | (Doer & { kind: 'berriesPicked'; bush: string; count: number })
  | (Doer & { kind: 'fishCaught'; spot: string; count: number })
  // A tree cut down (town-8lk.2): which, and the wood it left.
  | (Doer & { kind: 'treeFelled'; tree: string; count: number })
  // Raw fish cooked at a fire pit, and a cooked fish eaten (town-8lk.4).
  | (Doer & { kind: 'fishCooked'; pit: string; count: number })
  | (Doer & { kind: 'fishEaten'; count: number })
  // Any other food but bread eaten (town-eno.9).
  | (Doer & { kind: 'foodEaten'; what: string; count: number })
  // Any other food made (town-eno.9), at which thing, and who had put there what it is made of.
  | (Doer & { kind: 'foodMade'; what: string; thing: string; count: number; of: Array<{ what: string; from: Share[] }> })
  // Wood put into a fire (town-8lk.3); `thing`: the kind of thing it burns in.
  | (Doer & { kind: 'woodPut'; thing: string; count: number })
  // Someone died (town-0jt.1): the coins they had, which are gone, and what they dropped. And how long someone was
  // weak, or dying, of game time: given as that ends, and as the day does.
  | (Doer & { kind: 'death'; coins: number; what?: string; count?: number })
  | (Doer & { kind: 'unwell'; state: 'weak' | 'dying'; ms: number })
  // What players built (town-beo): it stands, of which `by` worked on it as it was finished; it was given up, as nobody cared
  // for it, and what it is `now` (builds.ts); and someone took it down, a site or what stood. `character`: whose it was, if anyone's.
  | { kind: 'builtUp'; character?: string; what: string; thing: string; by: string[] }
  | { kind: 'givenUp'; character?: string; what: string; thing: string; now: Lapsed }
  | (Doer & { kind: 'pulledDown'; what: string; thing: string; site?: true; owner?: string })
  // Furniture set in its place in a building, and taken up from there (town-eno.24); `thing`: which it was there.
  | (Doer & { kind: 'furniturePlaced' | 'furnitureTakenUp'; what: string; thing: string; /** Taken out for whose it is, and not by them (putAway.ts). */ keptFor?: string })
  // The town's day `day` is over, and `next` begins: the coins each character has, those away too. `waiting`: until
  // the step is saved, the coins that waited then for some of these. `overdue`: the debts that were
  // so as the day ended (town-g8u.6).
  | { kind: 'dayEnded'; next: number; coins: Array<{ character: string; coins: number; goodTime?: number; trade?: Trade }>; waiting?: Waiting; overdue?: Overdue }
  // Beside it, what each character's own was worth as it ended, and the town's (worth.ts). `now`: until the step is saved, what is
  // known of it in the step; `town` and `people` from then on. Told to nobody.
  | { kind: 'netWorth'; now?: ReturnType<typeof worthNow>; town?: number; people?: NetWorth[] };

/** What a trade with a side owed was written down as, to one of the two; `mine`: they owe it. */
export type DebtMade = { number: number; mine: boolean; what: string; count: number; by: number };

// What happened, in terms of engine player ids. Names are looked up when it is read.
export type EventData =
  // `members`: an invite into a group (town-a4x.8), who is in it.
  | { kind: 'invited'; conversationId: string; inviter: string; invitee: string; members?: string[] }
  // `here`: near enough to talk from where they are, so nobody walks over (town-7lw.1). `goesOn`: who stays at their work through
  // the talk; the other comes to them (conversation.ts, planMeeting).
  | { kind: 'accepted'; conversationId: string; inviter: string; invitee: string; here?: boolean; goesOn?: GoesOn; keepsSeat?: string }
  | {
      kind: 'talking';
      conversationId: string;
      inviter: string;
      invitee: string;
      inviterAt: Point;
      inviteeAt: Point;
    }
  // The inviter has said nothing for a while after talking started: the invitee may start.
  | { kind: 'quiet'; conversationId: string; inviter: string; invitee: string }
  // `leaver`: the message was sent after this player left (it still reaches them).
  | { kind: 'message'; conversationId: string; author: string; text: string; leaver?: string }
  | { kind: 'partnerLeft'; conversationId: string; leaver: string; remaining: string; until: number }
  | {
      kind: 'ended';
      conversationId: string;
      creator: string;
      participants: string[];
      // Those in it when it ended, the one who had just left included (town-hld.8); `participants`
      // also holds members who left a group earlier. Missing on events from before it.
      members?: string[];
      reached: ConversationState;
      reason: EndReason;
      by?: string;
      afterLeave?: AfterLeave;
      // A group that grew (town-a4x.8): the last one in it is told everyone else left.
      group?: boolean;
      // Those told this whom it leaves with the feeling of a good talk (town-eno.5); each is told of
      // their own only.
      goodTalkFor?: string[];
    }
  // Groups (town-a4x.8): someone joining in (to the members), someone admitted (to the members:
  // joined; to the newcomer: admitted), a newcomer's way in ending (to them, and whoever invited
  // them), a member leaving a group that goes on (to the rest).
  | { kind: 'joining'; conversationId: string; joiner: string; members: string[] }
  | { kind: 'joined' | 'admitted'; conversationId: string; joiner: string; members: string[]; by?: string }
  | {
      kind: 'joinEnded';
      conversationId: string;
      joiner: string;
      via: 'invite' | 'joinIn';
      reason: JoinEndReason;
      members: string[];
      by?: string;
      // The newcomer's own copy: what they were doing has ended.
      self?: boolean;
    }
  | { kind: 'memberLeft'; conversationId: string; leaver: string; reason: MemberGoneReason; remaining: string[] }
  // `dropped`, here and on fainted and fellAsleep: what they carried, now on the ground (town-ryd.1),
  // or, being water, spilled (town-ryd.4).
  | { kind: 'removed'; playerId: string; reason: 'idle'; dropped?: Carrying }
  // Hunger (town-3xm.1): the meter crossed 50 (hungry) or 25 (starving) on the way down; it reached
  // 0 and the player fainted (waking in `wakesIn` seconds of game time); they woke. Nobody faints
  // since town-eno.2: `fainted` is only in older logs, `woke` for someone saved as fainted.
  // `mood`, here and on social: the feeling that starts with the band (town-eno.5).
  | { kind: 'hunger'; playerId: string; state: 'hungry' | 'starving'; hunger: number; mood?: FeelingKind }
  | { kind: 'fainted'; playerId: string; wakesIn: number; dropped?: Carrying }
  // `state`: the band on waking (still starving: town-a4x.1); missing on events from before it.
  | { kind: 'woke'; playerId: string; hunger: number; state?: string }
  // A wait ended (town-a4x.4): its condition was perceived, or it ran its course.
  | { kind: 'waitEnded'; playerId: string; reason: WaitEndReason; condition: WaitCondition }
  // Social (town-a4x.1): the meter got worse (lonely, very lonely).
  | { kind: 'social'; playerId: string; state: 'lonely' | 'very lonely'; mood?: FeelingKind }
  // Day, night and rest (epic town-4rn). Energy got worse (tired, exhausted); the player fell
  // asleep where they stood, their energy gone; they woke by themselves (rested, or because they
  // became starving), to this time of day; the time of day changed.
  | { kind: 'energy'; playerId: string; state: 'tired' | 'exhausted' }
  | { kind: 'fellAsleep'; playerId: string; on: SleepSpotId; dropped?: Carrying }
  // `mood`, here and on ateBread: the feeling it left (FEELINGS, town-eno.2).
  // `half`: rested, but only as far as one gets where they slept (the ground, town-4rn.13). It
  // is told in the sentence only, with why (town-4rn.14): what happened to them, and nothing of
  // where to sleep instead. Only the ground rests a sleeper less than fully. `spirits`: the mood they fell
  // asleep in, which changed how fast they rested (workSpeed.ts).
  | { kind: 'wokeUp'; playerId: string; reason: WokeUpReason; phase: PhaseId; half?: boolean; on?: 'straw bed' | 'lean-to'; spirits?: Spirits; mood?: FeelingKind; look?: true; winter?: number; winterDay?: number }
  // `look`, here and on waking: the first they are told of a morning of a chapter, so they are pointed to the board (town-eno.38).
  // `winter`: the day of the one that the board announces (winter.ts); `winterDay`: which day of it this is.
  | { kind: 'timeOfDay'; phase: PhaseId; look?: true; winter?: number; winterDay?: number }
  // In a hard winter: how warm they are is told in another word now (cold.ts), and what everyone is told of it.
  | { kind: 'warmth'; playerId: string; state: WarmthState; was: WarmthState }
  | ({ kind: 'winterNews' } & WinterNews)
  // Health (town-0jt.1) is in another band, better or worse; they died, and are `at` a place where one comes into the
  // town: `coins`, those they had, `talking`, in a conversation. And that someone in view died: where they were.
  | { kind: 'health'; playerId: string; state: HealthState; was: HealthState }
  // What their body suffers from began, is at another stage, or is gone; they collapsed, and came round (body.ts); someone in view did; and someone
  // picked them up, or put them down (lifting.ts).
  | ({ kind: 'condition'; playerId: string; mood?: FeelingKind } & Changed)
  | { kind: 'collapsed'; playerId: string; /** Absent: from before it was kept. */ of?: CollapseCause }
  | { kind: 'cameRound'; playerId: string; mood?: FeelingKind }
  | { kind: 'collapseSeen'; viewer: string; other: string; what: 'collapsed' | 'cameRound'; direction: string | null; cells: number; spot?: Point }
  | { kind: 'lifted'; playerId: string; by: string; what: 'lifted' | 'laidDown'; /** Laid in one of this kind. */ bed?: string; /** In this building. */ where?: string }
  // Someone fed them while they had collapsed (feeding.ts); `own`: of what they carry themselves.
  | { kind: 'fed'; playerId: string; by: string; food: string; own?: true; state: string; mood?: FeelingKind; worn?: Worn; under?: true }
  // `belt`: the tools that were on their belt, by kind, which lie there too (town-p59.6).
  | { kind: 'died'; playerId: string; at: Point; coins: number; dropped?: Carrying; belt?: string[]; talking?: boolean; /** What they are used to still (town-eno.20). */ used?: UsedTo; /** What of; absent: hunger. */ of?: Cause; /** They are out of the town until the next chapter. */ gone?: true }
  | { kind: 'deathSeen'; viewer: string; other: string; direction: string | null; cells: number; spot?: Point }
  // Eating at a berry bush ended (town-3xm.2): full, bush bare, moved, stopped, or a conversation.
  | {
      kind: 'stoppedEating';
      playerId: string;
      thingId: string;
      reason: StopEatingReason;
      hunger: number;
      // The band when it stopped (town-a4x.1); missing on events from before it.
      state?: string;
    }
  // Farm work ended: the cell being tilled (town-ryd.2), and of several how many were `asked` for and are done (town-8lk.10); or the tiles within reach sown or reaped,
  // `tiles` of them (town-ryd.3); `reason`: done, or what cut it short.
  | { kind: 'tilled'; playerId: string; x: number; y: number; reason: FarmEndReason; tiles?: number; asked?: number; where?: string; passed?: Passed[] }
  // `owner`: whose field it was, if not theirs.
  | { kind: 'planted'; playerId: string; crop: string; tiles: number; reason: FarmEndReason; owner?: string }
  | { kind: 'harvested'; playerId: string; crop: string; tiles: number; gained: number; reason: FarmEndReason; owner?: string }
  // Watering a field ended (town-8lk.11): `tiles` watered; `waiting`: how many cells of it still wait; `spilt`: an open bucket was not empty.
  | { kind: 'watered'; playerId: string; tiles: number; waiting: number; reason: FarmEndReason; spilt?: boolean }
  // Milling ended (town-ryd.5): `count` wheat carried, milled when `reason` is done. Baking ended
  // (town-ryd.6): `count` bread baked, and why it stopped.
  // Fishing ended (town-8lk.1): `count` caught, and why it did. And each fish as it is caught: `count`, how many
  // they carry with it. Cutting a tree ended (town-8lk.2): `count` wood left where it stood; 0: it still stands.
  // `food`, here and on `cooked`: what was made, if not bread or cooked fish (town-eno.9).
  | { kind: 'milled' | 'fished' | 'chopped'; playerId: string; count: number; reason: CraftEndReason }
  // `book`: where it is told what it is made of, as that ran out.
  | { kind: 'baked'; playerId: string; count: number; reason: CraftEndReason; food?: string; book?: string }
  // Cooking ended (town-8lk.4): `count` cooked; of the raw fish that was not, `held` are in their arms again and `lies` on the ground.
  // `raw`: what fish `held` and `lies` are of, where it is not raw fish.
  | { kind: 'cooked'; playerId: string; count: number; reason: CraftEndReason; held?: number; lies?: number; food?: string; raw?: string; book?: string }
  | { kind: 'caught'; playerId: string; what: string; count: number }
  // Any other work ending, of the kinds that came with building or after (works.ts): what they were `doing`, at which
  // kind of thing, how much came of it and why it is over, in the words of the work's own module.
  | { kind: 'worked'; playerId: string; doing: WorkKind; thing?: string; count: number; reason: string; text: string }
  // A building stands (town-beo.4): told to its owner (`mine`), and to those who worked on it as it was finished.
  | { kind: 'built'; playerId: string; thingId: string; what: string; mine: boolean }
  // What they built was left too long (town-b4k.11): what it is, and what becomes of it.
  | { kind: 'lapsed'; playerId: string; thingId: string; what: string; now: Lapsed; coins?: number }
  // A tool on their belt has a quarter of its life left (town-p59), once; and it broke, and left `scrap` at their feet.
  | { kind: 'toolWorn'; playerId: string; tool: string }
  | { kind: 'toolBroke'; playerId: string; tool: string; scrap?: { kind: string; count: number } }
  // A tree grew back where they were (town-8lk.2), and they were moved beside it (forest.ts).
  | { kind: 'treeGrew'; playerId: string }
  // Something was put up where they were, and they were moved beside it; or the building they were in was taken down.
  | { kind: 'movedAside'; playerId: string; why: keyof typeof MOVED_ASIDE }
  // Their notice comes down from the board soon, or did while they were away (town-7wv).
  | { kind: 'noticeEnding'; playerId: string; title: string; gone: boolean }
  // Something came of a commitment of theirs that has steps, or is for a step of another's (town-w80.8, plans.ts), told in `says`.
  | { kind: 'plan'; playerId: string; commitment: number; says: string }
  // Something was taken down that was theirs, or in which something of theirs was that is kept for them since (kept.ts).
  | ({ kind: 'takenDown'; playerId: string } & Omit<TakenDownTold, 'news'>)
  // What they were paid, or was brought for them (takings.ts); `there`: while they were in the town.
  | ({ kind: 'takings'; playerId: string; there?: true } & Takings)
  // Crops of theirs that withered (withered.ts).
  | ({ kind: 'withered'; playerId: string } & Withered)
  // Eating a bread ended (town-ryd.6): eaten when `reason` is full; `state`: the hunger band now.
  // `ateCookedFish`: likewise of a cooked fish (town-8lk.4).
  // `worn`: they have had a lot of it lately (foodWear.ts, town-eno.3), so it lifted their spirits less, or not at all.
  | { kind: 'ateBread' | 'ateCookedFish'; playerId: string; reason: StopEatingReason; state: string; mood?: FeelingKind; worn?: Worn }
  // Likewise of any other food (foods.ts, town-eno.9), `food`.
  // `under`: of a treat (treats.ts), that it adds nothing to another that they still feel.
  | { kind: 'ateFood'; food: string; playerId: string; reason: StopEatingReason; state: string; mood?: FeelingKind; worn?: Worn; under?: true }
  // A treat they shared (town-3fb.20), `treat`, and what it did, as of a food.
  | ({ kind: 'treat'; playerId: string; treat: string; mood?: FeelingKind; worn?: Worn; under?: true } & TreatTold)
  // The visiting merchant (town-3fb.18): what all in the town are told of a visit; and, to who is near, that they play the flute.
  | ({ kind: 'merchant' } & MerchantTold)
  | { kind: 'merchantPlays'; viewer: string; direction: string | null; cells: number; spot?: Point }
  // The word for their mood changed (town-eno.1), up or down. One logged before town-eno.20
  // may have `moved`, the feeling that moved it, which is told no more.
  | { kind: 'mood'; playerId: string; state: MoodWord; was: MoodWord }
  // What they are used to is told in another word now (town-eno.20), up or down.
  | { kind: 'usedTo'; playerId: string; state: UsedTo; was: UsedTo }
  // Their trade is another from this morning on, or none (town-3fb.21, practice.ts).
  | { kind: 'practice'; playerId: string; trade?: Trade; was?: Trade }
  // A feeling started that no other event tells them of (town-eno.5): a good talk they ended
  // themselves, say. `noWorse`: their mood is no lower for it, as when lonely takes the place of very
  // lonely, so it wakes nobody.
  | { kind: 'feeling'; playerId: string; feeling: FeelingKind; /** The name of whom it is about. */ who?: string; /** The names of those it was shared with. */ with?: string[]; /** Of its strength; absent: all of it. */ share?: number; noWorse?: boolean }
  // What they carried has spoiled, all of it (town-ryd.6): only bread does.
  | { kind: 'spoiled'; playerId: string; what: string }
  // What they had in their store has spoiled since they were last next to it (town-3fb.4).
  | { kind: 'storeSpoiled'; playerId: string; store: string; what: string; count: number }
  // For the town's own log, told to nobody (LogData, below), with the town's day.
  | (LogData & { day: number })
  // Trades (town-3fb.5), each told to one of the two, `playerId`, about the `other`: an offer to them, a
  // trade done, an offer over without one (`mine`: they made it; `end` as they may know it). `give` and `want` are its maker's.
  | { kind: 'tradeOffer'; playerId: string; other: string; offer: string; give: Side; want: Side; job?: JobTerms; inPlaceOf?: { mine: boolean } & Terms }
  | { kind: 'tradeDone'; playerId: string; other: string; gave: Side; got: Side; coins: number; stored?: { kind: string; count: number }; debts?: DebtMade[] }
  | { kind: 'tradeOver'; playerId: string; other: string; mine: boolean; give: Side; want: Side; job?: JobTerms; end: ToldEnd }
  // A debt of theirs (epic town-g8u).
  | ({ kind: 'debt'; playerId: string } & DebtNews)
  // A job of theirs (town-g8u.22).
  | ({ kind: 'job'; playerId: string } & Omit<JobTold, 'news'>)
  // Someone lets them work what is theirs, or no longer does (town-g8u.20).
  | ({ kind: 'allowed'; playerId: string } & AllowedTold)
  // A piece of furniture of theirs was taken out of another's building, and is kept for them (putAway.ts).
  | ({ kind: 'putAway'; playerId: string } & Omit<PutAwayTold, 'news'>)
  // What the town kept for them has spoiled since they were last next to the board (town-g8u.3).
  | { kind: 'keptSpoiled'; playerId: string; what: string; count: number }
  // A command of theirs that they were answered is done was refused by the engine (town-gko.5). `character`: theirs.
  | ({ kind: 'notDone'; playerId: string; character: string } & NotDone)
  // The chapter (town-3fb.1): it began, it is running as they come in, its last day has come, or it ended.
  | ({ kind: 'chapter'; playerId: string } & ChapterTold)
  | {
      kind: 'inView';
      viewer: string;
      other: string;
      position: Point;
      distance: number;
      direction: string | null;
      status: string;
      role?: string;
      // Who they are with: the viewer, another player the viewer can see, or someone out of view.
      withPlayer?: string;
      withSomeone?: boolean;
      movement: unknown;
      controlledBy: 'agent' | 'player';
      fainted?: boolean;
      asleep?: boolean;
      collapsed?: boolean;
    }
  | { kind: 'outOfView'; viewer: string; other: string }
  // Perception (town-a4x.7, perception.ts). `direction` and `cells`: where it is from the viewer; `spot`: the cell it is on
  // (town-zy8), missing on events from before it.
  // A line of a conversation the viewer is not in, said within the social zone.
  | {
      kind: 'overheard';
      viewer: string;
      author: string;
      conversationId: string;
      members: string[];
      text: string;
      direction: string | null;
      cells: number;
      spot?: Point;
    }
  // A conversation came within earshot, in the public zone: only that its members are talking.
  | { kind: 'talkingNearby'; viewer: string; conversationId: string; members: string[]; direction: string | null; cells: number; spot?: Point }
  // Someone in view went through a door (town-4rn.4): `seen` leaving the viewer's area, or
  // arriving in it; `way`: into the building `place`, or out of it; or up or down its stairs (town-1cf.1).
  | {
      kind: 'door';
      viewer: string;
      other: string;
      way: 'in' | 'out' | 'up' | 'down';
      seen: 'leaving' | 'arriving';
      place: string;
      direction: string | null;
      cells: number;
      spot?: Point;
    }
  // Someone in view started or stopped walking, eating, working, or talking, or fainted or came round; or someone the viewer
  // talks with started to eat (`was`: talking).
  | {
      kind: 'activityChanged';
      viewer: string;
      other: string;
      activity: string;
      was: string;
      direction: string | null;
      cells: number;
      spot?: Point;
      heading?: string;
      // What lies ahead of a walker, in the viewer's view: a place or thing, or a player.
      towards?: string;
      towardsPlayer?: string;
      // Where they are eating, and whom they are talking with.
      thing?: string;
      members?: string[];
    }
  // A bush in view got its berries back, or someone out of view started or stopped eating at it; or
  // a crop in view ripened (town-ryd.3), `thingId` then the field's; `crop`: which (absent, before town-eno.9: wheat).
  | {
      kind: 'thingChanged';
      viewer: string;
      thingId: string;
      thing: string;
      change: 'berries' | 'eating' | 'stoppedEating' | 'ripe';
      crop?: string;
      direction: string | null;
      cells: number;
      spot?: Point;
    }
  // Something of use came into view as the viewer moved (town-ntj): the fishing spot, the stand.
  // `since`: the contract that is told of that kind of thing, where it came after `seen` itself.
  // `thing`: in the words of older CLIs. `named`: as one that knows the ground is told it; `room`: the building whose room they
  // are in, told in place of the cell.
  // `isBoard`: it is the board, until the step is saved; `board`: what is on it to them (boardSaved.ts).
  | { kind: 'seen'; viewer: string; thingId: string; since?: string; thing: string; named?: string; isBoard?: true; board?: BoardNews; room?: string; direction: string | null; cells: number; spot?: Point }
  // Draughts (town-7lw.2): told to one of the two players, and to someone who can see the table.
  | ({ kind: 'draughts'; playerId: string; other: string } & DraughtsTold)
  | ({ kind: 'draughtsNews'; viewer: string; members: string[]; direction: string | null; cells: number; spot?: Point } & DraughtsNews)
  // `front`: what they stand in front of, if anything (telling.ts, town-zy8.8).
  | { kind: 'arrived'; playerId: string; position: Point; destination: Point; front?: string }
  // Someone they walked to where they last saw them, not in view from there (town-9uw).
  | { kind: 'notThere'; playerId: string; other: string }
  | {
      kind: 'stopped';
      playerId: string;
      position: Point;
      destination: Point;
      reason: 'blocked' | 'unreachable';
    };

export const recordedEvent = v.object({
  data: v.any(),
  // The players involved, and the players told (a player's own actions aren't news to them).
  players: v.array(v.string()),
  to: v.array(v.string()),
});
export type RecordedEvent = Infer<typeof recordedEvent> & { data: EventData };

const PLAYER_FIELDS = [
  'inviter',
  'invitee',
  'author',
  'leaver',
  'remaining',
  'creator',
  'by',
  'playerId',
  'viewer',
  'other',
  'joiner',
] as const;
// Fields holding several players: a group's members (town-a4x.8), those still talking.
const PLAYER_LIST_FIELDS = ['members', 'remaining'] as const;

/** An event told to `to`; the players involved are read from its fields. */
export function makeEvent(data: EventData, to: string[]): RecordedEvent {
  const players = new Set<string>();
  const fields = data as Record<string, unknown>;
  for (const field of PLAYER_FIELDS) {
    if (typeof fields[field] === 'string') {
      players.add(fields[field] as string);
    }
  }
  if (data.kind === 'ended') {
    data.participants.forEach((p) => players.add(p));
  }
  for (const field of PLAYER_LIST_FIELDS) {
    const list = fields[field];
    if (Array.isArray(list)) list.forEach((p) => typeof p === 'string' && players.add(p));
  }
  to.forEach((p) => players.add(p));
  return { data, players: [...players], to: [...new Set(to)] };
}

/** An entry of the town's own log, told to nobody (town-3fb.10). */
export const logged = (data: LogData, day: number): RecordedEvent => makeEvent({ ...data, day }, []);

/** A message, told to everyone in the conversation but its author, the one who left included. */
export function messageEvent(
  conversation: { id: string; participants: string[]; leaver?: string },
  author: string,
  text: string,
): RecordedEvent {
  const to = conversation.participants.filter((p) => p !== author);
  if (conversation.leaver && conversation.leaver !== author) {
    to.push(conversation.leaver);
  }
  return makeEvent(
    {
      kind: 'message',
      conversationId: conversation.id,
      author,
      text,
      ...(conversation.leaver && conversation.leaver !== author ? { leaver: conversation.leaver } : {}),
    },
    to,
  );
}

/** The key of a player's own list: their token for CLI players, else their engine id. */
export function listKey(player: { id: string; human?: string }) {
  return player.human ?? player.id;
}

/**
 * Append events to the history and to the list of every player told, numbered per player, and
 * trim those lists. `keyOf` maps an engine player id to its list key (undefined: not recorded).
 */
export async function appendEvents(
  db: DatabaseWriter,
  worldId: Id<'worlds'>,
  events: RecordedEvent[],
  keyOf: (playerId: string) => string | undefined,
  // Salience (town-a4x.5): the base score of an event for a CLI player told it (salience.scorer).
  score?: (data: EventData, playerId: string, key: string) => Promise<BaseScore | undefined>,
  // Whether an event could wake a CLI player as they are now (wake.ts, `couldWake`): those are marked for news.ts.
  mayWake?: (data: EventData, playerId: string, base: number) => boolean,
) {
  if (events.length === 0) {
    return;
  }
  const at = Date.now();
  const nextSeq = new Map<string, number>();
  const marks = new Map<string, number>();
  // New kinds go only to CLI players whose CLI speaks contract 0.4 (town-a4x.10): an older CLI
  // would never be shown them, yet `look` would count them as waiting.
  const contracts = new Map<string, string | undefined>();
  const tells = async (playerId: string, key: string, data: EventData) => {
    if (key === playerId) return false; // not a CLI player
    if (!contracts.has(key)) {
      const character = await db.get(key as Id<'characters'>);
      contracts.set(key, character?.contract);
    }
    return knowsEvent(contracts.get(key), data);
  };
  for (const event of events) {
    let to = event.to;
    if (KIND_SINCE[event.data.kind]) {
      const kept: string[] = [];
      for (const playerId of to) {
        const key = keyOf(playerId);
        if (key && (await tells(playerId, key, event.data))) kept.push(playerId);
      }
      if (!kept.length) continue;
      to = kept;
    }
    const eventId = await db.insert('gameEvents', {
      worldId,
      at,
      kind: event.data.kind,
      players: event.players,
      to,
      data: event.data,
    });
    for (const playerId of to) {
      const player = keyOf(playerId);
      if (!player) {
        continue;
      }
      let seq = nextSeq.get(player);
      if (seq === undefined) {
        seq = (await lastSeq(db, worldId, player)) + 1;
      }
      const scored = score && player !== playerId ? await score(event.data, playerId, player) : undefined;
      await db.insert('playerEvents', { worldId, player, playerId, seq, event: eventId, ...(scored ? { score: scored } : {}) });
      nextSeq.set(player, seq + 1);
      if (player !== playerId && mayWake?.(event.data, playerId, scored?.base ?? 0)) marks.set(player, seq);
    }
  }
  for (const [player, seq] of marks) {
    const mark = await db
      .query('newsMarks')
      .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
      .first();
    if (mark) await db.patch(mark._id, { seq });
    else await db.insert('newsMarks', { worldId, player, seq });
  }
  for (const [player, next] of nextSeq) {
    const old = await db
      .query('playerEvents')
      .withIndex('player', (q) =>
        q.eq('worldId', worldId).eq('player', player).lte('seq', next - 1 - PLAYER_EVENTS_KEPT),
      )
      .take(64);
    for (const row of old) {
      await db.delete(row._id);
    }
  }
}

/** An entry of the town's own log for something the player API does by itself, without the engine. */
export async function logNow(db: DatabaseWriter, world: { _id: Id<'worlds'>; clock?: Clock }, data: LogData) {
  await appendEvents(db, world._id, [logged(data, timeOfDay(world.clock).day)], () => undefined);
}

async function lastSeq(db: DatabaseReader, worldId: Id<'worlds'>, player: string) {
  const last = await db
    .query('playerEvents')
    .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
    .order('desc')
    .first();
  return last?.seq ?? 0;
}

/**
 * Players coming into and going out of each other's view between two saves of the world (the
 * player range only: a conversation partner further away is in view only as the partner).
 * Players who just joined are not told about who was already there.
 */
export function visionEvents(before: SerializedWorld, after: SerializedWorld): RecordedEvent[] {
  const events: RecordedEvent[] = [];
  const agentPlayerIds = new Set(after.agents.map((a) => a.playerId));
  const seen = (world: SerializedWorld, me: SerializedWorld['players'][number]) =>
    new Set(
      world.players
        .filter((p) => p.id !== me.id && canSeePlayer(me.position, p.position))
        .map((p) => p.id),
    );
  for (const me of after.players) {
    const was = before.players.find((p) => p.id === me.id);
    if (!was) {
      continue;
    }
    const old = seen(before, was);
    const now = seen(after, me);
    const arrivals = [...now].filter((id) => !old.has(id));
    if (arrivals.length) {
      // Details as `look` shows them, but players by id: names are looked up when it is read.
      const view = viewFrom({
        me,
        players: after.players,
        conversations: after.conversations,
        places: [],
        info: () => undefined,
        agentPlayerIds,
      });
      const visible = visiblePlayerIds(me, after.players, after.conversations);
      for (const id of arrivals) {
        const p = view.players.find((q) => q.playerId === id);
        if (!p) {
          continue;
        }
        const { partner } = shownDoing(me, id, after.conversations, visible);
        events.push(
          makeEvent(
            {
              kind: 'inView',
              viewer: me.id,
              other: id,
              position: p.position,
              distance: p.distance,
              direction: p.direction,
              status: p.status,
              ...(p.role ? { role: p.role } : {}),
              ...(partner ? { withPlayer: partner } : partner === null ? { withSomeone: true } : {}),
              movement: p.movement,
              controlledBy: p.controlledBy,
              ...(p.fainted ? { fainted: true } : {}),
              ...(p.asleep ? { asleep: true } : {}),
              ...(p.collapsed ? { collapsed: true } : {}),
            },
            [me.id],
          ),
        );
      }
    }
    for (const id of old) {
      if (!now.has(id)) {
        events.push(makeEvent({ kind: 'outOfView', viewer: me.id, other: id }, [me.id]));
      }
    }
  }
  return events;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

type Named = { playerId: string; name: string };

/** Said each morning of a chapter. It names no book, building or step: what to do is theirs to find (town-eno.38). */
const lookAround = ({ look, winter, winterDay }: { look?: true; winter?: number; winterDay?: number }, contract: string | undefined) =>
  look && knows(contract, COINS_CONTRACT)
    ? [winterDay !== undefined ? winterOnToday(winterDay) : winter !== undefined && knows(contract, HOMES_CONTRACT) ? winterOnBoard(winter) : "The notice board has the town's news.", ...(knows(contract, ECONOMY_CONTRACT) ? ['Knowledge is power, and books hold knowledge.'] : [])]
    : [];

/**
 * Event kinds added by epic town-a4x: told only to players whose CLI speaks contract 0.4 or later;
 * an older CLI would show each as "Something happened" (town-a4x.10). Withheld events still count
 * as delivered.
 */
const PERCEIVED_KINDS = new Set<string>(['overheard', 'talkingNearby', 'activityChanged', 'thingChanged', 'door', 'seen']);
const SINCE_EPIC = ['social', 'waitEnded', 'overheard', 'talkingNearby', 'activityChanged', 'thingChanged', 'joining', 'joined', 'admitted', 'joinEnded', 'memberLeft'];
const SINCE_REST = ['energy', 'fellAsleep', 'wokeUp', 'timeOfDay', 'door'];
const SINCE_FARMING = ['ateBread', 'spoiled'];
const SINCE_MOOD = ['mood'];
const SINCE_FEELINGS = ['feeling'];
const SINCE_DRAUGHTS = ['draughts', 'draughtsNews'];
const SINCE_COINS = ['chapter', 'storeSpoiled', 'tradeOffer', 'tradeDone', 'tradeOver'];
const SINCE_DEALS = ['debt', 'keptSpoiled', 'notDone'];
const SINCE_FISHING = ['caught'];
const SINCE_WOOD = ['treeGrew'];
const SINCE_FIRE = ['ateCookedFish'];
const SINCE_FOODS = ['ateFood'];
const SINCE_USED_TO = ['usedTo'];
const SINCE_PRACTICE = ['practice'];
const SINCE_NOTICES = ['noticeEnding'];
const SINCE_PLANS = ['plan'];
const SINCE_SAWMILL = ['takings', 'withered'];
const SINCE_MERCHANT = ['merchant', 'merchantPlays', 'treat'];
// These came later, with no contract of their own: such a CLI prints their `text`.
const SINCE_HIRING = ['allowed', 'job', 'putAway'];
const SINCE_TOOLS = ['built', 'lapsed', 'toolWorn', 'toolBroke'];
// `seen` came after health, with no contract of its own: a CLI from then on prints the `text` of a kind it does not know.
// So did `notThere` (town-9uw), `movedAside` and `takenDown` (town-beo): what became of someone's goods is told to whoever can read it.
const SINCE_HEALTH = ['health', 'died', 'deathSeen', 'seen', 'notThere', 'movedAside', 'takenDown', 'warmth', 'winterNews', 'condition', 'collapsed', 'cameRound', 'collapseSeen', 'lifted', 'fed'];
/**
 * The contract each later event kind came with. A kind is told only to a CLI that knows it: an
 * older one would show it as "Something happened". A new kind is one line here.
 */
export const KIND_SINCE: Record<string, string> = Object.fromEntries([
  // How work ends (works.ts).
  ...Object.values(WORKS).map(({ ended, since }) => [ended, since]),
  ...SINCE_EPIC.map((k) => [k, EPIC_CONTRACT]),
  ...SINCE_REST.map((k) => [k, REST_CONTRACT]),
  ...SINCE_FARMING.map((k) => [k, FARMING_CONTRACT]),
  ...SINCE_MOOD.map((k) => [k, MOOD_CONTRACT]),
  ...SINCE_FEELINGS.map((k) => [k, FEELINGS_CONTRACT]),
  ...SINCE_DRAUGHTS.map((k) => [k, DRAUGHTS_CONTRACT]),
  ...SINCE_COINS.map((k) => [k, COINS_CONTRACT]),
  ...SINCE_DEALS.map((k) => [k, DEALS_CONTRACT]),
  ...SINCE_FISHING.map((k) => [k, FISHING_CONTRACT]),
  ...SINCE_WOOD.map((k) => [k, WOOD_CONTRACT]),
  ...SINCE_FIRE.map((k) => [k, FIRE_CONTRACT]),
  ...SINCE_HEALTH.map((k) => [k, HEALTH_CONTRACT]),
  ...SINCE_FOODS.map((k) => [k, FOODS_CONTRACT]),
  ...SINCE_TOOLS.map((k) => [k, TOOLS_CONTRACT]),
  ...SINCE_NOTICES.map((k) => [k, NOTICES_CONTRACT]),
  ...SINCE_PLANS.map((k) => [k, PLANS_CONTRACT]),
  ...SINCE_USED_TO.map((k) => [k, USED_TO_CONTRACT]),
  ...SINCE_PRACTICE.map((k) => [k, PRACTICE_CONTRACT]),
  ...SINCE_SAWMILL.map((k) => [k, SAWMILL_CONTRACT]),
  ...SINCE_HIRING.map((k) => [k, SAWMILL_CONTRACT]),
  ...SINCE_MERCHANT.map((k) => [k, MERCHANT_CONTRACT]),
]);
/** Whether a CLI that needs `contract` is told events of this kind. */
export const knowsKind = (contract: string | undefined, kind: string) =>
  // One that knows of conditions is told by them how they are.
  (!KIND_SINCE[kind] || knows(contract, KIND_SINCE[kind])) && !(kind === 'health' && knows(contract, BODY_CONTRACT));

// For a CLI from before farming, someone working the soil, milling, baking or eating a bread is
// standing there, as anyone was whose activity it had no word for (town-ryd.2); so is someone fishing for one
// from before that (town-8lk.1), or cutting a tree (town-8lk.2).
const seenDoing = (contract: string | undefined, activity: string) => {
  const since = doingSince(activity);
  return since && !knows(contract, since) ? 'standing' : activity;
};
/** Whether a CLI is told this event: it knows the kind, and what happened is news in its words. */
function knowsEvent(contract: string | undefined, data: EventData) {
  if (!knowsKind(contract, data.kind)) return false;
  if (data.kind === 'thingChanged' && data.change === 'ripe') return knows(contract, FARMING_CONTRACT) && knowsStack(contract, data.crop ?? 'wheat');
  // An older CLI is told of no offer with something owed by a day (town-g8u.1), or with goods it does not know (town-8lk.1).
  if (data.kind === 'tradeOffer') return knowsTerms(contract, data) && knowsTerms(contract, data.inPlaceOf ?? {});
  if (data.kind === 'tradeOver') return knowsTerms(contract, data);
  if (data.kind === 'tradeDone') return knowsTerms(contract, { give: data.gave, want: data.got }) && (!data.debts || knows(contract, DEALS_CONTRACT));
  if (data.kind === 'seen') return !data.since || knows(contract, data.since);
  // From standing to tilling, say, nothing changed for an older CLI.
  if (data.kind === 'activityChanged' && (doingSince(data.activity) || doingSince(data.was))) {
    return seenDoing(contract, data.activity) !== seenDoing(contract, data.was);
  }
  return true;
}

/**
 * How a player's CLI is told events: `bandsOnly` (contract 0.4 and later, town-a4x.3): needs as
 * bands, no meter numbers or wake-up times, and the new event kinds.
 */
export type TellOptions = { bandsOnly: boolean; contract?: string };
const OLD_CLI: TellOptions = { bandsOnly: false };

/** A told event's row (with its scores) and what happened; `with`: the rows before it that are told in it. */
type Raw = { row: Doc<'playerEvents'>; data: EventData; with?: Doc<'playerEvents'>[] };

/** An event as one player is told it. */
export type PlayerEvent = { seq: number; at: number; kind: EventData['kind'] } & Record<string, unknown>;

async function readRows(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  player: string,
  after: number,
  limit: number,
) {
  const rows = await db
    .query('playerEvents')
    .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player).gt('seq', after))
    .take(limit + 1);
  return { rows: rows.slice(0, limit), more: rows.length > limit };
}

/** One player's events after `after`, as they are told them. */
export async function readEvents(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  player: string,
  after: number,
  limit = READ_LIMIT,
  tell: TellOptions = OLD_CLI,
): Promise<{ events: PlayerEvent[]; upTo: number; more: boolean; raw: Map<number, Raw> }> {
  const { rows, more } = await readRows(db, worldId, player, after, limit);
  const { events: all, raw } = await tellRows(db, worldId, rows, tell);
  const events = chapterOnce(all);
  await addFamiliarity(db, worldId, player, events);
  await addFading(db, player, events, tell);
  return { events, upTo: rows.length ? rows[rows.length - 1].seq : after, more, raw };
}

/**
 * The rule and the day, once (town-3fb.7): someone coming in is told of the chapter running, so what was
 * said of it before that and never heard (they left before observing) is left out. Its end is kept; and that
 * it began while they were away, if that was so when they came in the first time, unheard.
 */
function chapterOnce(events: PlayerEvent[]): PlayerEvent[] {
  const entered = events.map((e) => e.kind === 'chapter' && e.what === 'running').lastIndexOf(true);
  const away = events.map((e) => e.kind === 'chapter' && !!e.beganAway).lastIndexOf(true);
  const since = events.map((e) => e.kind === 'chapter' && (e.what === 'began' || e.what === 'ended')).lastIndexOf(true);
  const told = events.map((e, i) => {
    if (i !== entered || away >= entered || away <= since) return e;
    const { day, days } = e as unknown as { day: number; days: number };
    // The rule is in the text of one that is won by coins alone.
    const score = String(e.text).includes(countsText({})) ? {} : { score: 'goodDays' as const };
    return { ...e, beganAway: true, text: chapterText({ what: 'running', day, days, ...score, onEntering: true, beganAway: true }) };
  });
  return told.filter((e, i) => i >= entered || e.kind !== 'chapter' || e.what === 'ended');
}

/** How far back `readDelivered` looks for events that were delivered. */
const LOG_SCAN = 300;

/**
 * The last `limit` events this player has been told, oldest first (town-ol3.7): those a wake or
 * an action delivered, each with when it was told. Events still held below the player's shield
 * are left out, and reading changes nothing: not the cursor, not habituation.
 */
export async function readDelivered(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  player: string,
  limit: number,
  tell: TellOptions = OLD_CLI,
): Promise<Array<PlayerEvent & { toldAt: number }>> {
  // Newest first, a batch that usually holds `limit` delivered ones; the whole scan if it did not.
  const newest = (count: number) =>
    db
      .query('playerEvents')
      .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
      .order('desc')
      .take(count);
  const told = (list: Doc<'playerEvents'>[]) => list.filter((r) => r.deliveredAt !== undefined).slice(0, limit);
  const first = Math.min(LOG_SCAN, limit * 4 + 20);
  let batch = await newest(first);
  let rows = told(batch);
  if (rows.length < limit && batch.length === first && first < LOG_SCAN) {
    batch = await newest(LOG_SCAN);
    rows = told(batch);
  }
  rows.reverse();
  const { events } = await tellRows(db, worldId, rows, tell);
  const toldAt = new Map(rows.map((r) => [r.seq, r.deliveredAt!]));
  return events.map((e) => ({ ...e, toldAt: toldAt.get(e.seq)! }));
}

/** Rows of a player's list as the events they are told. */
async function tellRows(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  rows: Doc<'playerEvents'>[],
  tell: TellOptions,
): Promise<{ events: PlayerEvent[]; raw: Map<number, Raw> }> {
  const raw = new Map<number, Raw>();
  const docs = await Promise.all(rows.map((r) => db.get(r.event)));
  const ids = new Set<string>();
  for (const doc of docs) {
    doc?.players.forEach((p: string) => ids.add(p));
    // Who someone coming into view is with: not one of the event's players, but named in it
    // (town-j75; it showed as 'walking over to p:1').
    if (typeof doc?.data?.withPlayer === 'string') {
      ids.add(doc.data.withPlayer);
    }
    // Perception (town-a4x.7): a conversation's members, and a player a walker is heading towards.
    if (typeof doc?.data?.towardsPlayer === 'string') ids.add(doc.data.towardsPlayer);
    if (Array.isArray(doc?.data?.members)) doc!.data.members.forEach((m: string) => ids.add(m));
  }
  const names = new Map<string, { name: string }>();
  await Promise.all(
    [...ids].map(async (playerId) => {
      const d = await db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('playerId', playerId))
        .first();
      if (d) {
        names.set(playerId, d);
      }
    }),
  );
  // Never the id: a player whose name isn't found is "someone" (names.ts).
  const named = (playerId: string): Named => ({ playerId, name: playerName(names, playerId) });
  // How far off a day is, is told as of now, whenever the event is read (town-g8u.1).
  const dated = docs.some((doc) => doc?.data.kind === 'tradeOffer' && owesLater(doc.data));
  const world = dated ? await db.get(worldId) : null;
  const today = world ? chapterDay(world.chapter, world.clock)?.day : undefined;
  const now = Date.now();
  const events: PlayerEvent[] = [];
  rows.forEach((row, i) => {
    const doc = docs[i];
    if (doc && knowsEvent(tell.contract ?? (tell.bandsOnly ? EPIC_CONTRACT : undefined), doc.data as EventData)) {
      const all = withEarlier({ row, data: doc.data as EventData }, raw);
      const told = tellEvent(row.seq, { ...doc, data: all.data }, row.playerId, named, now, tell, today);
      // In place of those before it.
      const at = all.with ? events.findIndex((e) => e.seq === all.with!.at(-1)!.seq) : -1;
      if (at >= 0) raw.delete(events.splice(at, 1)[0].seq);
      events.push(told);
      raw.set(row.seq, all);
    }
  });
  return { events, raw };
}

/** What someone in the town was paid, together with what they were paid before it for the same and are told at the same time: one line, not one for each deal. */
function withEarlier(last: Raw, raw: ReadonlyMap<number, Raw>): Raw {
  const { row, data } = last;
  if (data.kind !== 'takings' || !data.there) return last;
  for (const before of raw.values()) {
    if (before.data.kind !== 'takings' || !before.data.there || before.data.for !== data.for || before.row.deliveredAt !== row.deliveredAt) continue;
    const { news: _, ...sum } = withTakings({ news: 'takings', ...before.data }, data);
    return { row, data: { ...data, ...sum }, with: [...(before.with ?? []), before.row] };
  }
  return last;
}

/** How near an arrival point a place must be for the player to be at it (approach spots: 2 out). */
const AT_PLACE = 2;

/**
 * The familiarity hint (town-w80.1): someone coming into view, or a place arrived at, that the
 * player has memories of is marked `familiar` with its name. Nothing of the memories themselves.
 * `familiarOpen`: one of them is an open commitment (town-w80.2); not which, nor what it says.
 */
async function addFamiliarity(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  player: string,
  events: PlayerEvent[],
) {
  let places: Array<{ name: string; cells: number[][] }> | undefined;
  for (const e of events) {
    if (e.kind === 'inView') {
      const name = (e.with as Named).name;
      if (name !== SOMEONE && (await hasMemoriesOf(db, player, 'person', name))) {
        e.familiar = name;
        if (await hasOpenCommitmentOf(db, player, 'person', name)) e.familiarOpen = true;
      }
    } else if (e.kind === 'arrived') {
      if (!places) {
        const world = await db.get(worldId);
        places = (world && (await loadMap(db, world))?.places) ?? [];
      }
      // Places overlap (the hollow among the cliffs): the nearest one it has memories of.
      const near = places
        .map((p) => ({
          name: p.name,
          distance: nearestCell(p as any, e.destination as Point).distance,
        }))
        .filter((p) => p.distance <= AT_PLACE)
        .sort((a, b) => a.distance - b.distance);
      for (const p of near) {
        if (await hasMemoriesOf(db, player, 'place', p.name)) {
          e.familiar = p.name;
          if (await hasOpenCommitmentOf(db, player, 'place', p.name)) e.familiarOpen = true;
          break;
        }
      }
    }
  }
}

/**
 * What there is to go over asleep (town-w80.3): someone who falls asleep where they stand is told
 * how many of their memories are fading, as `town sleep` tells who lies down. A count, never the
 * memories.
 */
async function addFading(db: DatabaseReader, player: string, events: PlayerEvent[], tell: TellOptions) {
  const fell = events.filter((e) => e.kind === 'fellAsleep');
  if (!fell.length || !knows(tell.contract, DREAM_CONTRACT)) return;
  const fading = await fadingCount(db, player, await readTownClock(db, player, Date.now()));
  if (!fading) return;
  for (const e of fell) {
    e.fading = fading;
    e.text = `${e.text} ${fadingText(fading)}`;
  }
}

/** "You have 6 fading memories to go over while you sleep." */
export const fadingText = (fading: number) => `You have ${fading} fading memories to go over while you sleep.`;

type SeenAt = { direction: string | null; cells: number; spot?: Point };

// An event from the point of view of `me` (the engine id the player had when it happened).
export function tellEvent(
  seq: number,
  doc: Doc<'gameEvents'>,
  me: string,
  named: (playerId: string) => Named,
  now: number,
  tell: TellOptions = OLD_CLI,
  // The day of the chapter running, for an offer that names one.
  today?: number,
): PlayerEvent {
  // Meter numbers only for CLIs older than contract 0.4 (town-a4x.3).
  const meter = (value: number) => (tell.bandsOnly ? {} : { hunger: Math.ceil(value) });
  // What they dropped or spilled, and its sentence, for a CLI that knows about carrying (town-ryd.1).
  const dropping = (dropped: Carrying | undefined) =>
    dropped && knows(tell.contract, FARMING_CONTRACT) ? { dropped: { kind: dropped.kind, count: dropped.count, ...toldTo(tell.contract, dropped) }, droppedText: droppedText(dropped) } : undefined;
  // The feeling an event started, in one sentence, for a CLI that knows of feelings (town-eno.5).
  const tellsFeelings = knows(tell.contract, FEELINGS_CONTRACT);
  const withBook = (text: string, book: string | undefined) => (book && isSentToBooks(tell.contract ?? UNVERSIONED_CLI_CONTRACT) ? `${text} ${book}` : text);
  const withFeeling = (feeling: FeelingKind | undefined, who?: string, shared?: string[], share?: number) => {
    const told = feeling && tellsFeelings ? feelingText(feeling, who, shared, share) : undefined;
    return told ? { feelingText: told } : {};
  };
  // An event's sentence, and after it the feeling it started, also alone: in `feelingText`, and in
  // `moodText`, which is all a CLI on 0.4.6 knows, in the words it came with (town-eno.1).
  const withMood = (text: string, feeling: FeelingKind | undefined) => {
    const told = feeling && knows(tell.contract, MOOD_CONTRACT) ? (tellsFeelings ? feelingText : oldFeelingText)(feeling) : undefined;
    return told ? { text: `${text} ${told}`, moodText: told, ...withFeeling(feeling) } : { text };
  };
  // Where something is: its cell, for a CLI that knows the ground (town-zy8.8); for an older one, and of an event from before
  // its cell was kept, how far off it was and which way.
  const ground = knowsGround(tell.contract);
  const placed = (e: SeenAt): e is SeenAt & { spot: Point } => ground && !!e.spot;
  const awayFrom = ({ direction, cells }: SeenAt) => ({ distance: cells, direction: direction as Direction | null, near: null });
  const seenAt = (e: SeenAt) => (placed(e) ? { where: cellText(e.spot) } : { direction: e.direction, cells: e.cells });
  const data = doc.data as EventData;
  const base = { seq, at: doc.at, kind: data.kind };
  switch (data.kind) {
    case 'invited':
      return {
        ...base,
        conversationId: data.conversationId,
        with: named(data.inviter),
        ...(data.members ? { group: data.members.filter((m) => m !== data.inviter).map(named) } : {}),
      };
    case 'accepted': {
      const who = named(data.invitee);
      const coming = comingText(data, me, who.name, tell.contract);
      // One who stays at their work talks from where they are too: `here` says that to a CLI from before `text`.
      const here = data.here || data.goesOn?.some((g) => g.playerId === me);
      return { ...base, conversationId: data.conversationId, with: who, ...(here && knows(tell.contract, DRAUGHTS_CONTRACT) ? { here: true } : {}), ...(coming ? { text: `${who.name} accepted your invite. ${coming}` } : {}) };
    }
    case 'talking': {
      const inviter = data.inviter === me;
      return {
        ...base,
        conversationId: data.conversationId,
        with: named(inviter ? data.invitee : data.inviter),
        role: inviter ? 'inviter' : 'invitee',
        position: inviter ? data.inviterAt : data.inviteeAt,
      };
    }
    case 'quiet':
      return { ...base, conversationId: data.conversationId, with: named(data.inviter) };
    case 'message':
      return {
        ...base,
        conversationId: data.conversationId,
        with: named(data.author),
        // Whether the game says it, or a player, whatever they are called (town-b4k).
        ...(knows(tell.contract, NEW_TOWN_CONTRACT) ? { saidBy: data.author === TOWN_VOICE ? 'town' : 'player' } : {}),
        text: data.text,
        afterLeave: data.leaver === me,
      };
    case 'partnerLeft':
      return {
        ...base,
        conversationId: data.conversationId,
        with: named(data.leaver),
        until: data.until,
        secondsLeft: Math.max(0, Math.ceil((data.until - now) / 1000)),
      };
    case 'ended': {
      // Everyone else in it at the end (town-hld.8). `with` is one of them for a CLI that shows
      // one name: whoever ended it, else the first other member.
      const others = (data.members ?? data.participants).filter((p) => p !== me);
      const ender = data.by && data.by !== me ? data.by : undefined;
      const other = ender ?? others[0] ?? data.participants.find((p) => p !== me) ?? data.creator;
      return {
        ...base,
        conversationId: data.conversationId,
        with: named(other),
        members: others.map(named),
        ...(ender ? { byName: named(ender).name } : {}),
        role: data.creator === me ? 'inviter' : 'invitee',
        reached: data.reached,
        reason: data.reason,
        by: data.by ? (data.by === me ? 'you' : 'them') : null,
        afterLeave: data.afterLeave ?? null,
        ...(data.group ? { group: true } : {}),
        // A conversation they talked in: the player may keep a memory of it (town remember).
        ...(data.reached === 'talking' ? { canRemember: true } : {}),
        ...(data.goodTalkFor?.includes(me) ? withFeeling('goodTalk') : {}),
      };
    }
    case 'removed':
      return { ...base, reason: data.reason, ...dropping(data.dropped) };
    case 'hunger':
      return { ...base, state: data.state, ...meter(data.hunger), ...withFeeling(data.mood) };
    case 'fainted':
      return { ...base, ...(tell.bandsOnly ? {} : { wakesIn: data.wakesIn }), ...dropping(data.dropped) };
    case 'woke':
      return { ...base, ...meter(data.hunger), state: data.state ?? hungerState({ value: data.hunger }) };
    case 'social':
      return { ...base, state: data.state, ...withFeeling(data.mood) };
    // Day, night and rest (town-4rn): each carries its sentence, so a CLI can show it as it is.
    case 'energy':
      return {
        ...base,
        state: data.state,
        text: data.state === 'exhausted' ? `You are exhausted: sleep soon (town sleep), or you will ${knows(tell.contract, HEALTH_CONTRACT) ? 'collapse' : 'fall asleep'} where you stand.` : 'You are tired. Sleeping restores you: town sleep.',
      };
    case 'condition': {
      const { kind: _, playerId: __, mood, ...change } = data;
      return { ...base, ...change, ...withMood(conditionText(data), mood) };
    }
    case 'collapsed':
      return { ...base, ...(data.of ? { of: data.of } : {}), text: collapsedText(data.of) };
    case 'cameRound':
      return { ...base, ...withMood(CAME_ROUND_TEXT, data.mood) };
    case 'collapseSeen': {
      const who = named(data.other);
      const where = placed(data) ? `at ${cellText(data.spot)}` : whereIs(awayFrom(data));
      return { ...base, with: who, what: data.what, ...seenAt(data), text: data.what === 'collapsed' ? `${who.name} collapsed ${where}, and can't get up.` : `${who.name} has come round ${where}, and is up again.` };
    }
    case 'lifted': {
      const by = named(data.by);
      return { ...base, by, what: data.what, ...(data.bed ? { bed: data.bed } : {}), ...(data.where ? { where: data.where } : {}), text: data.what === 'lifted' ? `${by.name} picked you up, and is carrying you.` : layText(by.name, data) };
    }
    case 'fed': {
      const [by, { food, own, state, mood, worn, under }] = [named(data.by), data];
      const text = wasFedText(by.name, food, state, own);
      const more = [worn && wornText(food, worn), under && UNDER_TEXT].filter(Boolean);
      return { ...base, by, food, state, ...(more.length ? { text: [text, ...more].join(' ') } : withMood(text, mood)) };
    }
    case 'health':
      return { ...base, state: data.state, was: data.was, text: healthText(data.state, data.was) };
    case 'warmth':
      return { ...base, state: data.state, was: data.was, text: warmthText(data.state, data.was) };
    case 'winterNews': {
      const { kind: _, ...news } = data;
      return { ...base, ...news, text: winterNewsText(data) };
    }
    case 'died': {
      const { at: position, coins, talking } = data;
      const drop = dropping(data.dropped);
      const belt = knows(tell.contract, TOOLS_CONTRACT) ? data.belt : undefined;
      return { ...base, position, coins, ...(drop ? { dropped: drop.dropped } : {}), ...(belt ? { belt } : {}), ...(talking ? { talking } : {}), ...(data.of ? { of: data.of } : {}), ...(data.gone ? { gone: data.gone } : {}), text: diedText(data, drop?.droppedText, belt, knows(tell.contract, USED_TO_CONTRACT) ? data.used : undefined) };
    }
    case 'deathSeen': {
      const who = named(data.other);
      return { ...base, with: who, ...seenAt(data), text: `${who.name} died.` };
    }
    case 'fellAsleep': {
      const drop = dropping(data.dropped);
      return {
        ...base,
        on: data.on,
        ...(drop ? { dropped: drop.dropped } : {}),
        text: `You are exhausted and fall asleep where you stand.${drop ? ` ${drop.droppedText}` : ''}`,
      };
    }
    case 'wokeUp': {
      const speed = knows(tell.contract, WORK_SPEED_CONTRACT) ? spiritsText(data, 'slept') : undefined;
      const time = phaseDef(data.phase)?.id === 'night' ? 'It is still night.' : `It is ${data.phase}.`;
      return {
        ...base,
        reason: data.reason,
        phase: data.phase,
        // How fast the rest came goes with how rested they are, before the time of day.
        ...withMood(
          [
            data.reason === 'cold'
              ? 'The cold wakes you.'
              : data.reason !== 'rested'
              ? 'Hunger wakes you: you are starving.'
              : data.half
                ? 'You wake up, only half rested due to sleeping on the ground.'
                : data.on
                ? `You wake up ${data.on === 'lean-to' ? 'almost fully rested, as far as a lean-to rests you' : 'mostly rested, as far as a straw bed rests you'}.`
                : 'You wake up rested.',
            ...(speed ? [speed] : []),
            time,
            ...lookAround(data, tell.contract),
          ].join(' '),
          data.mood,
        ),
      };
    }
    case 'timeOfDay':
      return { ...base, phase: data.phase, text: [phaseDef(data.phase)?.starts ?? `It is ${data.phase}.`, ...lookAround(data, tell.contract)].join(' ') };
    case 'waitEnded':
      return {
        ...base,
        reason: data.reason,
        condition: data.condition.kind,
        waited: waitText(data.condition),
        text: waitEndedText(data.condition, data.reason),
      };
    case 'stoppedEating':
      return {
        ...base,
        thingId: data.thingId,
        reason: data.reason,
        ...meter(data.hunger),
        state: data.state ?? hungerState({ value: data.hunger }),
      };
    // Farm work (town-ryd.2, town-ryd.3): each carries its sentence.
    case 'tilled': {
      const { x, y, reason, tiles, asked, where, passed } = data;
      const run = tiles === undefined || asked === undefined ? undefined : { tiles, asked };
      if (ground && (where || passed)) {
        const told = { ...(where ? { where } : {}), ...(passed ? { passed } : {}) };
        return { ...base, position: { x, y }, reason, ...run, ...told, text: tilledByCellsText(reason, { ...(run ?? { tiles: 1, asked: 1 }), ...told }) };
      }
      return { ...base, position: { x, y }, reason, ...run, text: tilledText(reason, run) };
    }
    case 'planted':
      return { ...base, crop: data.crop, tiles: data.tiles, reason: data.reason, text: plantedText(data.crop, data.tiles, data.reason, !knows(tell.contract, ECONOMY_CONTRACT), data.owner) };
    case 'harvested':
      return {
        ...base,
        crop: data.crop,
        tiles: data.tiles,
        gained: data.gained,
        reason: data.reason,
        text: harvestedText(data.tiles, data.gained, data.crop, data.reason, data.owner),
      };
    case 'watered': {
      const { tiles, waiting, reason, spilt } = data;
      return { ...base, tiles, waiting, reason, ...(spilt ? { spilt } : {}), text: wateredText(tiles, reason, waiting, spilt) };
    }
    case 'fished':
      return { ...base, count: data.count, reason: data.reason, text: fishedText(data.count, data.reason) };
    case 'chopped':
      return { ...base, count: data.count, reason: data.reason, text: choppedText(data.count, data.reason) };
    case 'cooked': {
      const { count, reason, held, lies, food, raw } = data;
      if (food) return { ...base, food, count, reason, text: withBook(cookedFoodText(count, reason, food), data.book) };
      return { ...base, count, reason, ...(held ? { held } : {}), ...(lies ? { lies } : {}), text: cookedText(count, reason, held, lies, raw) };
    }
    case 'worked': {
      const { doing, thing, count, reason, text } = data;
      return { ...base, doing, ...(thing ? { thing } : {}), count, reason, text };
    }
    case 'built':
      return { ...base, thingId: data.thingId, what: data.what, mine: data.mine, text: builtText(data.what, data.mine) };
    case 'lapsed': {
      const { kind: _, playerId: __, ...told } = data;
      return { ...base, ...told, text: lapsedText(told.what, told.now, told) };
    }
    case 'toolWorn':
      return { ...base, tool: data.tool, text: toolWornText(data.tool) };
    case 'toolBroke':
      return { ...base, tool: data.tool, ...(data.scrap ? { scrap: data.scrap } : {}), text: toolBrokeText(data.tool, data.scrap) };
    case 'treeGrew':
      return { ...base, text: TREE_GREW };
    case 'movedAside':
      return { ...base, why: data.why, text: MOVED_ASIDE[data.why] };
    case 'noticeEnding':
      return { ...base, title: data.title, gone: data.gone, text: endingText(data.title, data.gone, knows(tell.contract, TITLES_CONTRACT)) };
    case 'plan':
      return { ...base, commitment: data.commitment, text: data.says };
    case 'takenDown': {
      const { kind: _, playerId: __, ...told } = data;
      return { ...base, ...told, text: takenDownText(told) };
    }
    case 'takings': {
      const { kind: _, playerId: __, ...told } = data;
      return { ...base, ...told, text: takingsText(told) };
    }
    case 'withered': {
      const { kind: _, playerId: __, ...told } = data;
      return { ...base, ...told, text: witheredText(told) };
    }
    case 'caught':
      return { ...base, what: data.what, count: data.count, text: caughtText(data.count) };
    case 'milled':
      return { ...base, count: data.count, reason: data.reason, text: milledText(data.count, data.reason) };
    case 'baked':
      return { ...base, ...(data.food ? { food: data.food } : {}), count: data.count, reason: data.reason, text: withBook(bakedText(data.count, data.reason, data.food), data.book) };
    case 'ateBread':
    case 'ateCookedFish':
    case 'ateFood': {
      const food = data.kind === 'ateFood' ? data.food : data.kind === 'ateBread' ? BREAD : COOKED_FISH;
      const { reason, state, mood, worn } = data;
      const text = ateText(reason, food, state);
      // An older CLI is told the meal alone: what a food that has worn does is not what it knows of it.
      const wear = worn && knows(tell.contract, FOODS_CONTRACT) ? { worn, wornText: wornText(food, worn) } : undefined;
      const under = data.kind === 'ateFood' && data.under ? { underText: UNDER_TEXT } : undefined;
      const told = worn || under ? { text: [text, wear?.wornText, under?.underText].filter(Boolean).join(' '), ...wear, ...under } : withMood(text, mood);
      return { ...base, ...(data.kind === 'ateFood' ? { food } : {}), reason, state, ...told };
    }
    case 'treat': {
      const { what, treat, mood, worn, under } = data;
      const wear = worn ? { worn, wornText: wornText(treat, worn) } : undefined;
      const adds = under ? { underText: UNDER_TEXT } : undefined;
      // The feeling has no words of its own here: the sentence says whom it was shared with, and then what it does.
      const lifts = mood && !worn ? effectOfText(mood) : undefined;
      return { ...base, what, treat, with: data.with, text: [treatText(data), lifts, wear?.wornText, adds?.underText].filter(Boolean).join(' '), ...wear, ...adds };
    }
    case 'merchant': {
      const { kind: _, ...told } = data;
      return { ...base, ...told, text: merchantText(told) };
    }
    case 'merchantPlays':
      return { ...base, ...seenAt(data), text: PLAYS_TEXT };
    case 'mood':
      return { ...base, state: data.state, text: moodText(data.state) };
    case 'usedTo':
      return { ...base, state: data.state, text: gotUsedToText(data.state, data.was) };
    case 'practice':
      return { ...base, trade: data.trade ?? null, text: newTradeText(data) };
    case 'feeling': {
      const told = withFeeling(data.feeling, data.who, data.with, data.share);
      return { ...base, text: told.feelingText, ...told };
    }
    // Only in the history (its `to` is empty): never in a player's list.
    case 'sold':
    case 'traded':
    case 'dealt':
    case 'debtMade':
    case 'debtPaid':
    case 'debtMoved':
    case 'debtChange':
    case 'jobMoved':
    case 'collected':
    case 'keptLost':
    case 'offerEnded':
    case 'saleRefused':
    case 'storePut':
    case 'storeTaken':
    case 'rented':
    case 'bookBought':
    case 'bookRead':
    case 'boardRead':
    case 'treatBought':
    case 'treatShared':
    case 'merchantLeft':
    case 'putDown':
    case 'pickedUp':
    case 'loafBaked':
    case 'berriesPicked':
    case 'fishCaught':
    case 'treeFelled':
    case 'woodPut':
    case 'fishCooked':
    case 'fishEaten':
    case 'foodMade':
    case 'foodEaten':
    case 'death':
    case 'unwell':
    case 'builtUp':
    case 'givenUp':
    case 'pulledDown':
    case 'furniturePlaced':
    case 'furnitureTakenUp':
    case 'dayEnded':
    case 'netWorth':
      return base;
    case 'tradeOffer': {
      const { offer, give, want, job, inPlaceOf } = data;
      const them = named(data.other);
      return { ...base, offer, with: them, give, want, ...(job ? { job } : {}), ...(inPlaceOf ? { inPlaceOf } : {}), text: offerText(them.name, data, inPlaceOf, today) };
    }
    case 'tradeDone': {
      const { gave, got, coins, stored, debts } = data;
      const them = named(data.other);
      return { ...base, with: them, gave, got, coins, ...(stored ? { stored } : {}), ...(debts ? { debts } : {}), text: tradedText(them.name, gave, got, coins, stored) };
    }
    case 'tradeOver': {
      const { mine, give, want, job, end } = data;
      const them = named(data.other);
      const offer = { from: mine ? me : data.other, to: mine ? data.other : me, give, want, ...(job ? { job } : {}) };
      const by = end.by && { by: end.by === me ? 'you' : 'them' };
      return { ...base, with: them, mine, give, want, ...(job ? { job } : {}), how: end.how, ...by, text: overText(offer, end, (id) => named(id).name, me) };
    }
    case 'debt': {
      const { kind: _, playerId: __, with: other, ...told } = data;
      // By name alone: the other may not be in the town.
      return { ...base, ...told, with: { name: other }, text: debtToldText(data) };
    }
    case 'job': {
      const { kind: _, playerId: __, with: other, ...told } = data;
      return { ...base, ...told, ...(other === undefined ? {} : { with: { name: other } }), text: jobToldText({ ...data, news: 'job' }) };
    }
    case 'allowed': {
      const { kind: _, playerId: __, with: owner, ...told } = data;
      return { ...base, ...told, with: { name: owner }, text: allowedToldText(data) };
    }
    case 'putAway': {
      const { kind: _, playerId: __, by, ...told } = data;
      return { ...base, ...told, ...(by === undefined ? {} : { with: { name: by } }), text: putAwayText(data) };
    }
    case 'chapter': {
      const { day, days, what, coins, onEntering, beganAway, missed } = { day: undefined, days: undefined, coins: undefined, onEntering: undefined, beganAway: undefined, missed: undefined, ...data };
      // Nothing of good days, which are counted all the same.
      const byCoins = !('goodDays' in data) || data.goodDays === undefined;
      const told = { what, day, days, ...(byCoins ? { coins } : {}), onEntering, beganAway, missed };
      return { ...base, ...Object.fromEntries(Object.entries(told).filter(([, value]) => value !== undefined)), text: chapterText(data) };
    }
    case 'storeSpoiled':
      return { ...base, store: data.store, what: data.what, count: data.count, text: (data.store === COUNTER ? counterSpoiledText : spoiledText)(data.what, data.count) };
    case 'keptSpoiled':
      return { ...base, what: data.what, count: data.count, text: keptSpoiledText(data.what, data.count) };
    case 'notDone': {
      const { command, what, count, into, reason } = data;
      return { ...base, command, ...(what === undefined ? {} : { what, count }), ...(into ? { into } : {}), reason, text: notDoneText(data, tell.contract) };
    }
    case 'spoiled':
      return { ...base, what: data.what, text: armsSpoiledText(data.what) };
    case 'inView':
      return {
        ...base,
        with: named(data.other),
        position: data.position,
        ...(ground ? { where: cellText(data.position) } : { distance: data.distance, direction: data.direction }),
        status: data.status,
        ...(data.role ? { role: data.role } : {}),
        ...(data.withPlayer
          ? { withName: data.withPlayer === me ? 'you' : named(data.withPlayer).name }
          : data.withSomeone
          ? { withName: SOMEONE }
          : {}),
        movement: data.movement,
        controlledBy: data.controlledBy,
        ...(data.fainted ? { fainted: true } : {}),
        ...(data.asleep ? { asleep: true } : {}),
        ...(data.collapsed ? { collapsed: true } : {}),
      };
    case 'outOfView':
      return { ...base, with: named(data.other) };
    case 'overheard':
      return {
        ...base,
        conversationId: data.conversationId,
        speaker: named(data.author),
        members: data.members.filter((m) => m !== data.author).map(named),
        text: data.text,
        ...seenAt(data),
      };
    case 'talkingNearby':
      return {
        ...base,
        conversationId: data.conversationId,
        members: data.members.map(named),
        ...seenAt(data),
      };
    case 'door': {
      const who = named(data.other);
      // Seen from outside: into or out of the building. Seen from inside: in, or out.
      const did =
        data.way === 'up' || data.way === 'down'
          ? data.seen === 'leaving' ? `goes ${data.way}stairs` : `comes ${data.way} the stairs`
          : data.way === 'in'
          ? data.seen === 'leaving' ? `goes into ${data.place}` : 'comes in'
          : data.seen === 'leaving' ? 'goes out' : `comes out of ${data.place}`;
      return {
        ...base,
        with: who,
        way: data.way,
        seen: data.seen,
        place: data.place,
        ...seenAt(data),
        text: `${who.name} ${did}.`,
      };
    }
    case 'activityChanged':
      return {
        ...base,
        with: named(data.other),
        activity: seenDoing(tell.contract, data.activity),
        was: seenDoing(tell.contract, data.was),
        ...seenAt(data),
        ...(data.heading ? { heading: data.heading } : {}),
        ...(data.towardsPlayer
          ? { towards: data.towardsPlayer === me ? 'you' : named(data.towardsPlayer).name }
          : data.towards
            ? { towards: data.towards }
            : {}),
        ...(data.thing ? { thing: data.thing } : {}),
        ...(data.members ? { members: data.members.map((m) => (m === me ? { playerId: m, name: 'you' } : named(m))) } : {}),
      };
    case 'draughts': {
      const { kind: _, playerId: __, other, ...told } = data;
      const them = named(other);
      return { ...base, ...told, with: them, text: draughtsText(data, them.name) };
    }
    case 'draughtsNews': {
      const members = data.members.map(named);
      const winner = data.what === 'over' && data.winner ? named(data.winner).name : undefined;
      const at = placed(data) ? ` at ${cellText(data.spot)}` : ` (${whereIs(awayFrom(data))})`;
      return {
        ...base,
        what: data.what,
        members,
        ...(winner ? { winner } : {}),
        ...seenAt(data),
        text: draughtsNewsText(data, members.map((m) => m.name), winner, at),
      };
    }
    case 'thingChanged':
      return {
        ...base,
        thingId: data.thingId,
        thing: data.thing,
        change: data.change,
        ...seenAt(data),
        ...(data.change === 'ripe' ? { text: `${data.thing.charAt(0).toUpperCase()}${data.thing.slice(1)} is ripe.` } : {}),
      };
    case 'seen': {
      const { thingId, named: called, room } = data;
      // Titles of notices are players' words, and marked as such.
      const board = data.board ? { board: { new: data.board.named, more: data.board.more, known: data.board.known }, trust: 'untrusted' as const } : {};
      const onIt = data.board ? ` ${boardNewsText(data.board)}` : '';
      if (ground && called) {
        const where = room ? `in ${room}` : placed(data) ? `at ${cellText(data.spot)}` : whereIs(awayFrom(data));
        return { ...base, thingId, thing: called, ...(room ? { room } : seenAt(data)), ...board, text: `You see ${called}${room || placed(data) ? ' ' : ', '}${where}.${onIt}` };
      }
      const thing = inWordsOf(tell.contract, data.thing);
      return { ...base, thingId, thing, ...seenAt(data), ...board, text: `You see ${thing}${placed(data) ? ` at ${cellText(data.spot)}` : `, ${whereIs(awayFrom(data))}`}.${onIt}` };
    }
    case 'joining':
      return { ...base, conversationId: data.conversationId, with: named(data.joiner) };
    case 'joined':
    case 'admitted': {
      const others = data.members.filter((m) => m !== me && m !== data.joiner).map(named);
      return {
        ...base,
        conversationId: data.conversationId,
        with: named(data.joiner),
        members: others,
        ...(data.by ? { by: data.by === me ? 'you' : named(data.by).name } : {}),
      };
    }
    case 'joinEnded':
      return {
        ...base,
        conversationId: data.conversationId,
        with: named(data.joiner),
        you: data.joiner === me,
        via: data.via,
        reason: data.reason,
        members: data.members.filter((m) => m !== me).map(named),
      };
    case 'memberLeft':
      return {
        ...base,
        conversationId: data.conversationId,
        with: named(data.leaver),
        reason: data.reason,
        members: data.remaining.filter((m) => m !== me).map(named),
      };
    case 'arrived':
      return { ...base, position: data.position, destination: data.destination, ...(ground && data.front ? { front: data.front } : {}) };
    case 'notThere': {
      const other = named(data.other);
      return { ...base, with: other, text: `${other.name} is not in view here now.` };
    }
    case 'stopped':
      return { ...base, position: data.position, destination: data.destination, reason: data.reason };
  }
}

/**
 * For a player checking now and then (not following): someone who came into view and went out
 * of it again since the last check is not mentioned at all, nor someone who went out of view and
 * came back. Only the last coming or going of each other player is kept, and only if it changed
 * whether they are in view.
 */
function collapsePassersBy(events: PlayerEvent[]): PlayerEvent[] {
  const byPlayer = new Map<string, PlayerEvent[]>();
  for (const e of events) {
    if (e.kind === 'inView' || e.kind === 'outOfView') {
      const id = (e.with as Named).playerId;
      byPlayer.set(id, [...(byPlayer.get(id) ?? []), e]);
    }
  }
  const keep = new Set<PlayerEvent>();
  for (const list of byPlayer.values()) {
    const first = list[0];
    const last = list[list.length - 1];
    // In view before these events if the first of them is a going; changed if the last differs.
    const wasInView = first.kind === 'outOfView';
    const isInView = last.kind === 'inView';
    if (wasInView !== isInView) {
      keep.add(last);
    }
  }
  return events.filter((e) => (e.kind !== 'inView' && e.kind !== 'outOfView') || keep.has(e));
}

/** Whether an event should wake a player who is waiting for news (not just going out of view). */
function wakes(e: PlayerEvent, data: EventData, busy: boolean) {
  if (e.kind === 'outOfView') {
    return false;
  }
  // Feeling better is told with whatever comes next (town-eno.1).
  if (data.kind === 'mood' && !moodFell(data.was, data.state)) return false;
  // Nor does getting used to a life, better or worse (town-eno.20).
  if (data.kind === 'usedTo') return false;
  // Nor does another trade: it is told with the morning that brings it (town-3fb.21).
  if (data.kind === 'practice') return false;
  if (data.kind === 'health' && data.state === 'healthy') return false;
  // Nor does a condition getting better, or being gone.
  if (data.kind === 'condition' && !isWorse(data)) return false;
  if (data.kind === 'feeling' && (data.noWorse || !lowers(data.feeling))) return false;
  // Someone coming into view, and what a player perceives around them (town-a4x.7), only matter
  // to a player with no invite or conversation (until wakes are decided by salience: town-a4x.9).
  return !((e.kind === 'inView' || PERCEIVED_KINDS.has(e.kind)) && busy);
}

export type ListenResult =
  | { status: 'busy'; since: number; delivered: number }
  // Another listener took over: a follower (`--replace`) or a one-shot `listen` (town-6lf).
  | { status: 'replaced'; by: 'follower' | 'oneShot' }
  // A stream that stepped aside for a one-shot observe, which still holds delivery (town-hld.1):
  // keep asking, and delivery comes back when the one-shot ends.
  | { status: 'paused' }
  | {
      status: 'ok';
      cursor: number;
      events: Array<PlayerEvent & { wakes: boolean }>;
      // The last event covered by this read (passers-by left out included), and whether more
      // are waiting beyond it.
      upTo: number;
      more: boolean;
      // Contract 0.4, observing: the wake, when the player is woken (town-a4x.9); otherwise how
      // many events are held below the shield.
      wake?: WakeSummary;
      held?: number;
      // Set when this listener replaced one that was still following, or (`paused`) when that
      // stream stepped aside and will carry on after this one (town-hld.1).
      // woke: the stream woke the player just before this one-shot (town-hld.23).
      tookOver?: { since: number; delivered: number; paused?: true; woke?: { upTo: number; at: number } };
    };

/** Whether the player has a stream running (following, or stepped aside for a one-shot). */
export async function streamRunning(db: DatabaseReader, worldId: Id<'worlds'>, player: string) {
  const lease = await db
    .query('listeners')
    .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
    .first();
  const now = Date.now();
  return !!lease && ((lease.follow && lease.expires > now) || (!!lease.paused && lease.paused.seen > now - LISTENER_LEASE));
}

/**
 * Listen for a player's events. One listener at a time: a listener that follows holds a lease
 * it renews while it runs; another is refused while it is alive, unless it asks to `replace` it
 * (`town listen` one-shot always does: town-6lf). A one-shot listener never blocks a new one. The cursor is the last event delivered, kept here:
 * a listener says what it has delivered with `after` (it never goes back), and a new listener
 * resumes after it.
 *
 * - First call (no `renew`): take the lease, or `busy`.
 * - `renew`: keep it and acknowledge `after`; `replaced` if another listener took over.
 * - `done`: acknowledge `after` and let the lease go.
 * - `follow` false: passers-by are collapsed (see collapsePassersBy).
 * - `busy` (the player has an invite or a conversation): someone coming into view doesn't wake.
 * - `release` (the player is not in the town): the lease is let go at once, so a stream left
 *   running after its player left never counts as following or blocks a later listen (town-bdq).
 * - `pausable` (town-hld.1): a stream that says so steps aside for a one-shot that says so,
 *   instead of being replaced. While the one-shot holds delivery the stream's reads are `paused`;
 *   when the one-shot is done (or gone), delivery goes back to the stream after the last event
 *   delivered. Each event is still delivered once.
 */
export async function listen(
  db: DatabaseWriter,
  args: {
    worldId: Id<'worlds'>;
    player: string;
    listener: string;
    follow: boolean;
    after?: number;
    replace?: boolean;
    renew?: boolean;
    done?: boolean;
    busy?: boolean;
    release?: boolean;
    tell?: TellOptions;
    // Contract 0.4, observing (town-a4x.9): deliver only in wakes, against this shield; `invites`: and at any invite (town-a4x.18).
    wake?: { shield: number; invites?: boolean };
    // A one-shot observe gave up waiting without a wake (logged, town-a4x.11).
    timedOut?: boolean;
    // Steps aside for a one-shot instead of stopping, or (one-shot) pauses such a stream.
    pausable?: boolean;
  },
): Promise<ListenResult> {
  const now = Date.now();
  const lease = await db
    .query('listeners')
    .withIndex('player', (q) => q.eq('worldId', args.worldId).eq('player', args.player))
    .first();
  let mine = lease?.listener === args.listener;
  // A stream that stepped aside (town-hld.1): wait while the one-shot holds delivery; take it
  // back once the one-shot has let go or gone.
  let resumed: { since: number } | undefined;
  if (!mine && lease?.paused?.listener === args.listener && !args.replace) {
    if (lease.expires > now && !args.release) {
      if (now - lease.paused.seen > LISTENER_LEASE / 2) await db.patch(lease._id, { paused: { ...lease.paused, seen: now } });
      return { status: 'paused' };
    }
    resumed = { since: lease.paused.since };
    mine = true;
  }
  if (args.renew || args.done) {
    if (!mine) {
      return { status: 'replaced', by: lease && !lease.follow ? 'oneShot' : 'follower' };
    }
  } else if (lease && !mine && lease.follow && lease.expires > now && !args.replace) {
    return { status: 'busy', since: lease.since, delivered: lease.delivered };
  }
  const live = !!lease && !mine && lease.follow && lease.expires > now;
  // A one-shot that can pause a stream that can step aside: the stream waits, not stops.
  const pauses = live && !args.follow && !!args.pausable && !!lease!.pausable;
  // The stream woke the player moments ago, and no one-shot has been told yet: say so, once.
  const justWoke =
    live && !args.follow && !args.done && lease!.sent !== undefined && lease!.sent > (lease!.noted ?? 0) &&
    (lease!.sentAt ?? 0) > now - STREAM_JUST_WOKE
      ? { upTo: lease!.sent, at: lease!.sentAt! }
      : undefined;
  const tookOver = live
    ? { since: lease!.since, delivered: lease!.delivered, ...(pauses ? { paused: true as const } : {}), ...(justWoke ? { woke: justWoke } : {}) }
    : undefined;
  // Not the listener that was sent them: start after what the stream was sent (town-hld.23).
  const cursor = Math.max(args.after ?? 0, lease?.delivered ?? 0, !mine ? (lease?.sent ?? 0) : 0);
  // Who waits for delivery back: the stream this one-shot paused, or (kept) one paused earlier by
  // another one-shot this one replaced. A stream taking over (--replace) or resuming clears it.
  const paused = pauses
    ? { listener: lease!.listener, since: lease!.since, seen: now }
    : !args.follow && !mine && lease?.paused
      ? lease.paused
      : mine && !resumed && lease?.paused
        ? lease.paused
        : undefined;
  // A one-shot that is done hands delivery back to the stream it paused.
  const handBack = args.done && !args.follow && paused && paused.seen > now - LISTENER_LEASE;
  const fields = handBack
    ? { listener: paused!.listener, follow: true, since: paused!.since, expires: now + LISTENER_LEASE, delivered: cursor, pausable: true, paused: undefined }
    : {
        listener: args.listener,
        follow: args.follow,
        since: resumed ? resumed.since : mine && lease ? lease.since : now,
        expires: args.done || args.release ? 0 : now + LISTENER_LEASE,
        delivered: cursor,
        pausable: args.follow ? !!args.pausable : undefined,
        paused,
        ...(justWoke ? { noted: justWoke.upTo } : {}),
      };
  let leaseId = lease?._id;
  if (!lease) {
    leaseId = await db.insert('listeners', { worldId: args.worldId, player: args.player, ...fields });
  } else if (
    !mine ||
    args.done ||
    resumed ||
    (args.release && lease.expires !== 0) ||
    lease.delivered !== cursor ||
    lease.follow !== args.follow ||
    !!lease.pausable !== !!fields.pausable ||
    lease.expires - now < LISTENER_LEASE / 2
  ) {
    await db.patch(lease._id, fields);
  }
  if (args.done) {
    if (args.timedOut) {
      await db.insert('wakeLog', { worldId: args.worldId, player: args.player, kind: 'timeout', at: now, reasons: [], events: 0, size: 0 });
    }
    return { status: 'ok', cursor, events: [], upTo: cursor, more: false };
  }
  const read = await readEvents(db, args.worldId, args.player, cursor, undefined, args.tell);
  const events = args.follow ? read.events : collapsePassersBy(read.events);
  let result: ListenResult;
  if (args.wake) {
    result = await wakeOrHold(db, args, read, events, cursor, now, tookOver, fields.since);
  } else {
    const told = events.map((e) => ({ ...e, wakes: wakes(e, read.raw.get(e.seq)!.data, !!args.busy) }));
    await recordDelivery(
      db,
      args.player,
      told.map((e) => ({ ...read.raw.get(e.seq)!, woke: e.wakes })),
      now,
    );
    result = {
      status: 'ok',
      cursor,
      events: told,
      upTo: read.upTo,
      more: read.more,
      ...(tookOver ? { tookOver } : {}),
    };
  }
  // What a stream is sent, so whoever reads next doesn't repeat it (town-hld.23).
  if (args.follow && result.status === 'ok' && result.upTo > cursor) {
    await db.patch(leaseId!, { sent: result.upTo, sentAt: now });
  }
  return result;
}

/**
 * Stage 2 of salience (town-a4x.5, a4x.6), in shadow mode: for each event delivered, its novelty
 * from the player's habituation memory and its final score, kept on its row with whether it woke
 * the player. An event delivered again (read twice before the cursor moved) is not counted twice.
 */
async function recordDelivery(
  db: DatabaseWriter,
  player: string,
  told: Array<Raw & { woke: boolean }>,
  now: number,
) {
  const fresh = told.filter((t) => t.row.deliveredAt === undefined);
  if (!fresh.length) return;
  const novelty = await deliverNovelty(db, player, fresh.map((f) => f.data), now);
  // Someone delivered as coming into view is "here since" now (town-a4x.6 marks).
  for (const f of fresh) {
    if (f.data.kind === 'inView') await noteHere(db, player, f.data.other, now);
  }
  for (const [i, f] of fresh.entries()) {
    for (const row of [...(f.with ?? []), f.row]) {
      await db.patch(row._id, {
        novelty: novelty[i],
        ...(row.score ? { final: row.score.base * novelty[i] } : {}),
        deliveredAt: now,
        woke: f.woke,
      });
    }
  }
}

/**
 * Contract 0.4, observing (town-a4x.9): wake the player if something pending beats their shield,
 * their activity ended, something broke through, or the heartbeat is due; then deliver everything
 * pending in one wake. Otherwise deliver nothing (the cursor stays), and say how much is held.
 */
async function wakeOrHold(
  db: DatabaseWriter,
  args: { worldId: Id<'worlds'>; player: string; wake?: { shield: number; invites?: boolean } },
  read: Awaited<ReturnType<typeof readEvents>>,
  events: PlayerEvent[],
  cursor: number,
  now: number,
  tookOver: { since: number; delivered: number } | undefined,
  // When this listener started: the quiet heartbeat counts from it too, so a player who rejoins
  // after a long absence isn't told at once that nothing has woken them for ten minutes (town-hld.24).
  since: number,
): Promise<ListenResult> {
  const items: Scored[] = events.map((told) => {
    const r = read.raw.get(told.seq)!;
    return { told, data: r.data, base: r.row.score?.base ?? 0, novelty: 1 };
  });
  const novelty = await peekNovelty(db, args.player, items.map((i) => i.data), now);
  items.forEach((i, n) => (i.novelty = novelty[n]));
  const last = await db
    .query('wakeLog')
    .withIndex('player', (q) => q.eq('worldId', args.worldId).eq('player', args.player).eq('kind', 'wake'))
    .order('desc')
    .first();
  const reasons = decideWake({ items, shield: args.wake!.shield, invites: args.wake!.invites, lastWake: last ? Math.max(last.at, since) : undefined, now, more: read.more });
  if (!reasons.length) {
    return { status: 'ok', cursor, events: [], upTo: cursor, more: false, held: items.length, ...(tookOver ? { tookOver } : {}) };
  }
  await recordDelivery(db, args.player, items.map((i) => ({ ...read.raw.get(i.told.seq)!, woke: true })), now);
  const wake = summarise(reasons, items, args.wake!.invites);
  await db.insert('wakeLog', {
    worldId: args.worldId,
    player: args.player,
    kind: 'wake',
    at: now,
    reasons,
    events: items.length,
    size: JSON.stringify(wake).length,
  });
  return {
    status: 'ok',
    cursor,
    events: events.map((e) => ({ ...e, wakes: true })),
    upTo: read.upTo,
    more: read.more,
    wake,
    ...(tookOver ? { tookOver } : {}),
  };
}

/** For `look`: the last event number, the last delivered, and whether a follower is alive. */
export async function eventLogStatus(db: DatabaseReader, worldId: Id<'worlds'>, player: string) {
  const lease = await db
    .query('listeners')
    .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', player))
    .first();
  return {
    last: await lastSeq(db, worldId, player),
    delivered: lease?.delivered ?? 0,
    following: !!lease && lease.follow && lease.expires > Date.now(),
  };
}
