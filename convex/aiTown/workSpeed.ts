// How mood changes how long timed work takes (town-eno.8). `workTime` is the one function that says how long a
// piece of work takes a player: every timed activity asks it, of the job at hand. Mood changes time only: never what the
// work costs in energy, or what comes of it.
//
// A job keeps the word for the mood it was begun in (`spirits`, on the player's `tilling`, `farming`, `crafting` or
// `sleep`), and goes by it to its end, so a change of mood in the middle changes nothing. The player API reads the
// word as the command is given (`spiritsOf`), and queues it with the command, as fishing's seed is: so the engine, the
// replay and what the player was answered agree. Without a word the work takes its usual time: a neutral mood, a player who
// has none (a built-in character, an older CLI), and a job or a command saved before this.
//
// A tool on the belt makes its job faster too (town-p59.8, belt.ts), and the two multiply. That is not kept with the job: it
// is asked for each piece as it begins (`speed`, which is `handSpeed`, practice.ts), so a tool that breaks, or is put down, counts until
// the piece at hand is done. A trade of one's own makes the work of it faster likewise (town-3fb.21), and is in that too.
//
// To add timed work: give its state `spirits`, begin it with `timed(MS, args)`, and give each piece
// after the first `workTime(MS, job)`. A new recipe is a row in RECIPES (recipes.ts) and needs neither.
import { Infer, v } from 'convex/values';
import type { Chapter } from './chapter';
import { MoodWord, SavedMood, moodWord } from './mood';

/** Each mood but neutral: how much of the usual time work takes, and what the player is told of it: of work, and, once awake, of how fast a sleep rested them, never of how good it was. */
const WORK_SPEED = {
  happy: { share: 3 / 4, work: "You're in high spirits and the work flies.", slept: 'You were in high spirits and rest came very quickly.' },
  content: { share: 7 / 8, work: "You're in good spirits and the work goes quickly.", slept: 'You were in good spirits and rest came quickly.' },
  low: { share: 9 / 8, work: 'Your spirits are low and the work goes slowly.', slept: 'Your spirits were low and rest came slowly.' },
  miserable: { share: 5 / 4, work: 'You feel miserable and the work drags.', slept: 'You were miserable and rest came very slowly.' },
} as const satisfies Record<Exclude<MoodWord, 'neutral'>, { share: number; work: string; slept: string }>;

export const spiritsValidator = v.union(v.literal('happy'), v.literal('content'), v.literal('low'), v.literal('miserable'));
export type Spirits = Infer<typeof spiritsValidator>;

/** The mood a job was begun in, as it is kept with the job and queued with the command; none: the usual speed. */
export const inSpirits = { spirits: v.optional(spiritsValidator) };
export type InSpirits = { spirits?: Spirits };

/** Whether mood changes how fast work goes: not from the start of a chapter that is won by good days, until another starts (town-eno.15). */
export const moodSpeedsWork = (chapter: Chapter) => chapter.state === 'none' || chapter.score !== 'goodDays';

/** The mood a job begun now is begun in, if that changes how fast it goes. */
export function spiritsOf({ mood }: { mood?: SavedMood }, chapter: Chapter): InSpirits {
  const word = mood && moodSpeedsWork(chapter) ? moodWord(mood) : 'neutral';
  return word === 'neutral' ? {} : { spirits: word };
}

/** What a piece of work goes by: the mood its job was begun in, and how many times as fast as bare hands the tool for it, and their trade, make it. */
export type Pace = InSpirits & { speed?: number };

/** The game time that a piece of work of `ms` takes in this job. */
export const workTime = (ms: number, { spirits, speed = 1 }: Pace): number => (spirits ? ms * WORK_SPEED[spirits].share : ms) / speed;

/** A job as it begins: the game time left on its first piece, of `ms`, and the mood it is begun in. */
export const timed = (ms: number, { spirits, speed }: Pace): InSpirits & { left: number } => ({ left: workTime(ms, { spirits, speed }), ...(spirits ? { spirits } : {}) });

/** What the player is told of it: of `work` as the job starts, of how fast rest came as they wake (`slept`). Nothing says what would lift their mood. */
export const spiritsText = ({ spirits }: InSpirits, of: 'work' | 'slept'): string | undefined => spirits && WORK_SPEED[spirits][of];
