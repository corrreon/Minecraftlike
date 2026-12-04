/**
 * Plan du monde « Vole un œuf », partagé par le générateur (dans les workers)
 * et par le jeu : bases, couloir des zones, nids, portes de vitesse.
 *
 * Au sud, huit bases de joueurs de part et d'autre d'une avenue ; au centre de
 * l'avenue, la place du départ et le tapis administratif. Au nord, un long
 * couloir traverse les neuf zones, de la forêt au cosmos. Chaque zone a ses
 * nids et son gardien ; on n'y entre qu'avec assez de vitesse.
 */

/** Hauteur du sol (dessus des blocs) : on marche en y = GROUND + 1. */
export const GROUND = 4;

// --- Les zones -----------------------------------------------------------------------

export interface EggZone {
  key: string;
  name: string;
  /** Nom court, pour les panneaux et le bandeau. */
  title: string;
  /** Couleur de la coquille et du pelage des familiers. */
  shell: number;
  /** Vitesse (score d'entraînement) demandée pour entrer. */
  req: number;
  /** Le gardien et son nom. */
  guardian: string;
  guardianName: string;
}

/** Les neuf zones, du départ au fond du couloir. Plus loin, plus précieux. */
export const ZONES: EggZone[] = [
  { key: 'forest', name: 'de la forêt', title: 'Forêt', shell: 0x6ab04a, req: 0, guardian: 'guardian_forest', guardianName: 'la Poule géante' },
  { key: 'lake', name: 'du lac', title: 'Lac', shell: 0x5aa8e0, req: 30, guardian: 'guardian_lake', guardianName: 'le Cygne' },
  { key: 'desert', name: 'du désert', title: 'Désert', shell: 0xe8d090, req: 100, guardian: 'guardian_desert', guardianName: 'le Scorpion' },
  { key: 'jungle', name: 'de la jungle', title: 'Jungle', shell: 0x2a8a3a, req: 250, guardian: 'guardian_jungle', guardianName: 'le Gorille' },
  { key: 'snow', name: 'des neiges', title: 'Neige', shell: 0xf4f8ff, req: 600, guardian: 'guardian_snow', guardianName: 'le Yéti' },
  { key: 'volcano', name: 'du volcan', title: 'Volcan', shell: 0x5a2418, req: 1500, guardian: 'guardian_volcano', guardianName: 'Cerbère' },
  { key: 'ocean', name: 'du donjon océan', title: 'Donjon océan', shell: 0x2a6a8a, req: 3500, guardian: 'guardian_ocean', guardianName: 'le Crabe géant' },
  { key: 'prehistoric', name: 'préhistorique', title: 'Préhistorique', shell: 0xa08060, req: 8000, guardian: 'guardian_prehistoric', guardianName: 'le T-Rex' },
  { key: 'cosmic', name: 'cosmique', title: 'Cosmique', shell: 0x1a1040, req: 16000, guardian: 'guardian_cosmic', guardianName: 'l’Extraterrestre' },
];

export interface Rarity {
  name: string;
  /** Couleur des taches, qui annonce la rareté. */
  spots: number;
  /** Revenu par seconde du familier, dans la forêt. */
  income: number;
  /** Poids de tirage dans la forêt (plus loin, les raretés montent). */
  weight: number;
  /** Incubation, en secondes. */
  hatch: number;
  /** L'œuf brille (légendaire et au-delà). */
  glow: number;
}

/** Les neuf raretés : chaque zone a ses neuf œufs, de commun à divin. */
export const RARITIES: Rarity[] = [
  { name: 'commun', spots: 0xffffff, income: 2, weight: 45, hatch: 12, glow: 0 },
  { name: 'peu commun', spots: 0x40d040, income: 5, weight: 25, hatch: 25, glow: 0 },
  { name: 'rare', spots: 0x3080ff, income: 15, weight: 13, hatch: 60, glow: 0 },
  { name: 'épique', spots: 0xa040e0, income: 45, weight: 8, hatch: 120, glow: 0 },
  { name: 'légendaire', spots: 0xffc020, income: 150, weight: 4.5, hatch: 300, glow: 0.2 },
  { name: 'mythique', spots: 0xff3030, income: 500, weight: 2.5, hatch: 420, glow: 0.25 },
  { name: 'secret', spots: 0x101010, income: 1500, weight: 1.2, hatch: 600, glow: 0.3 },
  { name: 'éternel', spots: 0x40ffe0, income: 5000, weight: 0.5, hatch: 900, glow: 0.35 },
  { name: 'divin', spots: 0xff80ff, income: 20000, weight: 0.2, hatch: 1200, glow: 0.45 },
];

/** Tailles : petit, moyen, gros (×2 gros œuf pendant l'Admin Abuse). */
export const SIZES = [
  { name: '', chance: 0.75, mult: 1, scale: 1 },
  { name: 'moyen', chance: 0.2, mult: 1.5, scale: 1.3 },
  { name: 'GROS', chance: 0.05, mult: 3, scale: 1.7 },
];
/** Mutations : normal, doré, cristal. */
export const MUTATIONS = [
  { name: '', chance: 0.95, mult: 1, glow: 0 },
  { name: 'doré', chance: 0.04, mult: 2, glow: 0.3 },
  { name: 'cristal', chance: 0.01, mult: 4, glow: 0.5 },
];

/** Valeur d'une zone : chaque zone rapporte deux fois plus que la précédente. */
export function zoneMult(zone: number): number {
  return Math.pow(2, zone);
}

/** Poids de tirage des raretés dans une zone : plus loin, plus de raretés. */
export function rarityWeights(zone: number): number[] {
  const k = 1 + zone * 0.08;
  return RARITIES.map((r, i) => r.weight * Math.pow(k, i));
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
export function petKind(n: number): string {
  const { zone, rarity } = eggParts(n);
  return `pet_${ZONES[zone].key}_${rarity}`;
}
export const SPECIES = ZONES.length * RARITIES.length;

// --- Le couloir ------------------------------------------------------------------------

/** Demi-largeur du couloir des zones (les murs sont en ±(HALF_W + 1)). */
export const HALF_W = 18;
export const ZONE_Z0 = 6;
export const ZONE_LEN = 32;
export const ZONE_Z1 = ZONE_Z0 + ZONES.length * ZONE_LEN;

/** Zone traversée en (x, z), ou -1 hors du couloir. */
export function zoneAt(z: number, x = 0): number {
  if (Math.abs(x) > HALF_W + 1) return -1;
  const i = Math.floor((z - ZONE_Z0) / ZONE_LEN);
  return i >= 0 && i < ZONES.length ? i : -1;
}

/** Nids d'une zone : cinq, à des places fixes. */
const NEST_SPOTS: [number, number][] = [[-11, 9], [11, 11], [0, 18], [-9, 26], [9, 27]];
export const NESTS_PER_ZONE = NEST_SPOTS.length;
export function nestPos(nest: number): [number, number] {
  const zone = Math.floor(nest / NESTS_PER_ZONE);
  const [dx, dz] = NEST_SPOTS[nest % NESTS_PER_ZONE];
  return [dx, ZONE_Z0 + zone * ZONE_LEN + dz];
}
export const NEST_COUNT = ZONES.length * NESTS_PER_ZONE;

/** Point de garde du gardien : au milieu de sa zone. */
export function guardianHome(zone: number): [number, number] {
  return [0, ZONE_Z0 + zone * ZONE_LEN + 16];
}

/** Ligne de la porte de vitesse qui ouvre la zone (z du sol doré). */
export function gateZ(zone: number): number {
  return ZONE_Z0 + zone * ZONE_LEN;
}

// --- Les bases --------------------------------------------------------------------------

export interface BaseLayout {
  /** Centre de la plate-forme. */
  cx: number;
  cz: number;
  /** Côté de l'entrée : +1 au nord (z croissant), -1 au sud. Elle donne sur l'avenue. */
  door: number;
}

export const BASE_HALF = 6;
export const BASES: BaseLayout[] = [];
for (const cx of [-45, -15, 15, 45]) {
  BASES.push({ cx, cz: -10, door: -1 });
  BASES.push({ cx, cz: -38, door: 1 });
}

/** Place du départ, au milieu de l'avenue : le tapis administratif. */
export const PLAZA_Z = -24;
export const ADMIN_TREAD = { x0: -1, x1: 1, z0: PLAZA_Z - 3, z1: PLAZA_Z + 3 };

/** Emplacements d'une base (socles) : deux rangées de quatre, au fond. */
export function pedestals(b: BaseLayout): [number, number][] {
  const out: [number, number][] = [];
  for (const dz of [4, 2]) for (const dx of [-4, -2, 2, 4]) out.push([b.cx + dx, b.cz - b.door * dz]);
  return out;
}

/** Tapis roulant d'entraînement : au milieu, il tire vers l'entrée. */
export function treadmill(b: BaseLayout): { x: number; z0: number; z1: number } {
  const a = b.cz - b.door * 4, c = b.cz + b.door * 1;
  return { x: b.cx, z0: Math.min(a, c), z1: Math.max(a, c) };
}

/** Totem de la base (prendre la base, l'agrandir), près de l'entrée. */
export function totemPos(b: BaseLayout): [number, number] {
  return [b.cx - 3, b.cz + b.door * (BASE_HALF - 2)];
}

/** Ouverture de l'entrée (trois blocs de large), côté avenue. */
export function entrance(b: BaseLayout): { z: number; x0: number; x1: number } {
  return { z: b.cz + b.door * BASE_HALF, x0: b.cx - 1, x1: b.cx + 1 };
}

/** Base dont la plate-forme contient (x, z), ou -1. */
export function baseAt(x: number, z: number): number {
  for (let i = 0; i < BASES.length; i++) {
    const b = BASES[i];
    if (Math.abs(x - b.cx) <= BASE_HALF - 0.5 && Math.abs(z - b.cz) <= BASE_HALF - 0.5) return i;
  }
  return -1;
}

// --- Progression ------------------------------------------------------------------------

/** Niveaux du tapis : prix, et vitesse gagnée par seconde de course. */
export const TREAD_LEVELS: { cost: number; gain: number }[] = [
  { cost: 0, gain: 1 }, { cost: 100, gain: 3 }, { cost: 500, gain: 8 }, { cost: 2500, gain: 20 },
  { cost: 12_000, gain: 50 }, { cost: 60_000, gain: 130 }, { cost: 300_000, gain: 350 },
  { cost: 1_500_000, gain: 900 }, { cost: 8_000_000, gain: 2500 },
];
/** Gain du tapis administratif (pendant l'Admin Abuse). */
export const ADMIN_TREAD_GAIN = 400;

/** Niveaux de la base : prix, et nombre d'emplacements. */
export const BASE_LEVELS: { cost: number; slots: number }[] = [
  { cost: 0, slots: 4 }, { cost: 250, slots: 6 }, { cost: 1200, slots: 8 },
];

/**
 * Vitesse de déplacement, en multiple de la marche, selon le score de vitesse.
 * Elle croît de moins en moins vite : l'entraînement ne rend pas supersonique.
 */
export function speedMul(score: number): number {
  return Math.min(3, 1 + 0.18 * Math.log2(1 + Math.max(0, score) / 10));
}
/** Un porteur d'œuf va moins vite. */
export const CARRY_MUL = 0.75;
/** Course de base du joueur (sprint), en blocs par seconde. */
export const SPRINT = 5.9;

/**
 * Vitesse d'un gardien : un peu moins vite qu'un porteur qui sprinte avec tout
 * juste la vitesse demandée. Plus d'entraînement : on le distance mieux.
 */
export function guardianSpeed(zone: number): number {
  return SPRINT * speedMul(ZONES[zone].req) * CARRY_MUL * 0.95;
}
