// Game Rules Panel - Shows current game rules

import { choosesTechnology, describe, optionRows } from '../gameOptions.js';
import { tacticalBombersEnabled } from '../state/tacticalPairing.js';
import { mechanizedInfantryEnabled } from '../state/mechanizedInfantry.js';
import { garrisonGrantRules, garrisonsEnabled } from '../state/garrison.js';
import { battleSphereEnabled } from '../state/battleSphere.js';
import { RADIO_DECEPTION_TECH } from '../state/radioDeception.js';

export const TRANSPORT_RULES_LINE = 'Transports: Can carry 2 infantry OR 1 infantry + 1 other land unit. Transports can not be taken as casualties. Undefended transports are destroyed when an enemy unit can hit them.';
export const UNLOAD_RULES_LINE = 'Unloading: Units can unload during combat movement for amphibious assault. Loaded units can also unload during the noncombat phase. Unloading a unit uses up all of that unit\'s movement for the round.';

export const CANALS_RULES_TITLE = 'Canals';
export const CANALS_RULES_TEXT = 'There are two canals on the classic map with special naval blocking rules. The Panama Canal and the Suez Canal. A player (or team) must control both land sides of a canal for their (or their team\'s) naval units to pass through. Land units can cross the canals with no issues. The Panama Canal is contained entirely within the Panama Territory. The Suez Canal is in between Syria Jordan and Anglo Sudan Egypt, and these two territories count as adjacent.';

// Effects taken from the code that applies each technology.
// Classic research is the default tree. Expanded research is a second tree.
export const CLASSIC_TECH_RULES = Object.freeze([
  { id: 'jets', name: 'Jets', text: 'Fighters attack and defend 1 higher.' },
  { id: 'radar', name: 'Radar', text: 'Anti-aircraft guns, and anti-aircraft fire in a strategic bombing raid, hit on 1 or 2. Without Radar they hit only on 1.' },
  { id: 'superSubs', name: 'Super Submarines', text: 'Submarines attack 1 higher.' },
  { id: 'longRangeAircraft', name: 'Long Range Aircraft', text: 'Fighters, bombers, and tactical bombers move 2 farther.' },
  { id: 'heavyBombers', name: 'Heavy Bombers', text: 'Bombers roll 2 dice in combat. Each bomber that survives factory AA on a strategic bombing raid also rolls 2 dice.' },
  { id: 'industrialTech', name: 'Industrial Technology', text: 'Units cost 1 IPC less, and never less than 1.' },
]);

export const EXPANDED_TECH_RULES = Object.freeze([
  { id: 'radioDeception', name: RADIO_DECEPTION_TECH.name, text: RADIO_DECEPTION_TECH.description },
  { id: 'wasserfall', name: 'Wasserfall', text: 'AA guns defend at 2. Without this technology they defend at 1. Attack is unchanged.' },
]);

// Effects taken from the Battle Sphere code that applies each technology.
export const BATTLE_SPHERE_TECH_GROUPS = Object.freeze([
  Object.freeze({
    id: 'air',
    label: 'Air',
    techs: Object.freeze([
      { id: 'longRangeAircraft', name: 'Long Range Aircraft', text: 'Fighters, bombers, and tactical bombers move 2 farther.' },
      { id: 'jets', name: 'Jets', text: 'Fighters attack and defend 1 higher.' },
      { id: 'heavyBombers', name: 'Heavy Bombers', text: 'Bombers roll 2 dice in combat. Each bomber that survives factory AA on a strategic bombing raid also rolls 2 dice.' },
      { id: 'radar', name: 'Radar', text: 'Anti-aircraft guns, and anti-aircraft fire in a strategic bombing raid, hit on 1 or 2. Without Radar they hit only on 1.' },
      { id: 'paratroopers', name: 'Paratroopers', text: 'Each bomber carries one infantry into the first hostile territory on its path, or to a friendly land territory in Non-Combat Move if neither unit moved in Combat Move. The bomber cannot strategic-bomb on a turn it carried infantry.' },
    ]),
  }),
  Object.freeze({
    id: 'naval',
    label: 'Naval',
    techs: Object.freeze([
      { id: 'superSubs', name: 'Super Submarines', text: 'Submarines attack 1 higher.' },
      { id: 'advancedNavalRange', name: 'Advanced Naval Range', text: 'Naval units, including transports and submarines, move 1 farther.' },
      { id: 'cruiserTransports', name: 'Advanced Cruiser Transports', text: 'Each cruiser can now transport 1x ground unit (AA gun, tank, infantry, or artillery), and functions the same as a transport and follows all rules for transports. The cruiser still retains all abilities of a cruiser including shore bombardment, and acting as a combat naval unit. Cruisers now get two bombardment shots in each shore bombardment.' },
      { id: 'expandedCarriers', name: 'Expanded Carriers', text: 'Carriers carry 3 aircraft.' },
      { id: 'largeTransports', name: 'Large Transports', text: 'Transports carry 3 units, and at most 2 of them may be units other than infantry.' },
    ]),
  }),
  Object.freeze({
    id: 'land',
    label: 'Land',
    techs: Object.freeze([
      { id: 'advancedArtillery', name: 'Advanced Artillery', text: 'Each artillery supports two infantry, or mechanized infantry, on attack. Defence is unchanged.' },
      { id: 'mobileArtillery', name: 'Mobile Artillery', text: 'Artillery and AA guns move 2. AA guns still move only in Non-Combat Move and do not blitz.' },
      { id: 'partisans', name: 'Partisans', text: 'At the end of your turn, each land territory you hold with only 0, 1, or 2 of your infantry gains 1 infantry, up to 3. A factory, an AA gun, or any other non-infantry unit blocks this.' },
    ]),
  }),
  Object.freeze({
    id: 'economy',
    label: 'Economy',
    techs: Object.freeze([
      { id: 'industrialTech', name: 'Industrial Technology', text: 'Units cost 1 IPC less, and never less than 1.' },
      { id: 'warBonds', name: 'War Bonds', text: 'At Collect Income, roll 2d6 and gain that many IPCs.' },
      { id: 'increasedProduction', name: 'Increased Production', text: 'Each factory you hold places 5 more units. Damage still subtracts from that number.' },
      { id: 'cityState', name: 'City State', text: 'Choose one land territory you hold that is not a capital. It gains a factory if it has none, and one AA gun. Its IPC value and factory capacity become half the capital values, rounded down. You cannot place units in the City State factory on the first turn it becomes a City State.' },
      { id: 'convoyBlockades', name: 'Convoy Blockades', text: 'At Collect Income, gain 2 IPCs for each land bridge where you have a warship, including a submarine, and no enemy warship sits in a sea zone that bridge crosses.' },
      { id: 'industrialEspionage', name: 'Industrial Espionage', text: 'After Mobilize, choose one living opponent who is not an ally. At the beginning of that opponent\'s next turn they lose 2d6 IPCs, and the loss stops at 0.' },
    ]),
  }),
]);

export const BATTLE_SPHERE_TECH_RULES = Object.freeze(
  BATTLE_SPHERE_TECH_GROUPS.flatMap((group) => group.techs),
);

function escapeRulesText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function labeledRule(line) {
  const split = String(line).indexOf(':');
  const label = split >= 0 ? line.slice(0, split) : line;
  const rest = split >= 0 ? line.slice(split + 1).trim() : '';
  return `<li><strong>${escapeRulesText(label)}:</strong> ${escapeRulesText(rest)}</li>`;
}

function techRulesHtml(id, title, note, rows) {
  const items = rows.map((row) => `<li><strong>${row.name}:</strong> ${row.text}</li>`).join('');
  const lead = note ? `<p>${note}</p>` : '';
  return `<section class="rules-section" id="rules-${id}" data-rules-section="${id}"><h3>${title}</h3>${lead}<ul>${items}</ul></section>`;
}

function battleSphereTechRulesHtml() {
  const groups = BATTLE_SPHERE_TECH_GROUPS.map((group) => {
    const items = group.techs.map((row) => `<li><strong>${row.name}:</strong> ${row.text}</li>`).join('');
    return `<h4>${group.label}</h4><ul>${items}</ul>`;
  }).join('');
  return `<section class="rules-section" id="rules-tech-battle-sphere" data-rules-section="tech-battle-sphere"><h3>Battle Sphere technologies</h3><p>In the game only when the host picks Battle Sphere. Choose Air, Naval, Land, or Economy before the roll. Dice bought for a category can be rolled only for that category.</p>${groups}</section>`;
}

export const CARRIER_BULLET_ON = 'Can carry up to 2 air units (fighters or tactical bombers).';
export const CARRIER_BULLET_OFF = 'Can carry up to 2 fighters.';
export const CARRIER_TABLE_ON = 'Carries 2 air units (fighters or tactical bombers)';
export const CARRIER_TABLE_OFF = 'Carries 2 fighters';

export class RulesPanel {
  constructor() {
    this.isVisible = false;
    this.gameState = null;
    this._create();
  }

  setGameState(gameState) {
    this.gameState = gameState || null;
    this._paintOptions();
  }

  _create() {
    this.el = document.createElement('div');
    this.el.id = 'rulesPanel';
    this.el.className = 'rules-panel hidden';
    this.el.innerHTML = this._getContent();
    document.body.appendChild(this.el);

    this.el.querySelector('.rules-close')?.addEventListener('click', () => this.hide());
    this.el.querySelector('.rules-contents-select')?.addEventListener('change', (e) => {
      const id = `rules-${e.target.value}`;
      this.el.querySelector(`#${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });

    // Close on background click
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.hide();
    });
  }

  _getContent() {
    return `
      <div class="rules-content">
        <div class="rules-header">
          <div class="rules-header-copy">
            <p class="rules-kicker">How to Play</p>
            <h2>Game Rules</h2>
          </div>
          <button class="rules-close">✕</button>
        </div>
        <label class="rules-contents">
          <span>Contents</span>
          <select class="rules-contents-select" aria-label="Rules contents">
            <option value="this-game" class="rules-options-jump">This game's options</option>
            <option value="phases">Turn Phases</option>
            <option value="units">Unit Types</option>
            <option value="combat">Combat Rules</option>
            <option value="submarine">Submarine Combat Core Rules</option>
            <option value="transport">Transport &amp; Carrier</option>
            <option value="territory">Territory Control</option>
            <option value="movement">Movement Rules</option>
            <option value="canals">Canals</option>
            <option value="tech-classic">Classic technologies</option>
            <option value="tech-expanded">Expanded technologies</option>
            <option value="tech-battle-sphere">Battle Sphere technologies</option>
          </select>
        </label>

        <div class="rules-sections">
          <section class="rules-section rules-options-section" id="rules-this-game" data-rules-section="this-game" hidden>
            <h3>This game's options</h3>
            <p class="rules-options-summary"></p>
            <ul class="rules-options-list"></ul>
          </section>
          <section class="rules-section" id="rules-phases" data-rules-section="phases">
            <h3>Turn Phases</h3>
            <ol>
              <li><strong>Develop Tech</strong> - Dice tokens cost 5 IPCs each. Roll 6 to unlock a technology. Classic research is one roll per turn. Battle Sphere buys and rolls dice by Air, Naval, Land, and Economy, and Roll All Dice rolls every category that still has dice. If Multiple breakthroughs is on, every 6 is its own success. <span data-rules-tech-extra></span> If the host chose Keep tokens until success, each granted technology spends one die and every unused die stays for the next turn, including extra 6s when Multiple breakthroughs is off. Battle Sphere keeps those dice on the category they were bought for. A player cannot leave Develop Tech while unrolled dice remain. If the host chose Buy directly, there is no research roll: during Purchase, pick a technology for 20 IPCs.</li>
              <li><strong>Purchase Units</strong> - Buy units with IPCs. Units are placed during Mobilize phase. Buy directly also sells technologies here for 20 IPCs.</li>
              <li><strong>Combat Movement</strong> - Move units into enemy territories to attack.</li>
              <li><strong>Combat</strong> - Resolve battles in contested territories.</li>
              <li><strong>Non-Combat Movement</strong> - Move remaining units. Load troops onto transports.</li>
              <li><strong>Mobilize</strong> - Place purchased units at factories (capital or built factories).</li>
              <li><strong>Collect Income</strong> - Gain IPCs from controlled territories + continent bonuses. In a new game, a continent bonus is that continent's land-territory count times Continent Values for IPC Bonus.</li>
            </ol>
          </section>

          <section class="rules-section" id="rules-units" data-rules-section="units">
            <h3>Unit Types</h3>
            <table class="rules-table">
              <thead>
                <tr><th>Unit</th><th>Cost</th><th>Attack</th><th>Defense</th><th>Move</th><th>Notes</th></tr>
              </thead>
              <tbody>
                <tr><td>Infantry</td><td>3</td><td>1</td><td>2</td><td>1</td><td>Cheap, good defense</td></tr>
                <tr data-rules-mechanized hidden><td>Mechanized Infantry</td><td>4</td><td>1</td><td>2</td><td>2</td><td>Attacks at 2 when paired with artillery, one for one. Stops on entering an enemy territory unless it moves with a tank.</td></tr>
                <tr data-rules-garrison hidden><td>Garrison</td><td>—</td><td>0</td><td>2</td><td>0</td><td>Placed on the original capital as soon as that capital is placed. Cannot move or be purchased. Defends like infantry. Lost only after every other unit there is gone. Returns for free at the end of the original owner's turn if it is missing and they still hold that capital.</td></tr>
                <tr><td>Artillery</td><td>4</td><td>2</td><td>2</td><td>1</td><td data-rules-artillery-note>Boosts paired infantry</td></tr>
                <tr><td>Armour (Tank)</td><td>6</td><td>3</td><td>3</td><td>2</td><td>Can blitz through friendly territory</td></tr>
                <tr><td>Fighter</td><td>10</td><td>3</td><td>4</td><td>4</td><td>Air unit, can land on carriers</td></tr>
                <tr data-rules-tactical hidden><td>Tactical Bomber</td><td>11</td><td>3</td><td>3</td><td>4</td><td>Attacks at 4 when paired with a fighter or tank in the same battle. Can land on a carrier.</td></tr>
                <tr><td>Bomber</td><td>12</td><td>4</td><td>1</td><td>6</td><td>Cannot capture. Can strategic-bomb an enemy factory. Factory AA hits on 1, or on 1 or 2 with Radar, then each survivor rolls 1 die (2 with Heavy Bombers).</td></tr>
                <tr><td>Submarine</td><td>6</td><td>2</td><td>1</td><td>2</td><td>Cannot hit aircraft. A side's subs sneak-shot when the opposing side has no destroyer. Submerges if no enemy destroyer</td></tr>
                <tr><td>Destroyer</td><td>8</td><td>2</td><td>2</td><td>2</td><td>Blocks enemy sub submerge and sneak shot. Aircraft hit subs only while their side has a destroyer in the sea zone</td></tr>
                <tr><td>Cruiser</td><td>12</td><td>3</td><td>3</td><td>2</td><td>Shore bombardment</td></tr>
                <tr><td>Carrier</td><td>14</td><td>1</td><td>2</td><td>2</td><td data-rules-carrier-table>Carries 2 fighters</td></tr>
                <tr><td>Battleship</td><td>20</td><td>4</td><td>4</td><td>2</td><td>2 HP, shore bombardment</td></tr>
                <tr><td>Transport</td><td>7</td><td>0</td><td>0</td><td>2</td><td>Carries 2 infantry or 1 infantry + 1 other. Not a casualty while a unit the enemy can hit is still in the battle. Destroyed automatically when it is the only unit and the enemy can hit it. A submarine aircraft cannot hit does not protect it</td></tr>
              </tbody>
            </table>
          </section>

          <section class="rules-section" id="rules-combat" data-rules-section="combat">
            <h3>Combat Rules</h3>
            <ul>
              <li><strong>Attacking:</strong> Roll dice equal to unit's attack value. Each die showing that number or less = hit.</li>
              <li><strong>Defending:</strong> Roll dice equal to unit's defense value. Same rules for hits.</li>
              <li><strong>Casualties:</strong> Attacker chooses defender casualties, defender chooses attacker casualties.</li>
              <li data-rules-garrison hidden><strong>Garrison:</strong> Defends only. It is taken only after every other unit on that territory is destroyed.</li>
              <li><strong>Submarines:</strong> Cannot hit aircraft. Aircraft cannot hit a submarine unless the attacking player has a destroyer in the same sea zone. If one side has only aircraft and the other has only submarines, the submarines submerge and the battle ends.</li>
              <li><strong>Transports:</strong> A transport is not chosen as a casualty while a unit the enemy can hit is still in the battle. A submarine facing only aircraft, with no enemy destroyer, does not protect transports: they are destroyed with no dice and the submarine submerges. If a side's only units are transports and the enemy can hit them, the transports are destroyed with no dice.</li>
              <li><strong>Air Units:</strong> Cannot capture territory. Fighters and tactical bombers land on friendly land or a friendly carrier with room. Bombers land on friendly land only and never at sea. On every map they stay in the air after combat and land during non-combat movement. A plane that cannot legally land by the end of non-combat movement is lost.</li>
              <li><strong>Retreat:</strong> Land units retreat together to one adjacent friendly territory that at least one attacking unit came from. Ships retreat together to one adjacent sea zone that at least one attacking unit came from. A sea zone with hostile ships, an open battle, or a battle already resolved this phase is not a retreat. If no legal sea zone exists, no retreat is offered. Retreating aircraft stay in the contested space and land during non-combat movement, the same as aircraft from a battle: friendly land held since the start of the turn, or a friendly carrier for fighters and tactical bombers. A bomber never lands in a sea zone. If no legal landing exists, the aircraft stays for the end of non-combat movement. Carriers and transports take their cargo with the retreating fleet.</li>
              <li><strong>Strategic bombing:</strong> Only bombers can raid, and only a territory that has an enemy factory. Tactical bombers and fighters do not raid and do not escort. The raid is a separate battle from any normal combat in that territory. The factory's AA fires once per bomber and hits on a 1, or on 1 or 2 if that player has Radar. Each surviving bomber rolls 1 die, or 2 with Heavy Bombers. The total is damage, capped at twice the factory's output (a capital places 20, any other factory places 5). A damaged factory places output minus damage, minimum 0. The owner may repair during Purchase at 1 IPC per point. A bomber that raided fights in no other combat that turn and must land in Non-Combat Move, using only the movement left after the flight to the factory. Fighters in that same territory still fight each other in the normal battle.</li>
            </ul>
          </section>

          <section class="rules-section" id="rules-submarine" data-rules-section="submarine">
            <h3>Submarine Combat Core Rules</h3>
            <ul>
              <li>All submarines can submerge at the start of their combat round (provided there is no enemy destroyer present)</li>
              <li>A side's submarines sneak-shot when the opposing side has no destroyer. When both sides qualify, attacking and defending submarines fire together in the Sneak Shot step. Sneak-shot casualties are removed before regular combat.</li>
              <li>Submarines fire once per round. A submarine that fired in the Sneak Shot step does not roll again in regular combat that round. Submarines facing an enemy destroyer get no sneak shot and fire in regular combat.</li>
              <li>Destroyers prevent both submerge and sneak shot against enemy submarines.</li>
              <li>Air units are not able to attack submarine units, unless the attacking player also has a destroyer in the same sea zone.</li>
              <li>Hits from submarines cannot be taken on air units.</li>
            </ul>
          </section>

          <section class="rules-section" id="rules-transport" data-rules-section="transport">
            <h3>Transport & Carrier Rules</h3>
            <ul>
              ${labeledRule(TRANSPORT_RULES_LINE)}
              <li><strong>Carriers:</strong> <span data-rules-carrier-bullet>Can carry up to 2 fighters.</span></li>
              <li><strong>Loading:</strong> Units can load during non-combat movement from adjacent coastal territories.</li>
              ${labeledRule(UNLOAD_RULES_LINE)}
            </ul>
          </section>

          <section class="rules-section" id="rules-territory" data-rules-section="territory">
            <h3>Territory Control</h3>
            <ul>
              <li><strong>Capturing:</strong> Only LAND units can capture territory. Air units alone cannot hold ground.</li>
              <li><strong>Capital Bonus:</strong> Capitals make the territories they are in provide additional IPCs, and give the factory in this territory a higher production value.</li>
              <li><strong>Continent Bonus:</strong> In a new game, holding every land territory of a continent pays that continent's land-territory count multiplied by the Continent Values for IPC Bonus game option (1–5, default 3). Games saved before this option keep their original continent bonuses.</li>
              <li><strong>Risk Cards:</strong> Earn a card when conquering at least one territory per turn. Trade sets for IPCs. A RISK set is three of a kind or one of each kind. RISKs must be traded in after a set number of turns.</li>
            </ul>
          </section>

          <section class="rules-section" id="rules-movement" data-rules-section="movement">
            <h3>Movement Rules</h3>
            <ul>
              <li><strong>Multi-hop:</strong> Units with movement > 1 can move through friendly territories.</li>
              <li><strong>Tanks:</strong> Can "blitz" through empty enemy territories during combat movement.</li>
              <li data-rules-mechanized hidden><strong>Mechanized infantry:</strong> Must stop when it enters an enemy territory. With a tank, during combat movement, it can enter an empty enemy territory, capture it, and continue. The next territory can be friendly, hostile, or the one it left. An antiaircraft gun or factory in the first territory stops the move.</li>
              <li><strong>Air Movement:</strong> Air units can fly over any terrain within their movement range.</li>
              <li><strong>Land Bridges:</strong> Some territories are connected across water (e.g., straits).</li>
            </ul>
          </section>
          <section class="rules-section" id="rules-canals" data-rules-section="canals">
            <h3>${escapeRulesText(CANALS_RULES_TITLE)}</h3>
            <p>${escapeRulesText(CANALS_RULES_TEXT)}</p>
          </section>
          ${techRulesHtml('tech-classic', 'Classic technologies', '', CLASSIC_TECH_RULES)}
          ${techRulesHtml('tech-expanded', 'Expanded technologies', 'In the game only when the host picks Expanded tech.', EXPANDED_TECH_RULES)}
          ${battleSphereTechRulesHtml()}
        </div>
      </div>
    `;
  }

  _hasLiveGame() {
    const phase = this.gameState?.phase;
    return !!phase && phase !== 'lobby';
  }

  _paintOptions() {
    const section = this.el?.querySelector('#rules-this-game');
    const jump = this.el?.querySelector('.rules-options-jump');
    if (!section) return;
    const live = this._hasLiveGame();
    section.hidden = !live;
    if (jump) jump.hidden = !live;
    this._paintUnitRules();
    if (!live) return;
    const summary = this.el.querySelector('.rules-options-summary');
    const list = this.el.querySelector('.rules-options-list');
    if (summary) summary.textContent = describe(this.gameState.gameOptions);
    if (list) {
      list.innerHTML = optionRows(this.gameState.gameOptions)
        .map(([label, value]) => `<li><strong>${label}:</strong> ${value}</li>`)
        .join('');
    }
  }

  _paintUnitRules() {
    const on = tacticalBombersEnabled(this.gameState?.gameOptions);
    const mech = mechanizedInfantryEnabled(this.gameState?.gameOptions);
    this.el?.querySelectorAll('[data-rules-tactical]').forEach((el) => {
      el.hidden = !on;
    });
    this.el?.querySelectorAll('[data-rules-mechanized]').forEach((el) => {
      el.hidden = !mech;
    });
    const garrison = garrisonsEnabled(this.gameState?.gameOptions);
    this.el?.querySelectorAll('[data-rules-garrison]').forEach((el) => {
      el.hidden = !garrison;
    });
    const grant = garrisonGrantRules(this.gameState?.gameOptions);
    const garrisonNote = grant
      ? 'Placed on the capital when that capital is chosen. From round 2, one more is placed on that capital at the start of Purchase, while that power still holds it. Cannot move or be purchased. Defends like infantry. Lost last.'
      : 'Placed on the original capital as soon as that capital is placed. Cannot move or be purchased. Defends like infantry. Lost only after every other unit there is gone. Returns for free at the end of the original owner\'s turn if it is missing and they still hold that capital.';
    this.el?.querySelectorAll('tr[data-rules-garrison] td:last-child').forEach((el) => {
      el.textContent = garrisonNote;
    });
    const choose = choosesTechnology(this.gameState?.gameOptions);
    const sphere = battleSphereEnabled(this.gameState?.gameOptions);
    const techExtra = [
      choose ? 'A breakthrough lets you choose the technology.' : 'A breakthrough grants a random technology.',
      sphere ? 'Choose Air, Naval, Land, or Economy before the roll.' : '',
    ].filter(Boolean).join(' ');
    this.el?.querySelectorAll('[data-rules-tech-extra]').forEach((el) => {
      el.textContent = techExtra;
    });
    this.el?.querySelectorAll('[data-rules-artillery-note]').forEach((el) => {
      el.textContent = mech
        ? 'Boosts one infantry or one mechanized infantry'
        : 'Boosts paired infantry';
    });
    const table = on ? CARRIER_TABLE_ON : CARRIER_TABLE_OFF;
    const bullet = on ? CARRIER_BULLET_ON : CARRIER_BULLET_OFF;
    this.el?.querySelectorAll('[data-rules-carrier-table]').forEach((el) => {
      el.textContent = table;
    });
    this.el?.querySelectorAll('[data-rules-carrier-bullet]').forEach((el) => {
      el.textContent = bullet;
    });
  }

  show() {
    this._paintOptions();
    this.el.classList.remove('hidden');
    this.isVisible = true;
  }

  hide() {
    this.el.classList.add('hidden');
    this.isVisible = false;
  }

  toggle() {
    if (this.isVisible) {
      this.hide();
    } else {
      this.show();
    }
  }
}
