// Player-facing In-Game AI rules. Layout reads this object only.
// Next batch fills Admiral and Bombardier `rules` strings.

import { AI_LEVELS } from './difficulty.js';
import { CORE_STRATEGY_FOLLOW_LINE } from './coreStrategies.js';

export const CORE_IN_GAME_AI_STRATEGIES_TITLE = 'Core In-Game AI Gameplay Strategies';

export const CORE_IN_GAME_AI_STRATEGIES = Object.freeze([
  'Defend capital - if an enemy with a large force is one or two territories away from the capital, prioritize purchasing units for the capital for defense and counter attack. If a large enemy force is adjacent to your capital, consider a ‘Strafing Attack’ where you use all forces in the capital to attack, but retreat back to the capital after one round.',
  'If capital is taken, use all forces with in range to attempt to take it back. All other territory attacks are secondary to recapture of the capital.',
  'Attempt to claim full continents whenever possible.',
  'Deny opponents claiming continents by taking at least one territory from a player who owns a continent whenever possible.',
]);

export const RULES_NOT_WRITTEN = 'Rules not written';

export const IN_GAME_AI_DIFFICULTIES = Object.freeze(
  AI_LEVELS.map((row) => Object.freeze({
    id: row.id,
    name: row.name,
    rules: CORE_STRATEGY_FOLLOW_LINE,
  })),
);

export const IN_GAME_AI_SPECIALIZATIONS = Object.freeze([
  Object.freeze({ id: 'general', name: 'General', rules: '' }),
  Object.freeze({ id: 'admiral', name: 'Admiral', rules: '' }),
  Object.freeze({ id: 'infantry_man', name: 'Infantry Man', rules: '' }),
  Object.freeze({ id: 'blitzkrieg', name: 'Blitzkrieg', rules: '' }),
  Object.freeze({ id: 'logistics_officer', name: 'Logistics Officer', rules: '' }),
  Object.freeze({ id: 'bombardier', name: 'Bombardier', rules: '' }),
]);

export function specializationRulesText(row) {
  const text = String(row?.rules || '').trim();
  return text || RULES_NOT_WRITTEN;
}

export function inGameAiRulesModel() {
  return {
    title: 'In-Game AI',
    coreTitle: CORE_IN_GAME_AI_STRATEGIES_TITLE,
    core: CORE_IN_GAME_AI_STRATEGIES.slice(),
    difficulties: IN_GAME_AI_DIFFICULTIES.map((row) => ({ ...row })),
    specializations: IN_GAME_AI_SPECIALIZATIONS.map((row) => ({
      ...row,
      rules: specializationRulesText(row),
    })),
  };
}
