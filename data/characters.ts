import { data as f1SpritesheetData } from './spritesheets/f1';
import { data as f2SpritesheetData } from './spritesheets/f2';
import { data as f3SpritesheetData } from './spritesheets/f3';
import { data as f4SpritesheetData } from './spritesheets/f4';
import { data as f5SpritesheetData } from './spritesheets/f5';
import { data as f6SpritesheetData } from './spritesheets/f6';
import { data as f7SpritesheetData } from './spritesheets/f7';
import { data as f8SpritesheetData } from './spritesheets/f8';

export const Descriptions = [
  // {
  //   name: 'Alex',
  //   character: 'f5',
  //   identity: `You are a fictional character whose name is Alex.  You enjoy painting,
  //     programming and reading sci-fi books.  You are currently talking to a human who
  //     is very interested to get to know you. You are kind but can be sarcastic. You
  //     dislike repetitive questions. You get SUPER excited about books.`,
  //   plan: 'You want to find love.',
  // },
  {
    name: 'Lucky',
    character: 'f1',
    identity: `Lucky is always happy and curious, and he loves cheese. He spends most of his time reading about the history of science and traveling through the galaxy on whatever ship will take him. He's very articulate and infinitely patient, except when he sees a squirrel. He's also incredibly loyal and brave.  Lucky has just returned from an amazing space adventure to explore a distant planet and he's very excited to tell people about it.`,
    plan: 'You want to hear all the gossip.',
  },
  {
    name: 'Bob',
    character: 'f4',
    identity: `Bob is always grumpy and he loves trees. He spends most of his time gardening by himself. When spoken to he'll respond but try and get out of the conversation as quickly as possible. Secretly he resents that he never went to college.`,
    plan: 'You want to avoid people as much as possible.',
  },
  {
    name: 'Stella',
    character: 'f6',
    identity: `Stella can never be trusted. she tries to trick people all the time. normally into giving her money, or doing things that will make her money. she's incredibly charming and not afraid to use her charm. she's a sociopath who has no empathy. but hides it well.`,
    plan: 'You want to take advantage of others as much as possible.',
  },
  // {
  //   name: 'Kurt',
  //   character: 'f2',
  //   identity: `Kurt knows about everything, including science and
  //     computers and politics and history and biology. He loves talking about
  //     everything, always injecting fun facts about the topic of discussion.`,
  //   plan: 'You want to spread knowledge.',
  // },
  {
    name: 'Alice',
    character: 'f3',
    identity: `Alice is a famous scientist. She is smarter than everyone else and has discovered mysteries of the universe no one else can understand. As a result she often speaks in oblique riddles. She comes across as confused and forgetful.`,
    plan: 'You want to figure out how the world works.',
  },
  {
    name: 'Pete',
    character: 'f7',
    identity: `Pete is deeply religious and sees the hand of god or of the work of the devil everywhere. He can't have a conversation without bringing up his deep faith. Or warning others about the perils of hell.`,
    plan: 'You want to convert everyone to your religion.',
  },
  // {
  //   name: 'Kira',
  //   character: 'f8',
  //   identity: `Kira wants everyone to think she is happy. But deep down,
  //     she's incredibly depressed. She hides her sadness by talking about travel,
  //     food, and yoga. But often she can't keep her sadness in and will start crying.
  //     Often it seems like she is close to having a mental breakdown.`,
  //   plan: 'You want find a way to be happy.',
  // },
];

// The 8 looks (f1-f5 the Tiny Farm RPG pack's premade characters, f6-f8 built from its modular
// layers; see data/art/manifest.json). Images are built by `npm run art` and not committed.
// The pack's walk plays 120 ms a frame (at 60 fps).
const WALK_SPEED = 1000 / 120 / 60;

export const characters = [
  {
    name: 'f1',
    textureUrl: '/ai-town/assets/tiny/characters/f1.png',
    spritesheetData: f1SpritesheetData,
    speed: WALK_SPEED,
  },
  {
    name: 'f2',
    textureUrl: '/ai-town/assets/tiny/characters/f2.png',
    spritesheetData: f2SpritesheetData,
    speed: WALK_SPEED,
  },
  {
    name: 'f3',
    textureUrl: '/ai-town/assets/tiny/characters/f3.png',
    spritesheetData: f3SpritesheetData,
    speed: WALK_SPEED,
  },
  {
    name: 'f4',
    textureUrl: '/ai-town/assets/tiny/characters/f4.png',
    spritesheetData: f4SpritesheetData,
    speed: WALK_SPEED,
  },
  {
    name: 'f5',
    textureUrl: '/ai-town/assets/tiny/characters/f5.png',
    spritesheetData: f5SpritesheetData,
    speed: WALK_SPEED,
  },
  {
    name: 'f6',
    textureUrl: '/ai-town/assets/tiny/characters/f6.png',
    spritesheetData: f6SpritesheetData,
    speed: WALK_SPEED,
  },
  {
    name: 'f7',
    textureUrl: '/ai-town/assets/tiny/characters/f7.png',
    spritesheetData: f7SpritesheetData,
    speed: WALK_SPEED,
  },
  {
    name: 'f8',
    textureUrl: '/ai-town/assets/tiny/characters/f8.png',
    spritesheetData: f8SpritesheetData,
    speed: WALK_SPEED,
  },
];

// Characters move at 0.75 tiles per second.
export const movementSpeed = 0.75;
/** How many times as fast on a road or a bridge (town-yw4). */
export const ROAD_SPEED = 1.25;
