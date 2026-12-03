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
  /** Couleurs de la coquille : fond et taches. */
  shell: number;
  spots: number;
  /** Prix d'achat sur le tapis, et revenu par seconde une fois sur un socle. */
  price: number;
  income: number;
  /** Poids de tirage (rareté). */
  weight: number;
}

export const ZONES: EggZone[] = [
  { key: 'forest', name: 'de la forêt', shell: 0x6ab04a, spots: 0x3a6a2a, price: 10, income: 1, weight: 30 },
  { key: 'lake', name: 'du lac', shell: 0x5aa8e0, spots: 0xe8f4ff, price: 25, income: 2, weight: 22 },
  { key: 'desert', name: 'du désert', shell: 0xe8d090, spots: 0xb08a40, price: 60, income: 5, weight: 16 },
  { key: 'jungle', name: 'de la jungle', shell: 0x2a8a3a, spots: 0xe0c030, price: 150, income: 12, weight: 11 },
  { key: 'snow', name: 'des neiges', shell: 0xf4f8ff, spots: 0x9ad0f0, price: 400, income: 30, weight: 8 },
  { key: 'volcano', name: 'du volcan', shell: 0x3a1a14, spots: 0xff6a1a, price: 1000, income: 75, weight: 5.5 },
  { key: 'ocean', name: 'du donjon océan', shell: 0x2a6a8a, spots: 0x8af0e0, price: 2500, income: 180, weight: 3.5 },
  { key: 'prehistoric', name: 'préhistorique', shell: 0xa08060, spots: 0x5a3a20, price: 6000, income: 450, weight: 2 },
  { key: 'cosmic', name: 'cosmique', shell: 0x1a1040, spots: 0xff80ff, price: 15000, income: 1100, weight: 1 },
];

/** Œuf arc-en-ciel : il ne passe que sur le tapis administratif. */
export const RAINBOW_EGG: EggZone = {
  key: 'rainbow', name: 'arc-en-ciel', shell: 0xff60a0, spots: 0x60e0ff, price: 40000, income: 3000, weight: 0,
};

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
