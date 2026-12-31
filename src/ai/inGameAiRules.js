// Player-facing In-Game AI rules. Layout reads this object only.
// Admiral, Defensive, Blitzkrieg, and Bombardier carry the written specialization rules.
// Balanced and Logistics Officer stay unwritten.

import { AI_LEVELS } from './difficulty.js';
import { CORE_STRATEGY_FOLLOW_LINE } from './coreStrategies.js';

export const CORE_IN_GAME_AI_STRATEGIES_TITLE = 'Core In-Game AI Gameplay Strategies';

export const CORE_IN_GAME_AI_STRATEGIES = Object.freeze([
  'During initial set up, place enough units in the capital to defend it from being taken first turn by opponents with their first turn units in nearby territories.',
  'Defend capital - if an enemy with a large force is one or two territories away from the capital, prioritize purchasing units for the capital for defense and counter attack. If a large enemy force is adjacent to your capital, consider a ‘Strafing Attack’ where you use all forces in the capital to attack, but retreat back to the capital after one round.',
  'If capital is taken, use all forces with in range to attempt to take it back. All other territory attacks are secondary to recapture of the capital.',
  'Attempt to claim full continents whenever possible.',
  'Deny opponents claiming continents by taking at least one territory from a player who owns a continent whenever possible.',
  'Repair factories enough to the level that a combat units can be placed there.',
  'Do not leave more expensive units without the protection of inexpensive units for both ground and naval units. e.g. Base air units along with infantry to defend them.',
]);

export const RULES_NOT_WRITTEN = 'Rules not written';

export const ADMIRAL_RULES = [
  'Primary Priorities',
  '1. This in-game-AI should prioritize picking a capital adjacent to a sea zone.',
  '2. This in-game-AI should prioritize purchasing naval units.',
  '',
  'Secondary Priorities:',
  '1. Use naval combat units to block land bridges to inhibit your opponent’s movements.',
  '2. Destroy enemy naval units, while minimizing casualties on your more expensive units. For example, using air units with an inexpensive naval units (submarines or destroyers) to attack enemy fleets. The casualties are taken on the inexpensive naval units, and your air units survive to attack again.',
  '3. Do not leave transports unescorted. Always have at least a destroyer with transport to protect it.',
  '4. Use transports to make amphibious assaults when possible. Pair transports with Cruisers and/or Battleships to add shore bombardments and protect the transports. Generally, do amphibious assaults when territories are lightly defended, and when it is unlikely that an opponent will destroy your naval units in a counter-attack.',
  '',
  'Technology Priorities: Any technology on the \'naval\' track of \'Battle sphere\'.',
].join('\n');

export const BLITZKRIEG_RULES = [
  'Primary Priorities',
  '1. This in-game-AI should prioritize purchasing tank units as its main offensive more expensive unit and mechanized infantry (if available) as its main infantry unit. It should also purchase fighters and bombers secondarily. This in-game AI does not prioritize naval unit purchases.',
  '',
  'Secondary Priorities:',
  '1. Take as many territories as possible.',
  '2. Be aggressive in decisions to attack vs not attack. Equal trades of units is acceptable.',
  '3. If the ‘Mobile Artillery’ technology is won, this in-game AI can/should also prioritize artillery (now with two movement) to attack with its tanks and mechanized infantry.',
  '4. If the ‘Jets’ technology is won, this in-game AI can/should also prioritize additional fighter unit purchases to attack with its tanks and mechanized infantry.',
  '',
  'Technology priorities:',
  '- Mobile Artillery',
  '- Jets',
  '- Increased Production',
].join('\n');

export const DEFENSIVE_RULES = [
  'Primary Priorities',
  '1. This in-game-AI should prioritize securing a single continent, and then reinforcing it and holding on to it against all enemies all game.',
  '2. This in-game-AI should prioritize purchasing infantry units. It should also purchase fighters secondarily, and tanks third. This in-game AI should prioritize submarines and move them to block land bridges surrounding their main continent they are defending. Only a single submarine unit is required to block a land bridge.',
  '',
  'Secondary Priorities:',
  '1. After securing this in-game AI\'s main continent, this in-game AI should continue to buy large amounts of infantry and make every territory in the continent heavily defended. It should buy fighter units and base them both in the capital as well as territories that connect to other continents to defend and hold those territories.',
  '2. Secondarily this in-game AI should purchase additional AA gun units and also aim to have one each in territory that connect to other continents.',
  '3. This in-game AI should regularly use its heavily defended territories that are connected to other continents to deny opponents other continents and prevent attacks on its own continent.',
  '',
  'Technology priorities:',
  '-Industrial Technology',
  '-Jets',
  '-Radar',
  '-City State',
].join('\n');

export const BOMBARDIER_RULES = [
  'Primary Priorities',
  '1. This in-game-AI should prioritize purchasing bomber units as its main offensive more expensive unit (vs artillery, tanks, fighters, or naval units), however this in-game-AI should have a balanced force (for example not buying only bombers and having no infantry or defensive units).',
  '',
  'Secondary Priorities:',
  '1. Use bombers to do strategic bombing raids on opponents’ factories when in range.',
  '2. Endeavor to take territories that places bombers within striking distance of opponents’ factories.',
  '3. Never leave bombers lightly defended (i.e. alone in a territory without infantry to protect them).',
  '4. Use bombers combined with inexpensive naval units (submarines or destroyers) to attack enemy fleets. The casualties are taken on the inexpensive naval units, and your bombers survive to attack again.',
  '',
  'Technology priorities: Heavy Bombers and Long Range Aircraft',
].join('\n');

export const IN_GAME_AI_DIFFICULTIES = Object.freeze(
  AI_LEVELS.map((row) => Object.freeze({
    id: row.id,
    name: row.name,
    rules: CORE_STRATEGY_FOLLOW_LINE,
  })),
);

export const IN_GAME_AI_SPECIALIZATIONS = Object.freeze([
  Object.freeze({ id: 'general', name: 'Balanced', rules: '' }),
  Object.freeze({ id: 'admiral', name: 'Admiral', rules: ADMIRAL_RULES }),
  Object.freeze({ id: 'infantry_man', name: 'Defensive', rules: DEFENSIVE_RULES }),
  Object.freeze({ id: 'blitzkrieg', name: 'Blitzkrieg', rules: BLITZKRIEG_RULES }),
  Object.freeze({ id: 'logistics_officer', name: 'Logistics Officer', rules: '' }),
  Object.freeze({ id: 'bombardier', name: 'Bombardier', rules: BOMBARDIER_RULES }),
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
