// 'adventurer' (10k tris) and 'anne' (12k tris + atlas) were dropped: the
// lobby cast never used them and they were the two heaviest NPC models.
export const CHARACTER_MODELS = ['casual', 'businessman', 'hoodie', 'farmer', 'worker', 'woman-casual', 'woman-dress'] as const;
export type CharacterModel = (typeof CHARACTER_MODELS)[number];
/** The player is always one of the rigged cast, chosen in the lobby. */
export type PlayerCharacter = CharacterModel;
