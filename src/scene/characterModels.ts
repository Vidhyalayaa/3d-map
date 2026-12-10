export const CHARACTER_MODELS = ['casual', 'businessman', 'hoodie', 'farmer', 'worker', 'adventurer', 'woman-casual', 'woman-dress', 'anne'] as const;
export type CharacterModel = (typeof CHARACTER_MODELS)[number];
/** The rigged cast plus the static Pradip scan (default player). */
export type PlayerCharacter = CharacterModel | 'pradip';
