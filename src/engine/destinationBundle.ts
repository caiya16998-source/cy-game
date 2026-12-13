/**
 * Lazy-loaded Realm B (Post-Black-Hole Deep Space) engine bundle.
 * Dynamically imported during gameplay idle warmup or upon entering the Black Hole
 * so initial startup JS excludes ~170 KB of Realm B combat, armada & celestial code.
 */
export { createAlienDravokDestroyer } from './alienDravokShip';
export { createAlienImperialArmada } from './alienImperialArmada';
export { createArkMothership } from './arkMothership';
export { createCombatVfx } from './combatVfx';
export { createDeepSpaceCelestials } from './deepSpaceCelestials';
