# Tactical Risk — Bug & Debug Log

---

## 12.31.26 — Continent Values for IPC Bonus, online push-failure log

Stamp `V2.81.57-unified.123`. Schema stays 13.

New-game options add a slider labelled Continent Values for IPC Bonus, integer steps 1–5, default 3. Holding a continent pays that continent's land-territory count times the slider, on Classic, Classic-Beta, and Pacific. Income, the continent panel, tooltips, and AI continent valuation read the stamped bonus. The host's value is stored on game options for hotseat and online play. An old save with no slider keeps the catalog bonuses already on that map, including Classic Middle East at 18.

The pre-.121 debug log from a non-active client showed `push_failed: version=undefined ... isActivePlayer=undefined`. On this build a client whose confirmed seat is another human still cannot push. A failed push now logs the real local version and active flag. Exhausted retries stop after the bounded attempt budget and keep the local turn.

Reports 1588250852085211167 (robfox007) and 1588251263550750750 (dne44). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-123-continent-bonus.mjs`, `node tools/test-unified-123-push-failure.mjs`.

FIX-1: How to Play and the options panel now describe the continent slider, including the default of 3 and that older saves keep their original bonuses. Online debug logs fill a missing version from the local sync version, so `seat_push_confirmed` no longer prints `version=undefined`. Version 0 and `isActivePlayer=false` stay as written.

## 12.31.26 — AI stack screens, East Indies–Australia and Australia–New Zealand bridges

Stamp `V2.81.57-unified.122`. Schema stays 13.

Main Menu In-Game AI lists a seventh Core In-Game AI Gameplay Strategy: expensive land and naval units keep cheap screens. Every difficulty follows it. During non-combat the AI moves infantry onto a land stack that has air, armour, or artillery and no infantry, and moves a destroyer or submarine onto a fleet that has a carrier, battleship, cruiser, or transport and no cheap escort. Combat moves keep the last infantry or escort behind. AI air prefers a landing hex that already has infantry. Capital defence at setup stays first.

On Classic and Classic-Beta, the East Indies–Australia land bridge is drawn from the south coast of East Indies into north-west Australia and uses only East Indies Sea Zone and West Australia Sea Zone. The Australia–New Zealand bridge is drawn from Australia’s south-east coast to the south tip of New Zealand and uses only South Australia Sea Zone and New Zealand Sea Zone. Hover text follows those zones. The two territories stay connected. Other bridges are unchanged.

Reports 1587984939004207266, 1587986067301343446, and 1587986424307916974 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-122-ai-stack-protection.mjs`, `node tools/test-unified-122-land-bridges.mjs`.

FIX-1: strategy 7 counted infantry and escorts that had already moved, then stopped when that screen was refused. Non-combat now sends only cheap units that can still move, and a refused screen tries the next adjacent source. A threatened capital still keeps its last infantry.

## 12.31.26 — Online saves, right-click move, owned tech, Purchase starting tech

Stamp `V2.81.57-unified.121`. Schema stays 13.

Online turns were losing progress for three separate reasons. Combat dice lived only in the overlay (`lastRolls`) and `setActiveCombatSession` did not notify, so a refresh mid-battle restored the pre-roll board and the next Roll threw new dice. A long match log can push the game document over Firestore's 1 MiB cap (measured: 400 sections × 40 lines exceeds 1 MiB); the earlier p0-save-timeout change only bounded a hung transaction at 15s and left that payload alone. Phase snapshots also retried a wrapped "snapshot exists" error as a hard failure, and a permission miss during a long turn did not refresh the auth token. Saves now keep rolled faces on `activeCombatSession`, push each combat round before the faces are shown, trim an oversized online payload under 900 KB, bump a colliding snapshot seq, and refresh auth before retrying. A failed save keeps the local turn. There is still no turn timer.

Desktop right-click started a map pan on mousedown. A one-pixel pan moved the board under the pointer, so the contextmenu hit missed the reachable land and `.118` treated that miss as a no-op. Right-click no longer pans. A reachable dest still stages `Confirm move <name>?`.

Research already skipped owned ids in `getAvailableTechs`, but a starting grant that logged without unlocking (the `.120` bug) left Radar researchable. The roll pool and AI unlock now refuse a tech the seat already owns.

Start with Random Tech now grants the current seat one tech when that seat's turn-1 Purchase begins, not during setup. The shared unlock body stays. Convoy Blockades and War Bonds still change that turn's IPCs if income was already paid. Games already past turn 1 are not repaired.

Reports 1587987615859347652, 1587994259271979050, 1587987809598185513, 1588005927104290877, 1587991149069467730, 1587982744846078012, 1587983150661763105, 1587991908360257712. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-121-save-timeout.mjs`, `node tools/test-unified-121-right-click.mjs`, `node tools/test-unified-121-tech.mjs`.

FIX-1: a War Bonds or Convoy Blockades payout from that Purchase grant now names the owning seat on the economy log, and the line starts with that player's name. Other economy rows still call `onEconomyLog` with the message only. The bridge-log fixture pins the starting tech so a random War Bonds draw cannot add an extra line to the three-seat check.

## 12.30.26 — Start with Random Tech at game start

Stamp `V2.81.57-unified.120`. Schema stays 13.

Start with Random Tech is stored on the lobby and the game, including Battle Sphere. The grant still rolls one technology per player from the selected tree when play begins. Online, that grant ran after the opening turn-order shuffle and called the guarded `unlockTech`. The seat that finished placement was often no longer current, so the unlock was refused. A refused unlock returns `{ success: false }`, which the grant treated as success, wrote `<Player> starts with <Tech>`, and set `startingTechRolled`, so nobody actually owned the technology and a reload did not retry. The grant now unlocks through the same body without the turn guard. Research unlocks stay guarded. Local play already granted. Games already in progress are not repaired.

Report 1587981913916706880 (robfox007), game LRYTF4.

Receipt: `node tools/test-unified-120-random-tech.mjs`.

## 12.30.26 — In-Game AI core strategies, capital defence at setup

Stamp `V2.81.57-unified.119`. Schema stays 13.

Main Menu In-Game AI lists six Core In-Game AI Gameplay Strategies. Point 1 is new: during initial setup the AI places enough units in the capital to survive opponents' first-turn attacks from nearby territories. The previous five points follow as 2–6. Factory repair is now point 6.

Every difficulty (Easier, Medium, Harder, Hardest) applies all six core strategies on top of its primary and secondary specialization strategies. Setup placement fills the capital until its defence is above a first-turn threat estimate (land units in movement reach, air that can fly there, adjacent naval strike). Maps with fixed starting units and no setup placement apply the same check on the opening purchase.

Reports 1587638700773343243 and 1587639426861768908 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-119-ai-core-strategies.mjs`.

## 12.29.26 — Pending move confirm, Advanced Cruiser Transports

Stamp `V2.81.57-unified.118`. Schema stays 13.

Combat Move and Non-Combat Move use a pending loop: left-click selects the source, the player picks units, right-click (or a phone tap on a highlighted dest) stages the dest and shows those units there on the map, then `Confirm move <name>?` commits. The live board and online state stay unchanged until Confirm. An unreachable dest does nothing. Escape and Cancel revert the pending dest and deselect the source and units. Undo, Plot Course, drag-to-stage, and NCM aircraft groups by movement left stay on this loop.

Battle Sphere Naval tech Cruiser Transports is now Advanced Cruiser Transports. The id `cruiserTransports` is unchanged so old saves still resolve. Each cruiser still carries one ground unit under transport rules. With the tech, each cruiser fires two shore-bombardment shots; without it, one. Battleships stay at one.

Reports 1587185809277194343, 1587246453611299001, and 1587246651544699006 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-118-move-confirm.mjs` and `node tools/test-unified-118-cruiser-transports.mjs`.

FIX-1: On a phone, with units selected, a tap on an unreachable own land or sea zone keeps the source and the unit selection. It does not switch the tray to that territory. Unreachable enemy land was already a no-op. A reachable highlighted dest still stages `Confirm move <name>?`. No refusal text.

## 12.28.26 — NCM air groups by movement left, Panama-style canal, turn-ping losses since last turn start

Stamp `V2.81.57-unified.117`. Schema stays 13. `turnPingWindowStart` is additive; old saves omit it.

Non-Combat Move lists aircraft by unit type and movement left. Two fighters that flew different distances stay two groups, each with its own landing spots. Landing one group leaves the other where it is. Combat Move uses the same grouping when a shared helper lists the stacks.

Panama is a Panama-style canal on the Classic map data: the canal land plus West Panama Sea Zone and Carribean Sea Zone. Holding Panama (or a teammate holding it) is unchanged. Enemy occupation of Panama blocks only the hop between those two sea zones. Ships in West Panama Sea Zone still sail to Mexico Sea Zone and Peru Sea Zone. Ships in Carribean Sea Zone still sail to their other neighbouring sea zones. Suez stays the two-land canal.

When a player's turn comes up, the Discord turn ping lists every territory and unit that player lost since the start of their own previous turn, from every opponent in between. The window is stored per seat so a reload still has it. Mentions, game code, deep link, single-player skip, and one ping per turn are unchanged. Tests do not post to Discord.

Reports 1587185137215471650 and 1587196443393789973 (robfox007) and 1587197343894339646 (crusader_bastion). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-117-ncm-canal-ping.mjs`.

FIX-1: Undo of a combat flight matches the stack by flight distance, so a later undo returns the stack that actually moved. Plot Course and drag use the selected group's own remaining movement, including `fighter@N` keys. A phone Plot Course of one split group keeps that group's budget. The tester West Panama fleet (carriers, cruisers, battleships, submarines, enemy Panama and Columbia) could already leave for Mexico on `15ea597`; that lockout was not reproduced. Canal deny text now comes from the map canal record.

## 12.28.26 — Defending-sub sneak shot, turn-ping mention, Classic-Beta sea split, land-bridge inspect

Stamp `V2.81.57-unified.116`. Schema stays 13. Classic-Beta adds Antarctica Sea Zone at load; old saves keep units in New Zealand Sea Zone.

A side's submarines sneak-shot when the opposing side has no destroyer. When both sides qualify they fire together, casualties are removed, then regular combat. A sub that sneak-shot does not roll again that round. Facing an enemy destroyer, subs fire in regular combat. The rules bullet that limited sneak shot to attacking subs is gone.

Discord turn pings still @-mention the player whose turn it is when a Discord id is known, and still skip single-player. The ping reads that next seat's Discord id, Discord name, or alias. It does not use the ending player's remembered Discord seat for someone else. A lobby seat that stored a Discord name or id still mentions that player after host start and a sync load, even when the client ending the turn is not that player.

Classic-Beta only: New Zealand Sea Zone is split vertically into New Zealand Sea Zone (west) and Antarctica Sea Zone (east).

Hovering a land bridge outlines it. Click or tap selects it and the pane lists the two territories, the sea zones that can block it, and the players currently blocked. On a phone, that tap opens the tray far enough for those three lines to show. Classic keeps the old New Zealand Sea Zone unit anchor; only Classic - Beta uses the split anchors.

Reports 1587009666616135721, 1586996773459861575, 1586861787113066748 (robfox007) and 1586871161248030771 (crusader_bastion). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-116-sneak-ping-map-bridge.mjs`.

## 12.27.26 — Submarine sneak shot, air vs subs with a destroyer, rules copy, Conduct Combat log

Stamp `V2.81.57-unified.115`. Schema stays 13. Combat events may carry optional `attackerForce` and `defenderForce` maps; old saves omit them and the log still prints the battle.

Attacking submarines sneak-shot on their own when the defender has no destroyer. The combat window lists `Sneak Shot Available` and Continue; there is no Sneak Shot button. Defending submarines never sneak-shot. An enemy destroyer cancels both submerge and sneak shot. Sub hits still cannot be taken on air units. Submerge stays available when no enemy destroyer is present.

Air units can attack a submarine when the attacking player has a destroyer in that sea zone, including a destroyer already there or one that arrives in the same Combat Move. Without that destroyer, air still cannot hit the sub.

Game Rules now has a Submarine Combat Core Rules section above Transport & Carrier Rules.

The Conduct Combat side-pane log writes each battle as the territory or sea zone, starting forces, losses, and who took or held the place. A captured land battle names the side that defended, not the attacker who now owns the territory.

Reports 1586870709106249813, 1586926732513116241, 1586935261042974854, 1586865425457750172 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-115-sub-combat-rules-log.mjs`.

## 12.27.26 — One transport can leave a sea zone, captured AA guns wait, No Technology, turn-ping code and naval losses

Stamp `V2.81.57-unified.114`. Schema stays 13. `techAcquisition: 'none'` is an existing game-option field; old saves keep their current tech mode.

A sea zone with two or more transports shows each hull. The player can move exactly one, loaded or empty, and the hull that stays keeps only its own cargo. Combat Move, Non-Combat Move, save, and resume follow the same split.

When a territory with an AA gun is captured, capital or not, the gun becomes the capturing player's unit and cannot move in that same turn's Non-Combat Move. It can move on that player's later turns. Recapture flips ownership again. Liberation of an ally's territory still follows the existing capture path.

How tech is acquired now includes No Technology. That game skips Develop Tech for every player. The side-pane log keeps a Develop Technology entry for each player each round that reads `Technology is not available this game.` Dice cannot be bought, banked, or rolled.

Every Discord turn ping starts with the game's join code. The recipient loss list includes that seat's lost naval units and the sea zone they were lost in. A quiet stretch still sends `-No units lost`.

Reports 1586872541190823987 (dne44), 1586893865804111887, 1586821847238840381, 1586850639697416406, 1586859303619530834 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-114-transports-aa-tech-pings.mjs`.

## 12.27.26 — Transport undo is one step, Develop Tech says Roll Banked

Stamp `V2.81.57-unified.113`. Schema stays 13.

Combat Move and Non-Combat Move Undo now reverts one history row. A transport chain of sail, load, sail, and unload comes back in reverse order: unload, then the delivering sail, then the load, then the earlier sail. Undoing an amphibious unload puts the cargo back on the transport in that sea zone and leaves the hull where it is. The next Undo moves the hull. A grouped transport that a later load individualized can still be undone after the load is undone, including the original hop. Movement points, cargo, and moved flags restore. After any undo, eligible units stay selectable and a new combat move works. Save and resume mid-phase keeps the same one-step undo.

Develop Tech category buttons read `Roll Banked Air N`, `Roll Banked Naval N`, `Roll Banked Land N`, and `Roll Banked Economy N`, including a 0 count. Rolling one category, Roll All Dice, and the exit guard are unchanged.

Reports 1586826728485945417 (crusader_bastion), 1586821100493479938 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-113-transport-undo.mjs`.

## 12.27.26 — Develop Tech rolls only the selected category

Stamp `V2.81.57-unified.112`. Schema stays 13.

In Battle Sphere Develop Tech, Air, Naval, Land, and Economy each keep their own dice. Rolling one category rolls only that category. Dice bought or carried for another category stay unrolled until that category's button, or Roll All Dice, is used. Spent dice leave only the rolled category. A save or resume mid-phase keeps those category counts. Roll All Dice still rolls every category that still has dice. Develop Tech still cannot end while unrolled dice remain.

Report 1586774443684794471 (dne44). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-112-tech-dice-category.mjs`.

## 12.27.26 — Side-pane log, deferred Industrial Espionage, Risk Cards copy

Stamp `V2.81.57-unified.111`. Schema 13: pending Industrial Espionage and the hit record are saved. Older saves omit those fields and load with nothing queued.

The side-pane Log puts Setup above Develop Tech on each player's first turn only. Setup starts with `Initial Capital Deployment` and the capital territory, then that player's listed placements. Purchases shows starting IPCs. If Industrial Espionage hit that player, the next lines are the IPCs taken and the final available IPCs. A factory repair is logged with the territory and the IPCs spent. Conduct Combat items read `[Zone] BATTLE - attacker losses - defender losses`, then `[Attacker] Takes [Zone]` or `[Defender] Holds [Zone]`. A log item with a territory or sea zone is a button that centres the map on the place the action started. Items with no place stay plain text.

Industrial Espionage now asks `Choose an opponent for Industrial Espionage`. An opponent who has not moved shows current IPCs. An opponent who already moved shows current IPCs and Anticipated IPCs, territory income plus IPCs on hand. The sheet says the roll waits for the beginning of that opponent's next turn. The 2d6 loss is rolled then, after income, and written in that player's Purchase log. If the target is eliminated or the game has ended before that turn, the queued roll is dropped and the log says the target is out of the game.

Game Rules Territory Control Risk Cards copy now explains that a set is three of a kind or one of each kind, and that RISKs must be traded in after a set number of turns.

Reports 1586542313989996567, 1586543345935581304, 1586543923638304860, 1586547112391483504, 1586547583629656065, 1586549882041143429, 1586550900078674033, 1586558330866892809 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-111-log-espionage-rules.mjs`.

FIX-1: at 390px the Log is in the HUD menu, outside the side panel, so a tap on a log item did not re-centre the map. The re-centre click is now delegated on the document, the same path as the phone Log disclosures. The duplicate `IPC Sabotage` line is no longer copied into the side-pane Log.

## 12.27.26 — Defensive and Balanced AI, factory repair, Classic - Beta

Stamp `V2.81.57-unified.110`. Schema stays 12. Five wishes from Rob.

Main Menu In-Game AI and the specialization pickers now say `Defensive` and `Balanced` in place of `Infantry Man` and `General`. A save or lobby that still stores `infantry_man`, `infantryMan`, `Infantry Man`, `general`, or `balanced` loads the renamed seat. Balanced keeps today's AI. Defensive prints Rob's Primary Priorities, Secondary Priorities, and Technology priorities, and it plays that plan: one home continent, infantry then fighters then tanks, one submarine per land bridge around that continent, then infantry, fighters, and AA guns on the held continent.

Every In-Game AI repairs a factory enough that combat units can be placed, and it tries to buy five units a turn. Core strategy 5 is `Repair factories enough to the level that combat units can be placed there.` With 20 IPCs and a capital factory at 20 damage, the AI repairs 5 and buys five infantry.

`Classic - Beta` is a second picker entry with the same Classic board, tiles, and setup. A game started on it saves `mapId` `classic-beta`.

Reports 1585731687004766301, 1585731825676980235, 1585734628667564144, 1586554819265568820, 1585736623507902576 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-110-defensive-ai-repair-map.mjs`.

## 12.27.26 — Wake Island–Midway bridge, starting-tech log, Game Rules copy

Stamp `V2.81.57-unified.109`. Schema stays 12.

Wake Island–Midway was missing from Combat Move and Non-Combat Move when a German submarine sat in Hawaii Sea Zone, even though Wake Island Sea Zone, North Pacific Sea Zone, and Midway Sea Zone were clear. The drawn crossing uses North Pacific. The blocker had unioned Hawaii Sea Zone because that alternate sea route is the same length, so a warship on the Wake–Hawaii route also closed Midway. When two shortest routes tie, the bridge now keeps only the sea zones its drawn stroke crosses. A submarine in Hawaii Sea Zone still blocks Wake Island–Hawaiian Islands. A submarine in North Pacific Sea Zone still blocks Wake Island–Midway.

Start with Random Technology wrote every player's starting tech onto the first seat's Develop Tech log, because the opening log call had no actor. Each starting line now files under that player, and each Turn 1 Develop Tech section shows only that player's starting tech.

The side-pane Log printed raw ids such as `heavyBombers`. Unlock, research, and buy lines now use the catalog display name, and the Log rewrites any leftover raw id before it is shown.

Game Rules: City State copy now says units cannot be placed in the City State factory on the first turn it becomes a City State. Movement Rules no longer repeat Paratroopers and Partisans; those stay in Battle Sphere technologies. Capital Bonus copy now says capitals make their territories provide additional IPCs and give that factory a higher production value. On a 390px phone the unit table wraps inside the rules sheet instead of scrolling sideways.

Reports 1586541509950443521 (crusader_bastion), 1586541078549364899, 1586541324537045062, 1586553096505655317, 1586556992762290357, 1586557901571358834 (robfox007).

Receipt: `node tools/test-unified-109-bridge-log-rules.mjs`.

## 12.22.26 — Blitzkrieg spelling, In-Game AI rules, and Blitzkrieg AI

Stamp `V2.81.57-unified.108`. Schema stays 12. Two wishes from Rob.

The live specialization name was already `Blitzkrieg`. A save or lobby that still stores the old misspelled id loads as Blitzkrieg. No player-facing string uses the misspelling.

Main Menu In-Game AI now prints Blitzkrieg Primary Priorities, Secondary Priorities, and Technology priorities. General, Infantry Man, and Logistics Officer still say `Rules not written`. Admiral and Bombardier stay written.

Blitzkrieg buys tanks as the expensive offense and mechanized infantry when that unit is on, otherwise regular infantry. Fighters and bombers are secondary. Naval buys stay off the land-capital list. Capital defense still spends first when the capital is threatened. Attacks accept an even trade, take as many territories as the mobile force can reach, and after Mobile Artillery or Jets the extra artillery or fighters join those tank attacks. Research prefers Mobile Artillery, then Jets, then Increased Production. Classic and Expanded skip a missing id and still take Jets when it is on the list.

Reports 1584995480805572911, 1584997183424430092 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-108-blitzkrieg-ai.mjs`.

## 12.22.26 — Admiral and Bombardier AI rules, How to Play REFERENCE

Stamp `V2.81.57-unified.107`. Schema stays 12. Three wishes from Rob.

Main Menu In-Game AI now prints Admiral and Bombardier Primary Priorities, Secondary Priorities, and Technology Priorities. General, Infantry Man, Blitzkrieg, and Logistics Officer still say `Rules not written`.

Admiral picks a capital next to a sea zone, buys navy with a destroyer escort for each transport, blocks land bridges with warships when that option is on, attacks fleets with air plus cheap ships, escorts transports, and makes cruiser or battleship amphibious assaults only against lightly defended coasts that are not likely to lose the fleet on the counter. Battle Sphere research prefers the naval track. Capital defense and recapture still come first.

Bombardier buys bombers as the expensive offense and keeps infantry. Bombers raid factories in range, captures prefer land that puts bombers in factory range, bombers are not left without infantry, and fleet attacks pair bombers with cheap ships. Heavy Bombers and Long Range Aircraft stay the tech priority.

Main Menu How to Play now says `REFERENCE` in the same kicker color as In-Game AI, and the Rules line no longer says `no sign-in`. Game Rules opens with `How to Play` and no `NO SIGN-IN`.

Reports 1584665880674173050, 1584667852886249605, 1584700647511691398 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-107-ai-specializations-and-menu.mjs`.

## 12.21.26 — Login cover art

Stamp `V2.81.57-unified.106`. Schema stays 12.

The sign-in screen and the lobby left half use the owner-supplied painting `assets/Pictures/login-cover-20261221.jpg` (James, 2026-12-21, custom artwork). The file is square. `center top / contain` keeps the full title, the five officers, and the table in the left pane. `cover` at 1280×800 clips the title. Desktop login leaves `.lobby-overlay.modern::after` hidden, so the hero is not scrimmed. New Local Game keeps the same painting as the dimmed setup backdrop.

Checked sign-in and the main menu at 1280×800 and 1440×900, New Local Game at those widths and at 390×844, and the phone home at 390×844. No horizontal overflow. No page errors. The cover request returned 200.

Receipt: `node tools/test-unified-106-login-cover.mjs`.

## 12.21.26 — Bombardier, Random AI, Main Menu In-Game AI, core AI strategies

Stamp `V2.81.57-unified.105`. Schema stays 12. Five wishes from Rob.

Add AI Player now lists `Bombardier` in place of `Bombadere`. A save or lobby that still stores `bombadere` loads as Bombardier. `Random` is on the Specialization list. It picks one listed specialization when the AI is seated, and the save stores that concrete id.

Main Menu has an `In-Game AI` card. It lists Core In-Game AI Gameplay Strategies, then Easier, Medium, Harder, and Hardest, each following those strategies, then General, Admiral, Infantry Man, Blitzkrieg, Logistics Officer, and Bombardier. Specialization rules that are not written yet say `Rules not written`.

Every difficulty defends the capital when a large enemy force is one or two territories away, may strafe an adjacent large stack and retreat to the capital after one round, recaptures a lost capital before other attacks, claims a continent it can finish, and takes a territory from a player who owns a continent when the fight is legal for that difficulty.

Reports 1584663167953408193, 1584663320063905874, 1584664439733493761, 1584664911244693505, 1584665275855413419 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-105-in-game-ai.mjs`.

## 12.21.26 — Right-pane Log missing non-combat phases after sync

Stamp `V2.81.57-unified.104`. Schema stays 12. The right-pane Log showed only `Conduct Combat` for other seats, AI turns, and a reload.

Each client wrote Purchases, Combat Moves, Non-Combat Moves, and Mobilize only to its own ActionLog. The game doc kept `turnEvents` and `matchLog`, which are combat losses. After a turn handoff or cloud hydrate, `buildLogDisclosure` had nothing but those volley lines, so the Log opened on Conduct Combat. Compact `phaseLog` rows now ride on the save and the Firestore doc. Every seat merges them on load. Combat volleys stay on `turnEvents`. An old save with no `phaseLog` still loads; past purchases and moves that were never stored cannot be rebuilt.

Report 1584323769596379136 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-104-log-phases.mjs`.

## 12.21.26 — Keep unused tech 6s and per-category tech dice

Stamp `V2.81.57-unified.103`. Schema stays 12. Two Develop Tech wishes.

Keep Dice Tokens with Multiple Successes off used to spend every rolled die as soon as any 6 appeared. Three dice that all hit 6 granted one technology and kept nothing. A granted technology now spends one die. Misses and unused 6s stay for the next round, including Battle Sphere dice on the category they were bought for. Multiple Successes on still awards every 6, capped at the techs left, and keeps the dice that did not grant a technology. Keep Dice Tokens off still carries nothing over.

Battle Sphere Develop Tech shows each category's own dice: `Air 0`, `Naval 0`, `Land 0`, `Economy 1`. Purchase Additional Dice asks which category to buy for, deducts 5 IPCs, and updates that button at once. A category button rolls that category. Roll All Dice rolls every category that still has dice. Rolling one category does not lock the others. Develop Tech cannot end while unrolled dice remain. An old save that stored only a scalar carried count is placed on one category so the same number is not painted on every button. Classic research is unchanged.

Reports 1584109065590542430, 1584269819350483024 (robfox007). Approved under standing rule t7642u.

Phone Develop Tech at 390px keeps one Roll All Dice on the bottom bar. Expanding the tray shows the category buttons and Purchase Additional Dice above that bar, so Economy, +, and Air can be tapped. The expanded sheet is tall enough for those controls, and the tray no longer repeats the peek chips or a second Roll All Dice.

Receipt: `node tools/test-unified-103-tech-dice.mjs`.

## 12.20.26 — Conduct Combat End Phase click and single-player resign / Quit Game

Stamp `V2.81.57-unified.102`. Schema stays 12. Two playtest bugs.

Conduct Combat: after the last battle, including as a non-host active player and after save and exit, the green `End Phase · Conduct Combat` button advances. The click handler in `PlayerPanel._dispatchAction` used to treat `mustCashRiskCards()` as a block in every phase, while the button only greys that check during Purchase. A player who picked up a sixth RISK card in combat saw a ready button that did nothing. Cash-in still holds Purchase. A live unresolved battle, raid, or locked casualty step still blocks leaving combat. A saved queue row whose fight is already over is pruned on load and on End Phase, so a stuck combat save can leave the phase.

Single-player resign clears the local autosave and will not write it back. My Games drops a finished or fully resigned local save, including one left from an earlier build. Quit Game on the win/lose screen returns to the main menu and clears the resume URL instead of reloading the finished game.

Reports 1584299186525052980, 1584310843267620966 (dne44); 1584293504685838513 (crusader_bastion). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-102-combat-end-and-resign.mjs`.

## 12.20.26 — Right pane Log phase order and Players tab own technologies

Stamp `V2.81.57-unified.101`. Schema stays 12. Two right-pane presentation fixes.

The Log no longer opens a generic `Moves` section. Combat moves file under `Combat Moves` and non-combat moves under `Non-Combat Moves`, including saved lines that lack a phase header. Turn sections read `Purchases` → `Combat Moves` → `Conduct Combat` → `Non-Combat Moves` → `Mobilize`. Develop Tech and Collect Income keep their places around that order. Undo strike, filters, and expand/collapse are unchanged.

On the Players tab, the local player's technologies list under that player's name with the same chips as opponents. The separate `Your Technologies` block is gone so the list is not shown twice. Classic, Battle Sphere, single-player, hotseat, and multiplayer share this pane.

Reports 1583901960006934580, 1584017644472766587 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-101-log-and-techs.mjs`.

## 12.20.26 — SA–Africa and Hawaii–West US land bridges, sea-zone hover listing

Stamp `V2.81.57-unified.100`. Schema stays 12. Three map and hover corrections from Rob.

The Brazil–French West Africa land bridge now crosses only South Brazil Sea Zone and West Africa Sea Zone. North Brazil Sea Zone is no longer on that crossing, so a warship there does not close the bridge and Collect Income does not count it. The yellow dotted line is one straight stroke from Brazil’s South Brazil coast through South Brazil Sea Zone and West Africa Sea Zone to French West Africa.

The Hawaiian Islands–West US extra Pacific bridge still crosses only Hawaii Sea Zone and West US Sea Zone. The yellow dotted line meets West US higher on the west coast, away from Mexico and Mexico Sea Zone. Mexico and Mexico Sea Zone stay off that bridge.

Hovering a sea zone lists every active land bridge whose sea-zone list contains that zone, as `Land Bridge: <land> ↔ <land>`. North Brazil Sea Zone does not list Brazil–French West Africa. Mexico Sea Zone does not list Hawaiian Islands–West US. The same helper feeds Classic, Battle Sphere, Pacific, local play, and multiplayer. Names are drawn as text.

Reports 1583905996831588484, 1583906116415529232, 1584033821878394991 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-100-land-bridges.mjs`.

## 12.20.26 — Battle Sphere tech rules, carried dice, one roll per turn, Game Rules listing

Stamp `V2.81.57-unified.99`. Schema stays 12. Five Battle Sphere and research-rule corrections.

Start with Random Tech still deals one technology from the active tree, including Battle Sphere, at the start of turn 1. Classic init now seeds `playerTechs` before that deal. The grant also runs again if Develop Tech is left and the deal has not happened yet. Each player, human and AI, gets one live Battle Sphere id. The log line stays `<Player> starts with <Tech>`.

Keep Dice Tokens with Battle Sphere stores failed dice on the category they were bought for, in `playerTechs[id].techTokensByGroup`. Economy `1` stays Economy. On the next Develop Tech the Economy tile is blue and shows `1` without a click. Those dice roll only for Economy. An old save that has only the generic `techTokens` count still rolls that count for the chosen category, then locks any kept dice to that category.

With carried dice and 0 new IPCs, Roll is on screen at once. If exactly one Battle Sphere category holds carried dice, that category is selected so the player does not have to click it first.

A player gets one research roll per turn. After that roll, more dice cannot be bought and a second roll is refused, including after a reload. The synced mark is `techRolledRound`. An old save that omits it can still roll. Multiple breakthroughs still rolls every die, and every 6 is a success, capped at the techs left in that tree or category. Off, at most one success is granted.

Game Rules now lists every live Battle Sphere technology by Air, Naval, Land, and Economy, with the effect the code applies.

Reports 1583898954930847847, 1583916216962129933 (robfox007); 1584012373214105763, 1584013111613202443, 1584023055208808572 (crusader_bastion). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-99-battlesphere-tech.mjs`.

## 12.19.26 — Combat overkill lock, active-combat switch, fighter sea-zone and carrier loading

Stamp `V2.81.57-unified.98`. Schema stays 12. Three playtest bugs.

Combat overkill: 2 fighters and 1 submarine scoring 3 hits against 1 destroyer now require 1 casualty, with 2 overkill. Confirm Casualties enables once that destroyer is assigned, and the battle advances. The same cap applies to the attacker and the defender, with or without submarines, destroyers, and 2-hit battleships. Assignable hits are the hits a legal casualty pick can actually place. Sub hits take sea hulls first. Air hits that cannot touch a submarine spend only non-submarine HP. Those pools are no longer added as if they could spend the same hull twice. The "Aircraft can't hit subs without a destroyer" line shows only when that side still has a submarine.

Active combat: after the first roll, or once AA, bombardment, first strike, or a later round is underway, the battle list cannot open a different fight. Returning from minimize, or a reload, restores the same round and casualty step. A battle that is still waiting on its first roll can still be reordered.

Fighters: America and every other nation, with or without Advanced Naval Range and Expanded Carriers, can fly fighters into a legal sea zone in Combat Move and Non-Combat Move and load them onto a friendly carrier up to that carrier's capacity (2, or 3 with Expanded Carriers). Non-Combat dests list a sea zone only when the selected fighters can land there, wait for a carrier bought this turn, or board in that same zone. A fighter already in the carrier's sea zone can board there in Non-Combat Move. Grouped carriers count every hull. `hasTech` treats a missing tech list as no tech instead of throwing. Nothing new is written on the synced game doc. `activeCombatSession` already existed; this build stores the hit pools on that same object so a reload keeps the casualty rules.

Reports 1583900265881542718, 1583900389768700028, 1583900644685774899 (robfox007); 1583999284326699009, 1584018794047873025 (crusader_bastion). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-98-combat-and-fighters.mjs`.

## 12.17.26 — Log files each capital under the player who placed it

Stamp `V2.81.57-unified.97`. Schema stays 12. In the Log tab, a capital is listed under the turn of the seat who placed it. Robert's Panama stays on Robert's Turn 1. Medium Bot's East Canada stays on Medium Bot's Turn 1. A second AI who places in the same stretch, Japan at Novosibirsk, is listed too. Human and AI lines both read `🏛️ Capital: <territory>`. A move stays under the seat who moved after that turn passes. A reload, and another view of the same saved lines, keep that grouping. A seat whose capital is already on the game but missing from this device's log is shown from that saved capital, under that seat. An old log line is not moved. A player name with HTML characters is drawn as text.

The line is written when the capital is placed, before the turn index moves, and the seat id is stored on the line as `actorId`. Nothing new is written on the synced game doc.

Reports 1583146976789266603, 1583147236630470718, 1583147837930344459 (robfox007). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-97-log-attribution.mjs`.

## 12.17.26 — Log shows undo and undone actions in grey

Stamp `V2.81.57-unified.96`. Schema stays 12. In the Log, a movement undo and the move it undid are grey. The undone line is struck through. The undo line starts with a gold ↶. Every other line stays as it was. Undo all greys and strikes every move it undid. The undo entry stores `undoOf` as round, player, and move id, so a reloaded game that hands out `mv1` again cannot strike another player's line. If two lines still share that key, neither is marked. The grey is `#888`, dimmer than the normal `#aaa` log text, and the strike is worked out when the log is drawn. A saved line without that link looks as it did before. Purchase undo still rewrites the purchase line. Mobilize undo still drops the placement. Neither adds an Undo line. Nothing new is written on the synced game doc.

Report 1582122207344332962 (answer 1582976075229831289 to question 1582955375894728708). Approved under standing rule t7642u.

Receipt: `node tools/test-unified-96-undo-log-style.mjs`.

## 12.17.26 — Cruiser Transports and Start with Random Tech

Stamp `V2.81.57-unified.95`. Schema stays 12. Two optional rules.

Cruiser Transports, Battle Sphere Naval group: each cruiser of the owner carries 1 ground unit of any type a transport can carry, including mechanized infantry. Large Transports does not raise that. Load, unload, and amphibious assault use the transport rules. The cruiser still attacks and defends as a cruiser, can be hit, and can shore bombard, including when it unloads. If it is sunk, the cargo is lost. A cruiser whose owner does not have the technology carries nothing. Classic and Expanded do not offer it.

Start with Random Tech, all versions: an optional-rules toggle, off unless the host turns it on. When a tech tree is selected and the toggle is on, each player, human and AI, begins with one technology drawn uniformly from the whole tree (two dice, reject the remainder). The creating client rolls once. The ids are stored on `playerTechs`, and `startingTechRolled` is stored so a reload does not roll again. The log line is `<Player> starts with <Tech>`. With the toggle off, or on an old save that omits it, the game starts with no free technology. Research dice are unchanged.

Reports 1582175059185762367 (answer 1582883296331964470), 1582886534535979179. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-95-cruiser-transports-random-tech.mjs`.

## 12.16.26 — Carrier-purchase Non-Combat landing

Stamp `V2.81.57-unified.94`. Schema stays 12. All versions. If the player bought at least one carrier this turn, Non-Combat Move lets that player's fighters and tactical bombers end in a sea zone where they can still place a carrier, even when no carrier is there yet or the one there is short of space. They stay loose. A fighter or tactical bomber that ends Non-Combat Move in that sea zone is not destroyed yet. The end-of-Non-Combat warning still lists those planes and adds "Air units not placed on a carrier at the end of the turn will be destroyed." A carrier placed in that same sea zone during Mobilize picks them up, up to the carrier's existing capacity. Tactical bombers fill before fighters. The same type keeps the earlier stack. A carrier placed in another sea zone does not help. Planes still without space at the end of the turn are destroyed, one loss line each, or one count when more than 8 places are involved. Bombers are never eligible. A sea zone that is not a legal carrier placement, and a turn with no carrier purchase, keep the previous destruction. The synced mark is `carrierWait` on the waiting stack. A plane that boards keeps that mark until the end of the turn, so undo puts that plane back and does not remove it when a purchased fighter is undone. The mark is cleared at the end of the turn. A reload between Non-Combat and Mobilize keeps the planes. Old saves have no mark and load unchanged.

Report 1582808083191701736. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-94-carrier-wait.mjs`.

## 12.16.26 — Per-plane AA, Partisans, City State capture, NCM Paratroopers

Stamp `V2.81.57-unified.93`. Schema stays 12. Four Battle Sphere corrections from Rob.

AA, every tech set: each AA die is rolled against one specific aircraft, in board order, and a hit kills that aircraft. Battles and Always On AA flyovers both work this way. A flyover hit removes the plane that die was rolled against, from the territory that plane ended in, even when another plane of the same type crossed the same gun. The number of dice is unchanged (one per aircraft, no per-gun cap). There is no casualty chooser and the AI does not pick the cheapest. The popup still lists what AA killed. The log still uses one line per loss. A carrying bomber destroyed by AA still loses its infantry.

Partisans, Battle Sphere Land group: at the end of the owner's turn, each land territory they hold with only 0, 1, or 2 of their infantry gains 1 infantry, up to 3. A factory, an AA gun, or any other non-infantry unit blocks. A garrison does not. The log line is `Partisans: Bastion +1 infantry in Ukraine`, or one collapsed line when more than 8 territories qualify. The infantry on the board are the synced result. A `turnEvents` row of type `partisans` stops a reload or another client from spawning them again. No new field is written. Cruiser Transports stays commented.

City State: an enemy who captures the territory keeps its increased IPC value. The factory is a normal minor factory for that captor. The original owner gets the City State IPC and factory capacity back on recapture. The map label, the sidebar, and the tooltip show the value that player collects.

Paratroopers, all versions that have the tech (Battle Sphere only): in Non-Combat Move a bomber can also carry one infantry when neither moved in Combat Move. The destination is a friendly land territory the bomber may end on. The path does not enter hostile land. Undo puts both units back. Combat Move drops are unchanged.

Reports 1582805918343626753, 1582806276877062326, 1582175600788119654, 1582806971881365647, 1582807430159540355. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-93-rob-fixes.mjs`.

## 12.16.26 — Battle Sphere Paratroopers

Stamp `V2.81.57-unified.92`. Schema stays 12. Under the Battle Sphere tech set, Paratroopers can be won and works. In Combat Move, each bomber carries one infantry from the territory where both start. The infantry must not have moved yet. The bomber stops in the first hostile land territory on its path and drops the infantry there. The path may cross friendly land and sea zones within the bomber's normal range, including Long Range Aircraft. The drop is one move, written once. An empty enemy territory is captured by the usual land-unit rule. AA in that territory fires at the bomber, and if the bomber is destroyed the infantry is removed too. The bomber then fights in that combat and cannot strategic-bomb on a turn it carried infantry. In the retreat, that infantry may go to any adjacent friendly land territory. The bomber lands in Non-Combat Move with the movement it has left. The log line is `Paratroopers: Bastion drops 1 infantry into Ukraine`. The synced mark is `paradropTurn` on the carrying bomber and the dropped infantry. It is cleared at the end of the turn. Cruiser Transports and Partisans stay commented. Classic and Expanded do not offer Paratroopers. Without the technology, bomber and infantry movement is unchanged.

Reports 1582174190021378121, 1582173624742314076, 1582177560459214931. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-92-battle-sphere-paratroopers.mjs`.

## 12.16.26 — Battle Sphere Large Transports and City State

Stamp `V2.81.57-unified.91`. Schema stays 12. Under the Battle Sphere tech set, two more technologies can be won and work. Large Transports: that player's transports carry 3 units, and at most 2 of them are not infantry. A load of 3 tanks, 3 artillery, 3 AA guns, or tank plus tank plus artillery is refused in every order. One or two units of any type a transport already carries still load, including two that are not infantry. Another player's technology does not raise your transports. Without the technology, and in Classic and Expanded, a transport still carries 2 units and at most 1 that is not infantry. City State: when the technology is granted, the owner picks one land territory they hold that is not a capital. It gains one factory if it has none, and one AA gun. Its IPC value becomes half the capital IPC from the game options, rounded down (5 by default). Its factory capacity becomes half the capital factory output, rounded down (10 by default). Increased Production adds 5 on top, so the default city state places 15. Factory damage still subtracts. Units cannot be placed there in the turn the technology is won, because the new factory was not owned at the start of the turn. They can be placed the next turn. If an enemy takes the territory, that player gets the map IPC and the normal factory capacity. When the owner takes it back, the city-state values return. The human picks in a bottom sheet on a phone and a dialog on a wider screen. Closing it does not choose. The AI picks the eligible territory with the highest map IPC, and a tie keeps the earlier territory. If nothing is eligible, the technology is owned and the log says `City State: no eligible territory`. The synced game doc gains `playerState[id].cityStateTerritory`. A missing field is no city state. Old saves load. Classic and Expanded research do not offer these two.

Reports 1582175059185762367, 1582176800132571197, 1582173624742314076, 1582251089322053643. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-91-battle-sphere-transports-city-state.mjs`.

## 12.15.26 — Battle Sphere economy techs

Stamp `V2.81.57-unified.90`. Schema stays 12. Under the Battle Sphere tech set, four economy technologies can be won and work. War Bonds: at Collect Income the owner rolls 2d6 and gains that many IPCs, logged as `War Bonds IPC Gained 7`. The income readout shows `+2d6` and does not invent the roll. Increased Production: each factory that owner holds places 5 more units. A capital that placed 20 places 25. A minor factory that placed 5 places 10. The tooltip, the purchase cap, and mobilization use that same number. Damage still subtracts from it. Convoy Blockades: at Collect Income the owner gains 2 IPCs for each land bridge where they have a warship, including a submarine, and no enemy warship sits in any sea zone that bridge crosses. A transport does not count. An allied ship does not count as an enemy and does not count as the owner's ship. The log line is `Convoy Blockades IPC Gained 4` when two bridges qualify. Industrial Espionage: after Mobilize, one living opponent who is not an ally loses 2d6 IPCs, and the loss stops at 0. The log line is `IPC Sabotage from Bastion does 3 IPCs loss`, and the number is what they actually lost. The human picks in a bottom sheet on a phone and a dialog on a wider screen. Closing it does not end the turn. The AI picks the opponent with the most IPCs, and a tie goes to the next seat in turn order. No opponent means the tech does nothing that turn. Classic and Expanded research do not offer these four. No new field is written on the synced game doc. The IPC change is the balance that already syncs. The log line is a `turnEvents` row, which the doc already stores, so a reload does not roll the dice again.

Reports 1582176800132571197, 1582173624742314076, 1582246663232159805. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-90-battle-sphere-economy-techs.mjs`.

## 12.15.26 — Always On AA, casualty choice, casualty log, Past Battles order

Stamp `V2.81.57-unified.89`. Schema stays 12. Custom rules, Units, has Always On AA. It is off until the host turns it on. A save that omits the field stays off. Off, AA still fires only in the territory being attacked, and in a strategic bombing raid, as before. On, each enemy AA gun an aircraft flies over fires once per aircraft. Those shots wait until the end of Combat Movement or Non-Combat Movement. The seat that ends the phase rolls them with the game's usual die, then keeps those faces on the queued shots so a reload of the open choice does not roll again. Losses come off the board before Conduct Combat. An aircraft that was shot down is not in its attack. The destination's own AA still fires at the start of that combat. Undo of a move before the phase ends drops the shots that move queued.

The synced game doc gains `pendingFlyoverAa` only while those shots are waiting: move id, owner, AA territory, gun owner, and the aircraft counts. After the phase-end roll, that same field also keeps the faces and the hit count until the phase resolves. It is omitted when empty. There is no second synced field.

Before an air move that will actually draw AA, the player is asked "Such movement will incur enemy AA fire -- do you wish to continue?" Yes keeps the move. No leaves the aircraft where it is. With Always On AA on, that is any enemy AA on the path or at the destination. With it off, that is Combat Movement into a territory with enemy AA, or a bomber raid on an enemy factory. A non-combat flight with the toggle off does not ask. The map skull on a flight home is unchanged. The AI answers Yes and does not see the dialog.

The attacker chooses which aircraft an AA hit removes. The cheapest types start selected. A different choice is kept. The AI takes the cheapest. The same choice is used for AA in a battle and for flyover AA. Every AA kill in the log and in the losses popup is one sentence: `AA killed 1 Bomber (Russians) - Ukraine S.S.R.`

The log lists Combat Movement, then Conduct Combat, then Non-Combat Movement. Inside Conduct Combat each territory is AA kills, then Volley 1, then Volley 2. A flyover AA loss stays visible when that round also records aircraft destroyed for lack of a landing. Other seats see the same flyover line on the match log. That order is stored on the combat event that was already written for the battle. Flyover lines are derived from the turn events already on the doc. Past Battles is back to the order from before V2.81.57-unified.86: game round, then combat round, then territory name. The battle-board stat text from .86 is unchanged.

Reports 1582171945103794311, 1582201229227065485, 1578374948014002177, 1582121236492849225, revert-R-14. Approved under standing rule t7642u. The Past Battles revert was approved by Arc on 15 Dec 2026, relaying James.

Receipt: `node tools/test-unified-89-aa-package.mjs`.

## 12.15.26 — Battle Sphere stat techs

Stamp `V2.81.57-unified.88`. Schema stays 12. Under the Battle Sphere tech set, four technologies can be won and work. Advanced Naval Range: that player's naval units, including transports and submarines, move 1 farther. Expanded Carriers: that player's carriers carry 3 aircraft (fighters and tactical bombers, the types a carrier already carries). Advanced Artillery: each of that player's artillery supports two infantry, or mechanized infantry when that unit is in the game, on attack. One artillery and two infantry both attack at 2. One artillery and three infantry supports exactly two. Two artillery and three infantry supports all three. Defence is unchanged. Without the technology, one artillery still supports one. Mobile Artillery: that player's artillery and AA guns move 2 in the phases they could already move. AA guns still move only in non-combat. They do not blitz. Air and Economy groups are unchanged. Classic and Expanded research does not offer these four. No new field is written on the synced game doc.

Reports 1582173624742314076, 1582175059185762367, 1582175600788119654. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-88-battle-sphere-stat-techs.mjs`.

## 12.15.26 — garrisons no longer respawn; Choose Technology; Battle Sphere groups

Stamp `V2.81.57-unified.87`. Schema stays 12. With Garrisons on, a new game places one garrison when that power's capital is chosen. From round 2, one more free garrison is placed on that capital at the start of Purchase, and only while that power still holds it. A destroyed garrison does not come back on its own. A game saved before this stamp has no garrison marker and keeps the old end-of-turn respawn. Choose Technology is off for a new game: a successful research roll grants a random technology from the tree, or from the chosen Battle Sphere group. On, the player picks, as before. A save that omits the flag still picks. Battle Sphere is a third tech set. Before rolling, the player chooses Air, Naval, Land, or Economy. Air is Long Range Aircraft, Jets, Heavy Bombers, and Radar. Naval is Super Submarines. Land is empty and cannot be chosen. Economy is Industrial Technology. The same seeded roll gives every peer the same technology. No unit cost, unit stat, or dice rule changed.

Reports 1582118787979804793, 1582177906967314495, 1582173624742314076, 1582177560459214931. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-87-garrison-tech.mjs`.

## 12.15.26 — Past Battles newest first, battle board shows the die's stat

Stamp `V2.81.57-unified.86`. Schema stays 12. Past Battles lists the newest battle first: game round, then the player's turn, then that battle's place in the turn. Each battle's combat rounds stay together in order 1, 2, 3. A record with no turn stays in the previous order, after the ones that have a turn. The battle board prints the attack or defence the dice use. A fighter with Jets shows D5. A heavy bomber shows A4×2. Super Subs, artillery support, tactical pairing, and Radar (AA hits on 2) use that same stat. The phone Odds attack line splits supported infantry from the rest, using the same artillery-support count the dice use, so 2 infantry and 1 artillery read "1 infantry A2 · 1 infantry A1 · 1 artillery A2". A local game keeps that battle list in memory for this screen and does not write it onto the synced game doc. No unit cost, unit stat, or dice rule changed.

Reports 1578421757587751123, 1579238754445697247. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-86-reports.mjs`.

## 12.15.26 — move parity, East Europe–Turkey, purchase log, Resign, own-loss pings

Stamp `V2.81.57-unified.85`. Schema stays 12. A unit press uses the stack's territory, so Persia's tanks are not dragged as the Red Sea Zone polygon underneath them. A stack that can still move is offered the same destinations from the panel, the phone sheet, drag, and the older movement list, and those destinations are the ones `moveUnits` accepts for that selection. A move onto a land that is not lit keeps a sentence that names that land. Destinations are computed from reachability when the selection changes, not on every map frame. When a confirm, drag, or right-click is refused, the move panel says why in one sentence and the events log records `move_refused` once per from, to, and gate in that phase. Loading a remote snapshot clears selection, plot course, pending destination, air-landing choices, and the drag when the round or the current player changed. A captured capital's stack is drawn and hit-tested below the capital plate. East Europe and Turkey are a standard Classic land bridge across the Black Sea Zone: one land step, drawn with the other bridges, closed by an enemy warship when land-bridge blocking is on, and removed when land bridges are off. A human purchase is one line in that turn's Purchase phase (`Bastion purchased 3 Infantry, 1 Tank`); undo rewrites or removes it, and an AI purchase still logs once. Resign archives the log and returns to the main menu. A local game that still has humans stays in My Games and is not deleted. A Discord turn ping lists only the recipient's own unit losses and territories they lost (`-1x Fighter lost Mongolia`, `-Mexico lost to Robert007`). The in-game Log puts combat losses under Conduct Combat and names the owner (`DNE lost 1 Bomber - West Mediterranean Sea Zone`).

Reports 1582170083294322689, 1582093863256989837, 1582122642633392211, 1582187094900744203, 1582100473169580154, 1582117712212000769. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-85-reports.mjs`.

## 12.14.26 — oldest-first round log, Mobilize phase, move undo lines, tank cost 6

Stamp `V2.81.57-unified.84`. Schema stays 12. The right-pane Log lists rounds oldest first: a closed "Turn N" row, then each player turn in that round ("Germany Turn N"), then the phase rows. The latest turn is at the bottom. A new line does not close a row the player opened and does not move the scroll position of someone reading an older turn. Mobilize sits immediately after Non-Combat Movement when that turn placed units, one line per unit type and place ("2 Infantry → Germany"). An older save with no placement lines does not show an empty Mobilize row. Undo during Combat Movement or Non-Combat Movement adds one line in that phase ("Undo: 2 Infantry Germany → Poland") and leaves the original move line. Undo in other phases is unchanged. Undoing a Mobilize placement removes that unit from the Mobilize list, so the list matches the units still on the board. A placement undone and then made somewhere else is listed only in the final place. Tank purchase cost is 6 IPCs on every map. Attack, defense, and movement are unchanged. Other unit costs are unchanged. The main-menu Game Logs page still draws its own flat list. Discord turn pings are unchanged.

Reports 1581363547621957768, 1581364230223962203, 1581415073639833744, robfox007, 12 Dec 2026. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-84-reports.mjs`.

## 12.12.26 — land-bridge retreat, Red Sea bridge, Suez canal, Canals text, Match bar, log expanders

Stamp `V2.81.57-unified.83`. Schema stays 12. A land retreat can use a land bridge when that bridge is open, and cannot when the same block that stops normal land movement is in effect. Enemy naval units other than transports in the Red Sea Zone always close the land bridge between Italian East Africa and Saudi Arabia. Ships there do not close the land crossing between Syria Jordan and Anglo Sudan Egypt. Naval movement between the Red Sea Zone and the East Mediteranean Sea Zone, including a longer route and a naval retreat, requires the moving player or a teammate to hold both Anglo Sudan Egypt and Syria Jordan. The Panama canal uses that same team test. The rules list has a Canals section. The black Match bar is gone from the map. Discord turn pings are unchanged. The Log tab groups each player turn, then each phase, both closed until opened, and a new line does not close a section the player opened. On a phone those rows open from the menu Log as well as the side panel. A reload keeps one row when the saved name and the faction id differ. A Game Logs restore still shows every saved line. The main-menu Game Logs page still draws its own flat list.

Reports 1580723984998076427 (answer 1580968377801900074), 1581010018801819679, 1581010698119549081, 1581011650817957979, 1581012603965014148, 1581014664631033878, robfox007, 10–11 Dec 2026. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-83-reports.mjs`.

## 12.11.26 — whole-game log, combat moves, turn-ping losses, desktop save, Radar

Stamp `V2.81.57-unified.82`. Schema stays 12. The right-panel log and the main-menu Game Logs keep every action for the whole game on this device. The log stays off the synced game doc, so an online opponent does not see another device's log. Each combat move is its own line: the player, the unit counts, the territory they left, and the territory they entered, for ground, naval, and air. The Discord turn ping still goes to the next human in an online game. It names naval units and the sea zone, including ships an in-game AI lost in a battle that human was not in. A single-player game still sends no turn notice. On desktop, finishing a turn writes that later phase, and a stale autosave of the earlier non-combat phase does not replace it. An older cloud snapshot of the previous seat is not applied over the finished turn. Rockets is gone from the main technology group. Radar is in that slot. A player with Radar has anti-aircraft, including anti-aircraft in a strategic bombing raid, hit on 1 or 2. Without Radar, AA still hits only on 1. A save that stored `rockets` loads, the id is removed, it does not bombard, and it does not become Radar. The right-panel log is stored on this device under the local match id, so a reload or desktop resume keeps every earlier line, and a game that ends after that reload still archives the full log. That live key is capped at 768 KB and written in one batched flush. Save & Exit keeps it. Resign and game over archive it and then clear the in-memory log, so a later flush does not write the key back. It is also deleted when a new local game replaces that autosave. A sweep removes a key only when that match is not the desktop autosave and not a game My Games can still resume. An online game stores its log under the online game id on this device, and that id is not written to the synced doc. A quota error warns, drops logs that cannot be resumed, then the oldest other resumable logs, then this match's log, and retries the autosave after each step. Resuming does not add another turn-begins line when that line is already in the log. If the live key is missing, resume uses the archived lines for that match. Archiving merges lines and does not replace a longer log with a shorter one. An unfinished game stays out of Game Logs until the game ends. Online, each right panel also shows the battles and territory changes already on the synced doc (`turnEvents` and `matchLog`). Purchases, phase changes, and the individual from/to move lines are not in that doc, so those stay on the device that made them. `localMatchId` stays out of the online push. The turn ping also names an in-game AI's land losses and the territories that AI lost or captured.

Reports 1580712220520874038, 1580726127155220621, 1580713064360185967, 1580713214629511282, 1580740578419802175, 1580742714520248550, robfox007, 10 Dec 2026. Approved under standing rule t7642u. Left out: Red Sea submarine land-bridge block (Rob msg 1580634827453890624) and retreat across land bridges (1580723984998076427).

Receipt: `node tools/test-unified-82-reports.mjs`.

## 12.10.26 — naval icon off Japan, no single-player turn ping, Plot Course

Stamp `V2.81.57-unified.81`. Schema stays 12. Sea-zone unit icons are anchored in that zone's water, off every land polygon, on the Classic map and the Pacific map. Japan Sea Zone no longer draws ships in the middle of Japan. A local game (`localPlay`) sends no Discord turn notice, including initial deployment, the channel webhook, and a DM. Online human turn pings are unchanged. The constructor's `isMultiplayer === false` is not the signal. During Plot Course the first bomber step costs 1 movement even when the aircraft label is missing, a drag keeps logging one step per territory, and the Move to dropdown stays in the pane. End Plotting leaves a unit that still has movement able to spend the rest of that turn's budget in combat movement and non-combat movement. A normal air move is still one commitment, and it does not join a plotted stack or charge that stack's origin to unmoved bombers waiting in the same territory. A drag plots the territories the pointer crosses, not the shortest path. Undoing a move puts the aircraft back to the moved flag, movement used, and air origin they had before that move, including a Combat Moves undo and a later Plot Course session that ends with no new steps. A local reload keeps movement that is still left, including after an undo, and that remainder matches the steps still in effect. A bomber that spent its whole budget cannot move after reload. A reload does not restore a fresh full allowance. A mixed group of bombers is limited by the one that has spent the most. Return to base in non-combat keeps aircraft that used Plot Course, shows the existing red skull on a flight home that crosses an enemy AA gun, and offers Plot Course so the route home can avoid it.

Reports 1580320920613158952, 1580321476639334544, 1580322432995295295, 1580322658040414240, 1580323918189691042, crusader_bastion, 9 Dec 2026. Item B also James t7699u. Approved under standing rule t7642u.

Receipt: `node tools/test-unified-81-reports.mjs`.

## 12.09.26 — Plot Course

Stamp `V2.81.57-unified.80`. Schema stays 12. In Combat Movement, a selection that includes a unit with more than 1 movement gets a Plot Course button. Each click on a territory the stack can enter next moves it one step through the existing move path. The pane shows how much movement is left, the map highlights those next territories and dims the rest, the territory the units are in is gold, and each step is numbered. The tally, End Plotting, and the undo log stay up after the first step and when movement remaining is 0. On a phone those controls sit in the bottom sheet, at least 44px, and touch pan still works. The undo list is newest first; choosing an older step undoes it and every later step of that chain. A reachable next territory with an enemy AA gun shows a red skull above the territory name and can still be entered. End Plotting leaves the moves in place, drops a 1-movement unit that never moved from the selection, clears empty air-origin entries, and returns the pane to the normal combat-move controls. A cascade undo writes the repaired moved flag and air origin into the autosave, so a reload cannot fly those bombers again. On a phone, End Plotting does not keep a selection of units that have left the land the sheet is showing, and Plot Course is not offered unless those units are still there and can move. Plotting itself is not saved.

Reports 1579199980902551594 and 1579200006907502623, crusader_bastion, approved under standing rule t7642u.

Receipt: `node tools/test-unified-80-plot-course.mjs`.

## 12.08.26 — sea retreat, AI log, Game Logs, turn-ping losses

Stamp `V2.81.57-unified.79`. Schema stays 12. Attacking ships retreat together into one adjacent sea zone that at least one attacking unit came from. A zone with hostile ships, an open battle, or a battle already resolved this phase is not a choice. No legal zone means no retreat. Aircraft stay and land in noncombat. Carriers and transports take their cargo. The same list is what an AI fleet uses when it retreats. AI purchases, moves, battles, placement, and phase changes are written to the on-screen log and kept off the synced game doc. The main menu Game Logs button shows the last five logs on this device, newest first. The Discord turn ping lists the recipient's unit and territory losses from the start of their previous turn, not only from the moment that turn ended.

Reports 1579028054871646209, 1577476067097317408, 1578191456546594867.

Receipt: `node tools/test-unified-79-reports.mjs`.

## 12.07.26 — modify starting units

Stamp `V2.81.57-unified.78`. Schema stays 12. The lobby control is an on/off toggle labelled Modify starting units, off by default. Off deals today's catalog army, 25 units, and Light or Heavy still scales that army. On opens one slider per catalog type, starting at those counts. A total of 0 disables Start and Ready and says to add at least one starting unit. Load and game sync clamp a zero total back to the catalog. With tactical bombers or mechanized infantry on, that unit gets its own slider, default 0, and the count adds to the total. With the option off, the slider is hidden and the count is 0. A saved lobby that only has the old single number still loads. The one infantry on each dealt territory, the capital factory, and the capital AA gun are unchanged. Pacific 1940 historical placements are unchanged.

Discord wish from robfox007, report 1577471816203501660, approved by the owner.

Receipt: `node tools/test-starting-unit-counts.mjs`.

## 11.26.26 — unified.70 garrison with an AA gun, test gate repaired

Stamp `V2.81.57-unified.70`. Schema stays 11. With garrisons on, a defender holding infantry, an AA gun and its garrison can pick the garrison by hand once the infantry is picked. The garrison rule waited for every other unit to be picked first, but an AA gun is never a casualty (unified.61), so the garrison could never be chosen and the defender could not finish assigning hits. A `V2.82-unified.69` doc is older than this tab and does not prompt. A `V2.82-unified.71` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.70`).

Test gate: 77 of 119 test files failed on unified.69, 70 of them only because they asserted the exact stamp of the release they shipped with. Those now assert that release or later (`tools/stamp-at-least.mjs`), and index.html checks compare with the current `GAME_VERSION`. The newest release test keeps the exact stamp. Four tests had outdated expectations (AA gun as a casualty, heavy bombers rolling one die in auto-resolve, the combat-screen stub, compat checks pinned to unified.40). `test-deploy-panel-fit` takes `CHROME_PATH`; its wheel cases are flaky headless. `test-map-registry` still fails: the live map links India and Kazakh S.S.R. but the converter does not (left from Afghanistan's split in unified.33). That is an adjacency call for the players, not changed here.

Open from Discord: the drag of unmoved units in a territory where others already moved (crusader_bastion, 1567680459700445325) is not in this release.

Receipt: `node tools/test-unified-70-reports.mjs`.

## 10.26.26 — unified.68 playtest round

Stamp `V2.81.57-unified.68`. Schema stays 11. The host can set, before start, naval units off, air units off, land-bridge blocking, a non-capital IPC, a capital IPC, capital factory output, purchased factory output, and a starting-unit count. Missing fields load today's game: naval and air on, blocking off, each territory's own IPC, capital income 10, capital factory 20, other factories 5, and the catalog starting rows. Those options save with the game. Joiners and the in-game rules list see them and cannot edit them. A number for starting units replaces each risk starting-row quantity and does not flatten Pacific 1940. Pacific still drops naval or air when that family is off. The Players pane and the purchase phase show the income Collect Income will add, from the same payout, with territory and continent lines. A territory captured this turn is in the end figure and out of the current figure. The first unsigned visit shows the existing email, signup, and phone sign-in, then the lobby. Play on this device opens the lobby, which still has Local Play and How to Play. A signed-in visit opens the lobby. Transports stay off the casualty list while another unit can take the hit, in manual selection, auto casualties, and AI resolution. An undefended transport is removed when an enemy unit can hit it. Auto-resolve uses the same jets, super submarine, and heavy bomber dice as the combat screen. Long Range Aircraft says fighters, bombers, and tactical bombers move 2 farther, which is what movement already does. A `V2.82-unified.67` doc is older than this tab and does not prompt. A `V2.82-unified.69` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.68`).

Discord #tactical-risk, 24 Oct 2026: pre-game options and an income calculator (robfox007, 1563644919766196347), sign-in before the lobby (robfox007, 1563650237573111851). Rules-vs-code from the .67 build: transport casualties, tech in auto-resolve, and the Long Range Aircraft line.

Receipt: `node tools/test-unified-68-reports.mjs`.

## 10.25.26 — unified.67 Discord asks

Stamp `V2.81.57-unified.67`. Schema stays 11. A turn ping can be a Discord DM to the player whose turn it is when `DISCORD_TURN_DM` is set. Otherwise the channel webhook is unchanged. A missing Discord user, a missing bot token, or a failed DM posts the channel ping instead. While units are dragged, a dashed yellow line with a black outline follows the movement route through each territory and disappears when the drag ends. A damaged factory's number is red. The RISK cash-in ladder is one count for every player. An old save with no shared count uses the sum of the per-player counts. The Players pane labels that row `RISK Tracker:`. The rules drop-down has the transport and unloading sentences Rob wrote, plus a section for each technology tree. A `V2.82-unified.66` doc is older than this tab and does not prompt. A `V2.82-unified.68` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.67`).

Discord #tactical-risk, 24 Oct 2026: turn ping as a DM (robfox007, 1563585786060738662), a drag path through the move (crusader_bastion, 1563592117736177806), factory damage in red (crusader_bastion, 1563589837850808424), one RISK ladder for the table (robfox007, 1563672562095886337), and rules text for transports, unloading, and technologies (robfox007, 1563676766369874043).

Receipt: `node tools/test-unified-67-reports.mjs`.

## 10.24.26 — unified.66 playtest round

Stamp `V2.81.57-unified.66`. Schema stays 11. A naval unit cannot be written onto land. A drag of a hull, a retreat, setup placement, mobilization, and purchase placement all refuse it. A save that already has a ship on land moves that ship to an adjacent friendly sea zone, or removes it when no friendly sea zone exists, and logs the repair. A destroyer cancels only the other side's submarine surprise strike. Six RISK cards with a legal set must be cashed before Purchase can end, including the AI. When more than one set is legal, the player picks the set. The Players tab shows the last RISK value and the next three under each player's cards, and each opponent's technologies. On the phone sheet one battle offers Resolve, the cash-in choices share one row, and the opponent technologies sit on one line under that track. A `V2.82-unified.65` doc is older than this tab and does not prompt. A `V2.82-unified.67` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.66`).

Discord #tactical-risk: a UK ship ended on Japan (crusader_bastion, 23 Oct), a submarine beside its own destroyer got no surprise strike in West Spain Sea Zone (crusader_bastion, 23 Oct), RISK cards at six must be cashed and the set chosen, with the cash-in timeline on the Players tab (robfox007, 21 Oct), and opponent technologies on that tab (robfox007, 21 Oct).

Receipt: `node tools/test-unified-66-reports.mjs`.

## 10.23.26 — unified.65 playtest round

Stamp `V2.81.57-unified.65`. Schema stays 11. AA fires once at the start of a battle, one die per attacking aircraft, and that die kills that aircraft. Auto-resolve and the combat screen use the same shot. AA is still never a casualty, and an AA-only defence still loses. Any number of loaded transports can move together and unload in one amphibious assault. Each transport selects on its own. Select all then a right-click moves the aircraft that can enter that hex. A sunk transport stays off the board across a save and a reload. The AI queues purchases and mobilizes sea units to a factory sea zone and land and air to a factory territory. The Players pane shows the income that turn will collect. A naval icon after a multi-space move is drawn inside the sea zone. A `V2.82-unified.64` doc is older than this tab and does not prompt. A `V2.82-unified.66` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.65`).

Discord #tactical-risk, 21 Oct 2026: AA fire assigned to the cheapest aircraft (1562545908762157116), amphibious assault capped at two transports (1562541966007205899, 1562557252169375836), transports linked in selection (1562544315740196916), Select all plus right-click did nothing for bombers (1562531583351853117), a sunk transport came back (1562542047666249920), the AI placed units onto transports (1562543143633551463), bots showed zero income (1562546278796230806), and a battleship icon disappeared after a two-space move (1562607088117620910).

Receipt: `node tools/test-unified-65-reports.mjs`.

## 10.21.26 — unified.64 wishlist

Stamp `V2.81.57-unified.64`. Schema stays 11. Mobilize has one Select all button. It marks every pending purchase the chosen factory or sea zone can still place, and Confirm deploys that selection. A fighter, bomber, or tactical bomber listed or selected during movement shows how many moves it has left. A factory with damage shows that number on its icon. An undamaged factory does not. A `V2.82-unified.63` doc is older than this tab and does not prompt. A `V2.82-unified.65` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.64`).

Rob (robfox007): Select all for mobilization (25 Sep), remaining fighter movement (27 Sep), and the factory damage number on the icon (30 Sep).

Receipt: `node tools/test-unified-64-wishlist.mjs`.

## 10.21.26 — unified.63 AI handoff and battle choice

Stamp `V2.81.57-unified.63`. Schema stays 11. An easy AI sea battle that neither side can damage (sub versus sub, or a fighter and a sub versus a lone sub) now ends with the units still in the zone, and the AI turn always hands off. A thrown phase does the same. Setup no longer stops on the first naval unit when that sea is enemy-occupied and land is still in the pool. Several queued battles stay on the list until the player picks one. Resolve opens a battle only when it is the only one. A grouped carrier keeps its fighter when it moves, and peeling that hull onto its own id keeps the fighter too. A rejected End Turn save, through the real sync push, restores the seat and shows Retry. Subs versus aircraft, the lobby list control, an empty carrier in a drag-selected fleet, a second land move after an amphibious landing, the sub first-strike button with no naval target, and an island capital's naval purchase were already behaving. A `V2.82-unified.62` doc is older than this tab and does not prompt. A `V2.82-unified.64` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.63`).

Discord #tactical-risk, 22 Sep–5 Oct: AI turn hang with no turn ping, subs versus air, List and Unlist together, empty carriers in a fleet drag, battle order, a second move after an amphibious load, a fighter missing from its carrier, first strike with no naval enemy, and island capitals buying no navy.

## 10.21.26 — unified.62 purchase cap and casualty colours

Stamp `V2.81.57-unified.62`. Schema stays 11. A purchase cannot exceed the placement room of factories held at the start of the turn, and the buy row shows that max. Two enemy factions' ships of the same type are separate casualty rows, each in that faction's colour, and a hit on one does not remove the other. A second strategic bombing raid, mobilization undo, an air attack out of Persia while infantry stay, the casualty remainder line, a retreating bomber sent home, AA guns moving only in non-combat, and a turn ping that lists 4 tanks lost were already behaving on unified.61. A `V2.82-unified.61` doc is older than this tab and does not prompt. A `V2.82-unified.63` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.62`).

Discord #tactical-risk, 27 Sep–3 Oct: strategic bombing once, uncapped purchases, mobilization undo, Persia air, casualty report, retreating bombers, AA guns attacking, phantom ships and battleship colour, and a turn ping that dropped 4 tanks.

## 10.21.26 — unified.61 AA once, battleship hits, turn save

Stamp `V2.81.57-unified.61`. Schema stays 11. AA fires once at the start of each battle, in auto-resolved and manual combat, including a later separate attack into the same territory. An AA gun is never a casualty. If only the gun remains, a land attacker captures by the normal rule and air-only does not. An undamaged battleship needs two assigned hits before it can be sunk. A failed End Turn save stays on the current player and shows Retry. A `V2.82-unified.60` doc is older than this tab and does not prompt. A `V2.82-unified.62` doc does. Game docs write `clientVersion` through `compatClientVersion` (`V2.82-unified.61`).

## 10.4.26 — unified.60 AA guns keep firing

Stamp `V2.81.57-unified.60`. Schema stays 11. Auto-resolved land combat fires AA at the start of every round of that battle, including a later round after the gun already fired. One die per attacking aircraft still in the battle, cheapest aircraft removed. Classic hits on 1. Wasserfall hits on 2 or less after that research. The manual combat screen still opens AA once, when the battle starts. Factory AA is unchanged. A new Conduct Combat phase still clears a leftover round count so shore bombardment stays first-round only. A `V2.82-unified.59` doc is older than this tab and does not prompt. A `V2.82-unified.61` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.60`).

Bastion, Discord #tactical-risk-bug-report (1556023650983878771): AA guns appeared to stop working after a certain number of combat phases, at least in single player and possibly in multiplayer.

## 10.3.26 — unified.59 Return to base in non-combat

Stamp `V2.81.57-unified.59`. Schema stays 11. During non-combat, Classic solo and Classic multiplayer show Return to base when the current human has airborne aircraft that can still reach their recorded origin. One click sends those planes home under the same landing rules as a manual non-combat move. Planes that cannot legally reach that origin stay put. Pacific post-combat Return to base is unchanged. A `V2.82-unified.58` doc is older than this tab and does not prompt. A `V2.82-unified.60` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.59`).

Bastion, Discord #tactical-risk-bug-report (1556062455627522059): single player had no way to send every airplane back to its origin.

## 10.3.26 — unified.57 air-only victory copy

Stamp `V2.81.57-unified.57`. Schema stays 11. When an attack clears the enemy and only aircraft remain, the combat result says "Victory - but the territory remains under their control." A win that still has a land unit, or a sea unit in a sea zone, keeps the capture line. Ownership rules are unchanged. A `V2.82-unified.56` doc is older than this tab and does not prompt. A `V2.82-unified.58` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.57`).

Bastion, Discord #tactical-risk-bug-report (1556023491898253363): wiping a territory with only aircraft left is a victory, and the territory stays with the defender. The result must not read as if the attacker took it.

## 10.3.26 — unified.56 victory button label

Stamp `V2.81.57-unified.56`. Schema stays 11. The victory overlay button says Quit game. It still reloads, which returns to the main menu. Solo and multiplayer share that overlay. A `V2.82-unified.55` doc is older than this tab and does not prompt. A `V2.82-unified.57` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.56`).

Bastion, Discord #tactical-risk-bug-report (1556024894607724686): the victory button said New Game and then sent the player to the main menu.

## 10.3.26 — unified.55 AI specialization

Stamp `V2.81.57-unified.55`. Schema stays 11. Each AI seat has a specialization beside difficulty. The default is General, which is today's AI. Admiral, Infantry Man, Blitzkrieg, Logistics Officer, and Bombadere are always listed. Rico is listed only while the host Nukes option is on. That option defaults off, does nothing to combat, and a save or lobby that omits it loads off. A missing specialization loads as General. A `V2.82-unified.54` doc is older than this tab and does not prompt. A `V2.82-unified.56` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.55`).

Bastion, Discord (1555818805672943649, 1555818902859161723): a second per-AI option that changes flavor. Nukes lobby stub (1555818624982450218) is only the Rico gate.

## 10.3.26 — unified.54 Wasserfall

Stamp `V2.81.57-unified.54`. Schema stays 11. Expanded tech adds Wasserfall beside Radio Deception Networks. Classic research is unchanged. After Wasserfall is researched, that player's AA guns hit on 2 or less. Without the tech they still hit on 1. Attack values are unchanged. A `V2.82-unified.53` doc is older than this tab and does not prompt. A `V2.82-unified.55` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.54`).

Bastion, Discord (1555810178513772555): one expanded technology, Wasserfall. AA guns become guided missile batteries and defend at 2.

## 10.3.26 — unified.53 Radio Deception Networks

Stamp `V2.81.57-unified.53`. Schema stays 11. The host lobby option `techSet` defaults to classic. Expanded tech adds one researchable technology, Radio Deception Networks, on the existing Develop Technology list. A save that omits `techSet` or `radioDeception` loads as classic with no placement. A `V2.82-unified.52` doc is older than this tab and does not prompt. A `V2.82-unified.54` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.53`).

Bastion, Discord #tactical-risk-bug-report (1555803528575066203): lobby options can select Classic tech or Expanded tech. Classic is today's research list. Expanded adds Radio Deception Networks. After it is researched, that player places one mark on a territory they control, then either hides up to two real units there from unfriendly players, or shows up to two illusory land units. Illusions do not move, attack, or defend. The mark, the hidden units, and the illusions are grey for the owner and allies, and drawn apart from the real stacks. Enemies do not see the hidden units or the mark. Enemies see illusions as ordinary units. The placement ends when it is turned off, replaced, or the territory is lost.

## 10.3.26 — unified.52 leaderboards

Stamp `V2.81.57-unified.52`. Schema stays 11. Scores are not in the game-state save. A `V2.82-unified.51` doc is older than this tab and does not prompt. A `V2.82-unified.53` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.52`).

Bastion, Discord #tactical-risk-bug-report (1555796100449829005): the main menu has a fourth option, Leaderboards. Each participating player is listed with wins, losses, and games played for Classic and Pacific, Local and Online. Preferences, opened from that board, has two controls: don't participate, and reset my scores. A signed-in human seat is written to `leaderboards/{uid}` when a game actually ends. Unsigned solo stays on this device. Hotseat without an account is not scored. Firestore rules for that collection are in the repo and are not deployed from this branch.

## 10.3.26 — unified.51 capital rectangle marker

Stamp `V2.81.57-unified.51`. Schema stays 11. A `V2.82-unified.50` doc is older than this tab and does not prompt. A `V2.82-unified.52` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.51`).

Bastion, Discord #tactical-risk (1555787982366056479): capital markers are a horizontal faction-colored rectangle with the existing circular faction flag centered on it. Classic and Pacific use the same marker. The five-point capital star is gone. Pacific victory-city stars are unchanged.

## 10.3.26 — unified.50 revised Extra Pacific bridges

Stamp `V2.81.57-unified.50`. Schema stays 11. The flag is still the optional `gameOptions.extraPacificBridges` field. A save that omits it loads off. A `V2.82-unified.49` doc is older than this tab and does not prompt. A `V2.82-unified.51` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.50`).

Rob (Discord #tactical-risk-bug-report, 1555725184403505244) and Bastion (1555768793136111677), 2–3 Oct 2026: the optional Classic set changes. Pacific's fourteen land links stay as they are. The original Classic land bridges stay as they are. The lobby option stays off unless the host turns it on, and it stays separate from Land bridges.

Removed: Philippines–New Guinea, Hawaiian Islands–Mexico.
Added: New Guinea–Solomon Islands, Borneo Celebes–New Guinea, West US–Hawaiian Islands, Australia–New Guinea, Japan–Okinawa.
Kept: Philippines–Caroline Islands, Philippines–French Indo China, Wake Island–Hawaiian Islands, Hawaiian Islands–Midway, Wake Island–Okinawa, Wake Island–Caroline Islands, Philippines–Okinawa, Borneo Celebes–Philippines, West US–Midway.
Every named territory is on Classic. West US, Australia, Japan, Okinawa, Borneo Celebes, Solomon Islands, and New Guinea are the territory data names.

## 10.3.26 — unified.49 Classic air lands in non-combat

Stamp `V2.81.57-unified.49`. Schema stays 11. A `V2.82-unified.48` doc is older than this tab and does not prompt. A `V2.82-unified.50` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.49`).

Robfox007, Discord message 1555703771714297999, 3:11pm PT on 2 Oct 2026: on Classic desktop, air that still needs a landing spot stays in the air when combat ends and lands during non-combat movement. A plane that cannot legally land by the end of non-combat is still lost. Pacific still chooses that landing when the battle ends. Combat dice, movement range, and who can be attacked are unchanged.

## 10.3.26 — unified.48 garrison with the capital

Stamp `V2.81.57-unified.48`. Schema stays 11. A `V2.82-unified.47` doc is older than this tab and does not prompt. A `V2.82-unified.49` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.48`).

Bastion, Discord #tactical-risk (1555744723707363399, then correction 1555745299954278526): with Garrisons on, each power's garrison is placed on that power's capital as soon as that capital is placed. It is not held until the initial deployment phase ends. The other power is still placing a capital, and that power's starting units are still in the tray. With Garrisons off, placing a capital still adds no garrison.

## 10.3.26 — unified.47 home screen painting

Stamp `V2.81.57-unified.47`. Schema stays 11. A `V2.82-unified.46` doc is older than this tab and does not prompt. A `V2.82-unified.48` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.47`).

The picture on the left of the first screen, on a window wider than 900px, is the newer supplied painting. Tactical Risk and Grand Strategy sit above five uniformed figures around a map, with ships and planes. The menu stays on the right. The splash still uses the existing cover fit. A window 900px or narrower still hides that half so the menu fits. The file is the supplied image, byte for byte.

## 10.3.26 — unified.46 deploy-max right pane

Stamp `V2.81.57-unified.46`. Schema stays 11. A `V2.82-unified.45` doc is older than this tab and does not prompt. A `V2.82-unified.47` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.46`).

Bastion, Discord #tactical-risk-bug-report (1555737605272772619, 2 Oct 2026): during deployment, once the player has placed every unit they can this phase, the right pane was still listing the full unit roster. It now shows the existing undo control and "You have reached the maximum number of deployable units for this phase. Undo or pass the phase." Undo that drops them under the cap brings the roster back. Purchase undo, air landing, and the End Phase bar are unchanged.

## 10.3.26 — unified.45 four AI levels

Stamp `V2.81.57-unified.45`. Schema stays 11. A `V2.82-unified.44` doc is older than this tab and does not prompt. A `V2.82-unified.46` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.45`).

Each AI seat in Local Play and in the online Add AI dialog can be Easier, Medium, Harder, or Hardest. Medium is the default. A human seat has no AI level. A save that stored easy, medium, or hard still loads: easy is Easier, medium is Medium, hard is Harder. The live turn is still `aiController`. Easier attacks less and buys more infantry than Hardest. Hardest is the only level that may take a bad trade, and only when that capture wins: a Classic capital, or a Pacific city that closes the Pacific check.

## 10.3.26 — unified.44 optional garrisons

Stamp `V2.81.57-unified.44`. Schema stays 11. The flag is `gameOptions.garrisons`. A save that omits it loads off. A `V2.82-unified.43` doc is older than this tab and does not prompt. A `V2.82-unified.45` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.44`).

Bastion, Discord #tactical-risk-bug-report (1555726401116835861, 1555727058678845601, 1555728185281347585): a lobby option, off until the host turns it on, places one garrison on each power's original capital. It cannot move or be purchased. It only defends, at infantry defense (2). In combat it is lost only after every other unit on that territory is gone. If the original owner still holds that original capital at the end of their turn and the garrison is missing, it comes back for free. A captured capital does not grow one.

## 10.2.26 — unified.43 Develop Technology button

Stamp `V2.81.57-unified.43`. Schema stays 11. A `V2.82-unified.42` doc is older than this tab and does not prompt. A `V2.82-unified.44` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.43`).

Rob (Discord, 2 Oct 2026, 3:06pm PT): the Classic desktop green button at the bottom of the side panel, in Develop Technology, said Develop technology. It now says End Phase - Develop Technology. Phone and tablet keep Develop technology. Other phase buttons are unchanged.

## 10.2.26 — unified.42 corrected Extra Pacific bridges

Stamp `V2.81.57-unified.42`. Schema stays 11. The flag is still the optional `gameOptions.extraPacificBridges` field. A save that omits it loads off. A `V2.82-unified.41` doc is older than this tab and does not prompt. A `V2.82-unified.43` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.42`).

Rob (Discord, 2 Oct 2026) corrected the optional Classic set. Pacific's fourteen land links stay as they are. The original Classic land bridges stay as they are. The lobby option stays off unless the host turns it on, and it stays separate from Land bridges.

Removed: Japan–Midway, Philippines–Solomon Islands.
Added: Wake Island–Okinawa, Wake Island–Caroline Islands, Philippines–Okinawa, Borneo Celebes–Philippines, West US–Midway.
Kept: Philippines–Caroline Islands, Philippines–New Guinea, Philippines–French Indo China, Wake Island–Hawaiian Islands, Hawaiian Islands–Midway, Hawaiian Islands–Mexico.
None skipped. Every named territory is on Classic. West US is the territory's data name. East US is not a second coast link. Pacific-only names (Iwo Jima, Queensland, New Britain, Western United States) are not borrowed onto Classic.

## 10.2.26 — unified.40 seven-seat Add AI

Stamp `V2.81.57-unified.40`. Schema stays 11. A `V2.82-unified.39` doc is older than this tab and does not prompt. A `V2.82-unified.41` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.40`).

Rob (robfox007), 2 Oct 2026, 10:19am PT, in #tactical-risk: a 7-seat game cannot be filled with enemy AI. Add AI Player listed only Russians, Germans, British, Japanese, and Americans, each marked Taken, and Add AI could not seat anyone else. Chinese and ANZAC were already the sixth and seventh Classic powers. The dialog was still using a five-seat cap, so those two never appeared. A 6-seat table now offers Chinese. A 7-seat table also offers ANZAC. A 5-seat table stays the original five. Pacific stays its own five.

## 10.2.26 — unified.39 optional Classic extra Pacific bridges

Stamp `V2.81.57-unified.39`. Schema stays 11. The flag is an optional field inside the existing `gameOptions` object. A save that omits it loads off. A `V2.82-unified.38` doc is older than this tab and does not prompt. A `V2.82-unified.40` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.39`).

Rob (robfox007), 2 Oct 2026 2:06pm PT, Discord 1555687556874510429: the fourteen Pacific land bridges as an optional Classic rule. Lobby name is Extra Pacific bridges. It is off unless the host turns it on. Land bridges is unchanged. Pacific's own links are unchanged. Classic movement is unchanged while the option is off. While it is on, Classic land movement can step a Pacific pair only when both territories exist on Classic, one step, the same as the existing bridges.

Classic pairs added: Japan–Midway, Philippines–Caroline Islands, Philippines–Solomon Islands, Philippines–New Guinea, Philippines–French Indo China, Wake Island–Hawaiian Islands, Hawaiian Islands–Midway, Hawaiian Islands–Mexico.

Left out because the territory is not on Classic: Japan–Iwo Jima, Iwo Jima–Wake Island, Iwo Jima–Philippines (Iwo Jima), Solomon Islands–Queensland (Queensland), Solomon Islands–New Britain (New Britain), Wake Island–Western United States (Western United States). West US is not used as a stand-in.

## 10.2.26 — unified.33 turn ping lists both sides

Stamp `V2.81.57-unified.33`. Schema stays 11. A `V2.82-unified.32` doc is older than this tab and does not prompt. A `V2.82-unified.34` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.33`).

Rob, 30 Sep 2026 (Discord 1554948495603924993): a turn ping for a fight the recipient was in lists both sides' unit losses, the place, and who inflicted each loss. Combats that seat was not in still drop. Territories the recipient took still stay out. Quiet turns still send both empty lines. The header, the mention, and whether a ping is sent are unchanged.

## 9.30.26 — unified.32 green advances, blue confirms

Stamp `V2.81.57-unified.32`. Schema stays 11. A `V2.82-unified.31` doc is older than this tab and does not prompt. A `V2.82-unified.33` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.32`).

Robert, 29 Sep 2026: the large green bottom control only advances the phase. A smaller blue button confirms Move, Attack, Capital, Deploy, Mobilize, Purchase, air landing, and tech, and only while that confirm is available. Green stays on screen beside it. Unresolved combat, unplaced purchases, and unnamed air landings leave green disabled. Air landing confirm is the blue button; End Phase advances only after those landings are confirmed. Undo is unchanged.

James: Classic can seat the seven powers that already have flags. The cap choices are 2 through 7. The default stays 5, and a 5-player Classic game keeps today's owners, including China American and Australia and New Zealand British. Six seats add Chinese on China only (printed IPC 1). Seven also seat ANZAC on Australia and New Zealand only (printed IPC 1 + 1). Pacific stays its five powers. Schema stays 11.

Robert, 29 Sep 2026: the strategic-bombing damage number sits in the upper left of the factory icon. The separate square beside the factory is gone. Raid rules, the damage cap, repair, and placement are unchanged.

## 9.29.26 — unified.31 restores the in-game panel

Stamp `V2.81.57-unified.31`. Schema stays 11. A `V2.82-unified.30` doc is older than this tab and does not prompt. A `V2.82-unified.32` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.31`).

9.29.26 unified.31 restores the in-game Actions / Players / Territory / Log panel to the pre-.29 layout because the action buttons were broken. The last working panel is `9a33af38` (unified.28). The `.29` `player-panel--capital-clear` overlay and the `.30` fixed-height float (`top: 84px`, 420px cap) are gone. Speed fix, New Local Game, confirm line, and top bar stay.

## 9.29.26 — unified.30 in-game menu

Stamp `V2.81.57-unified.30`. Schema stays 11. A `V2.82-unified.29` doc is older than this tab and does not prompt. A `V2.82-unified.31` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.30`).

James, on the live in-game menu. The softer rounded corners and the floating panel stay. Three fixes:

The open menu sits under the one-row top bar, so round, phase, whose turn, and money stay visible and tappable. The panel opens at its final height. It does not open as an empty frame and then grow. Actions, Players, Territory, and Log use that same height, so switching menus does not resize the panel or jump the map.

New Local Game, the one-line confirm, and the one-row top bar are unchanged.

## 9.29.26 — unified.29 local setup, confirm line, top bar

Stamp `V2.81.57-unified.29`. Schema stays 11. A `V2.82-unified.28` doc is older than this tab and does not prompt. A `V2.82-unified.30` doc does. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.29`). Rebased onto `9a33af38` (unified.28). The speed fix stays: boot does not load map tiles, a game loads only its own map, and the outline cache is kept for the board already built.

James: execute, no mockup. Three screens only.

New Local Game keeps the painted cover as a quiet backdrop. One short column lists the powers, Human or AI (Easy, Medium, and Hard stay on that control), a name, a color, and Start. Territories, starting IPCs, units per round, starting army, tech, map, land bridges, tactical bombers, teams, and max players sit behind one More control. "Standard rules" is that control's summary, once. Sign-in and the online lobby options card are unchanged.

Place Capital uses one confirm line on the bottom edge of the screen. The full land name stays on that line. The side panel does not cover the map; Actions, Players, Territory, and Log stay a corner cluster. The same confirm control is one full line on the bottom edge anywhere it is shared. Purchase, combat, noncombat, and Mobilize steps are not redesigned.

The top bar is one row: round, phase (the phase prompt when that step has one), whose turn, and the money. The power chips and the turn-order flag pair are gone. When the confirm line already names the land, the "Click landed" strip is not shown. A last-action line appears only for a real log entry, and it does not repeat the phase.

`firestore.rules`, `src/map/camera.js`, `src/map/mapRenderer.js`, and `src/ui/minimap.js` stay byte-identical to unified.28. No merge, no deploy, no Discord post.

## 9.29.26 — unified.28 pan and load

Stamp `V2.81.57-unified.28`. Schema stays 11. A `V2.82-unified.27` doc is older than this tab and does not prompt. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.28`).

James: pan and load on the unified.21 through unified.26 chain were too slow. unified.27 (desktop stays on the main menu) stays.

The last clean pan and load treated here is `V2.81.57-unified.20.2` (`7ca3956`), the commit before that chain.

On .27, before any game, boot requested 225 map images: 112 Classic base, 112 Classic relief, and smallMap. The main menu now requests 1 map image, the minimap `smallMap.jpeg`. Classic base, Classic relief, and Pacific tiles stay at 0 until a game starts, and that game loads only its own map. Classic is still the eager 14×8 grid. Pacific is still lazy.

A redraw inside `render` in `src/main.js` was about 420ms on this machine before the fix (the .27 note recorded about 17ms). `useMap` called `setBoard`, which cleared the outline cache and did not keep the rebuilt edges, so every pan frame recomputed multi-polygon outlines. The cache stays when the board is the one already built, and a new board (Pacific) builds it once. The same headless drag now paints in about 4.6ms, in the same band as unified.20.2 on this machine (about 4.8ms).

`firestore.rules`, `src/map/camera.js`, `src/map/mapRenderer.js`, and `src/ui/minimap.js` are unchanged. Phone polish, Pacific IPC setup, the China continent bonus, and the tactical-bomber option are unchanged.

`node tools/test-*.mjs` passed. Classic and Pacific both still start.

---

## 9.29.26 — unified.27 desktop stays on the main menu

Stamp `V2.81.57-unified.27`. Schema stays 11. A `V2.82-unified.26` doc is older than this tab and does not prompt. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.27`).

Rob, 12:31pm PT 29 Sep: after sign-in, a remembered started game auto-opened the map. Desktop players have several games, so a match should start only when they choose it. Viewport width >= 1024 no longer auto-resumes `lastMatch.gameId` on boot or on cold Play Online. 820 and 390 still do. My Games, an Open Games row, and Join by Code are unchanged. `lastMatch` is not cleared when auto-resume is skipped.

Slow load and slow pan/zoom on .26 were measured in headless Chrome against a local boot. Menu first contentful paint was 40ms and the menu logo was up at about 0.8s. Before any game opened, the boot made 342 requests and no Firestore read: 106 scripts, 4 Firebase SDK calls, 4 JSON files, and 225 map images. A local pan frame was about 17ms, spent in `render` in `src/main.js`, which draws through the barred map files. Left unfixed.

Kazakh outline: Rob confirmed the line is gone. Not a bug. Untouched.

---

## 9.29.26 — unified.26 Pacific phone uses the Classic sheet

Stamp `V2.81.57-unified.26`. Schema stays 11. A `V2.82-unified.25` doc is older than this tab and does not prompt. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.26`).

James, 6:14am PT 29 Sep, on the live Pacific map: mobile touch scroll was not as clean as Classic, and menus overlapped in setup and during play.

Pacific phone sheets are taller than the Classic capital peek. The shared zoom offset (88px) sat inside the tray, and the peek does not take hits, so + / − / Fit were under the dice row and the phase button. The setup sheet used an 84px bottom margin, and the sticky Start footer covered Done. Phone Fit also ran the Classic wrap shift on a map that does not wrap, so a cluster could be framed on the wrong copy and a one-finger drag fought the clamp.

Pacific now sets `html.map-pacific`. Zoom sits above the live tray height. The options card clears the Start footer. Lists keep `touch-action: pan-y`. Fit skips the wrap shift while `SCROLL_WRAP_X` is off. Classic does not get the class, and the 88px zoom offset is unchanged. `firestore.rules`, `src/map/camera.js`, `src/map/mapRenderer.js`, and `src/ui/minimap.js` are unchanged.

---

## 9.29.26 — unified.25 tactical bombers for the AI and the setup tray

Stamp `V2.81.57-unified.25`. Schema stays 11. A `V2.82-unified.24` doc is older than this tab and does not prompt. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.25`).

The host option "Tactical bombers" stays default off. With it off, AI purchases and the `Math.random` sequence in that path match unified.24, and starting trays match `RISK_STARTING_UNITS`. The unit is still not in that default list (V2.81.36).

With it on, the AI buys at most one tactical bomber in a purchase, and only when it already has a fighter or a tank to pair with (on the board, on a carrier, or loaded on a transport), or when this same purchase just bought one. The buy sits next to that fighter or tank in the existing priority list. An island capital with no partner does not buy one. It spends only IPCs it still has.

With it on, each seated power gets one tactical bomber in the setup tray for Random deal and Territory draft, on Classic and on Pacific. Nothing is pre-placed. Light and heavy armies still add one, not a scaled count. A power that is not in the game, including Neutral, gets none. The tray can be placed on owned land the same way as the other starting aircraft. A save mid-setup reloads with that bomber still placeable, and finishing placement empties the tray and advances to Develop Tech.

Left out, because there is no placement tray and this build does not add a setup phase: Pacific 1940 (historical placements stay as they are; off still turns those bombers into fighters) and the retired Classic 1942 init (`initGame('classic')`, which the live lobby does not start).

`node tools/test-tacbomber-ai-buy.mjs` and `node tools/test-tacbomber-setup.mjs` passed. The full `tools/test-*.mjs` suite passed except the known `tools/test-lobby-nav.mjs` failure `boot auto-resume is gameId-only`. Stamp checks that match `index.html` with escaped dots were bumped with the other stamp assertions. AI runs with the option on, delays removed in the runner only: Classic random seed 2, three easy games to round 11, steps 331, 318, and 326, no stalls, no errors, tactical bombers bought 1, 1, and 3. Pacific 1940 unseeded, three easy games to round 11, no stalls, no errors. A confirmation run bought 33, 33, and 31 (steps 229, 225, 221). An earlier unseeded run bought 34, 33, and 33 (steps 233, 230, 229). A Classic setup stall on occupied seas, and a combat that never leaves the queue, also happen with the option off.

---

## 9.29.26 — unified.24 Pacific 1940

Stamp `V2.81.57-unified.24`. Schema stays 11. A `V2.82-unified.23` doc is older than this tab and does not prompt. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.24`).

Pacific is in the Map picker. `mapId` is `pacific` on saves, dice batches, and phase snapshots. A save with no mapId still loads as classic. `firestore.rules` is unchanged. `data/territories.json` and `data/continents.json` are unchanged.

Russians stay Neutral (`PACIFIC_RUSSIAN_LAND` in `tools/map-convert/pacific.mjs`). Folding Soviet Far East into China raises Chinese income from 21 to 65. Himalayas has no connections. Victory cities are checked at the end of a full round. The phone HUD shows `VC n/8`. Stars are drawn on the eight cities.

390 phone profile, coarse pointer: no horizontal overflow. Classic fetches the eager 14×8 png grid (base 840,448 bytes, relief 2,979,355 bytes, small map 34,565 bytes). First contentful paint was 36ms and the renderer reported 112 base and 112 relief tiles. Pacific Fit uses the same phone rule that skips baked art below zoom 0.85, so the opening view is the small map (19,205 bytes) plus territory fills. Relief stays off (`reliefPhone: false`). The webp grid is 195 tiles, 204,900 bytes, which is under 1.2× the Classic phone fetch even if every base tile loads. Zooming in loads those tiles lazily. Desktop at 1280 showed the map, the side panel, and `VC 2/8`.

Three easy AI games of Pacific 1940 ran 10 rounds each (they stopped at the start of round 11). Steps 235, 225, and 226. No stalls, no errors, no winner. Times were 445ms, 290ms, and 270ms with delays removed in the runner only.

`node tools/test-pacific.mjs` passed. The full `tools/test-*.mjs` suite passed except the known `tools/test-lobby-nav.mjs` failure `boot auto-resume is gameId-only`.

---

## 9.29.26 — unified.23 multi-map plumbing

Stamp `V2.81.57-unified.23`. Schema stays 11. A `V2.82-unified.22` doc is older than this tab and does not prompt. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.23`).

James approved Tier A on 28 Sep (via Arc). This build is A1 only: the app can record which map a game uses, and Classic play does not change. Pacific data is not in this build. The setup row is labeled Map. It offers Classic. `?maps=all` also lists Pacific, and that option cannot be selected.

A save or doc with no mapId loads as classic. An id this build does not know refuses to join or load and uses the existing refresh banner: "This game uses a map your version doesn't have. Refresh to update." `firestore.rules` is unchanged. A dice batch may include `mapId`; the rules already allow extra fields on `diceBatches`. A phase snapshot may include `mapId` outside the checksum; the snapshot rules already allow extra fields. Old snapshots omit it.

The Classic converter reads the post-K1 `map/polygons.txt`. Kazakh S.S.R. stays a 411-point ring. Converter output matches `data/territories.json` and `data/continents.json`.

Rebased onto `642985aca046b2b0845d242598cd14bc5932e10e` (unified.22). Strategic bombing, the Anniversary transport and retreat-air rules, phase snapshots, the IPC and unit ledger, the audit, and Past battles stay in place.

Checked the Map row in local setup at 1280, 1024, 820, and 390 before this rebase. No horizontal scroll. The start control stays on screen (50px tall at 390). The select is 44px at 820 and 390. `?maps=all` lists Pacific disabled. Online create uses the same options panel and sits behind sign-in, so that form was not opened in the browser. No new colors.

Receipt: `node tools/test-map-registry.mjs` and the full `tools/test-*.mjs` suite. `tools/test-lobby-nav.mjs` still fails `boot auto-resume is gameId-only`, which was already failing before this build.

---

## 9.29.26 — unified.22 phase snapshots, ledgers, audit, past battles

Stamp `V2.81.57-unified.22`. Schema stays 11. A `V2.82-unified.21` doc is older than this tab and does not prompt. Game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.22`).

Each phase writes an append-only checkpoint at `games/{id}/snapshots/{turn}-{phase}-{seq}` with units, player state, IPCs, a sha256 checksum, and the display client version. A failed write retries, then shows "Could not save the phase snapshot." Purchase, income, capture plunder, raids, repair, and cards record `ipcBefore` and `ipcAfter` per player. Unit creates, destroys, and moves on those events carry ledger ids. `node tools/audit-game.mjs <gameId>` replays the ledger against the checkpoints and reports IPC mismatches, unit-count drift, and vanished units. Past battles is a read-only list of territory, round, and attacker and defender dice.

`firestore.rules` allows members to create snapshots and denies update and delete. Rules are not deployed from this branch.

---

## 9.29.26 — unified.21 strategic bombing raids, rebased on unified.20.2

Stamp `V2.81.57-unified.21`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.21`). Old saves omit `factoryDamage` and load as 0. A non-empty damage map and `raidQueue` ride the existing schema-11 snapshot, including online sync. A `V2.82-unified.20.2` doc is older than this tab.

James approved this (via Arc, 28 Sep 3:39pm PT). Rules are Rob's, `#tactical-risk` `1554257598289551361`. Only strategic bombers raid. Tactical bombers and fighters do not raid and do not escort. Escorts and interceptors are not in this build. A raid is its own battle: the same territory can also have a normal combat, resolved separately. The AI does not raid. It always takes the normal attack, and it never sees the prompt. Fighters that moved in as a normal attack still fight each other in that battle. The submarine and air rules from unified.20.2 still apply there: a sub fires once per round, subs and air do not hit each other without a destroyer, air-only versus sub-only submerges the subs, and lone transports are removed with no dice. Raiding bombers are left out of that battle.

During Combat Move, a human strategic bomber entering an enemy factory is asked "Normal attack or strategic bombing raid?" Cancel leaves the bomber where it was. Choosing a raid puts those bombers on their own stack. Factory AA fires once per bomber and hits on a 1. Each survivor rolls 1 die, or 2 if that power has Heavy Bombers. The total is damage. Damage is capped at twice the factory's output. Output here is the existing placement capacity: 20 on that power's capital factory, 5 on any other. Rob's example is a factory that places 20 with 17 damage, which places 3. Excess over the cap is not applied. Captured factories keep the damage number. The new owner's placeable amount uses their own output, so a captured capital is a 5-output factory minus the damage it already has.

A damaged factory places that undamaged amount in mobilize, for humans and the AI. The mobilize row shows `used/limit can place · N damage` when the factory is damaged. Purchase can repair at 1 IPC per point, owner only, one point at a time. The AI repairs only when every factory it can use would place nothing. It then spends the fewest IPCs that reopen one slot on the cheapest blocked factory, and buys with what is left. If any factory can still place, it does not repair.

The damage number is a chip on the unit overlay, next to the stack, including when unit icons are hidden at low zoom. The territory tooltip says the damage and how many units the factory can place. Raiding bombers fight in no other combat that turn. The `raided` flag clears when that power's turn ends, so the bomber can fight again next turn. Leaving combat does not fly them home. Non-Combat Move clears their moved flag so they can fly home with the movement left after the flight to the factory (total move minus the distance already flown). A fresh full air move is not granted. If they are still not on land that was friendly at the start of the turn, the existing end-of-NCM warning and destruction apply. That check still counts carrier room for fighters and tactical bombers. A bomber does not use that room.

A raid writes a combat event. The payload fields are `territory`, `attackerOwner`, `damageDealt`, `victimIpcsBefore`, and `victimIpcsAfter`. A repair writes a purchase event with `territory`, `repairSpend`, `ipcsBefore`, and `ipcsAfter`. Those fields are additive. The raid does not change the victim's IPC total; both IPC numbers are the balance at the moment of the raid. Repair is what spends IPCs.

Receipt: `node tools/test-strategic-bombing.mjs`.

Rob, `#tactical-risk`, 29 Sep 6:52–6:54pm PT, standard Anniversary. A transport is not a casualty while a unit the enemy can hit is still in the battle. The human picker hides it on desktop and phone, and `applyCasualtySelection` ignores that pick. A submarine facing only aircraft, with no enemy destroyer, cannot be hit, so it does not protect transports: they are destroyed with no dice and the submarine submerges. If a destroyer or another sea unit can hit the submarine, the submarine shields the transports and normal combat applies. Lone transports are still removed with no dice when the enemy can hit them. Ships and land units still retreat to one territory. Each retreating aircraft uses its remaining movement and the existing landing picker. The AI lands that aircraft on the closest friendly land, or a carrier when that is the legal option. Nothing in range is parked for the end-of-NCM check. A tank blitz through an empty enemy land territory captures it, including its IPC income, and the move undoes. A territory with any enemy unit, including an AA gun or a factory, blocks the blitz. Infantry and artillery cannot blitz. A blitz cannot cross a sea zone.

---

## 9.28.26 — unified.20.2 sub and air rules, retreat landings

Stamp stays `V2.81.57-unified.20.2`. Schema stays 11. `firestore.rules` is unchanged.

James (via Arc) adopted standard A&A for submarines. Rob, `#tactical-risk` `1554282241021050951`, 28 Sep 5:02pm PT, game `6XQ7CN` (`games/game_1790636577736_myn2r5rf8`), live unified.20.1. East US Sea Zone, 5:01pm PT. Robert007 (Japanese) had 1 fighter. The German AI had 1 sub and 1 transport. Round 1 the fighter rolled 2 against 3 and hit. The sub rolled 4 and missed. The transport needs 0. Round 2 still listed the sub and the transport, so the hit had been applied to nothing. Round 2 the sub rolled 1 against 1 and the fighter was lost.

A submarine cannot hit an air unit. An air unit cannot hit a submarine unless that side has a destroyer in the battle, and an air hit is not dropped while a transport or other legal target is still there. If one side is only air and the other side's only combat units are subs, the subs submerge and the battle ends. If a side's only units are transports and the enemy can hit them, the transports are removed with no dice. `GameState.resolveCombat` and the human casualty picker both follow that, on attack and defense.

The same game's 4:49pm retreat had sent a bomber to West Spain Sea Zone. James: return to base for a retreating air unit is friendly land within range. A fighter or tactical bomber may instead use a friendly carrier with room. A bomber never lands at sea. Nothing is sent to a sea zone or deleted. If no legal landing exists, the retreat UI says so and the aircraft stays for the end-of-NCM check. The same quantity-0 retreat happened in `6FSGBV` (turn 5, Ukraine to Russia, 27 Sep 1:15pm PT, a unified.17 client). A land retreat to friendly land keeps the bomber and the fighter.

Rob, 5:04pm PT: the other fighter also disappeared, then he resigned. Before the 5:01pm battle Japan had 2 fighters loose in East Canada Sea Zone with `carrier_2` and `carrier_3`, each `aircraft: []`. He refreshed from a unified.19 client to unified.20.1 at 5:00:55pm. Loading that save does not delete the loose fighters. The end-of-NCM check did: it flagged every loose air stack in a sea zone and ignored carrier room. It now counts capacity on friendly carriers in that zone. Fighters and tactical bombers that fit are kept. A bomber still does not use that room. The .19 client had also logged a move of 2 fighters into East US Sea Zone at 4:53:22pm that the saved state never applied; this build does not invent that move.

Receipt: `node tools/test-sub-air-rules.mjs`, `node tools/test-air-vs-sub.mjs`.

---

## 9.28.26 — unified.20.2 casualties, retreat air, combat log

Stamp stays `V2.81.57-unified.20.2`. Schema stays 11. `firestore.rules` is unchanged.

Bastion, `#tactical-risk` `1554278718275584142`, 28 Sep 4:48pm PT, game `6XQ7CN` (`games/game_1790636577736_myn2r5rf8`), live unified.19. East Canada Sea Zone, round 1, 4:43pm PT. Bastion (Americans) attacked Robert007 (Japanese). The dice were right (9 attack dice, 6 hits; 12 defense dice, 7 hits, and the transport rolled at need 0). The casualty report, the round-2 force list, and the saved board were three different Japanese fleets. Bastion edited his picks and took the transport; the saved state still had that transport in West Spain Sea Zone. Confirm now spends the edited pick across every stack of that type, including an id'd carrier or transport. A second auto-pick does not replace an edit. The "Left" line, the next-round list, and `gameState.units` are the same totals. A damaged battleship keeps `damaged` / `damagedCount`, shows an orange damage mark in the combat list, and keeps the slash on the map icon.

Bastion, `#tactical-risk` `1554280132850749502`, 28 Sep 4:54pm PT. The same battle's retreat at 4:49pm PT logged the transport, battleship, and bomber to West Spain Sea Zone with quantity 0. The ships arrived. The bomber was gone, and there was no `pendingAirLandings` entry. The retreat log now records the real quantities. A bomber that cannot legally land on the retreat sea zone is parked in `pendingAirLandings` and is not deleted. Leaving combat with no legal landing does the same.

Combat telemetry on the AI path was writing `forcesBefore` after casualties, and one entry per battle. Each round now logs the pre-roll forces, a surprise strike is its own entry, and the applied casualties for both sides are on the entry. Those fields are additive. The rules file did not need a change.

Receipt: `node tools/test-casualty-apply.mjs`.

---

## 9.28.26 — unified.20.2 submarines fire once per round

Stamp `V2.81.57-unified.20.2`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.20.2`). `firestore.rules` is unchanged.

James decided the open item from Rob and Bastion's "more hits than units" report (Bastion, `#general-chat` `1554242767260090379`, 28 Sep 2:25pm PT). A submarine fires once per combat round. When it makes a surprise strike, that strike replaces its roll in the general step that round, on attack and defense. Casualties from the strike still come off before the general step. A sub that does not get a surprise strike, because an enemy destroyer is present, still rolls once in the general step. Later rounds roll subs only in the general step. The AI resolver (`GameState.resolveCombat`, including auto-battle and any replay that re-resolves) and the human combat screen (`combatUI._rollDice`) use the same rule. The rules table says the surprise strike replaces that round's roll. After the strike, the submerge line no longer says those subs are about to fight.

Receipt: `node tools/test-auto-battle-hits.mjs`, `node tools/test-sub-first-strike-targets.mjs`, `node tools/test-dice-tracker-golden.mjs`.

---

## 9.28.26 — unified.20.1 lobby list button and auto-battle hits

Stamp `V2.81.57-unified.20.1`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.20.1`). No gameplay-rule changes. `firestore.rules` is unchanged.

Bastion, `#tactical-risk` `1554261960378556488`, 28 Sep 3:42pm PT, on live unified.18: a lobby could show List and Unlist at the same time. The host of an unlisted room now sees only "List in Open Games". The host of a listed room sees only "Unlist Game". A joiner sees neither. Both labels follow the live `isPublished` snapshot, including a flip from another tab. Main Menu still leaves the room view and does not write the listed flag. Unlist never left the room; it only cleared `isPublished`. Hiding it on an unlisted room does not remove the way out.

Bastion, `#general-chat` `1554242767260090379`, 28 Sep 2:25pm PT: auto battle sometimes looks like more hits than units. Seeded auto battles (AI `resolveCombat` and the human dice steps) keep each step's dice at or under the living units in that step. Heavy bombers are allowed two dice on the human step. Hits never exceed that step's dice. Removed pieces were on the board. A battleship rolls one die. Carrier aircraft roll once. AA hits are not added to the attack total. Dead stacks do not roll. Round 1 subs with no enemy destroyer also roll in the general combat step after the surprise strike. That is the current shared rule, not an extra hit inside one roll. The combat popup now names the round on the dice line and on the hits-to-assign counter, prefixes the surprise-strike heading with Round 1, and shows the paired infantry and artillery as two quantities. The tactical bomber row stays one count with the label "Tac bomber 4 (paired)". Round 1 subs with no enemy destroyer still roll again in the general step. unified.20.2 removes that second roll; see the entry above.

Dice stats chart, owner UX: All-time, This game, and each player card show one bar per face, one shared dotted fair-share line, and a percent to one decimal. The legend, chi-square fit line, skew meter, streak, and the caveat paragraph are gone. A muted “N rolls” line remains, plus the verdict. All-time still reads the `global` doc. Opening the panel fetches again instead of painting the previous totals.

Rob, `#tactical-risk` `1554271888564428820`, 28 Sep 4:21pm PT, on live unified.19: a faint border still ran through Kazakh S.S.R. He first reported the stem on 27 Sep (`1553841740203565117`). The unified.18 cut removed the long stem (points 190–255) and left a short out-and-back at the south edge, `[1619,746]` up to `[1620,727]` and back. That stub is inside the fill, so the country hairline still drew it. Those three vertices are gone from `data/territories.json` and `map/polygons.txt`. The ring is 411 points. Name, IPC, owner, and neighbors are unchanged. Afghanistan stays merged into India.

Receipt: `node tools/test-lobby-list-unlist.mjs`, `node tools/test-auto-battle-hits.mjs`, `node tools/test-combat-round-copy.mjs`, `node tools/test-dice-stats-v2.mjs`, `node tools/test-kazakh-outline.mjs`.

---

## 9.28.26 — unified.20 tactical bombers and air landing

Stamp `V2.81.57-unified.20`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.20`).

James approved the tactical-bomber audit (via Arc, 28 Sep). The owner decision (G1) is that tactical bombers default off. A new game is off until the host turns the option on. A save that omits the field loads off. An explicit true or false is kept. Off hides them from purchase, the rules sheet, and the attack-4 pairing. Fighters and bombers keep the air-landing rules from this build. The AI still does not buy them, and they are still not in any setup. Strategic bombing raids are still not in this build.

A tactical bomber attacks at 4 when a fighter or tank in the same battle is still alive to pair with it, one for one. Otherwise it attacks at 3. Defence stays 3. Pairing is counted again each round after casualties. The combat list shows "Tac bomber 4 (paired)". With the option off, or with no tactical bomber in the stack, the dice sequence and the hits match a stack that uses the catalog attack.

A carrier holds 2 air units, fighters or tactical bombers, including one of each. A strategic bomber still cannot land. Mobilize onto a carrier uses the same capacity. An allied carrier counts for non-combat landing and for the end-of-phase check. Mobilize still uses your own carriers.

End of Non-Combat Move destroys aircraft that are not already on a legal spot: land that power or an ally controlled at the start of the turn, or a friendly or allied carrier with room. The action log and the turn summary record it. Humans get a warning first ("N aircraft will be destroyed for lack of a landing site"), with the units and territories, Go back, and End anyway. The AI does not see that prompt. Phone width is a bottom sheet. Wider layouts use the compact dialog.

What already landed aircraft before this build: `airLandingUI.js` is the post-combat map picker. Those choices sit on `pendingAirLandings` and apply when the phase advances. Leaving combat, `nextPhase` still runs `relocateAirFromCapturedLand` and `resolveLooseAirOverWater`, which fly a loose fighter onto friendly land or crash it. Leaving non-combat does not run that rescue again, so the same aircraft is not moved and then destroyed. A plane sitting in a sea zone is not landed until it is in a carrier's aircraft. Combat can still crash aircraft that have no landing option during the battle.

`tools/recompute-dice-stats.mjs --commit` keeps live `name_<seat>` fields when the rebuild has no player name for that seat. A name the rebuild did compute replaces the live one.

Receipt: `node tools/test-tactical-bombers.mjs`, `node tools/test-tactical-bomber-copy.mjs`, `node tools/test-dice-stats-v2.mjs`, `node tools/test-dice-tracker-golden.mjs`.

---

## 9.28.26 — unified.19 dice stats

Stamp `V2.81.57-unified.19`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.19`).

Dice stats stays observe-only. Rolls still come from `Math.random` inside `_rollDie`. The tracker records the face after it is chosen. Turning the tracker off does not change the sequence or the combat result.

Signed-in players can open Dice stats from the main menu or the online hub without joining a game, and from the in-game menu as before. The in-game popover stays 360px wide beside the menu. A shared max-width on the panel was collapsing that popover to the menu button. All-time, This game, and each player show face counts against the fair share (1 in 6), the chi-square statistic, the p-value, and a plain sentence. Players can switch This game / All games. Humans and AI are separate. Names are display names. Guests see "Sign in to see dice stats". A signed-in read that Firestore rejects as permission-denied says "Dice logging is switched off until the game's database rules are published." An allowed read with no docs says "No rolls logged yet." The live ruleset (12d331e8, published 19 Sep) has no dice blocks, so `diceBatches` and `diceStats` are empty and every signed-in open hits that permission-denied line. Publishing the rules is still manual.

`tools/recompute-dice-stats.mjs` can rebuild totals from `diceBatches` plus older combat logs. It is dry-run unless `--commit`, and it refuses to run under CI. `games/{id}/events` kind `combat` stores `payload.attackRolls` and `payload.defenseRolls`; kind `aa` stores `payload.rolls`. The admin path reads those with `collectionGroup('events')`, drops identical events within 5 seconds, and tags them `source: 'backfill-events'`. Those dice have no unit or to-hit number, so they count toward fairness and the attacker seat, and they do not produce a hit rate. The panel says so. Telemetry that is not already in the events stays `source: 'backfill'`. Neither source writes player docs. A game that already has `diceBatches` is left to those batches.

Battle win rate versus odds is not in this build.

The purchase row names units with `formatUnitName`, so a tactical bomber no longer shows the raw id. The rules sheet says a carrier carries 2 fighters, matching `units.json`, and the bomber note says strategic bombing raids are not yet available. Paired attack 4, carrier landing for tactical bombers, a game option, AI buys, starting setup, and raids are not in this build.

Receipt: `node tools/test-dice-stats-v2.mjs`, `node tools/test-dice-stats-math.mjs`, `node tools/test-dice-tracker-golden.mjs`.

---

## 9.28.26 — unified.18 Discord playtest

Stamp `V2.81.57-unified.18`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.18`).

Rob and Bastion, `#tactical-risk`, 27 Sep: an open desktop tab did not advance until refresh, and a finished turn was announced before it was saved. The host-reconnect line told the other player not to leave. Combat opened the first battle by itself. Develop Tech still said Confirm Attack. Select-all naval drag left empty carriers behind. Retreat asked where to land the same planes twice. The casualty picker drew a second battleship in the wrong colour. AA guns could join a combat move. A non-host could reset custom lobby rules. India still swallows the old Afghanistan polygon (left as-is: that territory was merged on purpose). A stem ran through Kazakh S.S.R. Turn pings missed some seats. After combat, planes needed a multi-select landing and a Return to base that only uses a legal origin. Fighter cards showed total movement.

The turn ping now waits until the seat-changing push confirms. A stale push retries while the server still has our seat, and a visible tab reattaches a dead snapshot listener. The leave warning is only for unsaved edits in the current phase. Combat waits on the battle list. The phase button follows the phase. Carriers, including empty ones, stay in the drag set and their aircraft ride the hull. One landing prompt per retreat. One battleship icon, two ways to spend hits. AA guns move in non-combat only. Joiners see the options as read-only text. The Kazakh stem (points 190–255) is gone. Movement badges show remaining over total.

Afghanistan stays merged into India. Restoring it would add a territory and change adjacency.

Receipt: `node tools/test-unified-18-discord.mjs`.

---

## 9.26.26 — unified.17 Rob's battle bugs

Stamp `V2.81.57-unified.17`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.17`). T1 (stale host overwrite) shipped in unified.16.1 (a670f4a4) and this build includes it.

Rob, `#tactical-risk`, 25 Sep: a fighter landed on a grouped carrier in the Red Sea was gone on the next turn. AI sea battles ignored aircraft sitting on carriers. Turn pings listed a sunk carrier and transport but not the infantry in the hold or the fighter on the deck. Caspian offered Fire First Strike for a sub facing only a bomber, and after every sub submerged the button still said Fire First Strike. A submerged sub came back with owner null and drew as an empty circle. Two infantry loaded in Southern Europe could not assault Syria Jordan after the transport had sailed. Mobilization needed a Deploy all here button. Combat should let the player pick which battle opens.

Grouped carriers are individualized before aircraft land on them, and combat finalize matches a carrier with no id by owner and order instead of dropping the aircraft. AI `resolveCombat` launches `carrier.aircraft` before rolling, drops defending aircraft whose carrier sank, and counts that cargo on the loss ledger under each unit's own owner. A side gets submarine first strike only when the other side has a unit a sub can hit; otherwise the button says Continue to battle and still advances with zero dice. Submerge records `{owner, id}` and restores that owner. An unknown owner draws the submarine silhouette in grey and the tooltip says Unknown owner. Moved transports still list unspent cargo, and Deploy all here places the pending stack in one notify. On a phone the expanded mobilize sheet is tall enough to show that button above the pinned phase control, and the duplicate peek chips are omitted once the list is open. The combat sidebar (and the phone battle sheet) lists queued battles; a land battle whose sea zone is still queued stays disabled. Tablet widths use 44px battle and deploy rows; desktop stays compact.

S4: an aircraft hit cannot be assigned to a submarine unless that aircraft's side still has a destroyer in the battle. The check runs again every round, after surprise-strike losses, on attack and defense. Extra air hits that have no legal target except a sub are lost. Ship and sub hits still land as before. When those air hits are wasted, the casualty step says "Aircraft can't hit subs without a destroyer".

D1: on a short desktop window the sea-zone Deploy and Confirm stayed below the fold because the unit list's height budget was a fixed 400px chrome guess. The list is now min(that budget, the space under the header and above the action bar), so the list scrolls and the buttons stay pinned. The 390 phone tray is unchanged.

Receipt: `node tools/test-carrier-landing-grouped.mjs`, `node tools/test-ai-carrier-aircraft.mjs`, `node tools/test-turn-ping-naval-cargo.mjs`, `node tools/test-sub-first-strike-targets.mjs`, `node tools/test-submerged-sub-owner.mjs`, `node tools/test-amphibious-after-move.mjs`, `node tools/test-mobilize-deploy-all.mjs`, `node tools/test-battle-order.mjs`, `node tools/test-air-vs-sub.mjs`, `node tools/test-deploy-panel-fit.mjs`.

---

## 9.26.26 — unified.16.1 stale client cannot overwrite the live game

Stamp `V2.81.57-unified.16.1`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.16.1`).

Rob, `#tactical-risk` `1553190699032248551`, 25 Sep 4:45pm PT: Round 4 said Robert007's turn, Combat Movement, "Still in TXVKJB — you were away", while it was Bastion's turn. Bastion's screen showed the same. No turn ping. Rob was the host. Screenshot `briefs/2026-09-25-tr-plan/unified.17/rob-bugs/4.44pm-wrong-turn-1553190698172420206.png`.

Cause: `actionSeq` is a per-browser counter, and both sync guards compared it across browsers. A stale host tab with a higher local seq refused the newer doc, including the forced reload, and its push was allowed because the version check also required the remote seq to be at least as high. The host also pushed on every change, because `hasAIAuthority()` is true during a human opponent's turn.

Fix: push authorization uses the last confirmed seat (our user id, or an AI seat when this client has AI authority). A turn-ending push still goes out, because that seat stays ours until the push confirms. Each tab writes `lastWriterSession`. A push aborts when the doc is newer, unless that write is our own in-flight save and our seq is newer (Confirm Attack / Undo). A seat change we have not confirmed also aborts. The blocked client reloads the live doc. A backgrounded tab re-reads the doc before it can push. `lastWriterSession` is optional; a doc without it is never treated as our in-flight save. `forcePush` stays the host's game-init write and does not run on rejoin.

Receipt: `node tools/test-sync-stale-clobber.mjs`.

---

## 9.25.26 — unified.16 polish

Stamp `V2.81.57-unified.16`. Schema stays 11. Display stamp only; game docs still write `clientVersion` through `compatClientVersion` (`V2.82-unified.16`).

Rob, `#tactical-risk`: naval battles should show the defender's dice in Classic (21 Sep, deferred from dual-path.15). Bastion: Undo works but is hard to notice, and the deploy list scrolls the Confirm button off a short window. Bastion and James: Arabia's continent color is too close to its neighbors. Rob: AI capitals sit next to ours. Rob, 25 Sep 3:08pm PT, Red Sea screenshots: the casualty default assigned 3 of 4 hits, so Confirm stayed disabled. The battleship's free damage hit was counted, then the destroy pass subtracted that same hit and skipped the second one. Follow-up at 3:11pm: if a battleship is present, its first damage hit should be the default.

Classic sea casualty steps now render a report of the attack and defense faces already stored on `lastRolls`. Nothing is re-rolled. The action bar shows `Undo (n)` during combat move, non-combat move, and combat air landing, including Ctrl/Cmd-Z when the player is not typing. The deploy unit list scrolls inside the panel (`touch-action: pan-y`) so Confirm stays on screen. Middle East (the continent that contains Saudi Arabia) uses a brighter sand fill and a modest border; the bonus is unchanged. AI capital choice prefers a territory at least two graph steps from capitals already placed, and falls back to today's difficulty pick. Human casualty defaults damage an undamaged battleship first, then fill a second hit on that ship when hits remain. AI casualty order in `gameState` is unchanged. The combat-screen fill applies when that screen assigns hits for an AI side, so a 4-hit battleship case reaches 4 of 4 there too, still cheapest-first.

Receipt: `node tools/test-naval-report-defender-dice.mjs`, `node tools/test-battleship-casualty-default.mjs`, `node tools/test-ai-capital-spacing.mjs`.

---

## 9.25.26 — unified.15 draft territories and tech acquisition

Stamp `V2.81.57-unified.15`. Schema stays 11.

Rob, Discord `#wishlist`: draft territories before capitals, and a choice of how tech is acquired (dice tokens as today, keep tokens until a success, or buy a tech for 20 IPCs). Carry-over from unified.14: the waiting room could show 3/2 when Max players was below the seated count. Carry-over from unified.14.1: the turn-summary popup printed `[object Object]` for combat loss maps and still listed undone walk-in captures. The turn-ping alias hotfix (`#27`) is on main, so the client alias map matches the server (trailing digits, `robert007`, `robfox`).

Draft is a host Game option, default Random deal. Snake order uses the same shuffled seat order as today's deal. Each pick owns one land territory and places one infantry. When the board is full, capital placement starts as before. AI picks prefer adjacent land and finishing a continent. `minClientVersion` is written only while the phase is `territory_draft`. `loadFromJSON` refuses that phase only on a client that already contains the gate and is older than unified.15, so it guards future clients. The unified.14.1 tab that shipped does not have the gate. Its refresh banner reads `clientVersion` as major.minor only, and this build writes `V2.82-unified.15` there so that tab shows "A newer version is live. Refresh". If a stale push drops `draft`, load rebuilds the snake from seat order and owned land. `protectedGameOptions` on the doc restores territory setup and tech mode when the live options omit those keys. Buy mode refuses `purchaseTechDice` in game state. Default Random deal omits `draft` and `minClientVersion`. The display stamp stays `V2.81.57-unified.15`.

Tech: Keep leaves `playerTechs.techTokens` in place on a miss and clears them when a roll unlocks a tech. Buy directly spends 20 IPCs during Purchase and does not roll. Dice tokens stay the default and still consume every token.

The turn summary formats loss maps as `2x Infantry, 1x Tank` and skips `undone` events. The Discord ping body is unchanged. Land-bridges off still treats Eire–UK and Syria Jordan–Anglo Sudan Egypt as adjacent because `territories.json` lists them as base neighbors; draft AI uses `getConnections`.

Receipt: `node tools/test-draft-setup.mjs`, `node tools/test-tech-acquisition.mjs`, `node tools/test-turn-summary-losses.mjs`.

---

## 9.25.26 — unified.14.1 turn ping lists AI battle losses

Stamp `V2.81.57-unified.14.1`. Schema stays 11.

Rob, Discord `#tactical-risk` `1553165985161281637` (Fri 25 Sep 3:07pm PT), about `#turn-ping` `1553156337092005948` (game TXVKJB): the ping should list which units were lost in which territories. That ping said Germany lost Turkey and Kenya-Rhodesia and lost no units.

Cause: `resolveCombat` (the AI battle path) removed casualties and logged the capture, and never called `logCombat`. Empty walk-ins, blitzes, and amphibious landings flipped the owner without `logTerritoryCapture`. Human battles through the combat screen were already logged.

Fix: each dice round in `resolveCombat` diffs unit counts (a damaged battleship is not a loss) and, when the battle ends, writes one combat event before the capture. Walk-in, blitz, and empty amphibious captures log a territory event and store its index on the move. Undo marks that event `undone` instead of splicing it, and the ping skips `undone` rows. Dice, casualties, and captures are unchanged.

Receipt: `node tools/test-turn-ping-ai-losses.mjs`.

---

## 9.25.26 — unified.14 game options panel

Stamp `V2.81.57-unified.14`. Schema stays 11.

Rob, Discord `#wishlist`: `1553114664886608024` change starting deployment units, `1553114851063369739` no land connections. James: a Land bridges on/off option, default ON. `1553113043867664405` (7–8 players) stays out. Bastion, `#tactical-risk` `1551754139325833286`: more than one industrial research win when you roll more than one 6.

The New Local Game screen and the online Create / waiting room had Starting IPCs, Teams, and (online) max players as separate controls. Setup always placed 6 units a round from `RISK_STARTING_UNITS`, a research roll of several 6s unlocked one tech, and the 16 `LAND_BRIDGES` were always in the movement graph.

Fix: one Game options card. Defaults are today's game (80 IPCs, teams off, max 5, 6 per round, standard army, one breakthrough, land bridges on). An untouched panel changes nothing. The host's `settings.gameOptions` is copied onto the game doc by the existing `startGame` settings write. `toJSON` stores the object; an old save without it loads the defaults. No Firestore rules change.

Light army is one third fewer units, Heavy one third more, rounded, infantry at least 1. Multiple breakthroughs, when on, lets each 6 pick a distinct tech. Land bridges off drops those 16 adjacencies from `getConnections`, `hasLandBridge`, and AI island pathing.

Receipt: `node tools/test-game-options-defaults.mjs`, `node tools/test-game-options-rules.mjs`, `node tools/test-game-options-lobby.mjs`.

---

## 9.25.26 — unified.13 dice stats (observe only)

Stamp `V2.81.57-unified.13`. Schema stays 11.

Rob, Discord `#wishlist` `1553112787130122402` / `1553112894093131879` (Fri 25 Sep 11:35am PT): confirm normal-mode dice are truly random, and that everyone can see that. Also `1551689256362053723` (21 Sep): look at defender rolls closely. Dice modes are out. The roller is unchanged.

The four rolls that skipped `_rollDie` (combat bombardment, both sub first-strike sides, rocket damage) now use the same `Math.floor(Math.random()*6)+1` formula through `_rollDie`. A tracker records `{unit, need, face}` after the face is chosen, inside try/catch, and flushes one write-set when that roll set finishes. It never awaits before combat returns. Guests write nothing. If Firestore rules are not published yet, permission-denied writes are swallowed and the in-game Dice stats panel says "Stats will appear once enabled". Cosmetic spinning dice are not counted.

Receipt: `node tools/test-dice-tracker-golden.mjs`, `node tools/test-dice-uniform.mjs`, `node tools/test-dice-stats-math.mjs`.

---

## 9.25.26 — unified.12 turn ping, phone resign, undo list

Stamp `V2.81.57-unified.12`. Schema stays 11.

Rob, Discord `#tactical-risk` / `#turn-ping`, Fri 25 Sep, game `TXVKJB`, live `V2.81.57-unified.11`. The ping header named the seat that just finished. One post was "British Easy AI - UK Initial Deployment Phase" and tagged nobody while he was playing Germans. Another tagged Bastion under "Russian Easy AI - Russia…". Losses from earlier AI turns in the same gap were dropped. Resign on a phone in an in-app browser did nothing. The phone menu Phase tips row had no handler. The per-row Undo list disappeared after reload.

Cause: `bindDiscordTurnPing` built the header from `prevPlayer` and kept one `eventCursor`, so the summary was only the last seat change. `api/discord-turn-ping.js` preferred `actorName` for that same header. Resign and Save & Exit called `window.confirm`, which Discord and some iOS web views block or auto-cancel. The phone sheet also lives inside `#hud`, which is `pointer-events: none`, so a real tap on Resign never reached the button. On that sheet, `querySelector('[data-action="phase-tips"]')` bound the `?` button and left the row alone. `moveHistory` / `undoLockMoveCount` were wiped in `loadFromJSON` and were not in `toJSON`.

Fix: the header is the human being pinged (`name - power phase`). The summary is what that seat lost since their previous turn ended, with a per-seat cursor seeded on bind. AI seats are not pinged. Resign and Save & Exit use an in-app confirm: a bottom sheet on the phone (44px, above the home indicator) and a compact dialog on desktop (Esc cancels, Enter confirms). The open phone menu sets `pointer-events: auto` so its rows take taps. Phase tips uses `querySelectorAll`. `moveHistory` and `undoLockMoveCount` are optional save fields (missing loads as `[]` / `0`, schema stays 11) and still clear at turn end. A remote snapshot still cannot undo another seat's rows. Unlist creating a second game was not reproduced: after Unlist, My Games has one row for that lobby and Open Games has none.

Receipt: `node tools/test-turn-ping-recipient.mjs`, `node tools/test-resign-confirm.mjs`, `node tools/test-undo-persist.mjs`, `node tools/test-unlist-single-game.mjs`, `node tools/test-discord-turn-ping.mjs`.

---

## 9.25.26 — unified.11 lobby Discord name

Stamp `V2.81.57-unified.11`. Schema stays 11.

Bastion, Discord `#tactical-risk` `1553044501063409776`, live `V2.81.57-unified.10`. People had to type a Discord screen name on every lobby, and hosts appeared to have no field at all. Rob (`1552876288811868181`) was tagged-missing on turn ping while Bastion was tagged.

Cause: the waiting-lobby box saved only on `change`. `MultiplayerLobby._render()` runs on every Firestore snapshot, blurs the focused control, then replaces `innerHTML` from the seat. A browser pass typed `robfox007`: `input` fired per character and `change` did not. The snapshot `blur()` did fire `change`, then the new input's value was `""` and focus was gone. Hosts generate the most lobby writes (Add AI, settings, joins), so the box kept resetting under them. Create and join already copied `tacticalRisk_discordSeat` onto a **new** seat. Re-entering an existing seat (already seated, restore, same-match return) did not, so an empty seat stayed empty.

Fix: save on debounced `input` plus `blur` / Enter. A snapshot keeps the focused box's value, caret, and focus. Create, join, and re-entry onto an empty seat prefill the remembered name and write it once. Clearing saves empty. Turn-ping payload is unchanged.

Receipt: `node tools/test-lobby-discord-seat.mjs`.

---

## 9.24.26 — unified.10 Bastion setup deploy lock

Stamp `V2.81.57-unified.10`. Schema stays 11.

Bastion, Discord `#tactical-risk` `1552871681196949568`, live `V2.81.57-unified.9`. During initial deployment on desktop/tablet, all six units stayed on the first territory used that turn. Undo did not release it. A sea zone still offered ships, but Deploy targeted the first land. Refresh cleared it. Phone @390 was already retargeting on every tap.

Cause: `_phoneDeployDest()` prefers `_phoneDeployLandName`. Desktop Deploy and Mobilize wrote that name on commit, and `setSelectedTerritory()` only refreshed it inside the mobile shell. `clearPendingPlacementOverlay()` (Undo) left the name in place.

Fix: off the mobile shell, selecting a territory sets the deploy target to that territory, and Undo clears the pin. Phone pair grammar is unchanged.

Receipt: `node tools/test-unified-10-deploy-target.mjs`.

---

## 9.24.26 — unified.9 Bastion same-match rejoin

Stamp `V2.81.57-unified.9`. Schema stays 11.

Bastion (Sean Benson), Discord `#tactical-risk` `1552524045868597288`, live `V2.81.57-unified.8`, code A29LPE. Rejoin painted the red line “Still in A29LPE — the match is live. Open My Games or tap Rejoin.” The match was live. The only way back in was Leave, then rejoin.

Cause: that red line is `resolveJoinNotFoundError`, the join-by-code miss. Rejoin of the match he was already in took that path when `lastMatch` had the code and no `gameId` (a waiting-lobby snapshot rewrote the same code and cleared the id) and the `lobbyCode` query missed. My Games was hidden on that screen, and the Rejoin button repeated the miss. Leave only clears the local hint, so the seat query could then open the same doc.

Fix: same-match Rejoin / `?code=` / My Games resumes the seated game (`playerUserIds`, including a code that lives only on `lobbyData.code`). A waiting snapshot no longer drops `gameId` for the same code. A started game he is seated in wins over a waiting lobby with that code. A different code stays blocked until Leave. Leave still clears the hint.

Receipt: `node tools/test-presence-and-deploy.mjs`.

---

## 9.23.26 — unified.8 turn-ping Rob format

Stamp `V2.81.57-unified.8`. Schema stays 11.

- [x] `#turn-ping` is one notice per finished turn. First line @-mentions the next human. Header is the player who just finished: `{name} - {power} {phase}`. Then every unit-loss line (`-{Nx Unit} lost {place} - {who inflicted}`) and every territory line (`-{territory} Lost - {who took}`). Quiet turns say `-No units lost` and `-No territories lost`. Resume link stays `?code=` on the last line.
- [x] Counts, places, and takers come from `turnEvents`. A bare casualty count is not given a unit type. Probe, test, health-check, and "Probe. daily review" still return `skip-probe` and do not call the webhook.

Receipt: `node tools/test-discord-turn-ping.mjs`.

---

## 9.23.26 — unified.7 turn-ping move summary

Stamp `V2.81.57-unified.7`. Schema stays 11.

- [x] `#turn-ping` still @-mentions the next human and keeps the `?code=` resume link. The line now adds who took which territory from whom, and units lost by power. Empty captures or empty losses are left off the line.
- [x] Probe and test posts (`probe`, `test`, `health-check`, or copy such as "Probe. daily review") return `skip-probe` and do not call the Discord webhook.

Receipt: `node tools/test-discord-turn-ping.mjs`.

---

## 9.23.26 — unified.6 Open Games list

Stamp `V2.81.57-unified.6`. Schema stays 11.

- [x] **9.23.26.01 Rob** Discord `1552171640664752141`, game `TXVKJB`, stamp `.5.01`. Rob reused id 9.22.26.03; that id was sea Confirm Attack. This is the lobby bug. After create + list, Main Menu → Play Online stays on the hub (no in-progress map, no auto-room). Open Games is a list of bars, including the game just listed. A bar click is the only way in. A listed waiting bar opens lobby chrome. The list disconnects the room view, ignores snapshots (including a starting game), and hides the canvas so the map cannot flash through.

Receipt: `node tools/test-unified-6-open-games.mjs`.

---

## 9.22.26 — unified.5 Discord turn ping

Stamp `V2.81.57-unified.5`. Schema stays 11.

- [x] #turn-ping @-mentions the next human. An explicit `discordUserId` wins. Otherwise token aliases match display name, username, seat label, and Discord handle: bastion / crusader_bastion / sean / benson, and rwts / robert / watts / robfox007.
- [x] The line stays `<@id> faction · phase · summary · ?code= link`. Summary comes from `turnEvents` (territories taken or given up, unit losses by type when the combat log recorded them). Unknown deltas are left out.
- [x] AI seats still skip. A missing webhook still soft-fails 200 and is never logged.

Receipt: `node tools/test-discord-turn-ping.mjs`.

---

## 9.22.26 — unified.4 island-capital definition

Stamp `V2.81.57-unified.4`. Schema stays 11.

- [x] **9.22.26.10 follow-up** Island capital means land units on that territory have no land step, including land bridges. Loading a transport is the only land-unit move, and only when a transport is there. Japan, the United Kingdom, and Eire can walk, so they use the normal purchase AI. Australia can walk to East Indies and New Zealand, so it is not an island capital either. The graph’s sea-locked territories are Borneo Celebes, Caroline Islands, Hawaiian Islands, Midway, New Guinea, Okinawa, Philippines, Solomon Islands, and Wake Island. None of the five setup capitals are in that set.

Receipt: `node tools/test-unified-3-playtest.mjs`.

---

## 9.22.26 — unified.3 playtest fix pack

Stamp `V2.81.57-unified.3`. Schema stays 11.

- [x] **9.22.26.03** Sea Confirm Attack still commits. North Sea → Baltic with an enemy fleet is an attack, ships stop, and a lower `actionSeq` snapshot does not reload the origin. Drag-confirm no longer throws in the move log.
- [x] **9.22.26.02** Deploy undo then place elsewhere round-trips through `toJSON`. A stale place snapshot with an older `actionSeq` does not come back.
- [x] **9.22.26.04** Combat-move Undo reverts only the clicked row. A later hop stays until its own Undo. Undo all still clears the unlocked suffix.
- [x] **9.22.26.05** Land units can load onto a friendly transport during combat move. A hostile sea zone is still not a land attack.
- [x] **9.22.26.06** Amphibious unload onto an empty hostile coast captures it. Unload onto a defended coast queues the battle.
- [x] **9.22.26.07** Aircraft cannot combat-move onto empty enemy or neutral land. Occupied enemy land is still an attack. They still need a legal landing.
- [x] **9.22.26.01-UX** Desktop right-click on a legal combat-move or non-combat destination confirms the selected units. Left-click does not move them.
- [x] **9.22.26.08** Faction and color re-renders keep the lobby scroller. Setup and the multiplayer room are top-aligned scrollers (`overflow-anchor: none`) and blur the clicked control before rebuild.
- [x] **9.22.26.09** Unit drag starts only on a selected unit. Other presses pan. An illegal drop does not move the stack.
- [x] **9.22.26.10** Island-capital AI buys a transport and a submarine (a second transport once an escort exists) into the capital sea, loads infantry, unloads onto an adjacent enemy coast, and queues a factory on a foothold landmass. A capital landmass of 5 or more stays on the land-army purchase list. Fuller Groq personality modes are follow-up.

Receipt: `node tools/test-unified-3-playtest.mjs`.

---

## 9.22.26 — unified.2 live fix pack (HOLD MERGE)

Stamp `V2.81.57-unified.2`. Do not ship until Arc/James says so.

- [x] Sea Confirm Attack (North Sea → Baltic): hostile sea is an attack, ships stop, confirm pushes immediately, a lower `actionSeq` snapshot cannot reload the origin stack.
- [x] Deploy Undo persists `placementHistory` plus units / pool / deployed count and `pushStateNow`. A newer remote seq trusts a remote 0 (B28 still keeps a same-seq stale 0).
- [x] Lobby faction/color re-render restores `.lobby-content-wrapper` scrollTop.
- [x] **9.21.26.13 re-verify on unified.1/2.** Room chrome was not dropped. **Unlist Game** (host) writes `isPublished: false` and stays in the room. **Main Menu** calls `disconnectFromLobby({ notify: false })` then the local main menu, and does not write the listed flag. No new lobby IA. Right-click non-combat/amphib confirm is out of scope.
- [x] Discord turn notice is `faction · phase · deep link`, mention only when a snowflake is present. Missing `DISCORD_TURN_WEBHOOK_URL` stays `{ reason: 'unconfigured' }`.

---

## 9.21.26.13 — dual-path.17 lobby chrome

Stamp `V2.81.57-dual-path.17`. Turn-change Discord pings stay paused.

- [x] **9.21.26.13 Rob** Game lobby chrome, both forks. **Unlist Game** (host) writes `isPublished: false` and stays in the room, so the lobby drops out of Open Games. **Main Menu** (host and player) returns to Main Menu and does not write the listed flag. Classic `?ux=classic` and Experimental `/` share `lobbyChromeStatusAfter`.
- [x] Classic | Experimental is an explicit lobby choice again on both home screens (`lobbyInterfaceChoices`). Queryless `/` stays Experimental. Choosing Classic sets `?ux=classic`.
- [x] dual-path.16 still holds: per-row combat Undo, My Games waiting → Resume lobby.

Receipt: `node tools/test-dual-path-17-playtest.mjs`.

---

## 9.21.26.12 + 9.21.26.05 — dual-path.16

Stamp `V2.81.57-dual-path.16`. Turn-change Discord pings stay paused.

- [x] **9.21.26.12** Per-row combat-move Undo. History entries are addressable (`mvN`). Undoing a row reverts that move and any later continuation of the same units, newest first. Independent rows stay. **Undo all** clears the unlocked suffix. Classic recent-move list and Experimental combat-move list both call the shared engine. Locked prefix (after leaving combat move) and combat-resolve stay refused. Retreat still reads the full history.
- [x] **9.21.26.05 Rob** A waiting lobby in My Games opens the room (`Resume lobby` / `open-lobby`). A started match (`active` / `starting`, or saved state) still rejoins the map. Classic Game List and Experimental My Games (`screen=games`) share `resolveMyGamesEntryAction`. Remembered last-match no longer keeps a stale started `gameId` while the lobby is still waiting.
- [x] Lobby chrome no longer offers Classic as a path. Queryless `/` is Experimental (`three`). `?ux=classic` remains the deep link. Classic 1942 is still a local game-mode option.

Residual: `moveHistory` is not in `toJSON()` (`SCHEMA_VERSION` stays 11). A reload or snapshot clears the undo list. That was already true for the stack.

Receipt: `node tools/test-dual-path-16-playtest.mjs`.

---

## 9.21.26.06–.11 — dual-path.15 playtest cluster

Stamp `V2.81.57-dual-path.15`. Classic `/` and Experimental `?ux=three` share the engine. Turn-change Discord pings stay paused.

- [x] **9.21.26.10** Carrier fighters are a selectable combat move. `moveUnits` launches the shortfall off `carrier.aircraft`. Classic keys `aircraft:` rows; Experimental `movableStacks` includes them. Sea-zone Attack uses enemy ships, not a land owner.
- [x] **9.21.26.11** Combat-move air dests require a legal landing inside movement left (start-of-turn friendly land or a carrier). West Mediterranean → West US is distance 4 on the real map, so range alone used to offer it with 0 left. Moved aircraft with no origin no longer get a fresh full move from the battle hex.
- [x] **9.21.26.08** Choosing the battle sea zone loads onto the carrier and is not a crash. Classic `_finalizeCombat` merges the live `carrier.aircraft` back onto the overlay rebuild.
- [x] **9.21.26.09 / 09b** Sea mobilize spends a factory cap and individualizes the carrier. Two factories on one sea zone return `ambiguous` until `sourceFactory` is chosen (Classic picker, Experimental tap).
- [x] **9.21.26.06** Snapshots swallowed while `isPushing` are flushed after the push when the remote doc is newer or the seat changed.
- [x] **9.21.26.07** Air cannot NCM onto land captured this turn. Leaving combat or NCM relocates or crashes that air. `capturedThisTurn` clears on `nextTurn`.
- [x] Captured factory cap verified: not the player's `capitalTerritory`, so the limit is 5.
- [x] **9.21.26.12** Out-of-order / per-row undo of combat moves. Shipped in dual-path.16 (`undoMoveById` / Undo all).
- [ ] Naval battle report defender dice. Experimental `battleCard` already shows atk/def lanes. Classic defender dice stay in the expanded casualty view. Deferred.
- [x] **9.21.26.05 Rob** My Games must not act as Rejoin on a waiting lobby. Shipped in dual-path.16 (`open-lobby`). Distinct from the dual-path.14 ownership chrome that shared the .05 label.

Receipt: `node tools/test-dual-path-15-playtest.mjs`.

---

## 9.21.26.05 — unoccupied land loses political control notation (dual-path.14)

Playtest (Bastion / crusader_bastion) on `V2.81.57-dual-path.13`. Discord turn
pings stay paused.

1942 setup owns 15 land territories with zero units (Mexico, Brazil, Spain,
…). Experimental `?ux=three` only painted a faction chit when a stack
existed (`layoutAllPreviewStacks` skips empty lists), and the peek fell
back to `originalOwner`. Classic already drew ownership flags from
`getOwner` with no unit check, but a flag image that had not decoded yet
drew nothing — so an empty tile could sit blank until the next dirty paint.

Shared `politicalControlMarks`: seated land owner, including zero units.
Neutral / uncontrolled stay unmarked. Sea zones are not marked. Classic
keeps the flag pass (color plate if the flag file is not ready). Experimental
boot and preview call that same pass (`always`, lifted off the chit).
Peek names the political owner. Stamp `V2.81.57-dual-path.14`.

### Smoke (this PR)

- [x] Experimental `?ux=three&mode=classic&go=1`: empty Spain peek reads `British · 1 IPC`; map shows owner flags on empty land (Spain, Persia, and others in the Europe fit)
- [x] Classic `/` local map: Mexico with its infantry removed still shows the German control flag. Stamp `V2.81.57-dual-path.14`. No three chrome
- [x] Neutrals and sea zones are excluded by `politicalControlMark` (no new sea chip)
- [x] `.13` regression: `node tools/test-dual-path-13-playtest.mjs`
- [x] Discord turn ping stays soft-fail: `node tools/test-discord-turn-ping.mjs`
- [x] `node tools/test-political-control.mjs`

---

## 9.21.26.01–.04 — combat-move sea attack, air land, prior-turn air, save (dual-path.13)

Playtest (Robfox007 + Bastion) on `V2.81.57-dual-path.12`. Discord turn pings stay paused.

Shared rules, both forks:

- **.01** Land-only combat move never lists or accepts a sea zone as an attack
  dest. Air can still attack an enemy sea zone. Transport load stays a
  non-combat load, not an Attack.
- **.02** After combat and after NCM, loose fighters/bombers land on the
  nearest friendly territory or a friendly carrier. No legal landing crashes
  them. They cannot end the phase over open water. Experimental landing
  includes carriers.
- **.03** Turn start clears `moved` on carrier aircraft and cargo. A refresh
  into Research/Purchase clears a stuck prior-turn flag. Failed sea landings
  put the aircraft back instead of deleting them.
- **.04** Every board notify bumps `actionSeq` and autosaves. A cloud snapshot
  does not apply while a move/air gesture is in progress unless the remote
  seq is strictly newer.

Stamp `V2.81.57-dual-path.13`.

### Smoke (this PR)

- [ ] Classic `/` and Experimental `?ux=three`: land-only combat move does not offer East US Sea Zone as Attack; fighters still can
- [ ] After combat, a fighter left in a sea zone is on land or a carrier before NCM; same after NCM
- [ ] Next turn, that fighter can be selected and can attack
- [ ] Refresh after a combat move restores the move; mid-selection is not replaced by an older snapshot
- [x] `node tools/test-dual-path-13-playtest.mjs` passes (full `tools/test-*.mjs` suite too)
- [x] Browser: Classic `/` and `?ux=three` both show `V2.81.57-dual-path.13`. Loaded modules: land-only combat dests are East Canada only; fighter dests still include East US Sea Zone. Full East-US click-path on a started 1942 match was not played through in the browser.

---

## 9.20.26.08 / .09 — lobby Back + refresh (dual-path.12)

Playtest (Robfox007 + Bastion): Host in a listed waiting Game Lobby tapped Back —
Open Games flashed then the room snapped back. No exit. Refresh from that
path landed on an open map as if the game had started. List in Open Games
needed a second click.

Shared `lastMatch` lobby-nav: explicit Back / Browse leave the VIEW (Firestore
lobby stays listed). Snapshot flicker still restores (B41). Cold boot /
refresh auto-resumes only a started `gameId` (B38), not lobbyCode-only.
Classic `multiplayerLobby` silent-disconnects to Open Games. Experimental
three chrome detaches room → Play Online → Main. Stamp
V2.81.57-dual-path.12.

### Smoke (this PR)

- [ ] Classic `/` host listed lobby: Back stays on Open Games; Back again → Main
- [ ] Classic refresh / reopen from that path → Main Menu (not a started map)
- [ ] Experimental `?ux=three` room Back → Play Online → Main; no snap-back
- [ ] Experimental refresh / reopen → Main Menu
- [ ] `.02`–`.07` + combat soft-lock still PASS (no rule rewrite)
- [ ] Classic `/` + Experimental `?ux=three`: one **List in Open Games** click lists
- [ ] `node tools/test-lobby-nav.mjs` passes

---

## 9.21.26.11 — Experimental desktop chrome (dual-path.11)

Wide chrome is grow-frame dual rails (not phone UI scaled to 1280).
Phone @390 stays on the `.6`/`.10` bottom-sheet tree. Classic `/`
untouched. Rules dual-fork from `.02`–`.10` not edited. Stamp
V2.81.57-dual-path.11. READY stills. HOLD MERGE. Parent wakes Viz.
See `briefs/2026-09-20-dual-path-three-ux/DESKTOP.md`.

### Smoke (this PR)

- [x] Classic `/` stamp `.11` — no `three-spike`; map 1280×801
- [x] Experimental `?ux=three` @390 — MAIN 14,66,362×657; Confirm 56px; bottom 0,738,390×106
- [x] Experimental @1280 — map 220,52,760×749; left 220; right 300; top 52; 3-col home
- [x] `node tools/test-experimental-desktop-chrome.mjs` passes

---

## 9.20.26.07 — mobilize fighters onto carrier in sea zone (dual-path.10)

Playtest (Robfox007): bought 2 FTR + 1 CV; mobilize could not place new
fighters onto the carrier in a sea zone. Air place into SZ was blocked
before write (35RB85: destroyer→Mexico Sea Zone OK, no fighter→SZ events).

`mobilizeUnit` only accepted factory land for air. Classic water dests
were naval-only; Experimental `legalPlaceDests` was factory-only for air.
Shared `src/state/carrierPlacement.js`: factory-adjacent SZ + friendly
carrier capacity. Sea-first Confirm so CV lands before FTR. Stamp
V2.81.57-dual-path.10. See
`briefs/2026-09-20-discord-playtest-bugs/DUAL-PATH-9.md`.

### Smoke (this PR)

- [ ] Classic `/` + Experimental `?ux=three` stamp `.10` after hard reload
- [ ] Mobilize: place CV in factory-adjacent SZ, then 2 FTR onto that CV
- [ ] Same Confirm (Experimental) with CV+FTR selected loads both
- [ ] Undo unloads the last fighter back to pending
- [ ] `node tools/test-dual-path-9-mobilize-carrier.mjs` passes

---

## 9.20.26.02–.06 — combat capture, combat-move, air land, deploy Done (dual-path.9)

Playtest (35RB85 / Mexico→West US): taking a territory did not grant
political control. Soft-lock dequeue skipped the hex without finalize.
Also: could not empty Mexico on a legal combat move; one fighter landing
forced both; air-land Undo no-op; two Initial Deployment Done buttons
(blue + green).

Shared finalize + unique air-landing keys + Select All all stacks + one
green Done. Still in ship on dual-path.10. See
`briefs/2026-09-20-discord-playtest-bugs/DUAL-PATH-9.md`.

### Smoke (this PR)

- [x] Land combat win flips owner on both forks; 35RB85 dequeue leftover also flips
- [x] Mexico combat move can send every eligible unit
- [x] Two fighters land in two dests; Undo clears both
- [x] One green Done on Initial Deployment
- [x] `node tools/test-dual-path-9-combat.mjs` passes

---

## 9.20.26.01 — auth return zombie + Discord server ping (dual-path.8)

Playtester Rob: return to login showed a non-player / `Player` half-session.
Must Sign Out then Sign In. Welcome used `user?.displayName || 'Player'` and
Experimental `ensureAuth` did not wait for `authReady`.

Fix: `authSession` — real identity or clean Sign In, never invent `Player`.
Hydrate displayName from Firestore. Quiet token refresh on tab return and
network-back (no sign-out). Discord production path is Vercel
`POST /api/discord-turn-ping` (`DISCORD_TURN_WEBHOOK_URL` server env on
Production + Preview). Client never holds the webhook. Stamp
V2.81.57-dual-path.8. Hold merge. See
`briefs/2026-09-20-dual-path-three-ux/AUTH-DISCORD.md`.

---

## 9.20.26 — V2.81.56 persist combat capture (SCHEMA 11)

P0 live Canvas, Robert Watts + Sean Benson. Combat “wins” but
territories do not flip; hiccup toast; fighters vanish after buy;
leftover NCM West US → West Canada blocked; game stalled.

Cause: `logCombat` wrote `undefined` `attackerLosses`/`defenderLosses`
into `turnEvents`. Firestore 10.7.1 rejects undefined on the game doc.
`push_failed` → “Connection hiccup” → exhaust reload restores the last
confirmed owner. Capture, purchases, and later NCM never persist.
NCM leftover stack is fine; dest was still enemy.

Fix: `logCombat` writes 0 / provided losses; `toJSON` + `_pushOnce`
`omitUndefinedDeep`; combat overlay writes `persistableUnit`;
`purchaseForMobilization` stamps `owner`. GAME_VERSION V2.81.56.
Draft only — do not merge without James. Hybrid PR76 hold (cherry-pick).

Live events: not pulled. CLI is `tools/query-game-events.mjs`. No
`FIREBASE_ID_TOKEN` / admin / service account in this environment.

### Smoke (this PR)

- [ ] Human land combat win on Canvas MP: territory color + owner flip
      and stay flipped after a refresh. No hiccup toast.
- [ ] Buy fighters during purchase: they remain in the queue through
      the next phase / a refresh.
- [ ] NCM: move 2 of 3 INF off an origin, then the leftover 1 into a
      **friendly** second dest.
- [ ] `node tools/test-territory-flip-persist.mjs` passes.

---

## 9.19.26 — V2.81.55 cloud game-log + diagnostics (SCHEMA 11)

James want: screenshot → Arc pulls cloud events for that game/moment →
verify where in play it happened → diagnose/fix.

Delivered: append-only `games/{id}/events` (fail-closed). Kinds
phase/move/attack/aa/combat/purchase/retreat/error/ui. Dice faces via
shared `_rollDie` land in aa/combat payloads. Existing
`combatTelemetry` (last 40 on the game doc) kept; AI `resolveCombat`
now records it too. Lookup: `tools/query-game-events.mjs` +
`DIAGNOSTICS.md` + `window.__TR_DIAG__`. Rules: seated/startedBy
append; admin-only read; no update/delete. SCORE.md. GAME_VERSION
V2.81.55. Draft only — not production. No admin keys invented.

### Smoke (this PR)

- [ ] Multiplayer fight: `games/{id}/events` grows after phase, move,
      AA/combat, purchase. A thrown write does not freeze the board.
- [ ] Admin can list events; a seated non-admin cannot.
- [ ] `node tools/query-game-events.mjs --print-query --lobby boysenberry --around "10:34 PT 19 Sep"`
      prints lobby → gameId → client-side window.
- [ ] `state.combatTelemetry` still present after a fight (SCHEMA 11).

---

## 9.19.26 — V2.81.54 AA wipe soft-lock (SCHEMA 11)

Sean Benson, game code/name `boysenberry`, ~10:34 PT 19 Sep. After AA
shot down all of Sean's aircraft: combat continued with 0 attackers,
stuck on the dice/rolling overlay (no Retreat, no progress). Reload
did not clear it (queue + board still looked like a live fight). Sean
resigned. Also reported 94 IPC lost to Rob's 12.

Cause: AA casualties lived only in the overlay (`combatState`). They
were not written to `gameState.units` until Next → `_finalizeCombat`.
`combatQueue` stayed populated. Reload / resync called `showNextCombat`,
which only skipped 0-*defender* leftovers, so a 0-*attacker* leftover
reopened as `ready` / Roll Dice. Phone `rolling` has no CTA, so a 0-unit
roll could not exit. Same-type air stacks could under-apply AA hits
(`selected[type] = take` overwrote). Dice never reached Firestore:
`actionLog` / `_rollLog` / `combatLog` are in-memory; combat UI rolled
`Math.random()` directly and skipped `_rollDie`.

Fix: sync AA losses immediately; Continue after an attacker wipe
finalizes (idempotent). Dequeue 0-attacker queue heads. Never open or
roll combat with 0 attackers — fail-close to defender holds + End
Battle. Persist last 40 AA/combat snapshots on the game doc
(`combatTelemetry`, additive SCHEMA 11). Route combat dice through
`_rollDie`. GAME_VERSION V2.81.54. Do not merge without James.

Boysenberry dice dump: not recoverable from this environment (Firestore
reads require auth; no service account; no persisted roll history on
the live schema). 94-vs-12 luck vs bug cannot be proven from logs. AA
hits only on 1; wiping a ~94 IPC air force in one volley is not
plausible luck if N is more than a couple of aircraft.

### Smoke (this PR)

- [ ] Air-only attack into AA: every aircraft dies to AA → Continue
      shows defender holds / End Combat Phase. No Roll Dice.
- [ ] Reload on that screen (or after Continue) does not reopen the
      fight. Combat phase can end.
- [ ] If the overlay is already on Rolling with 0 attackers, End Battle
      dismisses it.
- [ ] After the next live fight, `gameState.getCombatTelemetry()` (or
      the game doc `state.combatTelemetry`) has AA/combat rolls + unit
      counts.

---

## 9.19.26 — V2.81.53 NCM Done at 0 air remaining (SCHEMA 11)

Follow-up to V2.81.52 (same Robert Watts + Benson thread, desktop
screenshot). Sidebar showed TripleA-class "Move Air Units To Landing
Zone" and green "0 / 2 UNITS REMAINING"; fighters sat on Eastern US;
transport was in Inland Sea; Done still would not click.

Cause: End Phase hid for the entire air-landing overlay
(`airLandingActive` → no Done), and Confirm used a single unit-key
shape so a complete-looking remaining counter could still leave Confirm
disabled. Combat-queue also greyed End Phase after landings were named.
`applyPendingAirLandings` ran only on COMBAT→NCM, so a leftover NCM
overlay never committed on Done.

Fix: remaining count uses id / type_index / type / pending dests.
End Phase / Done is offered and enabled at 0 remaining (combat queue
does not grey it). Next Phase commits named landings, then advances
once the current battle is finalized. Any phase advance applies leftover
pending dests. SCHEMA 11. GAME_VERSION V2.81.53.
No Three.js. Do not merge without James.

### Smoke (this PR)

- [ ] After combat, pick Eastern US for each AF. Units land there.
      Confirm / Done is enabled at 0 / N remaining.
- [ ] NCM leftover overlay at 0 remaining: Done is clickable (not grey),
      completes NCM even after a transport moved to Inland Sea / SZ1.
- [ ] Leftover dest with 0 staged units still does not steal Done.
- [ ] Combat / Fortify Confirm (dest + units) still hides End Phase
      until the move commits.

---

## 9.19.26 — V2.81.52 post-combat air landing + NCM Done (SCHEMA 11)

Robert Watts + Sean Benson (iMessage 19 Sep ~9:44am PT), live main
multiplayer: after combat the UI asked where to land Air Force; Robert
selected Eastern US for each aircraft. Non-combat opened and those air
units had not moved there. Then NONCOMBAT MOVE — transport had moved to
Inland Sea (Sea Zone 1) — Done / End Phase was not clickable.

Cause (generic, not one hex): post-combat landing dests lived only in the
combat overlay / player-panel map. `applyAirLandings` was listed on the
multiplayer guard but did not exist. `pendingAirLandings` was never
written and was wiped on every `loadFromJSON`. Confirm used a single
unit-key shape, so a selected Eastern US could fail to apply; `_finalizeCombat`
then left the aircraft on the battle hex (`moved: true`), so NCM could
not fly them home. Separately, End Phase hid behind a named dest even
when no units were still staged — a leftover Inland Sea dest after the
transport moved painted a disabled Confirm and stole Done.

Fix: record each landing on `gameState` as it is picked; persist
`pendingAirLandings` in toJSON; `applyAirLandings` moves them on the
board (id / type_index / type keys). Confirm, overlay-gone, NCM entry,
and resync all apply leftover dests. End Phase stays up unless a legal
move is staged (dest + count). SCHEMA 11. GAME_VERSION V2.81.52.
No Three.js. Do not merge without James.

### Smoke (this PR)

- [ ] After a land battle with surviving fighters, pick Eastern US (or
      another friendly-at-start land) for each aircraft → Confirm.
      Those aircraft are on that land when NCM starts, not on the battle hex.
- [ ] Same flow in multiplayer: partner sees the landed aircraft without
      a refresh. Reload mid-landing still applies the named dests.
- [ ] NCM: move a transport into a sea zone (Inland Sea / SZ1). End
      Non-Combat Movement is clickable. A leftover dest with 0 units
      staged must not hide / disable it.
- [ ] Combat / Fortify Confirm (dest + units) still hides End Phase
      until the move commits.
- [ ] No-option aircraft still crash. Staying on a friendly-at-start
      battle hex still works.

---

## 9.17.26 — V2.81.51 mobile combat-move Confirm (SCHEMA 11)

Sean Benson + Robert Watts (iMessage 17 Sep ~1:11pm PT): Sean was not sure
how to do combat movement on mobile. Robert wanted two steps like purchase:
tap territory, tap each unit, then an explicit Deploy / named Confirm.
He figured it out, but the flow was not purchase-class.

Cause (generic, not one stack / one dest): phone pair grammar hid Confirm
(`shouldHidePhonePairConfirm`) and `_commitPhoneIconMove` executed on the
unit-icon tap once a dest was named. Copy / tips still said “then Confirm”.
Purchase and Place Capital stage then name the thumb; combat / fortify did
not. Dest-first + silent commit, or unit taps that staged nothing until a
dest existed, made the phase look broken.

Fix: Combat Move / Fortify (same path) stage on unit tap / Max, then a
≥44pt named Confirm (`Move to X` / `Attack X`). Deploy / mobilize still
icon-commit. One bottom surface. No rule / map / schema change.
SCHEMA 11. GAME_VERSION V2.81.51. Draft only — not production.

Discarded: restoring Confirm on deploy (V2.81.38 icon-commit stays);
auto-move on dest tap; a second body Confirm; changing dest legality.

### Smoke (this PR)

- [ ] Phone Combat Move: tap stack → tap units (they stage) → tap
      highlighted dest → Confirm reads Move to / Attack that land.
- [ ] Mixed stack: tap infantry then tank, one Confirm moves both.
- [ ] Max fills that type only; Confirm still required.
- [ ] Fortify / non-combat move uses the same named Confirm.
- [ ] Deploy / Place Capital / purchase Confirm grammar unchanged.
- [ ] 390 + 500: one bottom surface; Confirm ≥44pt above the home indicator.

---

## 9.17.26 — V2.81.50 MP seat-loss / Easy Bot replace (SCHEMA 11)

Live Canvas multiplayer (~V2.81.49): Sean Benson appeared skipped in turn
order; Robert got YOUR TURN twice. Open Games card seats were Robert007,
Easy Bot, Easy Bot, Bastion — Benson missing. Seat-loss / bot-replace, not
a pure turn-index skip.

Cause: lobby join used `arrayUnion`, but host Add AI / faction patch /
Start wrote the full `players` array from stale `this.currentLobby`. A
join that landed after the host's last snapshot was overwritten. Host
thought the table was 3/4, added Easy Bot, and the game doc was stamped
with `lobbyData.players` + `playerUserIds` that never included Benson.
Host then auto-played that Easy Bot seat, so Benson never got a turn and
the next human (Robert) looked like YOUR TURN twice.

Fix: join / patch / addAI / removeAI / leave / start apply seat transforms
to the latest lobby doc inside a Firestore transaction. Start copies that
fresh roster onto the game doc. Open Games / My Games titles prefer live
`state.players` names when present. SCHEMA 11. GAME_VERSION V2.81.50.
No Three.js.

### Smoke (this PR)

- [ ] 4-max lobby: human joins the last seat while host Add AI is in
      flight — joiner stays; Add AI returns "Lobby is full" (no extra Easy Bot).
- [ ] Host picks a faction after a guest joins — guest remains on the card.
- [ ] Start after a late join — Open Games / My Games lists the joiner, not
      a replacement bot. `playerUserIds` includes the joiner.
- [ ] Two humans + 2 Easy Bots: each human gets a seat in turn order; host
      AI does not consume a human seat.
- [ ] Existing 2-human / rejoin / Resign / all-resign delete unchanged.

---

## 9.16.26 — V2.81.49 deploy locks after one unit type (SCHEMA 11)

Robert Watts + Sean Benson on live V2.81.48 (16 Sep ~3:37pm PT): during
Initial Deploy / purchase-deploy, after placing **one unit type** they
could not deploy another type until a full browser refresh. Sometimes they
could not place anything at all until refresh. Blocked finishing the round.

Cause (generic, not one type / one seat): `shouldIgnoreQueueRetarget` used
`_lastQueueUnitType` (the previous row) as the lock. Confirm clears the
queue but left that leftover type. The next + / Max on type B stamped
`_lastQueueGestureAt = now` and then looked like a B30 mid-render retarget
(elapsed ≈ 0), so the increment was discarded and the lock window refreshed.
Type A could still stage (same-type is not a retarget). Exhaust type A
(or Max it) and every remaining tap is type B → empty place. Refresh was
the only client reset. Same path for Local and Online; MP sync overwrite
of the pending queue was checked and is not required for the lock.

Fix: retarget lock is **this pointer** (`_queueLockType`) only. After
Confirm / a consumed pair, `resetPlaceQueueGestureState` drops leftover
last-row lock so type B (or the same land) can stage and Confirm again.
B30 Destroyer→Transport mid-gesture retarget still ignored. Confirm + Max
grammar unchanged. SCHEMA 11. GAME_VERSION V2.81.49.

---

## 9.15.26 — V2.81.48 stuck Rejoin / Sign-in-dropped loop (SCHEMA 11)

Robert (via James): every return to the site while still in an online match
shows ONLINE MULTIPLAYER → “Still in the match” → “Sign-in dropped” → gold
“You were away — still in 3RVNJU” → Rejoin → Leave this match. Workaround
was Leave → sign out → sign in. Desired: return / Rejoin restores the live
match. Any player, any live code.

Cause (generic, not 3RVNJU-only):
1. V2.81.47 paints reconnect immediately on lastMatch so the branded loader
   cannot hang — but `_renderReconnect` always said “Sign-in dropped” even
   when Firebase still had a user. lastMatch itself is correct sticky state.
2. Rejoin / restore / Play Online called `startMultiplayerGame(id, { id,
   lobbyCode })` — a stub with no `state` / players. That is Error 3 or a
   silent bounce back to reconnect. Auth flicker makes `joinLobby` fail
   with “Not logged in” and the handler then started from that stub.
3. Boot wrapped resume in a 14s outer timeout shorter than auth + getDoc +
   start (6+8+8). The timeout set `resumedLastMatch = false` and called
   `showReconnectOnly()` on top of an in-flight or finished hydrate.
4. “Leave this match” only set `_rejoinDismissed`; it did not
   `forgetLastMatch()`, so the next visit showed the same screen.

Discarded: a one-off for 3RVNJU; lastMatch being “too sticky” as the
primary bug (it is the resume hint); requiring a full auth cycle to
hydrate. Auth drop is real when IndexedDB restore is late — Rejoin now
waits for `whenReady` and opens Sign In only then.

Fix: one hydrate plan (auth ready → fetch live game doc by id or code →
start only with state/players). Rejoin / boot / Play Online share
`hydrateLastMatch`. Stub payloads fetch before start. Leave on the
reconnect screen clears lastMatch. Reconnect copy is “Sign-in dropped”
only when signed out. Boot does not repaint reconnect over an in-flight
or seated resume. SCHEMA 11. GAME_VERSION V2.81.48.

### Smoke (this PR)

- [ ] Return-to-site while in a live match auto-resumes into the board, or
      Rejoin does, without Leave → sign out → sign in.
- [ ] Rejoin with a late/restored session still hydrates (no Error 3 stub).
- [ ] Leave this match clears the sticky banner; next visit is the normal
      menu, not reconnect.
- [ ] Finished / deleted lastMatch is forgotten, not stubbed as Join.
- [ ] Cold load still reaches home/setup without the branded loader hang.

---

## 9.14.26 — V2.81.47 boot hang + My Games Leave (SCHEMA 11)

Robert Chrome Mac: live cold/return load stuck on the branded loader — gold
bar ~full, “Still loading…”, then “Taking a little longer…” + Reload only.
Same session as the dead My Games Leave control.

Cause (boot): lastMatch from the live games held `dismissStartupLoader` until
`mapRenderer.load()` (Image() never times out) + `auth.whenReady()` +
`startMultiplayerGame({ id, lobbyCode })` (no players/state → Error 3 or a
hung getDoc). The 16s recovery still required Reload. Leave-dead kept
lastMatch set, so every return-to-site took this path.

Fix: never pin the loader on lastMatch — paint reconnect and dismiss, then
resume in a timeout budget. Tile / auth / getGame / resume use `withTimeout`.
Recovery has Continue (dismiss) plus Reload. Leave fix from V2.81.46 stays.
SCHEMA 11. GAME_VERSION V2.81.47.

### Smoke (this PR)

- [ ] Cold load reaches home/setup without Reload.
- [ ] Return-to-site with a last match shows reconnect or the game, not a stuck bar.
- [ ] Continue dismisses the loader; Reload still works.
- [ ] My Games Leave still confirms and removes the row.

---

## 9.14.26 — V2.81.46 My Games Leave was a dead control (SCHEMA 11)

James / Robert: My Active Games rows showed RESUME + red-outline Leave. Leave
did nothing — no confirm, no remove, no error.

Cause: B23 gated the Leave handler on `shouldOpenLeaveConfirm({ eventTarget:
e.target })`. Tapping the word “Leave” can target a Text node with no
`.closest`, so the handler returned silently after stopPropagation. A second
trap: `mergeMyActiveGames` re-listed a game via `startedBy` after the seater
was removed from `playerUserIds`, so a successful leave could still keep the
row.

Fix: resolve Text nodes to their parent; treat `[data-role="leave-game"]` /
`[data-leave-game]` / `[data-leave-lobby]` as Leave; one delegated click on
the My Games overlay calls `leaveGame` / `leaveListedLobby` (same resign /
lobby-leave path as in-game). Confirm, then refresh the list. Starter-only
rows drop after Leave. SCHEMA 11. GAME_VERSION V2.81.46.

### Smoke (this PR)

- [ ] My Games Leave opens “Leave this game?” then the row disappears (or an error).
- [ ] RESUME still opens the match.
- [ ] Waiting-to-start rows also Leave (removed from lobby, not a wipe of all games).
- [ ] In-game Resign / host handoff / all-resign delete unchanged.

---

## 9.13.26 — V2.81.45 tutorial lifecycle + HUD stack + Combat Move (SCHEMA 11)

James he-corrects after rejoin PR 34. Shipped with V2.81.44 in the same window.
SCHEMA 11. Tips stay; they stop auto-showing after PLAYING `round > 1`. Never
show this again persists on `tacticalRisk_phaseGuides`. One phone bottom surface
when a guide/sheet/menu is open. Combat Move naming honesty; land→unit→Confirm
SILO held for Place/Deploy. Phone combat is a full sheet (odds / select /
resolve + sticky safe-area CTA), not a 42dvh clip. Tesla branding off. No lobby/voice.

### Smoke (this PR)

- [ ] Place Capital / Deploy tips still auto-show on a new local match.
- [ ] After the first PLAYING round (`round > 1`) tips do not auto-pop.
- [ ] Never show this again blocks auto-show and Menu → Phase tips.
- [ ] Menu → Phase tips still works after Got it (unless Never).
- [ ] 390 + 500: guide/sheet/menu never stacks on peek chips; Confirm/Resign/Max stay ≥44pt above the home indicator.
- [ ] Combat Move HUD/tip says Combat Move (not Attack); stack → highlighted land → Confirm.
- [ ] 390 portrait + ~844×390 landscape: combat sheet shows Odds / Select / Resolve; Roll / Confirm / Continue / Retreat stay fully on screen above the home indicator.

---

## 9.13.26 — V2.81.44 hide Join form on rejoin recovery (SCHEMA 11)

James screenshot: Online Join Game while sign-in-dropped / still-in-match recovery is active showed “Still in the match” + gold Rejoin CTA **and** the full Join Game form (code, password, Join Game). Copy says do not start a new one; the form invites exactly that.

Cause: `_renderReconnect` always appended `_renderJoin`. Generic rule now: when rejoin recovery is the active path, competing Create / Join / Browse stay hidden until an explicit “Leave this match / find another game” dismiss. Not a 2LPT76 one-off. SCHEMA 11. GAME_VERSION V2.81.44. Shipped with V2.81.45.

HOLDs kept: Confirm grammar; China / Sinkiang merge; SCHEMA 11.

### Smoke (this PR)

- [ ] Reconnect / still-in-match screen: Rejoin is the only primary join action.
- [ ] GAME CODE / PASSWORD / Join Game are not visible or submittable in that state.
- [ ] Create Game / Open Games do not appear on the same screen.
- [ ] Rejoin {code} still joins the remembered live match.
- [ ] “Leave this match / find another game” reveals the normal menu; Rejoin banner remains there.

---

## 9.13.26 — V2.81.43 Settlecoast UX polish (2D, SCHEMA 11, DRAFT)

Paint-first branded `#startup-loader`, phone Confirm chrome (held / unavailable / queued), 44pt + safe-area on primary CTAs, dismissible Place Capital / Deploy / Attack / Fortify tips, How to Play on Local home without sign-in. METHOD in `doc/METHOD-SETTLECOAST.md`. No Three.js, no `@designcodeio/threeui`, no voice. Confirm grammar SILO held. Draft only — not production.

### Smoke (this PR)

- [ ] Cold load never whitescreens; TR loader then home.
- [ ] 390 + 500: Confirm / Max / Resign clear the home indicator; Max still needs Confirm.
- [ ] Rotate mid-turn: phase and queues stay.
- [ ] How to Play from home without signing in; Phase tips reopen from ⋯.
- [ ] Got it / Next / tip chips advance or dismiss without peeking or placing the land under the finger.

---

## 9.5.26 — V2.81.42 polish + multiplayer robustness (DRAFT)

James / FREE TOKEN DAY: live host handoff after Resign, all-resign delete retry, My Games hygiene, presence/sync resume, systemic peek flush, thumb CTA safe-area, push_exhausted rematch polish. SCHEMA 11. GAME_VERSION V2.81.42. Draft only — not production.

HOLDs kept: China merge; capital named Confirm + unit-icon auto-place; type leftover cap; all-resign deletes when no humans; phone shell ≤640 short side; sea hairlines + yellow lanes; desktop+phone capital peek parity.

### P0-8 physical iPhone checklist (cannot run here)

On a real iPhone (Safari) and iPhone-narrow Chrome at 390 and 500:

- [ ] After host Resign with ≥1 human left, remaining human runs AI without a full rejoin; old host cannot.
- [ ] All-resign: game gone from My Games after one refresh; delete fail shows error + retry (not a Join-able finished orphan).
- [ ] Finished / deleted ids never Join or auto-resume.
- [ ] Background / lock / idle ≠ offline for failover; Exit still deletes presence.
- [ ] Phase or seat change clears peek / illegal Confirm; looks-broken bar if Confirm would have stuck.
- [ ] Confirm / Done fully clear of the home indicator; Undo ghost beside. Landscape short-side ≤640 stays phone tray.
- [ ] After a save-failed toast: board matches server, no WAITING lock, no empty rematch / toast loop.
- [ ] ⋯ sheet: Resign is first-viewport (Leave this game), no hunting. Deploy count stays +/−/Max.

---

## 8.30.26 — V2.81.41 Place Capital Confirm; hide merge seams

Robert + Sean on live V2.81.40 desktop: Place Capital never committed (click selected the land, HUD stayed "CLICK YOUR TERRITORY"). Live-build bug — `_phoneCapitalLandName` was phone-only so Confirm never mounted. Sean’s “two Chinas” is the intended Sinkiang merge, not a missing country.

Fix: desktop and phone share `applyCapitalPlacementPeek` (owned land → named Confirm; China/Wake/Germany/Japan stay inspect). `placeCapital` only counts as committed when it returns `true`. Land hairlines stroke merged-territory *external* edges so the old China/ASE internal seam does not draw. No Sinkiang/Libya restore. Sea hairlines + yellow land-bridge lanes stay. SCHEMA 11. GAME_VERSION V2.81.41.

---

## 8.30.26 — V2.81.40 phone battle odds hero

James he-correct on live V2.81.39: mobile battle screen hid the probability (compact bar is display:none on the phone summary), so he could not tell the chance to take the land.

Fix: same expected-hits % as the desktop bar, painted first on the phone summary as a large hero number (`68%` / to take this territory). Summary-first + tap-for-detail stays. No new combat model. SCHEMA 11. GAME_VERSION V2.81.40.

---

## 8.30.26 — V2.81.39 restore all-resign deleteDoc

James 8:09am lock: Resign in Games menu; if ALL players resign, delete the game. PR 28 / live V2.81.38 never-delete was the wrong path (Auto-review / skipped-widget decline is not the product).

Fix: `shouldDeleteGameAfterResign({ humansRemain: false })` is true. `leaveGame` marks finished then `deleteDoc` when no seated humans remain. Rules: admin OR (auth seated player + status finished + uid in playerUserIds). HUD copy says the game is deleted. SCHEMA 11 `surrendered`. Auto-place / type-cap / 36–38 holds stay. No bulk wipe of existing `/games`. GAME_VERSION V2.81.39.

---

## 8.30.26 — V2.81.38 auto-place icon; type-cap leftover; Resign in Games menu

James he-correct on live V2.81.37: after naming an eligible dest, each unit-icon tap should deploy/move/attack THAT type immediately (same as landing planes). Confirm on that path is gone. One eligible bomber still let him keep clicking ("deploy 6 bombers") then placed infantry/tanks. Games menu needed Resign. James declined the one-time wipe — do not delete game documents.

Fix: named dest + icon tap commits one of that type now (Max dumps remaining of THAT type). Exhausted type leftover taps no-op and clear — never convert onto another type. Capital still Confirm. Games ⋯ Resign sets `surrendered` (SCHEMA 11) and finishes the match when no seated humans remain. Game docs are never deleted. GAME_VERSION V2.81.38.

---

## 8.30.26 — V2.81.37 land then unit icon; repeat icon adds +1

James he-correct on live V2.81.36: deploy / move / attack were not "click eligible land, then keep clicking the unit icon" like landing planes. First icon tap staged 1 and further taps no-op'd; land tap could also auto-stage.

Fix: named eligible land first. Each unit-icon tap stages +1 of that type (mixed stacks: repeat each type). Max still dumps remaining of that type. Confirm commits. Illegal dest / sea-vs-land / exhausted type does not add. SCHEMA 11. GAME_VERSION V2.81.37.

---

## 8.30.26 — V2.81.36 sea hairlines; no start tac bomber; tech + mixed attack + phone combat

James he-correct on live V2.81.35: ocean was flat teal (no sea-zone edges); starting tray had a tactical bomber; tech roll count was unclear; mixed-stack attack was unit-by-unit; battle sheet did not fit iPhone.

Fix: phone strokes a capped ~1 CSS-px sea hairline on every water polygon (`rgba(6,36,42,0.55)` on `#44C5BD`). Water-mask stroke+shadow and fat sea dashes stay off in setup. `RISK_STARTING_UNITS` drops tacticalBomber (defs, not a hide). Tech uses named count + Max + Confirm (tap does not spend). Move/attack chips show selected/available per type and a mixed-stack summary before Confirm. Phone combat is a short who-vs-who + types/counts + next-step card; tap a row for details; Confirm stays the thumb. Land hairlines / yellow lanes / China peek / owned Confirm→star+DEPLOY kept. SCHEMA 11. GAME_VERSION V2.81.36.

---

## 8.30.26 — V2.81.35 CSS-px territory hairline; Fit ownership readable

James lookpass of V2.81.34 (`fvll56cmt` / 59833dd): he would replace live V2.80 except borders — Fit/world were continent blobs with no tile edges, ownership unreadable. ROOT: `phoneCountryOutlineWidth` returned 0 in mobile setup and below zoom 0.85; seam was same-color bleed; legal hairline off; map art skipped.

Fix: phone draws a stable ~1 CSS-px `rgba(0,0,0,0.35)` hairline on every land tile, world-px capped at 5 so it cannot stair-step. Water-mask / sea dashes / baked PNG / gold legal grid stay off. Phone Fit keeps unit stacks and ownership flags. SCHEMA 11. GAME_VERSION V2.81.35. No production deploy.

---

## 8.29.26 — V2.81.34 Fit fills-only; China inspect even if dealt

Skeptic remaining after V2.81.33 (`4nqw8gbfh` / 25dbd6c): owned Confirm → star + DEPLOY HOLD. FAIL: Fit + world still read as jagged dark country strokes (water-mask stroke + fat/zero seam AA). China peek still minted `Place Capital: China` when the 2p deal assigned China.

Fix: phone setup skips the water-mask stroke (flat ocean) and sea-zone dashes; land-bridge gold lanes stay. Ownership seam is a 3 world-px same-color seal (not a fat aliased rim). China / Wake / Germany / Japan are inspect-only unless that land is this seat's home. SCHEMA 11. GAME_VERSION V2.81.34. No production deploy.

---

## 8.29.26 — V2.81.33 inspect-only enemy; Confirm commits to DEPLOY; Fit no minimap

Skeptic unique play of V2.81.32 at 500 (`8nm0s2b3u` / 26191e4): gold hairline / sea-clear / setup spine HOLD. FAIL on one load: (1) enemy China peek minted `Place Capital: China` and stacked `Not yours` toasts; (2) Confirm was painted but not clicked — owner guard could silent-no-op; (3) sea KEEP; (4) opening was Germans CAPITAL / empty footer / grey Pacific star while the human was Russians; (5) Fit+world still showed minimap 120×68 and choppy dark strokes.

Fix: document-capture is the only setup peek (no canvas re-apply, no hover leftover, no toast). Named Confirm mounts only from `_phoneCapitalLandName` after an owned peek. Confirm click resolves the owned land (dataset / peek / selected), calls `placeCapital`, then `checkAI()` so 1-human+AI reaches DEPLOY with a star — owner mismatch clears the CTA. Local 1-human+AI seats the human first. Setup Fit shows +/−/Fit only (minimap parked). Ownership seam is 0 during setup. SCHEMA 11. GAME_VERSION V2.81.33. No production deploy.

---

## 8.29.26 — V2.81.32 illegal peek is inspect; Confirm places star; opening camera

Skeptic unique play of V2.81.31 at 500 (`38x3aj75p`): worldwide gold HOLD. FAIL: Place Capital Confirm minted on German Wake / Japan / Manchuria; Confirm on that land left CAPITAL with no star; sea tap kept stale enemy Confirm; opening was Germans CAPITAL / NW Pacific / no Undo after AI Turkey; Fit missed dest and world zoom still read choppy.

Fix: named Confirm is owned-land only (enemy/unowned/sea = inspect, Confirm absent). Confirm on owned land writes capitalTerritory and draws that star. Sea tap during Place Capital clears the CTA. Opening Undo is always on for the current human; camera/Fit seed the home/owned cluster (not Pacific wrap). SCHEMA 11. GAME_VERSION V2.81.32. No production deploy.

---

## 8.29.26 — V2.81.31 owned-only fill-lite; no worldwide gold hairline

James unique play of V2.81.30 at 500 (`m0atf2x5u`): Place Capital peek/Confirm and dark-red HOLD. FAIL: gold/amber hairline on every continent at opening (and on unowned neighbors at Fit). A 2p deal owns ~31 lands worldwide; stroking those gold outlines every neighbor.

Fix: legal marks are gold fill-lite on this player's owned land only. No gold/amber/red hairline grid at opening or world Fit. Peek still supplies the white tile outline. Sea dest bind untouched. SCHEMA 11. GAME_VERSION V2.81.31. No production deploy.

---

## 8.29.26 — V2.81.30 restore Place Capital peek; no dark-red at dest zoom

James unique play of V2.81.29 at 500 (`qojiw5987`): Fit gold-edge and sea dest HOLD. FAIL: opening already had `Place Capital: United Kingdom` (Start Turn punch-through); peeking Karelia left the UK Confirm stale; dest-cluster zoom ≥ 0.85 brought back baked map-art plus `#3d2800`/faction dashes on Eire/Sweden/Germany.

Fix: handoff overlay is chrome; Start Turn clears any leaked peek. Any land tap names Place Capital Confirm. Phone setup skips map art and dark country strokes at every zoom. Owned/legal is gold fill-lite; gold hairline only at Fit (`< 0.85`). SCHEMA 11. GAME_VERSION V2.81.30. No production deploy.

---

## 8.29.26 — V2.81.29 skip baked map-art borders; owned fill-lite only

James unique play of V2.81.28 at 500 (`ax9g4l281`): interaction HOLDs (sea dest, land hides ships, Fit moves, no Map punch-through, no opening star). FAIL: every land still had dark-red country strokes at opening and after Fit. V2.81.28 hid the same-color continent seam (and left baked `smallMap`/baseTiles on screen), so the PNG’s dark-red country ink showed through. Legal fill-lite did not read.

Fix: phone Fit/opening skips baked map art (flat ocean + continent fill). Same-color fill bleed covers polygon gaps — not a dark outline. Dark country strokes stay hidden below zoom 0.85. Owned/legal is gold fill-lite + gold hairline only (no `#3d2800` underlayer, no faction-red `#B22222` hairline at Fit — that read as worldwide country strokes). Sea dest bind untouched. SCHEMA 11. GAME_VERSION V2.81.29. No production deploy.

---

## 8.29.26 — V2.81.28 worldwide outline kill; sea dest bind; Fit + map-tool chrome

James unique play of V2.81.27 at 500: spine / named Confirm / land-hides-ships / no opening star HOLD. FAIL: every land still had a thin dark-red country stroke (dest-cluster zoom sat above the 0.4 hide); Indian Ocean hit-test did not rename dest (capital lock + adjacency gate); user Fit was a no-op on the Eurasia cluster; Map − punched through to Soviet Far East.

Fix: phone hides country strokes and ownership-seam ink below zoom 0.85. Legal ink stays owned land only. Any empty/friendly existing sea zone binds dest + sea/air chips. User Fit that does not move the camera widens to world. +/−/Fit / minimap are chrome, not canvas peeks. SCHEMA 11. GAME_VERSION V2.81.28. No production deploy.

---

## 8.29.26 — V2.81.27 world-Fit hairline; owned-only legal; sea chips gate

James unique play of V2.81.26 at 500: setup / named Confirm / chip wrap / Europe Fit HOLD. FAIL: world Fit painted thick aliased dark-red country strokes on UK/Spain/Italy (not owned-only ink); Deploy land dest still offered ships; Place Capital opening still showed a Middle East capital star.

Fix: hide country outlines below zoom 0.4. Continent fill seals seams with a same-color hairline (no dark stair-step strokes). Legal marks are fill-lite + one faction hairline on owned land only — no ink underlayer, no sea-zone strokes at Fit, no UK/Spain/Italy unless owned. Place Capital draws no capital stars. Land dest hides sea chips; sea dest hides land-only chips. SCHEMA 11. GAME_VERSION V2.81.27. No production deploy.

---

## 8.29.26 — V2.81.26 capital star kill; per-tile legal ink; sea-on-ocean; Fit dest; 4/8 setup

James unique play of V2.81.25 at 500×632: setup spine PASS. FAIL Place Capital opening star+glow on SE Asia; continent-scale dashed red hull (`data-phone-legal=31` collected, not drawn as per-tile ink); Fit framed empty Pacific / world+ocean; Deploy chips overflowed past 500; leftover inspect card into Deploy; setup row gutter 26 and Teams as a 44×44 bare checkbox; sea units could not sit on ocean.

Fix: Place Capital opening paints no capital star/glow until Confirm (`capitalTerritory` only). Owned/legal lands get per-tile faction-color edge + fill-lite (solid at world Fit, not a continent hull). Country borders scale to ~1.25 CSS px at min zoom. User Fit / Deploy-open frames dest/capital cluster (unwrap, not Pacific). Capital Confirm still does not auto-Fit. Sea units use the same named-Confirm/Max pair on legal sea zones. Setup row gutter is 8; mark-to-name 4px; Teams is a 114×44 On/Off control. Deploy chips wrap inside 500. Tile select 150ms / confirm 250ms pulse on the land. SCHEMA 11. GAME_VERSION V2.81.26. No production deploy.

---

## 8.29.26 — V2.81.25 faction-color dashed legal edge

V2.81.24 painted dashed gold + gold fill-lite on owned land before tap, and a drag no longer peeked. Gold still sat next to the ivory map chrome and could read as the same band. Opening Place Capital / Initial Deploy now strokes a Poly dashed faction-color edge (Russians #B22222) plus gold fill-lite on owned land only. Unowned keeps the cream chrome. Pan ≠ peek. SCHEMA 11. GAME_VERSION V2.81.25. No production deploy.

---

## 8.29.26 — V2.81.24 gold legal marks; pan ≠ peek

James unique play of V2.81.23 at 500×632: setup spine / named Confirm HOLD. FAIL Rule 5: Place Capital opening painted a solid cream hex-edge that matched the baked map chrome on India and East Indies. Owned Russian land stayed continent green 136,163,70 until peek. A drag that started on a land also peeked that land on pointerup.

Fix: first paint of Place Capital / Initial Deploy draws a dashed Civ gold-hex edge (#f5c518) plus gold fill-lite on owned land only — not cream chrome, not peek-only. Peek commits on pointerup when the gesture moved < 12px; a drag pans without selecting. Confirm row and setup spine unchanged. SCHEMA 11. GAME_VERSION V2.81.24. No production deploy.

---

## 8.29.26 — V2.81.23 legal marks on opening paint

James unique play of V2.81.21 at 500×632: setup spine / 4/8 / named Confirm / camera / land-then-unit HOLD. FAIL Rule 5: Place Capital opening (and Initial Deploy opening) had no owned-land edge. Marks only appeared after tap (white outline + pale fill = peek select). The paint loop already collected owned names; the stroke was a 2 CSS-px dark hairline on the default brown borders, so the opening looked unmarked V2.80.

Fix: first paint of Place Capital and Initial Deploy draws a 5 CSS-px dashed gold Poly edge plus 0.22 fill-lite on owned land only — not a world wash, not peek-only. Unowned peek stays inspect-only. Setup spine and Confirm row unchanged. SCHEMA 11. GAME_VERSION V2.81.23. No production deploy.

---

## 8.29.26 — V2.81.21 eight P0 visual rules

Living brief: setup spine (mark → name → occupant/meta, one column at 500), 4/8 rhythm, every data row, type, legal marks before tap, named Confirm only primary, three motion beats, labels vs stacks. Occupant is on the same 44pt row; color is a 10pt pip. HUD is flag → power → one phase word. Deploy copy is "to <land>". Peeked tile hides its map name. No bounce. SCHEMA 11. GAME_VERSION V2.81.21. No production deploy.

---

## 8.29.26 — V2.81.20 phone alignment system (not a logo patch)

James HE-CORRECT / LOCK: HOLD so far was interaction grammar. Setup logos independently center-aligned was the instance of a missing row system. Desktop `.player-card.modern` (column + optically centered roundel) was still the phone seat class.

Fix: phone seats drop `player-card modern`. One row grammar across setup, lobby home, HUD identity, ⋯ sheet, player roster, and unit/place rows — mark left, copy on the same baseline, shared gutter. Seated vs unseated does not re-center. Short press/select motion only; camera is not animated. Occupant/Teams/Start, Max/Confirm, and land-then-unit HOLDs unchanged. SCHEMA 11. GAME_VERSION V2.81.20. No production deploy.

---

## 8.29.26 — V2.81.19 setup logos share one left gutter

James play of V2.81.18 at ~500: seated Russians/Germans put the roundel optically centered above the name. Unseated British sat left of "Tap to add". Logos did not share a vertical axis.

Fix: every phone faction card is one row — logo left (42px gutter), name + Selected/Tap to add on the same baseline, check at the end. Seated vs unseated does not re-center the roundel. Occupant Human/AI, Teams, Start Game, and in-game HOLDs (camera / land-then-unit / Max / Confirm) unchanged. SCHEMA 11. GAME_VERSION V2.81.19. No production deploy.

---

## 8.29.26 — V2.81.18 Max must not eat Confirm

James unique-deploy play of 7ba5026 / V2.81.17 at 500×632: camera PASS, land-then-unit PASS, Max does not auto-commit PASS. FAIL: Max inherited `pp-confirm-btn` `width:100%` and painted 396×128. Confirm hung off the right edge (~4px, label unreadable).

Fix: Max is a compact 44pt secondary (not the green primary). Confirm stays the wide thumb verb and stays fully on screen at 390 and 500. Place Capital stays Undo + Confirm only. Camera / land-then-unit / Max-does-not-commit unchanged. SCHEMA 11. GAME_VERSION V2.81.18. No production deploy.

---

## 8.29.26 — V2.81.17 James lock: one land+unit grammar

James unique-deploy play of e398ee6 / V2.81.16: (1) Place Capital Confirm yanked the camera (auto-Fit). (2) Land-then-unit still failed on iPhone touch — mouse kept the named land, his device did not. (3) No Max. Sweep: reinforce / attack / fortify still used first-tap-commits or a type-count shop.

Fix: capital Confirm no longer auto-Fits. Peek chrome is the chip row / hint / CTA (pointer-events auto); leftover-tall footer stays none. Unit chip selects on pointerdown and freezes the named land. Peek skips when the point is in that chrome even if the target is the canvas. Max sits in the thumb with Confirm and does not commit. Mobilize stages then Confirm. Combat / fortify stay peeked with the same land→unit→Max→Confirm grammar; attack Confirm stays the irreversible exception. Purchase is unit+Max+End Phase (no land pair). SCHEMA 11. GAME_VERSION V2.81.17. No production deploy.

---

## 8.29.26 — V2.81.16 P0 deploy pair; chrome off the board

James unique-deploy play of c27a303 / V2.81.15 at 500×632: land tap outlined Ukraine but the footer stayed "Tap a unit and a territory". Infantry chip then read "Tap land to stage here". Confirm never appeared.

Cause: V2.81.15 treated leftover-tall `.pp-bottom-actions` as a map-block, so a Ukraine tap never wrote `_phoneDeployLandName`. Hint and Confirm both read `selectedTerritory` (empty). Unit chip staged against a null dest.

Fix (P0-1–P0-5): staged land name is the dest. Land-then-unit names the land before the chip; the chip keeps that land and mounts `Deploy 1 infantry · <land>`. Peek hit-test is tray verbs only. Confirm pointerdown still does not retarget the map. One phase chip; labels off the stack; human unit words; 500 keeps the bottom tray; Place Capital Confirm beside Undo; Fit frames the player's owned-land region (capital cluster if worldwide). SCHEMA 11. GAME_VERSION V2.81.16. No production deploy.

---

## 8.29.26 — V2.81.15 Deploy is Deploy; no footer punch-through

James unique-deploy play of 34d4429 / V2.81.14 at 500×632: (a) setup overlap PASS. ⋯ PASS. (b) land-then-unit FAIL. China + infantry staged "To China" + Deploy 1. First thumb Deploy punched through the peek tray, re-selected East Indies, footer became "To East Indies". Second tap deployed to East Indies.

Cause: document-capture setup peek hit-tested the map under Deploy (`shouldIgnorePanelBox` skipped the tray box for UNIT_PLACEMENT). pointerdown retargeted selectedTerritory and flush-rendered before click.

Fix: Deploy / tray chrome is not a land peek. Peek always honors the visible tray box. UNIT_PLACEMENT does not ignore that box. Pointerdown on Deploy commits the staged land (`_phoneDeployLandName`). Click of that gesture does not place twice. China stays China. (a) and ⋯ kept. No chip-on-name work. SCHEMA 11. GAME_VERSION V2.81.15. No production deploy.

---

## 8.29.26 — V2.81.14 no overlapping labels; land-then-unit dest

James unique-deploy play of 704fe2a / V2.81.12 at ~500×640: seated green check sat on Russians / Germans. Teams sat tight on its label. Land-then-unit was not obvious. ⋯ was a no-op (fixed in 1c2064c, kept here).

Fix: phone seat check is a flex sibling, not the desktop absolute badge. Teams label and checkbox stay on one row with a gap. Inspect / combat / ⋯ titles ellipsize. Deploy pair hint names the land (`Tap a unit for <land>` / `To <land>`) so land-then-unit and unit-then-land both read. ⋯ still opens the short 5-item sheet on this pointer. SCHEMA 11. GAME_VERSION V2.81.14. No production deploy.

---

## 8.29.26 — V2.81.13 header ⋯ opens the short sheet

James unique-deploy play of 704fe2a / V2.81.12 at ~500×632: (a) setup in-box / Teams / puck HOLD. (b) unit+land either order then Deploy HOLD. Leftover: header ⋯ did not open the sheet.

Cause: document-capture Place Capital / deploy peek hit-tested the map under the ⋯ and `hud._render()`'d before click, so the toggle never arrived.

Fix: HUD chrome (⋯ / Map / sheet) is not a land peek. Phone ⋯ opens the short 5-item sheet on this pointer (Players, Territory, Log, Game Rules, Save & Exit). Not a second lobby. Not a 4-tab bar. Peek hides while open. No circular puck. (a)(b) unchanged. SCHEMA 11. GAME_VERSION V2.81.13. No production deploy.

---

## 8.29.26 — V2.81.12 setup controls in-box; pair then Deploy

James unique-deploy play of 106284b / V2.81.11 at ~500×640 (01-setup.png, 06-deploy-peek.png): Teams was a huge native white square hanging beside Starting IPCs. Occupant/select still felt tight. Circular list puck sat on the German card, the map, and the ⋯ sheet. Deploy was still type → count → Deploy (tank preselected, stepper always up).

Fix: seat is the card — swatch, Human/AI, Teams, IPCs stay inside at 44–48px. Teams is a styled 44×44 box (`appearance: none`), not a native checkbox. Preview comment/list puck opted out (meta + header + CSS). Deploy is unit+territory (either order): first pair peeks/stages 1, stepper appears after, thumb Deploy commits. No covering Units list. Place Capital peek then Confirm, short ⋯, one-finger pan, Zoom/Fit behind Map stay. Holds 1–4 unchanged. SCHEMA 11. GAME_VERSION V2.81.12. No production deploy.

---

## 8.29.26 — V2.81.11 Polytopia-thin deploy; short ⋯ sheet

Addendum on the same HE-CORRECT: after V2.81.10 peek, the tray still stacked meta + hint + chips + qty + Deploy, and ⋯ was a full-screen second lobby with a player roster. Map/⋯ read as chrome on the art.

Steal (comparison only): stage on the chip + one thumb Deploy. MENU is a short sheet under the HUD (max 52dvh), no roster reprint, no 4-tab bar. Peek hides while ⋯ is open. HUD is opaque. Same-finger pan after capital stays. Holds 1–4 unchanged. SCHEMA 11. GAME_VERSION V2.81.11. No production deploy.

---

## 8.29.26 — V2.81.10 Initial Deployment peeks like Place Capital

James unique-deploy play of 3761692 / V2.81.9 at ~500×640: holds 1–4. After Confirm on Mongolia the board was gone — opaque 4-tab Units/Players/Territory/Log sheet, grey Select units, Map/⋯ and a list puck on the art. He could not pan. Menus stacked.

Cause: `shouldPeekPhoneTray` forced UNIT_PLACEMENT open (`trayExpanded = true`). Peek hid +/−/MAX/Deploy in `.phone-tray-body`, so deploy stayed a covering sheet. Setup pointerdown peeked and returned without starting the camera, so a land press could not pan.

Fix: Initial Deployment peeks (chips that scroll + pinned +/−/MAX + one thumb Deploy). Players/Territory/Log stay in the ⋯ sheet. No detent tabs or ▾ list. Owned-land tap peeks; Deploy commits. Same finger can pan after peek. Zoom/Fit/minimap stay off the art until Map. Holds 1–4 unchanged. SCHEMA 11. GAME_VERSION V2.81.10. No production deploy.

---

## 8.29.26 — V2.81.9 Place Capital peek assigns on a 500×640 named-land tap

James unique-deploy play of 6894df7 / V2.81.8 at ~500×640 (not 844): hold 1 PASS. Hold 4 FAIL. One tap on Ukrainian S.S.R. (named land): yellow outline, no star, phase stayed PLACE CAPITAL. Thumb tray empty — hint only, no Confirm, no Undo. Scrolling the tray cleared the highlight.

Cause: at 500×640 the leftover-tall peek `#sidebar` still ate the map tap (`shouldBlockMapSelect` / canvas mousedown routed to the panel). Hover painted the gold outline; `_phoneCapitalLandName` never set. Playwright’s 844 / y=90 click missed that overlap.

Fix: Place Capital ignores the panel box for peek. Document-capture pointerdown assigns owned land even when the sidebar is on top. Confirm / Undo stay the only panel hits. Peek sidebar `overflow: hidden`. No leftover-click / 450ms / next-frame gates. Holds 1–3 unchanged. SCHEMA 11. GAME_VERSION V2.81.9. No production deploy.

---

## 8.29.26 — V2.81.8 peek tray chrome is the only map-block; Confirm mounts from peeked land

James unique-deploy play of e4bbd2e / V2.81.5 at ~500 CSS px on a fresh table: hold 1 PASS. Hold 4 peek holds, Confirm FAIL worse than V2.81.4. First Novosibirsk tap: yellow outline, no star, phase stayed PLACE CAPITAL. Thumb tray was an empty ~85px panel — hint “Tap your land, then Confirm”, no Confirm, no Undo. Re-tap still empty. Buttons were not in the UI.

Cause: leftover-click / delay / flush swings (30ba311 commit; f028a45 Undo-only; e4bbd2e empty tray). Peek `#sidebar` still computed a tall leftover box, so `containsPoint` treated map taps as in-panel and never assigned the land. Owner-gated Confirm then dropped the button. Last working tray after a peek was sha 22d4b13 (second tap).

Fix: peek hit-test is only `.pp-bottom-actions` / `.pp-seat-chip`. After a valid peek, mount `Place Capital: <land>` Confirm with Undo ghost on one row from selected land or `_phoneCapitalLandName`. No leftover-click arming, no 450ms ignore. Thumb Confirm is the only commit. Holds 1–3 unchanged. SCHEMA 11. GAME_VERSION V2.81.8. No production deploy.

---

## 8.29.26 — V2.81.7 Place Capital Confirm from peeked land name

James unique-deploy play of e4bbd2e and the a65cae0 V2.81.6 unique URL still had no Confirm after a valid peek. Unique-URL replay (jh73v1z7q) showed outline + “Click landed” but an empty tray — mouseup of a peeked gesture did not paint Confirm, and owner-gated render dropped the button.

Fix: peek stores `_phoneCapitalLandName` and flush-renders `Place Capital: <land>` from that name (22d4b13 row, Undo ghost beside it). Confirm commits only if the pointer started on that button. SCHEMA 11. GAME_VERSION V2.81.7. No production deploy.

---

## 8.29.26 — V2.81.6 restore 22d4b13 Place Capital Confirm tray

James play of sha e4bbd2e / V2.81.5 at ~500 CSS px: hold 1 PASS. Hold 4 peek holds, Confirm FAIL worse than V2.81.4: first Novosibirsk tap peeked (yellow outline, no star) but the tray was an empty ~85px panel — hint only, no Confirm, no Undo. Re-tap still empty.

Cause: three swings around leftover-click (30ba311 flush-on-pointerdown committed; f028a45 next-frame omitted Confirm; e4bbd2e flush + 450ms ignore still left an empty tray). mouseup of a peeked gesture returned without painting the 22d4b13 Confirm row.

Fix: pointerdown on owned land peeks only (outline, no Confirm in the DOM). mouseup of that gesture paints `Place Capital: <land>` and the Undo ghost on one row — the last tray that actually existed after a peek (22d4b13). No delay, no leftover-click ignore, no extra flush gate. Thumb Confirm is the only commit. Holds 1–3 unchanged. SCHEMA 11. GAME_VERSION V2.81.6. No production deploy.

---

## 8.29.26 — V2.81.5 Confirm mounts after Place Capital peek

James play of sha f028a45 / V2.81.4 at ~500 CSS px: hold 1 PASS (sibling occupant band). Hold 4 peek PARTIAL, Confirm FAIL: first owned-land tap peeked (yellow outline, no star, phase stayed PLACE CAPITAL) but the tray never mounted Confirm — hint + lone Undo only; DOM had no Place Capital button. Re-tap / scroll still stuck.

Cause: V2.81.4 scheduled Confirm on the next frame so a leftover click could not hit it. That rAF never painted the button (or a later flush cancelled it). Leftover-click ignore is a dispatch guard, not a reason to omit Confirm.

Fix: pointerdown on owned land peeks and flush-renders Confirm immediately. `_phoneSetupPeekTerritory` keeps the CTA if `selectedTerritory` drops. place-capital is still ignored for 450ms after that peek. Thumb Confirm is the only commit. Undo stays the 62px ghost beside Confirm. Holds 1–3 unchanged. SCHEMA 11. GAME_VERSION V2.81.5. No production deploy.

---

## 8.29.26 — V2.81.4 peek ≠ commit; seat check on this pointer

James play of sha 30ba311 / V2.81.3 at ~500 CSS px: hold 1 PASS (two seated 48px occupant rows). Hold 4 FAIL: first owned-land tap instantly committed the capital (no Confirm); German AI placed in the same beat. Seat checks painted late (Germans then British appeared together). DEPLOYED THIS ROUND 0/6 was clipped by the Units hint.

Cause: peek flushRendered Confirm under the same pointer, so the leftover click hit Place Capital. Full lobby `_render()` in pointerdown deferred the check paint and shifted the next card under the finger.

Fix: own-land pointerdown peeks only (outline + scheduled Confirm). place-capital is ignored for 450ms after that peek. Confirm is the only commit. Seat check paints on this pointer; occupant tools stay a sibling band. Deployed chip sits in the peek chrome, not under the sticky hint. Holds 1–3 and the Confirm row unchanged. SCHEMA 11. GAME_VERSION V2.81.4. No production deploy.

---

## 8.29.26 — V2.81.3 unclip two seats + first tap after Start peeks

James correction on sha 22d4b13: hold 4 is not totally dead. First tap after a phase/screen change is swallowed; the next tap peeks; thumb Confirm works. Hold 1 still P0 (two seated cards clip the 48px occupant row).

Cause: leftover-click guard after seating Russians also swallowed Germans' pointerdown (second seat never appeared, so the next card still covered the occupant row). First map tap after Start / handoff used a stale camera and/or started a pan (`wasDrag`) so mouseup never painted.

Fix: ignore leftover clicks only for the same faction; a different card seats on this pointer. Occupant tools stay a sibling band with `overflow: visible`. Place Capital peeks on pointerdown, refits the camera once on a miss, and does not start a pan on that gesture. Holds 2–3 and the Confirm row unchanged. SCHEMA 11. GAME_VERSION V2.81.3. No production deploy.

---

## 8.29.26 — V2.81.2 occupant band + first-tap peek (22d4b13 correction)

James second play of sha 22d4b13: hold 4 is not totally dead. First tap after a phase/screen change is swallowed; the next tap peeks; thumb Confirm works (Undo 62×48 beside Place Capital 396×48). inspect≠commit holds. Hold 1 still P0: two seated cards clip the 48px occupant row.

Cause: `.player-card { overflow:hidden }` plus flex-shrink hid the occupant row under the next card. First map tap after Start / Place Capital / a tray re-render landed on mouseup as wasDrag or a leftover click after `_render()` unseated the same faction card.

Fix: occupant Human/AI + swatch live in a sibling `.lobby-phone-faction-tools` band outside the card. Phone seats on pointerdown (leftover click ignored). Place Capital / Initial Deployment peek on this pointerdown and paint immediately. Holds 2–3 and the Confirm row unchanged. SCHEMA 11. GAME_VERSION V2.81.2. No production deploy.

---

## 8.29.26 — V2.81.1 seated occupant clip + dead Place Capital taps (500 play of 22d4b13)

James live play of sha 22d4b13 / V2.81 at ~500 CSS px: holds 2 (IPC 44, Teams 44×44) and 3 (one chip, no ticker, Tap, bottom tray) PASS. Hold 1 FAIL: two seated cards clipped the 48px occupant row under the next card (~10px sliver). Hold 4 FAIL: Ukraine / Russia / Karelia taps were dead (no outline, no Confirm); leftover Turn Summary (Germans / ✕ / OK) still in the DOM.

Cause: `.lobby-phone-factions` is a flex column and `.player-card` has `overflow: hidden`, so seated cards shrink and the swatch + Human/AI sit under the next card. Turn Summary used class `turn-summary-overlay` while hide CSS targeted `.turn-summary-modal`, so `hidden` never took it out of the hit stack.

Fix: seated cards `flex-shrink: 0` / `overflow: visible` with a 130px min-height occupant band (still 48px controls). Overlay hide is `display:none` + `pointer-events:none`; local / setup never shows the sheet; hide on game start. Peek tray box is pointer-events none except the CTA chrome. inspect≠commit kept. SCHEMA 11. GAME_VERSION V2.81.1. No production deploy.

---

## 8.29.26 — V2.81 iPhone polish (390 play of V2.80 + 500px addendum)

James + CoS FACT from live 390 of production V2.80: seated occupant/color chips and Teams / Starting IPCs were below 44pt; Place Capital HUD triple-repeated the phase plus a stale “Last action: Germans' turn begins” and “Click:” on a phone; +/−/Fit sat on the art; Undo was the blue primary and Confirm stacked under it in the home-indicator zone; first-expand Units tabs / body Deploy sat off an 844 viewport.

Phone-only CSS/IA: enlarge the existing Human/AI + color chip and Teams/IPCs to 44–48px; collapse `#hud-clarity` to the one HUD phase chip; Tap copy; hide stale turn-begins last-action; Confirm is the thumb primary, Undo ghost in one row; Map tools on-demand off the board; hide empty capital Units tabs and the body Deploy duplicate.

8.29 addendum (live V2.80 at ~500 CSS px): the 280px side rail came back because the phone floor was 480. Phone bottom-tray / no-rail is now ≤640 (JS + CSS) so 390 and the 500 Chrome floor both keep a usable map; tablet split is 641–900. Same pass: hide ticker at 500; Tap copy; Deploy at 0 is ghost “Select units”; one Deploy CTA; hide tooltip on commit / HUD pointerdown; ignore faction-card toggle after native `<select>`; one AI beat (“Germans placing capital…”, never YOUR TURN on an AI seat); flush HUD/panel/canvas on capital tap and zoom (not the next pointer); Undo undoes a staged queue. inspect≠commit kept. SCHEMA 11. GAME_VERSION V2.81. No rules / map / combat / MP / production deploy.

---

## 8.26.26 — V2.80 A3/A4 turn-order rewind on refresh

`ensureInitialDeployPools` used the current seat's wave-1 / 0-placed flags to restock every empty pool. After the first human Done, a host refresh restocked finished seats, extra placement waves ran, and `finishPlacementRound` skipped a finished index (2→0). Restore the starting kit only for the current seat. SCHEMA 11. GAME_VERSION V2.80.

---

## 8.17.26 — V2.79 B41 host lobby dumped home (6V9ZXK)

Same family as B38. Production V2.78, lobby **6V9ZXK** (Bastion's Game), host Bastion / abramlockheed. Host created a 2-player no-AI lobby, stayed at 1/2 (Start not clicked). View dumped to Local Play / Play Online with no Leave, no Start, no Delete Lobby, no surrender. Still signed in. Guest (James) was still joining. Do not treat as surrendered. Rejoin **6V9ZXK** only — no new game.

Cause: a waiting lobby never wrote `lastMatch` (only `startMultiplayerGame` did). Snapshot error / missing-doc flicker nulled `currentLobby` and the UI left the room. `onBack` / resume-miss then called `lobby.show()` (home). A discarded tab restart with no remembered code shows the landing page while Firebase still has the host signed in.

Fix: remember `{ lobbyCode }` on create/join. Snapshot error keeps the last known lobby and does not navigate home. Lost lobby view restores from the live lobby/game doc (or Rejoin 6V9ZXK), never Local Play. Start stays gated until both seated. SCHEMA 11. GAME_VERSION V2.79. No map/rule change.

---

## 8.17.26 — V2.78 ship (CEVX6F B38–B40)

CoS-approved squash to main. SCHEMA 11. No map/rule change. No Vercel billing from this ship.

B38: panel paints at default zoom; signed-in reload resumes the match (or Rejoin), not home / Create Game.
B39: first-wave land kit is real (not “Russians have no land IPC”); + / Max / Undo / Deploy; place 6 and Done.
B40: 2/2 host CTA is Start Game; an already-started lobby reopens that gameId.

---

## 8.17.26 — V2.77 host background killed ZUJMNP; deploy/undo looked broken

Live V2.76 two-human (Bastion host Russians, James guest Americans), game ZUJMNP. Host tab backgrounded ~3 min → host signed out → lobby gone → guest join “ZUJMNP not found” → guest WAITING on a ghost. Client also self-ejected to title / MY ACTIVE GAMES with no click. Same table: Undo passed the turn; own-capital tap ended the turn / opened surrender; game-row click opened “Leave this game?”; Infantry + jumped 1→4 or also added Armour; next YOUR TURN arrived 6/6; Deploy N clipped at y≈733; unit list truncated to tacticalBomber; selection jumped after deploy.

Cause:
- `presenceManager` deleted the presence doc on `beforeunload` (mobile fires that on background). Missing doc + 2 min stale = host offline. `auth_error` + `needsReauth` immediately `stopSync`, deleted presence again, nulled `gameState`, and `lobby.show()`. `leaveLobby` deleted a started lobby when the host seat looked empty. Join-by-code only returned `waiting` lobbies, so a live `starting` match was “not found”.
- Background timers freeze, so even a kept doc went “offline” at 2 min and failover / UI treated the host as gone.
- Guest `startSyncAndWaitForState` flipped the active-player flag on seat change without `loadFromJSON`, so James inherited host `unitsPlacedThisRound=6` and a stale 25 pool. Constructor leftover `turnPhase=purchase` was advertised on every setup push.
- `querySelectorAll('[data-action]')` rebound every render; `+` / Undo `_render()` mid-click retargeted onto Done or another row. Phone one-tap capital / place committed on map tap. Leave sat on the game-row hit target. DEPLOYED counted queued units. Deploy lived in the clipped tray body.

Fix (SCHEMA 11, no map/rules/combat math change):
- Presence doc is deleted only on explicit leave. `visibilitychange` / `pageshow` / `pagehide` write idle/online and heartbeat. Existing idle doc stays idle for 15 min (3 min background ≠ offline). Auth hiccup stays in the match unless the session is actually gone. Started lobbies are never deleted on host leave. Join-by-code finds the live game.
- Persist `turnPhase=setup` during capital/unit placement (never leftover `purchase`). Deep-clone `unitsToPlace`. Guest applies remote state when the version is newer **or** the seat changes. `nextTurn` / Done reset `unitsPlacedThisRound` to 0.
- One delegated panel click + rAF render. `+`/`−`/`Max` are pure one-row queue math; Deploy commits; panel count is units actually placed. Undo never passes. Own land/capital tap selects (Confirm / Deploy are the verbs). Leave is a separate control, not the row. Deploy N sits on the phone peek CTA. `tacticalrisk:your-turn` + `window.__tacticalRiskTurn` for WhatsApp. Tab title uses the same “is it my turn?” predicate as the banner.

Follow-up (same ZUJMNP V2.76 James client, still V2.77 / SCHEMA 11):
- B13 Deploy N placed N−1 (remaining −5 on Deploy 6): each `placeInitialUnit` `_notify()` re-rendered mid-batch and put Undo under the Deploy tap.
- B14 `+` at the 6-cap stole from another staged type: `canAdd` used this-row queued only, so + stayed live at cap; a mid-render retarget hit another row’s −.
- B15 Undo vs DEPLOYED desync / + vanished the restored unit: undo did not always decrement `unitsPlacedThisRound`; `setSelectedTerritory` wiped the queue.
- B16/B17 selection jump + fighter auto-commit: `_scheduleRender` called itself and never painted (shipped V2.77). Stale panel vs live selection. `+` is queue-only; Deploy is the commit.
- B18/B8/B10: Undo and Deploy now have separate peek slots; unit-list scroll is restored; Deploy batch notifies once (no 0-flash, B12).
- B19: ships-only remainder on inland land showed a sea hint, no unit rows, and hid Done until 6/6. Place leftover ships in a legal sea, or Done/skip (does not bounce the seat back).
- B19-James (ZUJMNP V2.76): 1/6, remaining 6 naval-only, only Undo. Same leftover-ship deadlock on a legal sea — Done was sea-gated and lived only on the clipped bottom bar. Done/skip is now on any tile (including valid sea) and in the inline placement actions next to Undo.
- B20: Deploy 1 placed 3 armour (remaining 13→10, round 1→3). Mid-gesture re-render retargeted Deploy onto other + rows. Pointerdown locks the action; Deploy commits that lock only.
- B21: Artillery + auto-committed and ended the turn at 3/6 (no Done click). Same retarget onto Done after leftover-ship Done appeared. + lock cannot become finish-placement; a ghost Done within 400ms of + is ignored.
- B22: Artillery + switched the panel to Log and jumped East US → East Canada. + lock cannot become a tab; a panel gesture blocks the map hit now under the finger.
- B23 P0: Game tab self-navigated to the lobby (auth eject — already on main). Clicking the game *row title* opened surrender. Leave is a compact sibling; title/join never opens the confirm. Do not enlarge Leave.
- B24: Max bumped DEPLOYED before deploy; Deploy 1 placed 0 twice, then a bomber. DEPLOYED is placed-this-round only. Failed Deploy restores the queue.
- Undo lock: place / deploy / purchase / move are undoable by default. Undo is hidden after combat resolve and after Done / next-player pass. Combat math and retreat history are unchanged.
- Turn notice hook: when currentPlayer changes, POST `{ gameCode, currentPlayerName, phase }` to `TACTICAL_RISK_TURN_NOTICE_URL` (window / env / localStorage). Unused if unset. No WhatsApp from the client. No phone numbers.
- E1 presence resume: `visibilitychange` (visible) and `pageshow` (including bfcache) heartbeat now and re-attach Firestore snapshots only if the listener died. Idle/background does not start the 90s host failover. `deleteDoc` stays on explicit leave / real close (`stop()`), not on background. No RTDB `onDisconnect`.
- B25 (E1 FAIL, game vanished): Host tab backgrounded ~3 min → Firebase Sign In (session lost). Rejoin ZUJMNP = "Lobby not found". My Games = "No active games found". Bastion still signed in on other tabs. No surrender. Auth eject called `presenceManager.stop()` which deleted the presence doc (`explicit-leave`). Join-by-code treated empty `playerUserIds` `[]` as not seated. My Games used `array-contains` + `status in` (needs a composite index; `firestore.indexes.json` is empty) and wiped the list on a token hiccup. Session-lost stop keeps the presence doc. Empty `playerUserIds` still seats via `startedBy` / lobby players. Join fetches `games/{lobby.gameId}` when the `lobbyCode` query misses. My Games is two single-field queries (seat + `startedBy`) with client-side status filter.
- James lock (if it can look broken, it is broken): Tab title followed the waiting lock / a stale sync callback while the panel badge followed the loaded seat — "● Your turn" over WAITING. Title, badge, phone seat chip, and the your-turn ping now share `resolveTurnChrome` (seat only). 6/6 this round + 1 still in the pool no longer says "Remaining to deploy: 1"; it is "Still in your pool: 1 next round". Leftover ships keep Done on the peek CTA, inline actions, and the phone tray. My Games row title is Resume; only Leave opens surrender. Join-by-code never says only "Lobby not found" when the match may already be in My Games.
- B25 CONFIRMED (guest still in ZUJMNP): James stayed in Bastion's Turn / INITIAL DEPLOYMENT / WAITING. Host Sign In after E1 background → My Games empty, Join ZUJMNP = lobby not found. Other Bastion tabs still signed in, same miss. No surrender. The game doc was alive (guest snapshot). V2.76 join searched waiting lobbies only; My Games used a compound query; session-lost deleted presence and the started lobby. Product fix: remember `{ gameId, lobbyCode }` locally; join-by-code / My Games `getDoc` that id; a started game with that code is never "not found"; guest sees "Host is reconnecting — stay in ZUJMNP. Do not leave." Idle host is away, not gone. Failover still does not run on idle. SCHEMA 11.
- James lock HUD clarity: the bar under the HUD always answers whose turn (YOUR TURN vs WAITING · name — never stale Your turn over WAITING), the real phase (Initial Deployment, never leftover purchase), 6/6 + leftover as next-round pool copy, last action from the log, and whether the map click landed. After host away: “Still in ZUJMNP — you were away” / “You were away — still in ZUJMNP. The other player is still there. Rejoin.” Silent empty My Games is a fail.
- B26 (ZUJMNP V2.76 James): Join by Code opened My Games, not a 6-char field. Cards were `join` / `rejoin` on a tight 2×2; a phone tap hit the wrong card and `onBack('rejoin')`. Exclusive `join-by-code` vs `my-games`, one delegated switch, Join by Code full-width on phone. Join by Code never opens My Games.
- B27: Game view dumped to home with no click. V2.76 `auth_error` called `lobby.show()`; V2.77 called `handlePlayOnline()` (full menu + Create Game). Session-lost does not leave the game view. If there is no canvas, reconnect-only (last match + code field) — not home, not Create Game.
- B28: After Deploy 1/6, selecting another territory showed 0/6. `loadFromJSON` used `unitsPlacedThisRound || 0`, and `shouldResetDeployedThisRound` treated remote 0 as a reset. Reset only on seat / wave change; same seat keeps max(local, remote). Select never zeros DEPLOYED.
- B29: Max did nothing on TacticalBomber. + / Max required a legal tile (`isValidPlacement`) and exact-type pool lookup. Staging does not need a tile; Deploy still does. `quantityAvailableForType` accepts `TacticalBomber` / `tacticalBomber`.
- B30: Destroyer + also incremented Transport (4→6). Same family as B14 row-offset / steal. Pointerdown locks `data-unit`; a retarget onto another type within 400ms is ignored. One gesture changes one unitType.
- B31: Max hover still selected East US and opened LOG (B22 family). Canvas under the panel and the LOG tab won the hit stack. Queue controls win `elementsFromPoint`; a click whose coordinates sit in the panel never selects a territory; Max lock cannot become a tab. If the canvas ate mouseup, the locked Max still commits.
- B32: + incremented by 2 (Armour 1→3, then every later + added 2). B31 canvas mouseup committed the lock, then the real click applied again. One pointerdown = one ±1; `shouldApplyQueueGesture` is one-shot until the next pointerdown.
- B33: Undo ended the turn (banner → Bastion WAITING). Undo lock was retargeted onto Done. Undo cannot become finish-placement; overlay commit never Done.
- B34: Clicking own capital (East US) to select it ended the turn at 0 deployed. Map / overlay click must not Done. Own-land tap still only selects.
- B35: Next YOUR TURN arrived DEPLOYED 6/6. Spectated host 6 was kept by the B28 max() after the seat flag flipped. Reset when `unitsPlacedThisRoundOwnerId` is not the new seat. Same-actor stale 0 still keeps local 1 (B28).
- B36: One Infantry + jumped 1→4 and added Armour. Compatibility mouse after the pointer click reset the one-shot and stole a row. Do not begin a new queue gesture within 400ms of an apply. Overlay commit is + / Max only.
- E1 / B25 P0 (ZUJMNP died): Host backgrounded → Sign In on that tab → Join ZUJMNP = “Lobby not found”, My Games empty, while the guest was still in the match. Then the game died. `auth_error` treated `!getUser()` as `confirmedSignOut` and self-ejected. A null user after background is not Sign Out. Heartbeat on every `visibilitychange` (hidden → idle) and `pageshow` (including `persisted`). No self-eject. No sign-out on background. Last-match stub keeps My Games listed when seat/`startedBy` queries miss. Remembered `gameId` alone is a join — never “Lobby not found” for the live match. Guest stays; host reconnects to the same game. SCHEMA 11.
- E1 / B25 (V2.77 live reload): Signed-in Bastion tab reloaded to pick up V2.77 → Sign In form. `setPersistence(browserLocalPersistence)` on every init raced IndexedDB restore and dropped the session. `onAuthStateChanged` also awaited a Firestore lastLogin write before setting `currentUser`, so Play Online saw a null user. Removed `setPersistence` (`getAuth` already persists). Apply the Firebase user immediately; lastLogin is best-effort. Play Online / AuthScreen wait for `authStateReady` and show “Restoring your session…” — not the password form — until restore finishes. Reload is not a sign-out. SCHEMA 11. GAME_VERSION stays V2.77.
- B37: Join Game GAME CODE autofilled leftover text (BICKFO); optional password autofilled a leftover value. Browser autocomplete treated the 6-char code as a name and the lobby password as a saved login. `autocomplete="off"` + unique names (`tr-join-lobby-code` / `tr-join-lobby-secret`). Join does not prefill last-match into the code field (Rejoin button still exists). Do not log or store the lobby password. SCHEMA 11. GAME_VERSION stays V2.77.
- B38 (CEVX6F): Host player panel `innerText` empty at default zoom; Ctrl+minus painted it; reload dumped a signed-in host to home. `#sidebar` z-index 20 lost to `#zoom-controls` (50). Phone peek hid `.phone-tray-body` (the + / Max / Undo / Deploy sheet). First paint with no `currentPlayer` wiped the DOM and waited for resize. Boot never auto-resumed `lastMatch`. Sidebar is z-index 60. Initial deployment does not peek. `show()` paints immediately; empty state says “Loading match…”. Signed-in reload with a remembered `gameId` reopens that match.
- B39 (CEVX6F): Russians initial deploy showed DEPLOYED 0/6, Remaining 1, LAND (0), only NAVAL Transport ×1 — no Infantry, no +, no Max, no Undo, no Deploy/Done. Not “Russians have no land IPC.” `RISK_STARTING_UNITS` still has 9 infantry. Verified causes: peek hid the sheet; Firestore/JSON can coerce the pool to `{transport:1}` / numeric maps; a missed player-id key reads as empty. Coerce + key alias + restore the starting kit on wave-1 / 0-deployed / no-land-or-air. Undo and Deploy always paint. First seat can place 6 and Done.
- B40 (CEVX6F): 2/2 host button still said “Create Game” (`isPublished === false` is the publish CTA, and publish kicked the host to Browse). Host primary is always **Start Game**. Start publishes if needed and stays in the lobby. “List in Open Games” is optional and does not leave the room.
- CEVX6F hold (same PR, do not start a new game): Start on a lobby that already has `gameId` / status `starting` reopens that doc — it does not `setDoc` a second match. Failed signed-in resume of the last code is reconnect-only (Rejoin CEVX6F), never the Create Game menu. A healed first-wave pool is pushed on the same game doc. SCHEMA 11. GAME_VERSION stays V2.77.

Harness: `node tools/test-presence-and-deploy.mjs`, `node tools/test-setup-phase-guard.mjs`, `node tools/test-placement-ux.mjs`, `node tools/test-tablet-chrome.mjs`, `node tools/test-mp-turn-sync.mjs`, `node tools/test-undo-and-turn-notice.mjs`.

---

## 8.16.26 — V2.76 AA fire silent; phone rotate swaps chrome; empty rematch after push_exhausted

Live V2.75 playtest. Unit placement PASSED. Guest Robert007 dump 2026-08-16T23:49:45Z: playing / combat, local v89, isActivePlayer true, not host. Sync: v85 purchase; v86–87 combat_move; v88–89 combat; v90 combat ×3; push_failed ×3 (version undefined); push_exhausted. James + Robert: AA unclear; phone rotate horizontal→vertical weirdly changes UI; yellow toast then the same Anglo-Sudan Egypt combat again with no enemy units.

This game may still be playable — new build is V2.76; do not abandon the table.

Cause:
- `_rollAAFire()` applied casualties and `_proceedAfterAAFire()` immediately. The readable block (dice + “AA Fire Results: N hit(s)”) only rendered on `selectAACasualties`, which the manual path never stayed on. Auto-battle blipped through AA in 150ms.
- `shouldUseMobileShell` / `initMobileShell` were width-only (`≤480` / `max-width: 480px`). iPhone landscape is 667–932 × ~390, so rotate dropped `html.mobile-shell` into the 481–900 tablet tree; rotate back restored phone chrome.
- `push_exhausted` → `syncFromAuthoritativeState` → `showNextCombat` rebuilt attackers/defenders from current units on `combatQueue[0]`. If the commit landed (defenders gone) but the territory stayed in the queue, it reopened a 0-enemy rematch. Exact toast: “Could not save — game re-synced to the last confirmed state. Please retry your move.”

Fix (UI / chrome / queue skip — SCHEMA 11, no rule/map/odds change):
- After AA rolls, stay on `aaResults`: who shot (defending AA), dice, hits, which aircraft died (cheapest first, no attacker choice). Continue proceeds. Auto-battle paints then pauses 600ms. One-line action-log entry.
- Phone if width ≤480 (height omitted), or min(width,height) ≤480 AND max <1024 (below iPad). Plus / Pro Max landscape (926–956 × 428–440) stay phone. `initMobileShell` uses innerWidth + innerHeight and re-applies on resize / orientationchange. Desktop windows (1280×400 / 1280×800) and iPad 768×1024 / 1024×768 stay frozen; 481/772/900 with no height stay tablet.
- Never show a combat against zero enemy combat units (factory excluded; AA-only still a fight). Empty queue heads dequeue as already resolved. If both sides remain, reopen the real fight. `_reloadRemoteState({force:true})` still restores pre-combat armies when the commit did not land.

Harness: `node tools/test-combat-ui.mjs`, `node tools/test-tablet-chrome.mjs`, `node tools/test-mp-turn-sync.mjs`.

---

## 8.16.26 — V2.75 host stuck on own unit_placement seat; AI paused until a guest is online

Live V2.74 playtest. Guest Robert007 dump 2026-08-16T23:22:14Z: phase=`unit_placement`, leftover constructor `turnPhase=purchase`, round 1, local v40. Current = James (host). Guest `isActivePlayer=false` (correct). Sync: Robert v23, then Hard Bots v24–33 in ~2s, then James current v34–40 for ~80s. Two table reports: (1) stuck on James's turn; (2) AIs only run after another human joins. This game is dead — new game after Vercel is V2.75.

Cause:
- V2.72/V2.73 waiting lock: human `finish-placement` sets `isWaitingForSync`. Host AI `finishPlacementRound` then `pushStateNow()`; while `isPushing`, `onSnapshot` updates `_updateActivePlayer` but does not fire `state_updated` / `turn_changed`, so the V2.73 clearer never runs when AI hands the seat back to the host.
- `mayRunAI` required presence-doc `anyHumanPresent`. iPhone host often looks `offline` (background/lock/heartbeat), so AI paused until a guest came online.

Fix (UI/sync safety — SCHEMA 11, no rule/map change, leftover purchase still not healed):
- After a local or remote state apply, `isWaitingForSync` drops when `currentPlayer.oderId === localUserId`. Done's optimistic lock still covers the next seat (double-tap skip stays illegal). Spectator overlay stays seat-based.
- A seated local human client counts as present even if the presence doc is stale. Unattended (no local seated human, no online humans) still pauses. `DEFAULT_AI_RUNS_WHEN_UNATTENDED` stays false. Host-only AI writer unchanged.
- Purchase / trade / buy actions require `phase === PLAYING` (leftover setup `purchase` stays inert).

Harness: `node tools/test-mp-turn-sync.mjs` (host lock after local AI handoff; local-human present), `node tools/test-setup-phase-guard.mjs`, `node tools/test-placement-ux.mjs`, robustness B2.

---

## 8.16.26 — V2.74 guest stuck on 2nd initial deployment (illegal phase combo)

Live V2.73 playtest. Guest Robert007 (not host), dump 2026-08-16T22:33:53Z: phase=`unit_placement`, turnPhase=`develop_tech`, round 1, local v24, isActivePlayer true. Players: Robert007, Easy Bot, James, Hard Bot. Sync log: Robert `state_push` with `phase: develop_tech` (`gameState.turnPhase` in main.js); Easy Bot also pushed develop_tech. He had not left. Game is dead.

Cause:
- `loadFromJSON` self-heal treated `develop_tech` as the only valid setup turnPhase, so leftover constructor `unit_placement + purchase` was rewritten to the dump combo, and the dump was then considered already valid (no heal).
- `nextTurn()` was not PLAYING-guarded (unlike `nextPhase()`). A call during unit_placement leaves phase as unit_placement and sets turnPhase to develop_tech — exact dump.
- V2.73 waiting-overlay fix does not cover this: guest was already isActivePlayer.

Fix (UI/sync safety — SCHEMA 11, no rule/map change):
- `nextTurn()` refuses unless `phase === PLAYING`. Setup stays on `finishPlacementRound` / `placeCapital`.
- Load/apply no longer rewrite leftover `purchase` into `develop_tech`. Setup ignores turnPhase; playing UI / techUI / AI `_handlePlayingPhase` / `nextPhase` / `nextTurn` require PLAYING.
- Guest on own 2nd deployment seat sees place-units + Done. Spectator overlay stays off when `oderId === localUserId`.
- Happy path: everyone done → PLAYING + DEVELOP_TECH.

Harness: `node tools/test-setup-phase-guard.mjs` plus existing `test-mp-turn-sync`, `test-placement-ux`, `robustness-harness`.

---

## 8.16.26 — V2.73 waiting overlay stuck on the active player's own seat

Live V2.72 playtest. James (iPhone, host) created a 4-seat game: Robert007 (desktop Chrome, not host), Easy Bot, James, Hard Bot. Capitals placed (Robert → James; host ran the AI seats). Robert's client then showed HIS unit_placement turn — tab title "Your turn", "Robert007's Turn", INITIAL DEPLOYMENT / CLICK TO PLACE UNITS — but a yellow WAITING badge and the spectator overlay "Robert007 is playing" / "You can view the map while waiting." He could not place.

Debug dump (2026-08-16T22:33:53Z): isActivePlayer true, not host, phase unit_placement, current = Robert007. Every `state_updated` line had `isActivePlayer=undefined`. State had actually advanced (v24 current=Robert after the AI seats).

Cause: V2.72 set `isWaitingForSync` on finish-placement (and next-phase handoff). `computeIsLocalPlayerTurn` treats that lock as "not your turn," which paints the spectator overlay even when the loaded seat is you. `state_updated` omitted `isActivePlayer`, so `if (data.isActivePlayer) setWaitingForSync(false)` never ran when a later remote snapshot made this client current.

Fix (shared turn/waiting state — desktop/tablet CSS frozen):
- Remote snapshot that makes you current clears waiting-for-sync (live `checkIsActivePlayer()`, and `state_updated` now carries the flag).
- Spectator overlay / WAITING badge are seat-based: never "You are playing" / "view the map while waiting" on your own seat. Own seat shows place-units UI.
- Done/End still uses the waiting lock so a double-tap cannot skip the next seat.

Harness: `node tools/test-mp-turn-sync.mjs` (active human + overlay illegal; isActivePlayer ⇒ place UI; host vs non-host after AI seats).

---

## 8.16.26 — V2.72 multiplayer Done/pass must persist; leftover bomber cannot lock Done

James on live V2.71: third deployment wave, placed, tapped Done / next player, exited the app. The game did not advance. Rejoin could not finish or pass — stuck between turns. An extra tactical bomber sat in the place tray and could not be placed.

Verified in-repo (not a chrome/CSS bug):
- `RISK_STARTING_UNITS` included `tacticalBomber`, but `data/units.json` had no def. `placeInitialUnit` / `hasPlaceableUnits` skip unknown types; the tray still listed quantity > 0. V2.71 sticky default-selected that leftover, so land taps failed while other real units remained and Done stayed hidden.
- `finish-placement` mutated local state then fired `pushStateNow()` without awaiting. If a place write was in flight, the Done waiter received the pre-Done result; the follow-up write died with the tab. `unitsPlacedThisRound` was not in `toJSON`, so rejoin reset the 6-cap and hid Done.

Fix (shared turn/pass state — desktop/tablet CSS frozen):
- `tacticalBomber` is a real air unit (owned land). Unknown leftovers are stripped from tray/sticky/counts and cannot block Done.
- `unitsPlacedThisRound` serializes (SCHEMA 11, additive). Mid-place rejoin restores the cap; uncommitted Done can be tapped again; committed Done already belongs to the next seat.
- Push queue: a Done waiter waits for the coalesced post-Done write, not the in-flight place write. `pagehide` / hidden flushes a pending debounce. Double-tap Done is `not-ready`.

Harness: `node tools/test-mp-turn-sync.mjs` (pass/rejoin/async/AI/double-tap/remote-wins/coalesce) and `node tools/test-placement-ux.mjs` (ghost leftover + real bomber).

---

## 8.16.26 — V2.71 phone tap-tap-tap place; one-tap capital; undo

James on live V2.70 (390): placement still felt like tray → map → tray → map. The commute is the bug (peek tray at the bottom, land in the middle). Confirm on Place Capital was an extra tap. Drag-from-chip was rejected (more travel; tiny DnD already failed).

Verified in-repo:
- `selectedUnitType` starts null (no default-first). After a place it stays unless the type is exhausted (`_renderPhonePlacementTray` cleared it to null). V2.69 then ignores land taps with no unit — first tap and post-exhaust taps require a tray trip.
- Place Capital still pushed a Confirm CTA on phone. Undo lived only in the expanded placement body, hidden by the peek tray.

Fix (phone setup only — same `place-unit` / `place-capital` / `undo-placement` handlers; no drag):
- Default-peek the first remaining placeable unit on Initial Deployment, and again when the selected type is exhausted. First land tap places.
- Sticky type after a place. He only opens the tray to change type.
- Place Capital: tap owned land commits. No Confirm. Miss / water / unowned still do not apply.
- Peek CTA exposes existing Undo for the current place, and in-memory undo for the last capital (not serialized; SCHEMA 11).
- V2.69 inspect split stays (place-tap does not open the card; long-press edge chip). V2.67 peek / V2.68 ink / V2.70 Fit stay.

Desktop ≥901 and tablet 481–900 frozen. No minimap-hide, combat toast, or tech/purchase work.

Harness: `node tools/test-tablet-chrome.mjs` (sticky / default-first / one-tap capital / undo predicates; existing peek + gold + Fit + inspect).

---

## 8.16.26 — V2.70 phone Fit is a regional window (never one chip, never poster)

V2.68 fillFrame killed the teal letterbox, but Fit still framed a single selected tile (Place Capital / first deploy tap) or, for worldwide empires, a world-span set that collapsed to a poster/centroid.

Fix (phone Fit only — same `applyPhoneCameraFit` / `fillFrame` path):
- Window is **owned land + neighbors / legal dests**. Adjacent sea is included so a coastal region still shows coastline.
- Never a single tile: owned ≤ 1 expands to neighbors; a tiny bbox is padded to a min region.
- Never the whole poster: worldwide owned uses the capital cluster (or the selected stack’s cluster), then neighbors.
- fillFrame still fills the map pane height (no teal letterbox).

V2.67 peek tray and V2.68 ink-edge stay. Desktop ≥901 and tablet 481–900 frozen. V2.69 peek-place / inspect predicates stay. SCHEMA_VERSION stays 11.

Harness: `node tools/test-tablet-chrome.mjs` (region vs chip vs poster, coastline neighbor, fillFrame, existing peek + gold + V2.69 tap/inspect).

---

## 8.16.26 — V2.69 phone setup tap places; inspect is a long-press edge card

James on live V2.68 (390, Place Capital / Initial Deployment): tap land opened the half-screen territory card. Then he had to tap a unit in the tray and tap the same land again to place. The inspect sheet covered the tile (inspect-blocking-commit).

Verified in-repo: `setSelectedTerritory` already places when a peek chip is selected. `mouseup` then always called `tooltip.show()` on phone, and the 400ms hover timer could also pop the full card.

Fix (phone setup only — same `place-unit` / Place Capital handlers):
- Noun first: peek a unit chip, then one tap on legal land places it. No second tap. No tooltip.
- No unit peeked: tap does not inspect and does not select. Peek hint is “Tap a unit, then the map.”
- Place Capital: tap owned land selects it; one Confirm CTA is the verb (no second hint line). Miss / water / unowned taps do not clear a pending confirm. No tooltip on that tap.
- Long-press (≥500ms, <12px move) opens a small edge chip (name / owner / IPC) under the HUD. Inspect does not place. V2.66 dismiss rules stay when a card is shown.

V2.67 peek tray and V2.68 ink-edge gold stay. Desktop ≥901 and tablet 481–900 frozen. SCHEMA_VERSION stays 11.

Harness: `node tools/test-tablet-chrome.mjs` (noun-first tap, capital confirm kept, peek hint vs Confirm, edge clamp, existing peek + gold + tooltip dismiss).

---

## 8.16.26 — V2.68 phone Fit fills the frame; gold is an owned edge

James on live V2.66 (390): (1) teal/blue bands above and below the map wasted the frame; (2) the gold owned-land wash shouted.

Verified in-repo:
- Canvas clear is `#3CC0BF`. `fitBounds` uses contain (`min(cssW/bw, cssH/bh)`). Fitting the 3500×2000 world (or a wide bbox) on 390×844 yields zoom ~0.11, viewport taller than `MAP_HEIGHT`, `_clamp` centers Y, and the extra vertical is empty teal — a world poster, not Fit-to-problem. `boundsFromPoints` also returns null for worldwide span and falls through to `fitWorld`.
- V2.66 gold was `rgba(255,214,32,0.55)` fill + `8/zoom` stroke + matching `shadowBlur` (the 20% / 2.5 world-px pass was invisible at Fit). Same `renderPhoneLegalHighlights` path.

Fix (phone-only; same highlight + Fit helpers):
- Owned land is a 2 CSS px **ink edge** (dark `#2a1f08` + muted gold `#c9a227`), no fill flood, no glow. Faction fill is never the only owned cue. Still screen-space so it reads at Fit.
- Fit frames **owned / selected stack / dests** with `fillFrame`: contain the problem, but never zoom out past `canvasH / MAP_HEIGHT`. No all-capitals world poster. Worldwide span uses a regional centroid window instead of letterboxed teal.

Desktop ≥901 and tablet 481–900 stay frozen. V2.66 tooltip show/dismiss unchanged. SCHEMA_VERSION stays 11. V2.67 peek tray stays. No legal-marks, inspect-gesture, combat-preview, minimap/zoom hide, CSS-zoom, or Firebase.

Harness: `node tools/test-tablet-chrome.mjs` (edge-only gold, 390 Fit does not letterbox, V2.67 peek predicates + tooltip predicates still pass).

---

## 8.16.26 — V2.67 phone peek tray (map-first; no persistent 42/50dvh sheet)

On `html.mobile-shell` / max-width 480, Purchase / Mobilize / Initial Deployment / movement rendered the full Actions or placement list. CSS capped `#sidebar` at 42dvh and `.player-panel--place-tray` at 50dvh, so the unit sheet covered about half the 390×844 frame and the map was a sliver.

Fix (phone-only — same DOM, same Actions / End Phase / `phone-select-unit` / `buy-unit` / `mobilize-unit` handlers):
- Default is a peek detent: phase hint on its own row, one horizontal row of 44px unit/action chips, one primary CTA (≥44×44) above the home indicator, plus a 44px expand handle.
- Expand is one detent (36dvh) for Units / Players / Territory / Log — not a 280px column and not a persistent 42/50dvh cover.
- Purchase / Mobilize / Deploy stay completable from the peek chips; expand still has +/− / Max / the full list.

V2.66 tooltip-visible + gold owned-land are untouched. Desktop ≥901 and tablet 481–900 stay frozen. SCHEMA_VERSION stays 11. No CSS-zoom, second JS client, Firebase, legal-mark, Fit, inspect-gesture, or combat-preview work.

Harness: `node tools/test-tablet-chrome.mjs` (peek default, 36dvh expand, 44px chips, hint stacked above CTA, desktop/tablet CSS unchanged). Existing harnesses still pass.

---

## 8.16.26 — V2.66 phone tooltip actually shows + gold reads at Fit (V2.65 390 playtest)

Live V2.65 at 390×720 (DevTools device mode, `html.mobile-shell` on) failed both V2.65 fixes.

1. **Tooltip never appeared.** `#territoryTooltip` got the right innerHTML (e.g. Baltic Sea Zone) and the V2.65 phone CSS, then stayed `territory-tooltip hidden` / opacity 0. Cause: `_position` → `clampTooltipToMapArea`. On phone `#sidebar` is a full-width bottom tray (or a leftover 280px rail rect from the 900px tree). `mapRight` shrinks, the ~280px card cannot fit, clamp returns null, `hidden` is put back. DevTools clicks also have no `fromTouch`, so the show path was skipped and mousedown hid the card.
2. **Owned-land gold invisible** in Place Capital and Initial Deployment. `phoneLegalNames` was the current player's land, but `renderPhoneLegalHighlights` used a 20% gold wash on opaque continent fill and a 2.5 **world-px** stroke. At Fit (~0.11) that stroke is ~0.3 CSS px.

Fix (phone-only):
- Phone ignores the sidebar rect when resolving map-right. Viewport clamp never returns null — do not re-hide after `show()`. Phone clicks show/toggle the card even without `fromTouch` (DevTools). V2.65 dismiss rules stay (tap-away, second tap, 2s, menu, Fit, phase/turn, leave-phone). Desktop hover + clamp-to-sidebar unchanged.
- Gold fill 55% and a screen-space outline (~8 CSS px = `8 / zoom` world units) so owned land is obvious at Fit on a 390-wide phone.

Desktop ≥901 and tablet 481–900 stay frozen. SCHEMA_VERSION stays 11.

Harness: leftover 280px rail must not hide the phone card; legal names still current-player land only; outline width at 0.11 is >40 world units. Existing harnesses still pass.

---

## 8.16.26 — V2.65 phone tooltip + owned-land highlight (V2.64 390 playtest)

Live V2.64 at 390×844 passed as a separate phone UX (landing cards, setup cards, Fit shows the world, full-screen menu, unit tray + gold halo). Desktop 1280 unchanged.

Blockers / nits on phone:
1. Territory info card stayed pinned mid-screen after a tap. It survived turn changes, sat on top of the ⋯ menu and Territory panel (tooltip is `position:fixed` on `body` at z-index 100; the menu sheet lives inside `#hud` at z-index 70), and persisted after resize to desktop. Cause: every canvas tap re-showed the card; chrome taps never hid it.
2. Place Capital / Initial Deployment: owned land was invisible until he probed — continent fill only, no legal-territory cue.
3. Tooltip text read dark-on-dark through the 75% glass card.

Fix (phone-only — `html.mobile-shell` / `@media (max-width: 480px)`):
- Tap-to-toggle + 2s auto-dismiss. Hide on tap-away (HUD / tray / Fit), menu open, phase/turn change, Fit, and leaving the phone shell. z-index 40 so the card sits under the menu sheet. Desktop hover tooltip unchanged (z-index 100).
- Soft gold fill + outline on the current player's owned land during Place Capital and Initial Deployment. Fit-to-owned uses that player's land in both setup phases.
- Opaque card + `#f8fafc` text; faction names use `readableFactionTextColor`.

Desktop ≥901 and tablet 481–900 stay frozen. SCHEMA_VERSION stays 11. Rules / combat / Firebase / turn email / CSS-zoom / second JS client unchanged.

Harness: `node tools/test-tablet-chrome.mjs` (tooltip hide-on-menu / z-index 40 / legal-land names). Existing `test-possessive.mjs`, `test-recent-move-display.mjs`, `test-placement-ux.mjs`, `test-mp-turn-sync.mjs`, `robustness-harness.mjs` still pass.

---

## 8.16.26 — V2.64 separate phone chrome tree (James V2.63 playtest)

James on V2.63 (phone): better than the desktop squeeze, but still hard. Menu lived in a cramped ⋯ dropdown over the HUD. Default zoom could not show the board (min zoom 0.4 ≈ a couple of territories). Setup pieces were 8px tokens on a zoomed-in map — he could not see remaining units.

Fix (phone-only — `html.mobile-shell` / `@media (max-width: 480px)`). Same game code, different chrome templates. Desktop ≥901 and tablet 481–900 stay on their existing trees.

- **Setup:** full-screen Local / Online cards; faction pick as tappable cards; START GAME sticky. Initial placement is a bottom tray of remaining units (name + count + icon, ≥44px rows). Tap a unit type, then tap the map. Desktop keeps the queue / +/− / confirm sheet.
- **Map / zoom:** phone min-zoom can fit the world (~0.11 at 390px). Enter + visible **Fit** (≥44px) frame all capitals / owned land / world. Pinch still works. Desktop min-zoom stays 0.4; Fit is `display: none` outside the phone block.
- **Menu:** full-screen sheet (Players, Territory, Log, Rules, Save & Exit) with 44pt rows. Not a ⋯ dropdown overlapping the HUD.
- **In-game chrome:** map-first. Idle peek is one hint + one CTA. No permanent 4-tab bar. Phase identity stays on the top bar. Purchase / tech / movement still open a tray body when those phases need it.
- **Pieces:** phone unit markers stay visible at world-fit zoom (≥20px) and get a gold halo for the selected tray type.

Also keeps the V2.63/early-V2.64 phone fixes: one Place Capital hint, readable faction text color, 44px targets.

SCHEMA_VERSION stays 11. Rules / combat math / Firebase / turn email / WhatsApp / territory-label collision / CSS-zoom of the desktop HUD / second JS client unchanged.

Harness: `node tools/test-tablet-chrome.mjs` (phone tray / Fit / menu-sheet / unit-size predicates + existing 480/tablet/desktop split). Existing `test-possessive.mjs`, `test-recent-move-display.mjs`, `test-placement-ux.mjs`, `test-mp-turn-sync.mjs`, `robustness-harness.mjs` still pass.

---

## 8.16.26 — V2.63 desktop-safe iPhone chrome (James V2.62 playtest)

Live V2.62 on iPhone (~390×844) was the desktop HUD stuffed into a phone: map was a ~110px postage stamp beside a 280px sidebar; title + five player chips overlapped; End Turn and Done could stack; Max sat next to zoom +/−; touch targets were 18px; “Pass the device” painted over live chrome; nothing used the Dynamic Island or home-indicator safe areas.

Fix (chrome only — iPhone shell via `html.mobile-shell` + `@media (max-width: 480px)` so the V2.61 tablet band 481–900 and desktop ≥901 stay on their existing trees):
- `viewport-fit=cover` (already on) + `100dvh` + `env(safe-area-inset-*)` on the top bar and bottom CTA
- Compact 44–52pt top bar: `{color} {faction} · {3/7 Combat Movement}` at ≥11pt. Do not copy the tablet hide-dots / 9px phase-name path. Wordmark / player list / settings behind ⋯
- Hide the persistent 280px right rail. Actions + `End ${phase}` move to a bottom tray (`max-height: 42dvh`). Map is full-bleed and the majority of the screen at idle
- Tray peek: PHASE_HINTS one-liner next to the one primary `End ${phase}` CTA (min-height 48px) above the home indicator. End Turn and Done never coexist; illegal/disabled actions stay hidden
- Max stays on the unit-count row; zoom +/− parks top-left (≥44px, away from the CTA; pinch is primary)
- Handoff is an opaque full-screen modal that hides HUD / panel / zoom / chips (one dismiss control)
- Combat / auto-battle hides End Turn, Done, and Max
- Every phone control ≥44 CSS px with ≥8px gap
- Hover-only facts get a tap equivalent: Surrendered is a visible OUT; IPC is visible on the ⋯ player list (not `title=` only)
- 390px Place Capital: hide the 280px rail (map-first); phase chip stays visible; one bottom CTA
- 390px setup: START GAME is sticky above the fold (no scroll to reach it)
- Phone tap targets: ☰ / ⋯, Turn Summary ✕, and menu rows are ≥44 CSS px
- Players tab is a 2-column stat grid, not a 5-column desktop table crammed into ~250px

QA: 390×844 (iPhone shell) and 1280×800 (desktop). 772×635 stays on the V2.61 tablet chrome path. SCHEMA_VERSION stays 11. Rules / map / combat math / economy / victory / multiplayerGuard / Firebase / touchInput zoom math / territory-label collision / bottom-sheet detents / turn emails unchanged.

Harness: `node tools/test-tablet-chrome.mjs` (480px shell predicates, 3/7 phase label, PHASE_HINTS peek, existing 772px tooltip checks). Existing `test-possessive.mjs`, `test-recent-move-display.mjs`, `test-placement-ux.mjs`, `test-mp-turn-sync.mjs`, `robustness-harness.mjs` still pass.

---

## 8.16.26 — V2.62 turn-badge possessive (V2.61 playtest)

Live V2.61 HUD turn badge read **"Germans's Turn"** (double possessive). Cause: HUD / player-panel / action-log copy concatenated `name + "'s Turn"`.

Fix (UI/copy only): shared `possessiveName` / `possessivePhrase` in `src/utils/possessive.js`.
- Plural / sibilant names (Germans, Russians, Americans, James, Max): `Germans' Turn`
- Adjectival demonyms (British, Japanese): `British Turn` (no `'s`)
- Other names: `Alice's Turn`

Same helper on the sidebar turn header, action-log "turn begins" line, and lobby default "… Game" name. Combat headers already used the bare faction name.

SCHEMA_VERSION stays 11. Combat math / economy / victory / setup-rules / map / multiplayerGuard / touchInput.js / zoom math unchanged.

Harness: `node tools/test-possessive.mjs`. Existing `test-tablet-chrome.mjs`, `test-recent-move-display.mjs`, `test-placement-ux.mjs`, `test-mp-turn-sync.mjs`, `robustness-harness.mjs` still pass.

---

## 8.16.26 — V2.61 tablet chrome (V2.59 narrow-window playtest, ~772×635)

Playtest on a ~770px window (sidebar ~280px, map ~490px):

### 1 — Territory tooltip covered the Actions panel

A ~280px hover/click card (`z-index: 100`) painted over the phase header, tabs, and +/Max. `_position` only flipped at the viewport edge.

Fix (display-only): `clampTooltipToMapArea` / `resolveMapRightEdge` keep the card in the map gutter (left of `#sidebar`). If it cannot fit, the tooltip is dismissed. CSS `max-width: min(280px, 100vw − sidebar − pad)` as a backup.

### 2 — Minimap ate the lower-left map

233×133 (coarse-pointer 300×171) covered Southern Africa / South Atlantic on a ~490px map.

Fix: shrink `#minimap` to 140×80 on narrow/short viewports (156×89 when coarse). Do not remove it. `_panFromEvent` now uses the displayed CSS box so clicks stay mapped after the shrink.

### 3 — Header wrap / flag-strip clip

“TACTICAL RISK” wrapped onto two lines; the turn-order flags were cut by the turn badge. Cause: default flex-shrink on the title plus the duplicate `.hud-legend` name strip.

Fix: nowrap + smaller title, compact turn badge, hide `.hud-legend` / phase-dots below 900px. Title, turn badge, and flag strip stay on the 48px row.

### 4 — Local setup dead space + unreadable faction names

`.lobby-overlay.modern::before` is more specific than the tablet hide, so the splash half still reserved space. `.lobby-container.modern` max-width 600px left ~180px empty. Unselected names are a disabled placeholder at opacity 0.4 / `#475569`.

Fix: hide the modern splash at ≤900px, let the setup column use the width, raise disabled/placeholder name color to `#cbd5e1`.

SCHEMA_VERSION stays 11. Combat math / economy / victory / setup-rules / map / multiplayerGuard / touchInput.js / zoom math unchanged.

Harness: `node tools/test-tablet-chrome.mjs`. Existing `test-recent-move-display.mjs`, `test-placement-ux.mjs`, `test-mp-turn-sync.mjs`, `robustness-harness.mjs` still pass.

---

## 8.16.26 — V2.60 zoom-vs-Max overlap + empty Recent Moves (V2.59 playtest)

Playtest on live V2.59 (tablet-relevant):

### Bug 1 — map zoom +/− sat on INITIAL DEPLOYMENT Max buttons

`#zoom-controls` is `position: absolute; right: 12px; z-index: 50` on `document.body`. The player panel is 320px at the right edge with z-index 20, so the circular +/− landed on the unit-row Max column. Clicking Max zoomed the map.

Fix (CSS only — `touchInput.js` / zoom math unchanged):
- Park zoom in the visible map gutter: `right: calc(320px + 12px)`.
- Raise `.player-panel` to z-index 55 so Max/steppers keep the hit target if they ever overlap.

### Bug 2 — RECENT MOVES row after Confirm Attack was icon-only

A later global `.pp-undo-btn { width: 100% }` (mobilize-era) overrode the compact history-row undo. In the flex row, the full-width button ate `.pp-move-desc` (`overflow: hidden`), so a real Novosibirsk → Evenki National Okrug attack rendered as an empty bar with only ↩.

Fix (display-only):
- Scope a compact `.pp-move-item .pp-undo-btn` so the description stays visible.
- Exported `formatRecentMove` — skip rows with no unit/from/to string; do not change undo or `moveHistory` writes.

SCHEMA_VERSION stays 11. Combat math / economy / victory / setup / map / multiplayerGuard / touchInput.js unchanged.

Harness: `node tools/test-recent-move-display.mjs`. Existing `test-placement-ux.mjs`, `test-mp-turn-sync.mjs`, `robustness-harness.mjs` still pass.

---

## 8.16.26 — V2.59 initial-deploy naval remainder near-lock (V2.58 playtest)

After 18 land/air units, Remaining = 6 (all naval). Selecting a land tile (e.g. Novosibirsk) showed “No land/air units to place”, DEPLOYED 0/6, and **no Done / Next Player button**. A random sea zone greys the naval list and still hides Done. Only a sea zone adjacent to the player’s own coast unlocks +/Max; Done appears after the 6 ships are placed.

Root cause (UI gating, not a placement-rule bug): `hasPlaceableUnits` stays true while leftover ships have a legal coastal sea zone, so `showDone` is false. The selected land tile offers no +/Max, and the panel had no hint pointing at a legal sea zone. Landlocked / enemy-occupied-only coasts already make `hasPlaceableUnits` false (Done was allowed) but that path had no copy.

Fix (UI only — `src/ui/playerPanel.js`):
- Exported `computeInitialPlacementUX`. When only naval remain and a legal drop exists, show a sticky hint to click a sea zone adjacent to an owned coast; **do not** offer Done (ships still cannot skip onto land).
- When only naval remain and there is **no** legal sea zone, show Done plus a “no legal sea zone” message so the player is not hard-locked. `finishPlacementRound` already skips unplaceable leftovers via `hasPlaceableUnits`.
- `_isValidPlacementTerritory` now treats enemy-occupied seas as invalid for the +/Max controls, matching `hasPlaceableUnits` / `placeInitialUnit`.

SCHEMA_VERSION stays 11. Combat math / economy / victory / setup / map / multiplayerGuard / touchInput.js unchanged.

Left for later (V2.57 nits, not a clean small fix here): confirm-bar click deselect / one dump to main menu mid-placement; post-Deploy selection jump (Russia→Kwangtung); remaining-count once staying 24 after a 6-unit deploy.

Harness: `node tools/test-placement-ux.mjs` (Done/hint predicates + `hasPlaceableUnits` landlocked / coastal / enemy-sea). Existing `test-mp-turn-sync.mjs` + `robustness-harness.mjs` still pass.

---

## 8.16.26 — V2.58 multiplayer turn-bar + auto-battle soft-lock (Robert Watts playtest)

Playtest on live V2.57: Robert (non-active) saw Sean's green **End Combat Movement →** button. After naval deployment, Sean auto-battled Eire, got "connecting error" toasts, ended the turn, then stuck on a greyscale **End Mobilize Units →**.

### Bug A — spectator saw the active player's End-phase bar (display-only)

`_render()` already computed `isLocalPlayerTurn` (live `oderId === localUserId`, including `isWaitingForSync`) and `_renderActionsTab` hid on waiting. `_renderBottomActions` never used that flag: it skipped AI, then always drew the green `End ${TURN_PHASE_NAMES[turnPhase]} →` during PLAYING. `multiplayerGuard` still blocked `nextPhase` on live oderId, so Robert could see the button but not advance Sean's turn.

Fix (`src/ui/playerPanel.js`): pass `isLocalPlayerTurn` into `_renderBottomActions` and return empty when multiplayer && !local turn (same predicate as the Actions tab). Exported `computeIsLocalPlayerTurn` / `shouldShowBottomTurnActions` for the harness. Did **not** change multiplayerGuard oderId logic, hasAIAuthority, schema 11, or touchInput.js.

### Bug B — auto-battle push storm + failed reload left a grey mobilize button

No literal "connecting error" string. Closest: `push_failed` / `push_exhausted` toasts in `main.js`. `_autoBattle` called `_syncCombatStateToGame()` → `_notify()` → `syncManager.pushState()` (100ms debounce) every combat round, so one Eire auto-battle hammered Firestore. Each retry cycle toasted "Connection hiccup"; exhaustion toasted "re-synced to the last confirmed state."

Two follow-on bugs made that a soft-lock:

1. **`_reloadRemoteState` no-op'd on equal versions.** After a failed write, remote version === local version, but local `gameState` still held uncommitted combat/mobilize mutations. The exhaust path claimed to snap back and never did. Combat UI local state could stay ahead of the doc.
2. **Exhaust handler only re-rendered the player panel.** It did not reset combat UI or put the Actions/place UI in front. The bottom bar's grey **End Mobilize Units →** is `disabled` when `getPendingPurchases()` qty > 0 — correct rule — but after a fake re-sync the place UI and the combat overlay could disagree with that bar.

Fixes:
- `GameState.pauseNotifications()` / `resumeNotifications({ flush })` — auto-battle suppresses per-round notify, then one flush + `pushStateNow()`.
- `_reloadRemoteState({ force: true })` on exhaust applies the remote doc even when versions are equal; emit `push_exhausted` *after* the reload.
- Exhaust handler calls `combatUI.syncFromAuthoritativeState()` and `playerPanel.revealActionsAfterResync()` so the player can retry the move (or place purchased units) instead of staring at a dead bar.
- `push_failed` toasts only on attempt 1 (not every retry). Disabled mobilize bar now says *why* (place purchased units on a factory / sea zone via the Actions tab).

No turn timers. SCHEMA_VERSION stays 11. Combat math / unit stats / economy / victory / setup / map unchanged.

Harness: P6 added (notify pause + equal-version exhaust reload). `node tools/test-mp-turn-sync.mjs` covers the bottom-bar predicate and pause/resume.

---

## 7.27.26 — V2.56 push-persistence fix (Robert's V2.55 playtest, 4 bugs)

Harness now at **59 checks, all green** (`tools/robustness-harness.mjs`).

### Bug 1 (GAME-BREAKING) — push-persistence failure, not turn-authority

Root cause: Robert's client advanced its *local* state through
combat → mobilize → the next player's turn, but **none of it committed to
Firestore** — the doc stayed frozen at v132, phase=combat. Every downstream
symptom (lost combat, "playing ahead," being able to act on the next player's
turn after refresh) fell out of that one fact: after refresh, Firestore
authoritatively said it was still Robert's turn, so he legitimately re-controlled
his own un-ended turn.

Decisive evidence: Robert and Bastion both reported Local Version 132 — they
*agreed*, so the doc genuinely never moved. The `state_push: version=133` log
lines were NOT commit confirmations; they were logged in `gameState.subscribe`
(main.js) as `localVersion + 1` on every notify, *before* the debounced push ran.
15 notifies at v132 → 15 "133" lines, zero commits. `push_failed` events were
real transaction throws that `_doPush` swallowed with no retry and no rollback.

Fixes (all in `src/multiplayer/syncManager.js`):
1. **Serialize + coalesce `_doPush`** — one in-flight transaction; a change
   during flight sets `_pushDirty` and re-pushes once on completion. Kills the
   contention storm from racing debounced/`pushStateNow` transactions.
2. **Retry transient failures** (3× exp backoff + jitter). On exhaustion,
   **reload the authoritative doc** so a client can never proceed on (or hand
   the turn off from) un-persisted state. New `push_exhausted` event → user sees
   "re-synced to last confirmed state."
3. **`checkIsActivePlayer()` now derives from live `gameState.currentPlayer`** —
   single source of truth for title/guard/debug. New `canPushLocalChange()`
   keeps the cached-flag *push authorization* (so a turn-ending push, which has
   already advanced the live currentPlayer, still fires).
4. **`push_failed` now logs the payload** `{attemptedVersion, currentPlayerId,
   phase, attempt, error}` instead of the bare error — no more blind debugging.

Harness reproduces the exact Robert/Bastion sequence with old semantics (local
diverges, doc frozen), then proves the fix (client reloads to truth, the waiting
human never sees a phantom handoff, recovery commits cleanly).

### Bug 2 — AI ran even when no human was present (see PHASE_4_PLAN.md)

Default is now **wait-for-human-present**: AI pauses when no non-AI,
non-surrendered player is connected, resumes on reconnect. Configurable via
doc-level `aiRunsWhenUnattended` (additive field, no schema bump). Policy logic
in `src/multiplayer/aiPolicy.js`; three options + trade-offs documented in
PHASE_4_PLAN.md.

### Bug 3 — turn indicator flipped back and forth — RESOLVED by Bug 1 fix #3

The cached-flag divergence was the cause; live-derived `checkIsActivePlayer()`
means guard, sidebar, title, and debug panel now share one source. Verified in
the harness (B3): a stale cached flag can no longer make a client think it's
still their turn.

### Bug 4 — "dice rolls seem predetermined" — INVESTIGATION ONLY, no gameplay change

Rolls are unseeded `Math.floor(Math.random()*6)+1` — there is no seeding
anywhere in the code. The "predetermined" impression was almost certainly a
byproduct of Bug 1: Robert re-resolved the *identical* combat repeatedly across
refreshes (same un-persisted state each time → similar outcomes). Added a central
`gameState._rollDie(context)` that all three d6 sites route through, logging each
roll (value + context + timestamp) to a bounded in-memory ring buffer
(`getRollLog()`, 500 entries, never serialized to Firestore) so future fairness
claims can be checked empirically. Distribution is unchanged.

---

## 7.21.26 — V2.55 robustness audit (compositions × play modes × version upgrades)

Systematic audit against `ROBUSTNESS_MATRIX.md`, backed by an executable
N-client harness (`tools/robustness-harness.mjs`, 33 checks, all green).

### Dimension C (version upgrade) — NEW capability, not a bug fix

Mid-game redeploys previously had no signal: a tab left open across a deploy
kept running old code with no prompt to refresh. Added:

- `src/version.js` — dependency-free `GAME_VERSION` / `SCHEMA_VERSION` /
  `compareGameVersions` (fail-safe: a missing or malformed stamp never prompts).
- Every game-doc push now stamps `clientVersion` + `schemaVersion`. Old clients
  ignore the extra doc-level fields; state schema (v11) is unchanged.
- On loading a doc written by a strictly-newer client, syncManager fires a
  one-shot `version_outdated` event → main.js shows a persistent, dismissible
  "refresh to update" banner. Non-blocking on purpose: an async player mid-turn
  must still be able to finish.

### Bug (surfaced during the audit) — lobby init crash

Extracting the version constant into `src/version.js` and re-exporting it from
`lobby.js` via a bare `export { GAME_VERSION } from '../version.js'` left the
name undefined *inside* lobby.js, so `_renderMainMenu` threw
`GAME_VERSION is not defined` and init aborted. Fixed by importing locally and
re-exporting. Caught by in-browser verification (would have broken every load).

### Refactor

Pure surrender transform extracted to `src/multiplayer/surrenderCore.js` (no
Firebase imports) so the harness exercises the exact live-session logic.

---

## 7.20.26 — V2.53 playtest (2 humans + 2 easy AI) → fixed in V2.54

### Bug 2 (deployment turn-stuck) — ROOT CAUSE

Robert (host) refreshed his tab mid-game. `presenceManager` DELETES the
presence doc on unload, and `getPlayerPresence` treats a missing doc as
instantly OFFLINE — so Bastion's client saw "host offline" for the few
seconds of the refresh, seized AI authority via the V2.52 host-failover,
and BOTH clients ran the AI deployment turns concurrently. The V2.49
transactions prevented same-version clobber but the two runners
interleaved semantically divergent states: the turn rewound
(doc currentPlayerId=British-AI vs state currentPlayerIndex=0/Bastion in
the debug dump), and a racing client that transiently computed
phase=PLAYING ran tech→purchase AI logic, pushing the impossible
`phase=unit_placement + turnPhase=purchase` combination that wedged the
game. (Presence rules only started working in V2.51's deploy — this
failover path had never fired in a real game before this playtest.)

Fixes (V2.54):
1. Failover requires the host to be CONTINUOUSLY offline for 90s before
   takeover (refresh windows no longer trigger it), with clear toasts on
   takeover and on returning control.
2. AIController re-checks authority BETWEEN actions and aborts a
   mid-run AI turn the moment authority is lost.
3. `nextPhase()` refuses to run outside the PLAYING phase (turnPhase
   corruption structurally impossible).
4. `loadFromJSON` normalizes invalid phase/turnPhase combinations —
   the currently wedged live game self-heals on next load+push.
5. Same-version snapshots with a different currentPlayerId now load the
   doc state (doc is authoritative) instead of only flipping the cached
   flag.
- Verified by a 2-client race harness (real GameState+AIController vs a
  mock transactional doc, 11/11 assertions): host-refresh no longer
  hands over authority; under forced instant-takeover contention the
  second writer lands ZERO writes (7 transaction aborts); corrupted docs
  normalize on load.

### Bug 1 — game missing from My Games before start

A pre-start game exists only as a `waiting` LOBBY doc; My Games queried
only the `games` collection. Fixed: My Games now shows a "Waiting to
start" section with lobbies you're a member of; tapping one returns you
to that lobby.

### Bug 3 — sidebar said one player, state said another

Two contributors: (a) the sidebar trusted the cached `isActivePlayer`
flag OR'd with the state check, so it could disagree with what the guard
actually allowed; now both use the identical live state check.
(b) The same-version/different-player snapshot case updated the flag
without loading state (see fix 5 above). ("Sean" vs "Bastion" is the
same person — account display name vs table name; the debug dump's
state was authoritative and consistent with the HUD.)

---

---

## 7.14.26 — V2.52 pass-and-play / save-state / multiplayer-mode audit

Systematic audit of all play modes and their combinations. Findings:

### Mode support matrix (verified against code)

| Mode | Supported? | Notes |
|---|---|---|
| Pure pass-and-play (1 device, 2+ humans, optional AI) | ✅ | Handoff overlay on every human→human transition (V2.51); localStorage autosave + lobby "My Games → Continue" resume |
| Pure online, live | ✅ | Firestore sync, presence indicators, host runs AI, host-failover if host offline |
| Pure online, async | ✅ | State persists in Firestore indefinitely; rejoin via My Games / Open Games; NEW: tab title flags "● Your turn" for backgrounded tabs |
| Mixed (hotseat pair + remote players) | ❌ by design | One signed-in account = one player; the multiplayer lobby has no "add local player" option, so the scenario cannot be constructed — it fails safely by being unofferable, not silently. Roadmapped in PHASE_4_PLAN.md |
| Reconnect / resume online | ✅ | Rejoin loads latest Firestore state; presence shows the player again; NEW: "X is back online / went offline" toasts |

### Real gaps found and FIXED in V2.52

1. **Online games clobbered the hotseat autosave.** `gameState.autoSave()`
   had no multiplayer guard, so every online turn overwrote the local
   autosave slot — and "My Games → Continue" would then load a broken
   half-multiplayer state with no sync manager. Fixed: autosave is now
   local-games-only (online persistence is Firestore's job).
2. **Setup phases never autosaved.** Autosave only ran on nextTurn/nextPhase
   (playing phase), so a hotseat game closed during capital placement or
   deployment was silently lost despite the resume UI existing. Fixed:
   `placeCapital` and `finishPlacementRound` now autosave.
3. **No async-turn awareness.** A backgrounded/async player had no signal
   it was their turn without switching to the tab. Fixed: browser tab title
   becomes "● Your turn — Tactical Risk" while it's your turn (reset on
   turn end / exit / auth error). Push/email notifications roadmapped.
4. **No connect/disconnect visibility.** Presence dots existed (and only
   work as of the V2.51 rules deploy) but transitions were silent. Fixed:
   "X is back online" / "X went offline" toasts for other players.

### Audit answers with no code change needed

- **Handoff overlay context**: fires only when `!isMultiplayer` and ≥2
  human players — verified in V2.51 (fires per human→human transition in
  hotseat incl. setup phases; never in online or vs-AI games). The
  mixed-device ordering question is moot while mixed mode is unsupported.
- **Mid-turn refresh (online)**: phase/turn transitions push immediately
  (`pushStateNow`); fine-grained actions debounce 100ms, so at most the
  final click before a hard-close is lost. Rejoin restores the latest
  pushed state and correct turn.
- **Write races**: `_doPush` runs in a Firestore transaction — a stale
  client's push aborts and triggers a state reload (V2.49, re-verified).
  Two clients cannot both win the same version number.
- **Stall behavior — documented, not changed**: async games have no turn
  timer (hang forever by design until someone acts; Leave/surrender and
  admin delete are the escape hatches). Live human disconnect mid-turn
  blocks the game until they return (host-failover only covers AI turns).
  Turn timers / skip-votes are roadmapped in PHASE_4_PLAN.md. Hotseat
  idle: no timeout, intentionally.

---

Running list of playtest debug rounds. Newest first. Status values:
**OPEN** / **FIXED (pending live verification)** / **VERIFIED**.

---

## 7.11.26 — V2.46 playtest (2x human, 2x easy AI)

Short round — did not get past deployment.

### Bugs

1. **Open Games is not showing the current game** (though it shows under
   'Your Games'). — reported by Robert
   - Status: **FIXED (pending live verification)**
   - Root cause: the Open Games browser only queries lobbies with
     `status == 'waiting'`. Once a game starts, the lobby flips to
     `'starting'` and disappears from the list entirely. Games in progress
     were only reachable via the separate "My Games" screen.
   - Fix: Open Games now shows a "Your games in progress" section listing
     the player's own active/starting games with a Resume action
     (`multiplayerLobby.js` + `lobbyManager.getMyActiveGames()`).

2. **Unable to get past deployment: game state keeps reverting to a single
   player's turn repeating.** Sequence: Sean capital → Robert capital →
   Sean deployment 1 → Robert deployment 1 → Benson (AI) skipped, back to
   Robert. — reported by Robert/Sean
   - Status: **FIXED (pending live verification)**
   - Root causes (several compounding):
     a. `main.js` created an **AIController on every client**, not just the
        host (`shouldInitAI || hasAIPlayers`). Both human clients tried to
        play Benson's turn.
     b. `multiplayerGuard` used a **cached** `isActivePlayer` flag that lags
        the real turn by the push debounce + network round-trip, so the
        non-host client's AI run was NOT blocked during that window. Two
        clients pushed conflicting states, each stamped `localVersion + 1`,
        clobbering each other → turn reverts/loops.
     c. `syncManager._doPush` blind-wrote with `updateDoc`, so a stale
        client could overwrite a newer remote state.
     d. The prior V2.46 worktree fixes (live-oderId guard, deployment
        skip-loop, `pushStateNow`) were **never merged to main**, so the
        deployed build still had the old bugs.
     e. Committed `main.js` called `playerPanel.setWaitingForSync()`, which
        only existed in an uncommitted diff → TypeError when ending the
        income phase in multiplayer on the deployed build.
   - Fixes: host-only AIController; live oderId turn check in the guard;
     transaction-guarded pushes that refuse to clobber newer state;
     immediate (non-debounced) push on phase/turn transitions; deployment
     round skip-loop; `setWaitingForSync` + missing auth methods
     implemented and committed together.

### Additional defects found during the V2.49 end-to-end audit

4. **Presence (online indicators) never worked.** Presence docs are written
   to the `games/{id}/presence/{userId}` subcollection but firestore.rules
   only covered a top-level `/presence` collection — every write was
   silently denied. Fixed with a subcollection rule. Also: game-doc delete
   rule referenced a nonexistent `hostId` field (admin delete always
   failed) — now admin-email based.
   - Status: **FIXED (pending live verification)**

5. **AI turns crawl/stall when the host's tab is hidden.** Browsers clamp
   chained timers in hidden tabs to ≥1s (eventually 1/minute), so an AI
   turn could take minutes if the host alt-tabbed — reads as "the AI's
   turn is stuck". Fixed: AI skips cosmetic delays and uses microtask
   scheduling while `document.hidden`; a `visibilitychange` listener kicks
   the AI when the tab returns. Verified in-browser: hidden-tab AI turns
   now complete in under a second.
   - Status: **FIXED (verified locally)**

6. **Game stalls forever if the host disconnects during an AI turn.**
   No other client was allowed to run AI. Fixed: host-failover — when
   presence marks the host offline, the first online non-surrendered human
   in turn order takes over AI duty (safe under the new transaction-guarded
   pushes). Eliminated players (no territories, no units) are also now
   skipped by turn advance so an absent wiped-out player can't block the
   game, and last-player-standing ends the game.
   - Status: **FIXED (needs live 2-client verification)**

### V2.49 end-to-end verification (local, 1 human + 1 easy AI)

Full game loop driven in-browser with zero console errors: lobby setup →
random turn order → AI capital auto-placement → human capital → 5
interleaved deployment rounds (AI ↔ human, skip-loop verified) →
transition to playing phase → human full turn → AI full turn (all 7
phases) → round wrap → Round 2. Multiplayer-specific paths (Firestore
sync, surrender, Open Games) still need a live 2-account session.

### Notes / feature requests

3. **'Your Games' needs a way to exit (or surrender) a game in progress.**
   — requested by Robert
   - Status: **IMPLEMENTED (pending live verification)**
   - Each game row in "My Games" now has a Leave button: confirms, marks
     the player surrendered, neutralizes their territories/units, advances
     the turn if it was theirs, removes the game from their list, and ends
     the game if fewer than 2 players (or no humans) remain.

---

## Earlier rounds

Screenshots from earlier rounds are in `Bugs V2.45/` and
`Naval Placement bugs/`. (Pre-dates this log; not itemized.)
