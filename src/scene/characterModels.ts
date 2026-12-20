export const CHARACTER_MODELS = ['casual', 'businessman', 'hoodie', 'farmer', 'worker', 'adventurer', 'woman-casual', 'woman-dress', 'anne'] as const;
export type CharacterModel = (typeof CHARACTER_MODELS)[number];
/** Player bodies: the rigged cast (the Pradip AOT scan was removed
 *  20 Dec 2026: its rig had no arm bones). */
export type PlayerCharacter = CharacterModel;
