// How a job is said (town-g8u.22): what one is is in job.ts, and what makes one and moves it on in jobs.ts.
import type { BoardJob, BoardPost, Job, JobTerms, JobTold, JobWork, Pay } from './job';
import { amountText, answerText, fromNow, newAndNow } from './debtWords';

/** "harvest 50 wheat", "plant 30 cells of wheat", "water 12 cells"; in the hirer's own words, as they are, in quotes. */
export function workText(work: JobWork): string {
  switch (work.doing) {
    case 'harvesting':
      return `harvest ${amountText(work.crop, work.count)}`;
    case 'planting':
      return `plant ${cells(work.count)} of ${work.crop}`;
    case 'watering':
      return `water ${cells(work.count)}`;
    case 'own':
      return `"${work.words}"`;
  }
}
const cells = (n: number) => `${n} ${n === 1 ? 'cell' : 'cells'}`;
const HAS: Record<Exclude<JobWork['doing'], 'own'>, string> = { harvesting: 'harvested', planting: 'planted', watering: 'watered' };
/** What of it is done, where the town counts it: "38 of 50 done." */
const countText = (work: JobWork, done: number) => (work.doing === 'own' ? '' : `${done} of ${work.count} done.`);
/** "harvested 38 of 50" */
const hasDone = (work: Exclude<JobWork, { doing: 'own' }>, done: number) => `${HAS[work.doing]} ${done} of ${work.count}`;

const amount = ({ what, count }: Pay) => amountText(what, count);
const are = ({ count }: Pay) => (count === 1 ? 'is' : 'are');
/** "4 coins now and 6 coins after", "nothing" */
const payText = (now: Pay | undefined, after: Pay | undefined) => [...(now ? [`${amount(now)} now`] : []), ...(after ? [`${amount(after)} after`] : [])].join(' and ') || 'nothing';

/** An offer of one, as it is named among others: "a job (harvest 50 wheat by day 20, for 4 coins now and 6 coins after)". `today`: with how far off its day is. */
export const jobOfferText = ({ work, by, after }: JobTerms, now: Pay | undefined, today?: number) =>
  `a job (${workText(work)} by day ${by}${today !== undefined && by >= today ? `, ${fromNow(by, today)}` : ''}, for ${payText(now, after)})`;
/** Whether it comes with the hirer's fields: of work on them always, and of anything else if it does. */
export const accessText = ({ access, work }: Pick<JobTerms, 'access' | 'work'>, hirer: string): string =>
  access ? ` With it you may work ${hirer}'s fields until it is over.` : work.doing === 'own' || work.doing === 'watering' ? '' : ` It does not come with leave to work ${hirer}'s fields.`;

/** All that the two can change, beside what it was or would be: "harvest 30 wheat by day 25, with 8 coins after"; and whether it comes with the hirer's fields, where that is what changes. */
export const jobTermsText = ({ work, by, after, access }: JobTerms, than?: JobTerms) =>
  `${workText(work)} by day ${by}, with ${after ? amount(after) : 'nothing'} after${than && than.access !== access ? `, ${access ? 'with' : 'without'} leave to work the fields` : ''}`;
const changeTexts = (terms: JobTerms, was: JobTerms) => newAndNow(jobTermsText(terms, was), jobTermsText(was, terms));

const inDays = (by: number, today: number) => {
  const off = Math.abs(by - today);
  const days = `${off} ${off === 1 ? 'day' : 'days'}`;
  return today > by ? `, due day ${by}, ${days} overdue` : ` by day ${by}, ${by === today ? 'today' : `in ${days}`}`;
};

/** A job to one of its two; `today`: absent once the chapter has ended; `owes`: what is still owed for it, accepted. */
export function jobText(job: Job, mine: boolean, today?: number, owes?: BoardJob['owes']): string {
  const { number, work, by, now, after, done, started, ready, askedOff, change, state } = job;
  const other = (mine ? job.worker : job.hirer).name;
  const open = state === 'taken';
  const who = mine ? `${other} ${open ? 'works' : 'worked'} for you` : `You ${open ? 'work' : 'worked'} for ${other}`;
  const day = open && today !== undefined ? inDays(by, today) : `, due day ${by}`;
  const paid = now ? `${mine ? `You paid ${amount(now)}` : `You were paid ${amount(now)}`} when it was taken` : '';
  const owed = after ? `${amount(after)} ${are(after)} owed once ${mine ? 'you accept' : `${other} accepts`} it` : '';
  return [
    `${who}: ${workText(work)}${day}.`,
    countText(work, done),
    ...(open
      ? [
          !started ? 'Not started.' : ready ? (mine ? 'It is done, and waits for you to accept it.' : `It waits for ${other} to accept it.`) : work.doing === 'own' ? 'Started.' : '',
          [paid, owed].filter(Boolean).join('; ') && `${capitalized([paid, owed].filter(Boolean).join('; '))}.`,
          change
            ? (change.from === 'hirer') === mine
              ? `You asked to change it to: ${jobTermsText(change.terms, job)}. ${other} has not agreed yet. To take that back: town keep ${number}.`
              : `${other} asks to change it to: ${jobTermsText(change.terms, job)}. ${answerText(number)}`
            : '',
          askedOff ? ((askedOff === 'hirer') === mine ? `You asked to call it off, and ${other} has not agreed yet.` : `${other} asks to call it off.`) : '',
        ]
      : [CLOSED[state as Exclude<Job['state'], 'taken'>], owes ? `${mine ? `You still owe ${other}` : `${other} still owes you`} ${stillOwes(owes)}.` : '']),
  ]
    .filter(Boolean)
    .join(' ');
}
/** "6 coins", "6 coins by day 30", "6 coins, due day 30, overdue": for a job, by the day the two have agreed on since, if they have. */
const stillOwes = ({ by, overdue, ...pay }: NonNullable<BoardJob['owes']>) => `${amount(pay)}${by === undefined ? '' : overdue ? `, due day ${by}, overdue` : ` by day ${by}`}`;
const capitalized = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const CLOSED: Record<Exclude<Job['state'], 'taken'>, string> = { accepted: 'Accepted.', calledOff: 'Called off.', unfinished: "Not finished at the chapter's end." };

const NOT_BACK = 'Nothing that was paid is given back.';
/** What has become of a job, to one of its two, as it happens. */
export function jobToldText({ how, number, with: other = '', mine, work, by, done, access, paid, owes, was, terms, instead, ready }: JobTold): string {
  const it = `job ${number} (${workText(work)})`;
  const sofar = countText(work, done);
  const say = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');
  switch (how) {
    case 'taken':
      return mine
        ? say(`${other} took your job: ${workText(work)} by day ${by}. It is job ${number}.`, paid && `You gave ${other} ${amount(paid)}.`, access && `${other} may work your fields until it is over.`)
        : say(`You took ${other}'s job: ${workText(work)} by day ${by}. It is job ${number}.`, paid && `You got ${amount(paid)}.`, access && `You may work ${other}'s fields until it is over.`);
    case 'started':
      return `${other} has started on ${it}.`;
    case 'reached': {
      const counted = work as Exclude<JobWork, { doing: 'own' }>;
      return mine ? `${other} has ${hasDone(counted, done)} on ${it}. You can accept it: town job accept ${number}.` : `You have ${hasDone(counted, done)} on ${it}. ${other} is told that it is ready to accept.`;
    }
    case 'done':
      return say(`${other} says that ${it} is done.`, sofar, `You can accept it: town job accept ${number}.`);
    case 'accepted':
      return say(`${other} accepted ${it}.`, owes ? `${other} owes you ${amount(owes)} for it.` : 'Nothing more is owed for it.');
    case 'askedOff':
      return `${other} asks to call off ${it}. To agree: town job call off ${number}. To go on with it: town job keep ${number}.${instead ? ' That is in place of the change you asked for.' : ''}`;
    case 'changeAsked':
      return say(`${other} asks to change job ${number}.`, changeTexts(terms!, was!), instead && 'That is in place of what you asked for.', answerText(number));
    case 'changed':
      return say(`${other} agreed to change job ${number}. It is now: ${jobTermsText(terms!, was)}.`, sofar, ready && (mine ? `You can accept it: town job accept ${number}.` : 'It is ready to accept.'));
    case 'changeKept':
      return `${other} does not agree to change ${it}. It stays as it is.`;
    case 'changeWithdrawn':
      return `${other} no longer asks to change ${it}. It stays as it is.`;
    case 'agreedOff':
      return say(`${other} agreed to call off ${it}.`, NOT_BACK);
    case 'calledOff':
      return say(`${other} called off ${it}.`, NOT_BACK);
    case 'kept':
      return `${other} does not agree to call off ${it}. It goes on.`;
    case 'withdrawn':
      return `${other} no longer asks to call off ${it}.`;
    case 'unfinished':
      return say(`The chapter has ended with ${it} ${mine ? `that ${other} did for you` : `for ${other}`} not finished.`, sofar);
    case 'short':
      return `${other} wanted to take your ${it}, but you don't have the ${paid ? amount(paid) : 'pay'} due now. It stays on the board.`;
    case 'dayPassed':
      return `Nobody took your ${it}, and day ${by} has passed: it is off the board.`;
    case 'chapterEnded':
      return `The chapter has ended, and nobody took your ${it}: it is off the board.`;
  }
}

/** One for anyone to take, on the board: "12. Edda: harvest 50 wheat by day 20, for 4 coins now and 6 coins after, with leave to work their fields." */
export function boardPostText({ number, hirer, mine, ...post }: BoardPost): string {
  const { access, work } = post;
  const fields = mine ? 'your' : 'their';
  const leave = access ? `, with leave to work ${fields} fields` : work.doing === 'planting' || work.doing === 'harvesting' ? `, without leave to work ${fields} fields` : '';
  return `${number}. ${hirer}${mine ? ' (you)' : ''}: ${postTerms(post)}${leave}.`;
}
/** "harvest 50 wheat by day 20, for 4 coins now and 6 coins after"; `today`: with how far off its day is. */
const postTerms = ({ work, by, now, after }: Pick<BoardPost, 'work' | 'by' | 'now' | 'after'>, today?: number) => `${workText(work)}${today === undefined ? ` by day ${by}` : inDays(by, today)}, for ${payText(now, after)}`;
/** To its hirer, for as long as it is up. */
export const postText = (post: Pick<BoardPost, 'work' | 'by' | 'now' | 'after'>, today?: number) => `On the board for anyone: ${postTerms(post, today)}. Nobody has taken it yet.`;
/** As passers-by are told that it is new. */
export const postNewsText = (hirer: string, { work, by, now, after }: Pick<BoardPost, 'work' | 'by' | 'now' | 'after'>) => jobOfferText({ work, by, after, access: false }, now).replace('a job', `a job from ${hirer}`);

/** One on the board: "7. Rowan works for Edda: harvest 50 wheat by day 20. 38 of 50 done." */
export function boardJobText({ number, hirer, worker, work, by, done, started, ready, overdue, state, owes }: BoardJob): string {
  const open = state === 'taken';
  const status = open
    ? ready
      ? 'Done, not accepted yet.'
      : work.doing === 'own'
        ? started ? 'Started.' : 'Not started.'
        : ''
    : state === 'accepted'
      ? owes ? `Accepted. ${hirer} still owes ${worker} ${stillOwes(owes)}.` : 'Accepted. Nothing more is owed.'
      : CLOSED[state];
  return [`${number}. ${worker} ${open ? 'works' : 'worked'} for ${hirer}: ${workText(work)}${overdue ? `, due day ${by}, overdue` : ` by day ${by}`}.`, countText(work, done), status].filter(Boolean).join(' ');
}

/** What one of the two did about a job, answered to them. `other`: the name of the other; `owes`: what is owed for it from now on; `was`: what its terms were. */
export function jobDidText(how: JobTold['how'], job: Pick<Job, 'number' | 'change' | 'done'> & JobTerms, other: string, owes?: Pay, was: JobTerms = job): string {
  const { number, work } = job;
  const it = `job ${number} (${workText(work)})`;
  switch (how) {
    case 'started':
      return `You have started on ${it}. ${other} is told.`;
    case 'done':
      return `You say that ${it} is done. ${other} is told, and can accept it.`;
    case 'accepted':
      return `You accepted ${it}. ${owes ? `You owe ${other} ${amount(owes)} for it: town pay ${number}, next to them or at the board.` : 'Nothing more is owed for it.'}`;
    case 'askedOff':
      return `You ask ${other} to call off ${it}. It goes on until they agree.`;
    case 'agreedOff':
    case 'calledOff':
      return `You ${how === 'agreedOff' ? 'agreed to call' : 'called'} off ${it}. ${NOT_BACK}`;
    case 'kept':
      return `You do not agree to call off ${it}. It goes on.`;
    case 'withdrawn':
      return `You no longer ask to call off ${it}.`;
    case 'changeAsked':
      return `You ask ${other} to change job ${number}. ${changeTexts(job.change!.terms, job)} Nothing changes until they agree. To take it back: town keep ${number}.`;
    case 'changed':
      return [`You agreed to change job ${number}. It is now: ${jobTermsText(job, was)}.`, countText(work, job.done)].filter(Boolean).join(' ');
    case 'changeKept':
      return `You do not agree to change ${it}. It stays as it is.`;
    case 'changeWithdrawn':
      return `You no longer ask to change ${it}. It stays as it is.`;
    // Not done by one of them, or answered as the offer is.
    case 'taken':
    case 'reached':
    case 'unfinished':
    case 'short':
    case 'dayPassed':
    case 'chapterEnded':
      return '';
  }
}
