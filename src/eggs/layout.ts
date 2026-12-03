/**
 * Plan du monde « Vole un œuf », partagé par le générateur (dans les workers)
 * et par le jeu : tapis roulant, zones, bases et socles.
 *
 * Le tapis court du sud au nord le long de x = 0 et traverse neuf zones.
 * Chaque zone fait naître ses propres œufs, d'autant plus rares qu'elle est
 * loin du départ — les plus précieux font le trajet le plus court.
 * De part et d'autre, huit bases de joueurs, chacune avec huit socles.
 */

/** Hauteur du sol (dessus des blocs) : on marche en y = GROUND + 1. */
export const GROUND = 4;
export const BELT_X = 0;
/** Tapis administratif, juste à côté, ouvert pendant l'Admin Abuse. */
export const ADMIN_BELT_X = 3;
export const ZONE_LEN = 21;
export const BELT_Z0 = -95;

export interface EggZone {
  key: string;
  name: string;
  /** Couleur de la coquille. */
  shell: number;
}

/** Les neuf zones, du départ à l'arrivée du tapis. Plus loin, plus précieux. */
export const ZONES: EggZone[] = [
  { key: 'forest', name: 'de la forêt', shell: 0x6ab04a },
  { key: 'lake', name: 'du lac', shell: 0x5aa8e0 },
  { key: 'desert', name: 'du désert', shell: 0xe8d090 },
  { key: 'jungle', name: 'de la jungle', shell: 0x2a8a3a },
  { key: 'snow', name: 'des neiges', shell: 0xf4f8ff },
  { key: 'volcano', name: 'du volcan', shell: 0x5a2418 },
  { key: 'ocean', name: 'du donjon océan', shell: 0x2a6a8a },
  { key: 'prehistoric', name: 'préhistorique', shell: 0xa08060 },
  { key: 'cosmic', name: 'cosmique', shell: 0x1a1040 },
];

export interface Rarity {
  name: string;
  /** Couleur des taches, qui annonce la rareté. */
  spots: number;
  /** Multiplicateur de prix et de revenu. */
  mult: number;
  /** Poids de tirage. */
  weight: number;
  /** L'œuf brille (légendaire et au-delà). */
  glow: number;
}

/** Les neuf raretés : chaque zone a ses neuf œufs, de commun à divin. */
export const RARITIES: Rarity[] = [
  { name: 'commun', spots: 0xffffff, mult: 1, weight: 45, glow: 0 },
  { name: 'peu commun', spots: 0x40d040, mult: 2.5, weight: 25, glow: 0 },
  { name: 'rare', spots: 0x3080ff, mult: 6, weight: 13, glow: 0 },
  { name: 'épique', spots: 0xa040e0, mult: 15, weight: 8, glow: 0 },
  { name: 'légendaire', spots: 0xffc020, mult: 40, weight: 4.5, glow: 0.2 },
  { name: 'mythique', spots: 0xff3030, mult: 100, weight: 2.5, glow: 0.25 },
  { name: 'secret', spots: 0x101010, mult: 250, weight: 1.2, glow: 0.3 },
  { name: 'éternel', spots: 0x40ffe0, mult: 600, weight: 0.5, glow: 0.35 },
  { name: 'divin', spots: 0xff80ff, mult: 1500, weight: 0.2, glow: 0.45 },
];

/** Valeur de base d'une zone : chaque zone vaut 1,6 fois la précédente. */
export function zoneMult(zone: number): number {
  return Math.pow(1.6, zone);
}

/** Œuf numéro `n` : zone et rareté (n = zone × 9 + rareté). */
export function eggIndex(zone: number, rarity: number): number {
  return zone * RARITIES.length + rarity;
}
export function eggParts(n: number): { zone: number; rarity: number } {
  return { zone: Math.floor(n / RARITIES.length), rarity: n % RARITIES.length };
}
export function eggKind(n: number): string {
  const { zone, rarity } = eggParts(n);
  return `egg_${ZONES[zone].key}_${rarity}`;
}

export const BELT_Z1 = BELT_Z0 + ZONES.length * ZONE_LEN - 1;

/** Zone traversée à la coordonnée z, ou -1 hors du circuit. */
export function zoneAt(z: number): number {
  const i = Math.floor((z - BELT_Z0) / ZONE_LEN);
  return i >= 0 && i < ZONES.length ? i : -1;
}

export interface BaseLayout {
  /** Centre de la plate-forme. */
  cx: number;
  cz: number;
  /** Côté du tapis : -1 si la base est à l'est (on sort vers l'ouest), +1 sinon. */
  toBelt: number;
}

export const BASE_HALF = 6;
export const BASES: BaseLayout[] = [];
for (const cz of [-63, -21, 21, 63]) {
  BASES.push({ cx: -24, cz, toBelt: 1 });
  BASES.push({ cx: 24, cz, toBelt: -1 });
}

/** Socles d'une base : deux rangées de quatre. */
export function pedestals(b: BaseLayout): [number, number][] {
  const out: [number, number][] = [];
  for (const dx of [-2, 2]) for (const dz of [-4, -2, 2, 4]) out.push([b.cx + dx, b.cz + dz]);
  return out;
}

/** Totem (prendre la base) et bouton de verrou, de chaque côté de l'entrée. */
export function totemPos(b: BaseLayout): [number, number] {
  return [b.cx + b.toBelt * (BASE_HALF - 1), b.cz - 3];
}
export function lockPos(b: BaseLayout): [number, number] {
  return [b.cx + b.toBelt * (BASE_HALF - 1), b.cz + 3];
}
/** Ouverture de l'entrée (trois blocs de large), côté tapis. */
export function entrance(b: BaseLayout): { x: number; z0: number; z1: number } {
  return { x: b.cx + b.toBelt * BASE_HALF, z0: b.cz - 1, z1: b.cz + 1 };
}

/** Base dont la plate-forme contient (x, z), ou -1. */
export function baseAt(x: number, z: number): number {
  for (let i = 0; i < BASES.length; i++) {
    const b = BASES[i];
    if (Math.abs(x - b.cx) <= BASE_HALF - 0.5 && Math.abs(z - b.cz) <= BASE_HALF - 0.5) return i;
  }
  return -1;
}
