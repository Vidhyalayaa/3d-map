export const CHARACTER_MODELS = ['casual', 'businessman', 'hoodie', 'farmer', 'worker', 'adventurer', 'woman-casual', 'woman-dress', 'anne'] as const;
export type CharacterModel = (typeof CHARACTER_MODELS)[number];
