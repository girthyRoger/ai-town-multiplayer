import type { Doc } from './_generated/dataModel';

/** What is stored of a character nobody has played yet: a new one, or one kept as the town starts again (startAgain.ts). */
export const newCharacter = ({ owner, name, persona, character }: Pick<Doc<'characters'>, 'owner' | 'name' | 'persona' | 'character'>) => ({
  owner,
  name,
  ...(persona ? { persona } : {}),
  ...(character ? { character } : {}),
});
