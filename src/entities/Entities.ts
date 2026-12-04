/**
 * Entités du monde : créatures (IA, modèles articulés) et objets au sol.
 *
 * Les modèles sont construits à partir de boîtes colorées par attribut de
 * sommet, dans l'esprit voxel du jeu, et éclairés par la lumière locale.
 */

import {
  BoxGeometry,
  BufferAttribute,
  Color,
  Group,
  Mesh,
  Object3D,
  Vector3,
  type ShaderMaterial,
} from 'three';
import { GRAVITY, SEA_LEVEL, TERMINAL_VELOCITY, WORLD_HEIGHT } from '../core/constants';
import { createEntityMaterial, voxelLightColor } from '../render/entityMaterial';
import type { EnvUniforms } from '../render/env';
import { itemOf, type ItemDef } from '../items/items';
import { makeStack, type ItemStack } from '../items/Inventory';
import { B, IS_SOLID, RENDER_KIND, RenderKind } from '../world/blocks';
import type { World } from '../world/World';
import { moveBox, type Box } from '../player/physics';
import { mulberry32 } from '../world/noise';
import type { Snap } from '../net/Multiplayer';
import { MUTATIONS, RARITIES, SIZES, ZONES, eggIndex, eggKind, petKind } from '../eggs/layout';

export type MobKind =
  | 'pig' | 'cow' | 'sheep' | 'chicken' | 'horse'
  | 'zombie' | 'skeleton' | 'creeper' | 'spider'
  | 'villager' | 'village_idiot' | 'iron_golem' | 'kraken' | 'bloop'
  | 'blaze' | 'enderman' | 'ender_dragon' | 'piglin'
  | 'plane' | 'tank' | 'lamborghini' | 'tesla' | 'porsche'
  | 'fighter_jet' | 'helicopter' | 'airbus' | 'mutant_zombie'
  | 'rowboat' | 'speedboat' | 'motorbike' | 'bicycle' | 'tandem' | 'scooter' | 'quad'
  | 'dog' | 'cat'
  | `egg_${string}`
  | `pet_${string}`
  | `guardian_${string}`;

interface MobPart {
  name: string;
  size: [number, number, number];
  offset: [number, number, number];
  color: number;
  /** Type d'animation appliqué à la pièce. */
  anim?: 'legFL' | 'legFR' | 'legBL' | 'legBR' | 'head' | 'armL' | 'armR' | 'wingL' | 'wingR' | 'tail' | 'prop' | 'wheel' | 'turret' | 'rotor' | 'tailrotor' | 'none';
}

interface MobTraits {
  /** Créature aquatique : elle nage, et s'échoue hors de l'eau. */
  aquatic?: boolean;
  /** Se déplace par bonds plutôt qu'en marchant. */
  hops?: boolean;
  /** Gardien : s'en prend aux créatures hostiles proches (golem de fer). */
  guard?: boolean;
  /** Riposte contre le joueur quand on la frappe, même si elle est pacifique. */
  retaliates?: boolean;
  /** Recul infligé à la cible. */
  knockback?: number;
  /** Vole en permanence : ni gravité, ni saut. */
  flies?: boolean;
  /** Change d'avis sans arrêt : l'idiot du village ne tient pas en place. */
  erratic?: boolean;
  /** Se téléporte à courte distance quand on l'attaque. */
  blinks?: boolean;
  /** Le joueur peut la monter : elle obéit alors au lieu d'errer. */
  rideable?: boolean;
  /**
   * Engin volant piloté : ni IA ni errance. Il suit le regard du pilote, et ne
   * tient en l'air que tant qu'il a de la vitesse.
   */
  aircraft?: boolean;
  /** Véhicule terrestre piloté : voiture ou tank. */
  vehicle?: VehicleSpec;
  /** Caractéristiques de vol d'un aéronef (par défaut : le petit avion). */
  flight?: FlightSpec;
  /** Nombre de places : le pilote, plus des passagers. */
  seats?: number;
  /** Animal de compagnie : on l'apprivoise avec cette friandise. */
  treat?: string;
  /** Œuf (ou familier) du mode « Vole un œuf » : son numéro, zone × 9 + rareté. */
  egg?: number;
  /** Familier éclos : il rapporte des pièces sur son emplacement. */
  pet?: boolean;
  /** Gardien d'une zone du mode « Vole un œuf » : le numéro de la zone. */
  guardian?: number;
  /** Engin (avion, voiture, tank) : ni IA, ni errance, ni disparition au loin. */
  machine?: boolean;
  /**
   * Boss : tourne en orbite autour du centre de l'île et pique sur le joueur.
   * `[rayon, altitude]` de l'orbite.
   */
  orbit?: [number, number];
}

export interface FlightSpec {
  /** Vitesse maximale, en blocs par seconde. */
  max: number;
  /** Poussée, freinage et traînée, en blocs par seconde carrée. */
  accel: number;
  brake: number;
  drag: number;
  /** En dessous de cette vitesse, la portance s'efface et l'appareil décroche. */
  stall: number;
  /** Hélicoptère : il tient en l'air sans vitesse, et monte ou descend à volonté. */
  heli?: boolean;
  /** Avion de chasse : le clic gauche tire des missiles. */
  missiles?: boolean;
}

export interface VehicleSpec {
  /** Vitesse de pointe en marche avant, en blocs par seconde. */
  max: number;
  /** Vitesse de pointe en marche arrière. */
  reverse: number;
  /** Accélération et freinage, en blocs par seconde carrée. */
  accel: number;
  brake: number;
  /** Ralentissement moteur coupé. */
  drag: number;
  /** Vitesse de braquage, en radians par seconde. */
  turn: number;
  /** Chenilles : le tank pivote sur place, une voiture doit rouler pour tourner. */
  tracks?: boolean;
  /** Canon en tourelle, orienté par le regard du pilote. */
  cannon?: boolean;
  /** Bateau : il flotte et file sur l'eau, mais se traîne sur la terre ferme. */
  boat?: boolean;
  /** Deux-roues et trottinette : une sonnette plutôt qu'un klaxon. */
  bell?: boolean;
  /** Hauteur des yeux du pilote au-dessus du plancher, en fraction de hauteur. */
  seat: number;
}

interface MobDef extends MobTraits {
  name: string;
  hostile: boolean;
  health: number;
  speed: number;
  width: number;
  height: number;
  damage: number;
  /** Distance de détection du joueur. */
  aggroRange: number;
  xp: number;
  drops: { key: string; min: number; max: number; cookable?: string }[];
  parts: MobPart[];
}

const M = (
  name: string,
  hostile: boolean,
  health: number,
  speed: number,
  width: number,
  height: number,
  damage: number,
  aggroRange: number,
  xp: number,
  drops: MobDef['drops'],
  parts: MobPart[],
  traits: MobTraits = {},
): MobDef => ({ name, hostile, health, speed, width, height, damage, aggroRange, xp, drops, parts, ...traits });

/** Quatre roues avec leurs jantes, aux coins d'une voiture. */
function wheels(x: number, z: number, rim: number): MobPart[] {
  const out: MobPart[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      out.push({ name: 'roue', size: [0.32, 0.5, 0.5], offset: [sx * x, 0.25, sz * z], color: 0x141414, anim: 'wheel' });
      out.push({ name: 'jante', size: [0.34, 0.22, 0.22], offset: [sx * (x + 0.01), 0.25, sz * z], color: rim, anim: 'wheel' });
    }
  }
  return out;
}

// Les dimensions sont exprimées en blocs (1 bloc = 1 unité).
export const MOBS: Record<MobKind, MobDef> = {
  pig: M('Cochon', false, 10, 1.5, 0.9, 0.9, 0, 0, 1,
    [{ key: 'porkchop', min: 1, max: 3, cookable: 'cooked_porkchop' }],
    [
      { name: 'body', size: [0.62, 0.5, 1.0], offset: [0, 0.62, 0], color: 0xe8a0a0 },
      { name: 'head', size: [0.5, 0.5, 0.44], offset: [0, 0.72, -0.66], color: 0xdd8f92, anim: 'head' },
      { name: 'snout', size: [0.24, 0.16, 0.1], offset: [0, 0.66, -0.92], color: 0xd88a8a, anim: 'head' },
      { name: 'eyeL', size: [0.1, 0.1, 0.06], offset: [-0.17, 0.86, -0.9], color: 0x2a1a1c, anim: 'head' },
      { name: 'eyeR', size: [0.1, 0.1, 0.06], offset: [0.17, 0.86, -0.9], color: 0x2a1a1c, anim: 'head' },
      { name: 'nostrilL', size: [0.05, 0.05, 0.04], offset: [-0.05, 0.66, -0.98], color: 0x8a5254, anim: 'head' },
      { name: 'nostrilR', size: [0.05, 0.05, 0.04], offset: [0.05, 0.66, -0.98], color: 0x8a5254, anim: 'head' },
      { name: 'l1', size: [0.22, 0.38, 0.22], offset: [-0.18, 0.19, -0.3], color: 0xd08a8a, anim: 'legFL' },
      { name: 'l2', size: [0.22, 0.38, 0.22], offset: [0.18, 0.19, -0.3], color: 0xd08a8a, anim: 'legFR' },
      { name: 'l3', size: [0.22, 0.38, 0.22], offset: [-0.18, 0.19, 0.32], color: 0xd08a8a, anim: 'legBL' },
      { name: 'l4', size: [0.22, 0.38, 0.22], offset: [0.18, 0.19, 0.32], color: 0xd08a8a, anim: 'legBR' },
    ]),
  cow: M('Vache', false, 10, 1.3, 0.9, 1.4, 0, 0, 1,
    [{ key: 'beef', min: 1, max: 3, cookable: 'cooked_beef' }, { key: 'leather', min: 0, max: 2 }],
    [
      { name: 'body', size: [0.72, 0.6, 1.2], offset: [0, 0.95, 0], color: 0x4a3524 },
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 1.15, -0.82], color: 0x3a2a1c, anim: 'head' },
      { name: 'hornL', size: [0.12, 0.12, 0.12], offset: [-0.28, 1.36, -0.82], color: 0xe8e0c8, anim: 'head' },
      { name: 'hornR', size: [0.12, 0.12, 0.12], offset: [0.28, 1.36, -0.82], color: 0xe8e0c8, anim: 'head' },
      { name: 'eyeL', size: [0.1, 0.1, 0.06], offset: [-0.15, 1.24, -1.09], color: 0x14100c, anim: 'head' },
      { name: 'eyeR', size: [0.1, 0.1, 0.06], offset: [0.15, 1.24, -1.09], color: 0x14100c, anim: 'head' },
      { name: 'muzzle', size: [0.28, 0.16, 0.06], offset: [0, 1.02, -1.09], color: 0xc9b49c, anim: 'head' },
      { name: 'l1', size: [0.24, 0.66, 0.24], offset: [-0.22, 0.33, -0.36], color: 0x3f2c1e, anim: 'legFL' },
      { name: 'l2', size: [0.24, 0.66, 0.24], offset: [0.22, 0.33, -0.36], color: 0x3f2c1e, anim: 'legFR' },
      { name: 'l3', size: [0.24, 0.66, 0.24], offset: [-0.22, 0.33, 0.4], color: 0x3f2c1e, anim: 'legBL' },
      { name: 'l4', size: [0.24, 0.66, 0.24], offset: [0.22, 0.33, 0.4], color: 0x3f2c1e, anim: 'legBR' },
    ]),
  sheep: M('Mouton', false, 8, 1.4, 0.9, 1.3, 0, 0, 1,
    [{ key: 'mutton', min: 1, max: 2, cookable: 'cooked_mutton' }, { key: 'white_wool', min: 1, max: 1 }],
    [
      { name: 'body', size: [0.78, 0.68, 1.1], offset: [0, 0.9, 0], color: 0xf0efe8 },
      { name: 'head', size: [0.44, 0.44, 0.46], offset: [0, 1.06, -0.72], color: 0xcbb9a4, anim: 'head' },
      { name: 'eyeL', size: [0.09, 0.09, 0.06], offset: [-0.13, 1.14, -0.97], color: 0x201810, anim: 'head' },
      { name: 'eyeR', size: [0.09, 0.09, 0.06], offset: [0.13, 1.14, -0.97], color: 0x201810, anim: 'head' },
      { name: 'muzzle', size: [0.2, 0.1, 0.06], offset: [0, 0.99, -0.97], color: 0x8f7d68, anim: 'head' },
      { name: 'l1', size: [0.2, 0.56, 0.2], offset: [-0.22, 0.28, -0.3], color: 0xdad4c4, anim: 'legFL' },
      { name: 'l2', size: [0.2, 0.56, 0.2], offset: [0.22, 0.28, -0.3], color: 0xdad4c4, anim: 'legFR' },
      { name: 'l3', size: [0.2, 0.56, 0.2], offset: [-0.22, 0.28, 0.34], color: 0xdad4c4, anim: 'legBL' },
      { name: 'l4', size: [0.2, 0.56, 0.2], offset: [0.22, 0.28, 0.34], color: 0xdad4c4, anim: 'legBR' },
    ]),
  horse: M('Cheval', false, 22, 2.1, 1.1, 1.6, 0, 0, 3,
    [{ key: 'leather', min: 0, max: 2 }],
    [
      { name: 'body', size: [0.78, 0.74, 1.5], offset: [0, 1.1, 0], color: 0x8b5a2b },
      { name: 'neck', size: [0.34, 0.62, 0.42], offset: [0, 1.5, -0.72], color: 0x7d5027, anim: 'head' },
      { name: 'head', size: [0.34, 0.34, 0.62], offset: [0, 1.72, -1.06], color: 0x8b5a2b, anim: 'head' },
      { name: 'muzzle', size: [0.28, 0.24, 0.16], offset: [0, 1.6, -1.4], color: 0x5d3a1c, anim: 'head' },
      { name: 'eyeL', size: [0.09, 0.09, 0.06], offset: [-0.16, 1.8, -1.3], color: 0x140f0c, anim: 'head' },
      { name: 'eyeR', size: [0.09, 0.09, 0.06], offset: [0.16, 1.8, -1.3], color: 0x140f0c, anim: 'head' },
      { name: 'earL', size: [0.08, 0.16, 0.08], offset: [-0.12, 1.94, -0.98], color: 0x6d4522, anim: 'head' },
      { name: 'earR', size: [0.08, 0.16, 0.08], offset: [0.12, 1.94, -0.98], color: 0x6d4522, anim: 'head' },
      { name: 'mane', size: [0.14, 0.2, 0.72], offset: [0, 1.78, -0.66], color: 0x3a2412, anim: 'head' },
      { name: 'saddle', size: [0.72, 0.12, 0.5], offset: [0, 1.5, -0.06], color: 0x54331a },
      { name: 'tail', size: [0.16, 0.5, 0.16], offset: [0, 1.3, 0.82], color: 0x3a2412, anim: 'tail' },
      { name: 'l1', size: [0.24, 0.78, 0.24], offset: [-0.26, 0.39, -0.5], color: 0x82522a, anim: 'legFL' },
      { name: 'l2', size: [0.24, 0.78, 0.24], offset: [0.26, 0.39, -0.5], color: 0x82522a, anim: 'legFR' },
      { name: 'l3', size: [0.24, 0.78, 0.24], offset: [-0.26, 0.39, 0.52], color: 0x82522a, anim: 'legBL' },
      { name: 'l4', size: [0.24, 0.78, 0.24], offset: [0.26, 0.39, 0.52], color: 0x82522a, anim: 'legBR' },
    ], { rideable: true }),
  chicken: M('Poule', false, 4, 1.6, 0.5, 0.7, 0, 0, 1,
    [{ key: 'chicken', min: 1, max: 1, cookable: 'cooked_chicken' }, { key: 'feather', min: 0, max: 2 }],
    [
      { name: 'body', size: [0.34, 0.34, 0.42], offset: [0, 0.42, 0], color: 0xf2f2f2 },
      { name: 'head', size: [0.24, 0.24, 0.2], offset: [0, 0.66, -0.24], color: 0xf6f6f6, anim: 'head' },
      { name: 'beak', size: [0.1, 0.08, 0.1], offset: [0, 0.62, -0.38], color: 0xf0a52a, anim: 'head' },
      { name: 'comb', size: [0.06, 0.1, 0.14], offset: [0, 0.8, -0.24], color: 0xd83a2c, anim: 'head' },
      { name: 'eyeL', size: [0.06, 0.06, 0.05], offset: [-0.09, 0.7, -0.36], color: 0x1a1210, anim: 'head' },
      { name: 'eyeR', size: [0.06, 0.06, 0.05], offset: [0.09, 0.7, -0.36], color: 0x1a1210, anim: 'head' },
      { name: 'l1', size: [0.1, 0.26, 0.1], offset: [-0.1, 0.13, 0], color: 0xf0a52a, anim: 'legFL' },
      { name: 'l2', size: [0.1, 0.26, 0.1], offset: [0.1, 0.13, 0], color: 0xf0a52a, anim: 'legFR' },
    ]),
  zombie: M('Zombie', true, 20, 2.2, 0.6, 1.95, 3, 22, 5,
    [{ key: 'rotten_flesh', min: 0, max: 2 }],
    [
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 1.62, 0], color: 0x4a7a3a, anim: 'head' },
      { name: 'eyeL', size: [0.12, 0.09, 0.06], offset: [-0.13, 1.68, -0.27], color: 0x1b2a14, anim: 'head' },
      { name: 'eyeR', size: [0.12, 0.09, 0.06], offset: [0.13, 1.68, -0.27], color: 0x1b2a14, anim: 'head' },
      { name: 'mouth', size: [0.22, 0.05, 0.05], offset: [0, 1.5, -0.27], color: 0x2c4520, anim: 'head' },
      { name: 'body', size: [0.5, 0.74, 0.26], offset: [0, 1.0, 0], color: 0x2a6a8a },
      { name: 'armL', size: [0.24, 0.72, 0.24], offset: [-0.38, 1.0, -0.18], color: 0x4a7a3a, anim: 'armL' },
      { name: 'armR', size: [0.24, 0.72, 0.24], offset: [0.38, 1.0, -0.18], color: 0x4a7a3a, anim: 'armR' },
      { name: 'legL', size: [0.24, 0.66, 0.24], offset: [-0.13, 0.33, 0], color: 0x2a3a6a, anim: 'legFL' },
      { name: 'legR', size: [0.24, 0.66, 0.24], offset: [0.13, 0.33, 0], color: 0x2a3a6a, anim: 'legFR' },
    ]),
  skeleton: M('Squelette', true, 16, 2.4, 0.6, 1.95, 2, 20, 5,
    [{ key: 'bone', min: 0, max: 2 }],
    [
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 1.62, 0], color: 0xdcdcd0, anim: 'head' },
      { name: 'eyeL', size: [0.13, 0.12, 0.06], offset: [-0.13, 1.68, -0.27], color: 0x151310, anim: 'head' },
      { name: 'eyeR', size: [0.13, 0.12, 0.06], offset: [0.13, 1.68, -0.27], color: 0x151310, anim: 'head' },
      { name: 'mouth', size: [0.24, 0.04, 0.05], offset: [0, 1.49, -0.27], color: 0x151310, anim: 'head' },
      { name: 'body', size: [0.42, 0.72, 0.2], offset: [0, 1.0, 0], color: 0xc8c8bc },
      { name: 'armL', size: [0.16, 0.7, 0.16], offset: [-0.32, 1.0, 0], color: 0xdcdcd0, anim: 'armL' },
      { name: 'armR', size: [0.16, 0.7, 0.16], offset: [0.32, 1.0, 0], color: 0xdcdcd0, anim: 'armR' },
      { name: 'legL', size: [0.16, 0.66, 0.16], offset: [-0.11, 0.33, 0], color: 0xc8c8bc, anim: 'legFL' },
      { name: 'legR', size: [0.16, 0.66, 0.16], offset: [0.11, 0.33, 0], color: 0xc8c8bc, anim: 'legFR' },
    ]),
  creeper: M('Creeper', true, 20, 2.3, 0.6, 1.7, 0, 20, 5,
    [{ key: 'gunpowder', min: 0, max: 2 }],
    [
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 1.42, 0], color: 0x66b04a, anim: 'head' },
      { name: 'eyeL', size: [0.13, 0.13, 0.06], offset: [-0.13, 1.5, -0.27], color: 0x0d1a0b, anim: 'head' },
      { name: 'eyeR', size: [0.13, 0.13, 0.06], offset: [0.13, 1.5, -0.27], color: 0x0d1a0b, anim: 'head' },
      { name: 'mouth', size: [0.13, 0.11, 0.06], offset: [0, 1.37, -0.27], color: 0x0d1a0b, anim: 'head' },
      { name: 'fangL', size: [0.11, 0.11, 0.06], offset: [-0.11, 1.27, -0.27], color: 0x0d1a0b, anim: 'head' },
      { name: 'fangR', size: [0.11, 0.11, 0.06], offset: [0.11, 1.27, -0.27], color: 0x0d1a0b, anim: 'head' },
      { name: 'body', size: [0.5, 0.74, 0.26], offset: [0, 0.8, 0], color: 0x5aa440 },
      { name: 'legFL', size: [0.24, 0.4, 0.24], offset: [-0.13, 0.2, -0.22], color: 0x4f9438, anim: 'legFL' },
      { name: 'legFR', size: [0.24, 0.4, 0.24], offset: [0.13, 0.2, -0.22], color: 0x4f9438, anim: 'legFR' },
      { name: 'legBL', size: [0.24, 0.4, 0.24], offset: [-0.13, 0.2, 0.22], color: 0x4f9438, anim: 'legBL' },
      { name: 'legBR', size: [0.24, 0.4, 0.24], offset: [0.13, 0.2, 0.22], color: 0x4f9438, anim: 'legBR' },
    ]),
  spider: M('Araignée', true, 16, 2.9, 1.3, 0.9, 2, 18, 5,
    [{ key: 'string', min: 0, max: 2 }],
    [
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 0.55, -0.6], color: 0x2a2a30, anim: 'head' },
      { name: 'body', size: [0.62, 0.5, 0.72], offset: [0, 0.55, 0.28], color: 0x22222a },
      { name: 'eyeL', size: [0.1, 0.1, 0.06], offset: [-0.14, 0.66, -0.86], color: 0xd83a2c, anim: 'head' },
      { name: 'eyeR', size: [0.1, 0.1, 0.06], offset: [0.14, 0.66, -0.86], color: 0xd83a2c, anim: 'head' },
      { name: 'l1', size: [0.9, 0.1, 0.1], offset: [-0.5, 0.4, -0.3], color: 0x1a1a22, anim: 'legFL' },
      { name: 'l2', size: [0.9, 0.1, 0.1], offset: [0.5, 0.4, -0.3], color: 0x1a1a22, anim: 'legFR' },
      { name: 'l3', size: [0.9, 0.1, 0.1], offset: [-0.5, 0.4, 0.3], color: 0x1a1a22, anim: 'legBL' },
      { name: 'l4', size: [0.9, 0.1, 0.1], offset: [0.5, 0.4, 0.3], color: 0x1a1a22, anim: 'legBR' },
    ]),

  // --- Habitants des villages ---------------------------------------------
  villager: M('Villageois', false, 20, 1.6, 0.6, 1.95, 0, 0, 3,
    [{ key: 'emerald', min: 0, max: 2 }, { key: 'bread', min: 0, max: 1 }],
    [
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 1.62, 0], color: 0xb08769, anim: 'head' },
      { name: 'nose', size: [0.14, 0.2, 0.14], offset: [0, 1.56, -0.3], color: 0xa07257, anim: 'head' },
      { name: 'brow', size: [0.52, 0.1, 0.1], offset: [0, 1.8, -0.22], color: 0x3a2a1e, anim: 'head' },
      { name: 'eyeL', size: [0.12, 0.1, 0.06], offset: [-0.155, 1.7, -0.27], color: 0xe8e4dc, anim: 'head' },
      { name: 'eyeR', size: [0.12, 0.1, 0.06], offset: [0.155, 1.7, -0.27], color: 0xe8e4dc, anim: 'head' },
      { name: 'pupilL', size: [0.06, 0.08, 0.05], offset: [-0.175, 1.7, -0.29], color: 0x2e3f6b, anim: 'head' },
      { name: 'pupilR', size: [0.06, 0.08, 0.05], offset: [0.175, 1.7, -0.29], color: 0x2e3f6b, anim: 'head' },
      { name: 'robe', size: [0.52, 0.78, 0.3], offset: [0, 1.0, 0], color: 0x6b4a33 },
      { name: 'stole', size: [0.56, 0.16, 0.34], offset: [0, 1.32, 0], color: 0xc4c4bc },
      { name: 'armL', size: [0.2, 0.6, 0.24], offset: [-0.36, 1.06, -0.06], color: 0x6b4a33, anim: 'armL' },
      { name: 'armR', size: [0.2, 0.6, 0.24], offset: [0.36, 1.06, -0.06], color: 0x6b4a33, anim: 'armR' },
      { name: 'legL', size: [0.22, 0.62, 0.22], offset: [-0.13, 0.31, 0], color: 0x4a3626, anim: 'legFL' },
      { name: 'legR', size: [0.22, 0.62, 0.22], offset: [0.13, 0.31, 0], color: 0x4a3626, anim: 'legFR' },
    ]),
  iron_golem: M('Golem de fer', false, 100, 1.5, 1.2, 2.7, 9, 24, 0,
    [{ key: 'iron_ingot', min: 2, max: 4 }, { key: 'poppy', min: 0, max: 2 }],
    [
      { name: 'head', size: [0.6, 0.6, 0.6], offset: [0, 2.36, -0.06], color: 0xcfd0cb, anim: 'head' },
      { name: 'nose', size: [0.16, 0.5, 0.16], offset: [0, 2.28, -0.38], color: 0xbcbdb8, anim: 'head' },
      { name: 'eyeL', size: [0.13, 0.08, 0.06], offset: [-0.19, 2.5, -0.38], color: 0x2b2b30, anim: 'head' },
      { name: 'eyeR', size: [0.13, 0.08, 0.06], offset: [0.19, 2.5, -0.38], color: 0x2b2b30, anim: 'head' },
      { name: 'vine', size: [0.5, 0.16, 0.5], offset: [0, 2.06, -0.06], color: 0x4d6b33 },
      { name: 'torso', size: [0.9, 0.9, 0.6], offset: [0, 1.55, 0], color: 0xc6c7c2 },
      { name: 'belt', size: [0.7, 0.5, 0.5], offset: [0, 1.0, 0], color: 0xb4b5b0 },
      { name: 'armL', size: [0.3, 1.5, 0.34], offset: [-0.66, 1.5, 0], color: 0xc6c7c2, anim: 'armL' },
      { name: 'armR', size: [0.3, 1.5, 0.34], offset: [0.66, 1.5, 0], color: 0xc6c7c2, anim: 'armR' },
      { name: 'legL', size: [0.36, 0.76, 0.4], offset: [-0.24, 0.38, 0], color: 0xa9aaa5, anim: 'legFL' },
      { name: 'legR', size: [0.36, 0.76, 0.4], offset: [0.24, 0.38, 0], color: 0xa9aaa5, anim: 'legFR' },
    ],
    { guard: true, retaliates: true, knockback: 9 }),

  // --- Créatures nouvelles --------------------------------------------------
  /** Céphalopode des grands fonds : lent hors de l'eau, redoutable dedans. */
  kraken: M('Kraken', true, 70, 3.4, 1.8, 1.9, 7, 26, 12,
    [{ key: 'string', min: 1, max: 3 }, { key: 'emerald', min: 0, max: 2 }, { key: 'lapis', min: 0, max: 3 }],
    [
      { name: 'mantle', size: [1.1, 1.3, 1.2], offset: [0, 1.25, 0.15], color: 0x5b2f6b },
      { name: 'crown', size: [0.8, 0.36, 0.8], offset: [0, 1.95, 0.15], color: 0x6d3a80 },
      { name: 'head', size: [1.0, 0.7, 0.9], offset: [0, 0.85, -0.55], color: 0x6d3a80, anim: 'head' },
      { name: 'eyeL', size: [0.24, 0.24, 0.1], offset: [-0.32, 0.98, -1.02], color: 0xf0e46a, anim: 'head' },
      { name: 'eyeR', size: [0.24, 0.24, 0.1], offset: [0.32, 0.98, -1.02], color: 0xf0e46a, anim: 'head' },
      { name: 't1', size: [0.2, 1.1, 0.2], offset: [-0.42, 0.3, -0.72], color: 0x7a4590, anim: 'legFL' },
      { name: 't2', size: [0.2, 1.1, 0.2], offset: [0.42, 0.3, -0.72], color: 0x7a4590, anim: 'legFR' },
      { name: 't3', size: [0.2, 1.0, 0.2], offset: [-0.6, 0.3, -0.2], color: 0x6b3b80, anim: 'legBL' },
      { name: 't4', size: [0.2, 1.0, 0.2], offset: [0.6, 0.3, -0.2], color: 0x6b3b80, anim: 'legBR' },
      { name: 't5', size: [0.18, 0.9, 0.18], offset: [-0.3, 0.3, 0.4], color: 0x5b2f6b, anim: 'legBR' },
      { name: 't6', size: [0.18, 0.9, 0.18], offset: [0.3, 0.3, 0.4], color: 0x5b2f6b, anim: 'legBL' },
    ],
    { aquatic: true, knockback: 7 }),
  /**
   * L'idiot du village : il porte un seau sur la tête, court dans tous les sens
   * et ne suit jamais bien longtemps la même idée. Inoffensif.
   */
  village_idiot: M('Idiot du village', false, 20, 2.6, 0.6, 1.95, 0, 0, 3,
    [{ key: 'emerald', min: 0, max: 1 }, { key: 'brown_mushroom', min: 1, max: 2 }],
    [
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 1.62, 0], color: 0xb08769, anim: 'head' },
      { name: 'bucket', size: [0.58, 0.4, 0.58], offset: [0, 1.96, 0], color: 0xb9bcc0, anim: 'head' },
      { name: 'nose', size: [0.16, 0.24, 0.16], offset: [0, 1.54, -0.31], color: 0xa07257, anim: 'head' },
      { name: 'eyeL', size: [0.13, 0.11, 0.06], offset: [-0.155, 1.71, -0.27], color: 0xe8e4dc, anim: 'head' },
      { name: 'eyeR', size: [0.13, 0.11, 0.06], offset: [0.155, 1.68, -0.27], color: 0xe8e4dc, anim: 'head' },
      // Les pupilles partent chacune de leur côté : c'est tout le personnage.
      { name: 'pupilL', size: [0.06, 0.08, 0.05], offset: [-0.2, 1.71, -0.29], color: 0x33322c, anim: 'head' },
      { name: 'pupilR', size: [0.06, 0.08, 0.05], offset: [0.12, 1.68, -0.29], color: 0x33322c, anim: 'head' },
      { name: 'robe', size: [0.52, 0.78, 0.3], offset: [0, 1.0, 0], color: 0x8a7a3a },
      { name: 'patch', size: [0.2, 0.2, 0.32], offset: [-0.14, 0.9, 0], color: 0x5f6b8a },
      { name: 'armL', size: [0.2, 0.6, 0.24], offset: [-0.36, 1.06, -0.06], color: 0x8a7a3a, anim: 'armL' },
      { name: 'armR', size: [0.2, 0.6, 0.24], offset: [0.36, 1.06, -0.06], color: 0x8a7a3a, anim: 'armR' },
      { name: 'legL', size: [0.22, 0.62, 0.22], offset: [-0.13, 0.31, 0], color: 0x6a5a2a, anim: 'legFL' },
      { name: 'legR', size: [0.22, 0.62, 0.22], offset: [0.13, 0.31, 0], color: 0x6a5a2a, anim: 'legFR' },
    ],
    { erratic: true }),

  /** Braise : elle flotte au-dessus de la lave et ne craint pas le feu. */
  blaze: M('Braise', true, 20, 2.6, 0.6, 1.8, 5, 24, 10,
    [{ key: 'blaze_rod', min: 1, max: 2 }, { key: 'gunpowder', min: 0, max: 1 }],
    [
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 1.4, 0], color: 0xf2c832, anim: 'head' },
      { name: 'eyeL', size: [0.12, 0.1, 0.06], offset: [-0.13, 1.46, -0.27], color: 0x3a2a10, anim: 'head' },
      { name: 'eyeR', size: [0.12, 0.1, 0.06], offset: [0.13, 1.46, -0.27], color: 0x3a2a10, anim: 'head' },
      { name: 'core', size: [0.3, 0.5, 0.3], offset: [0, 0.85, 0], color: 0xffe08a },
      // Les douze bâtons tournent autour du corps.
      { name: 'r1', size: [0.12, 0.7, 0.12], offset: [-0.36, 1.0, 0], color: 0xe8a01a, anim: 'armL' },
      { name: 'r2', size: [0.12, 0.7, 0.12], offset: [0.36, 1.0, 0], color: 0xe8a01a, anim: 'armR' },
      { name: 'r3', size: [0.12, 0.6, 0.12], offset: [0, 0.9, -0.36], color: 0xf2b02a, anim: 'legFL' },
      { name: 'r4', size: [0.12, 0.6, 0.12], offset: [0, 0.9, 0.36], color: 0xf2b02a, anim: 'legFR' },
      { name: 'r5', size: [0.1, 0.5, 0.1], offset: [-0.26, 0.6, -0.26], color: 0xd88a10, anim: 'legBL' },
      { name: 'r6', size: [0.1, 0.5, 0.1], offset: [0.26, 0.6, 0.26], color: 0xd88a10, anim: 'legBR' },
    ],
    { flies: true, knockback: 3 }),

  /** Enderman : long, silencieux, et se dérobe dès qu'on le touche. */
  enderman: M('Enderman', true, 40, 3.2, 0.6, 2.9, 6, 20, 8,
    [{ key: 'ender_pearl', min: 1, max: 2 }],
    [
      { name: 'head', size: [0.5, 0.5, 0.5], offset: [0, 2.6, 0], color: 0x100f14, anim: 'head' },
      { name: 'eyeL', size: [0.16, 0.08, 0.05], offset: [-0.13, 2.66, -0.27], color: 0xd8a8ff, anim: 'head' },
      { name: 'eyeR', size: [0.16, 0.08, 0.05], offset: [0.13, 2.66, -0.27], color: 0xd8a8ff, anim: 'head' },
      { name: 'body', size: [0.42, 0.9, 0.26], offset: [0, 1.9, 0], color: 0x16151c },
      { name: 'armL', size: [0.14, 1.3, 0.14], offset: [-0.28, 1.7, 0], color: 0x100f14, anim: 'armL' },
      { name: 'armR', size: [0.14, 1.3, 0.14], offset: [0.28, 1.7, 0], color: 0x100f14, anim: 'armR' },
      { name: 'legL', size: [0.14, 1.4, 0.14], offset: [-0.11, 0.7, 0], color: 0x16151c, anim: 'legFL' },
      { name: 'legR', size: [0.14, 1.4, 0.14], offset: [0.11, 0.7, 0], color: 0x16151c, anim: 'legFR' },
    ],
    { blinks: true, knockback: 5 }),

  /**
   * Le dragon de l'End. Il tourne au-dessus de l'île, pique sur le joueur, et
   * se régénère tant qu'un cristal reste debout sur une colonne.
   */
  ender_dragon: M('Dragon de l’End', true, 200, 11, 6, 4, 12, 90, 500,
    [{ key: 'ender_pearl', min: 4, max: 8 }, { key: 'end_crystal', min: 1, max: 2 }],
    [
      // Corps.
      { name: 'body', size: [1.7, 1.3, 3.2], offset: [0, 2.2, 0], color: 0x322c46 },
      { name: 'ridge', size: [0.3, 0.4, 3.0], offset: [0, 2.95, 0], color: 0x6f5ab0 },
      // Cou et tête, portés en avant.
      { name: 'neck', size: [0.9, 0.9, 2.2], offset: [0, 2.7, -2.3], color: 0x3a3352, anim: 'head' },
      { name: 'head', size: [1.2, 1.0, 1.6], offset: [0, 2.9, -4.0], color: 0x322c46, anim: 'head' },
      { name: 'jaw', size: [1.0, 0.34, 1.3], offset: [0, 2.44, -4.1], color: 0x272238, anim: 'head' },
      { name: 'eyeL', size: [0.3, 0.2, 0.1], offset: [-0.42, 3.16, -4.7], color: 0xd83a8c, anim: 'head' },
      { name: 'eyeR', size: [0.3, 0.2, 0.1], offset: [0.42, 3.16, -4.7], color: 0xd83a8c, anim: 'head' },
      { name: 'hornL', size: [0.2, 0.6, 0.2], offset: [-0.44, 3.5, -3.7], color: 0x6f5ab0, anim: 'head' },
      { name: 'hornR', size: [0.2, 0.6, 0.2], offset: [0.44, 3.5, -3.7], color: 0x6f5ab0, anim: 'head' },
      // Ailes membraneuses, en deux segments.
      { name: 'wingL', size: [3.4, 0.16, 1.9], offset: [-2.5, 2.7, 0.1], color: 0x453c63, anim: 'wingL' },
      { name: 'wingLTip', size: [2.6, 0.14, 1.3], offset: [-5.4, 2.7, 0.6], color: 0x554a78, anim: 'wingL' },
      { name: 'wingR', size: [3.4, 0.16, 1.9], offset: [2.5, 2.7, 0.1], color: 0x453c63, anim: 'wingR' },
      { name: 'wingRTip', size: [2.6, 0.14, 1.3], offset: [5.4, 2.7, 0.6], color: 0x554a78, anim: 'wingR' },
      // Queue en trois tronçons qui s'affine.
      { name: 'tail1', size: [0.8, 0.8, 1.8], offset: [0, 2.2, 2.3], color: 0x3a3352, anim: 'tail' },
      { name: 'tail2', size: [0.55, 0.55, 1.8], offset: [0, 2.2, 4.0], color: 0x322c46, anim: 'tail' },
      { name: 'tail3', size: [0.32, 0.32, 1.6], offset: [0, 2.2, 5.6], color: 0x272238, anim: 'tail' },
      // Pattes repliées sous le corps.
      { name: 'legL', size: [0.44, 1.0, 0.44], offset: [-0.7, 1.3, -0.6], color: 0x3a3352, anim: 'legFL' },
      { name: 'legR', size: [0.44, 1.0, 0.44], offset: [0.7, 1.3, -0.6], color: 0x3a3352, anim: 'legFR' },
    ],
    { flies: true, orbit: [42, 82], knockback: 14 }),

  /** Le « bloop » : une masse gélatineuse qui rebondit et colle aux basques. */
  bloop: M('Bloop', true, 14, 2.6, 0.85, 0.85, 3, 18, 4,
    [{ key: 'clay_ball', min: 1, max: 3 }, { key: 'gunpowder', min: 0, max: 1 }],
    [
      { name: 'body', size: [0.8, 0.62, 0.8], offset: [0, 0.32, 0], color: 0x63c86e },
      { name: 'crest', size: [0.56, 0.2, 0.56], offset: [0, 0.72, 0], color: 0x7ee089 },
      { name: 'eyeL', size: [0.14, 0.14, 0.08], offset: [-0.18, 0.44, -0.42], color: 0x14261a, anim: 'head' },
      { name: 'eyeR', size: [0.14, 0.14, 0.08], offset: [0.18, 0.44, -0.42], color: 0x14261a, anim: 'head' },
      { name: 'mouth', size: [0.3, 0.08, 0.06], offset: [0, 0.24, -0.42], color: 0x14261a, anim: 'head' },
      { name: 'footL', size: [0.2, 0.14, 0.24], offset: [-0.22, 0.07, 0], color: 0x4fae59, anim: 'legFL' },
      { name: 'footR', size: [0.2, 0.14, 0.24], offset: [0.22, 0.07, 0], color: 0x4fae59, anim: 'legFR' },
    ],
    { hops: true }),

  // Piglin : le garde du Nether. Il flaire l'or et charge sans discuter.
  piglin: M('Piglin', true, 16, 2.6, 0.62, 1.85, 4, 22, 6,
    [{ key: 'gold_ingot', min: 0, max: 2 }, { key: 'porkchop', min: 1, max: 2, cookable: 'cooked_porkchop' }],
    [
      { name: 'head', size: [0.52, 0.52, 0.52], offset: [0, 1.6, 0], color: 0xe8a08c, anim: 'head' },
      { name: 'museau', size: [0.3, 0.22, 0.16], offset: [0, 1.52, -0.32], color: 0xd8867a, anim: 'head' },
      { name: 'oreilleL', size: [0.1, 0.24, 0.16], offset: [-0.3, 1.68, 0], color: 0xd8867a, anim: 'head' },
      { name: 'oreilleR', size: [0.1, 0.24, 0.16], offset: [0.3, 1.68, 0], color: 0xd8867a, anim: 'head' },
      { name: 'eyeL', size: [0.09, 0.09, 0.06], offset: [-0.13, 1.68, -0.27], color: 0x1a1210, anim: 'head' },
      { name: 'eyeR', size: [0.09, 0.09, 0.06], offset: [0.13, 1.68, -0.27], color: 0x1a1210, anim: 'head' },
      { name: 'defenseL', size: [0.06, 0.1, 0.06], offset: [-0.11, 1.44, -0.3], color: 0xf0eadc, anim: 'head' },
      { name: 'defenseR', size: [0.06, 0.1, 0.06], offset: [0.11, 1.44, -0.3], color: 0xf0eadc, anim: 'head' },
      { name: 'body', size: [0.55, 0.62, 0.3], offset: [0, 1.02, 0], color: 0x8a6a3a },
      { name: 'ceinture', size: [0.58, 0.12, 0.33], offset: [0, 0.76, 0], color: 0xd8ab2e },
      { name: 'armL', size: [0.17, 0.6, 0.17], offset: [-0.36, 1.05, 0], color: 0xe09a86, anim: 'armL' },
      { name: 'armR', size: [0.17, 0.6, 0.17], offset: [0.36, 1.05, 0], color: 0xe09a86, anim: 'armR' },
      { name: 'lame', size: [0.09, 0.5, 0.09], offset: [0.36, 0.62, -0.2], color: 0xf7d84c, anim: 'armR' },
      { name: 'legL', size: [0.19, 0.72, 0.19], offset: [-0.14, 0.36, 0], color: 0x6a5230, anim: 'legFL' },
      { name: 'legR', size: [0.19, 0.72, 0.19], offset: [0.14, 0.36, 0], color: 0x6a5230, anim: 'legFR' },
    ]),

  // Avion. Vitesse nulle au repos : garé, il ne bouge pas d'un pouce, et son
  // pilotage ne passe pas par l'IA mais par `updateAircraft`.
  plane: M('Avion', false, 40, 0, 1.3, 1.7, 0, 0, 0, [],
    [
      { name: 'fuselage', size: [0.7, 0.66, 3.2], offset: [0, 1.0, 0], color: 0xd23c30 },
      { name: 'nose', size: [0.58, 0.58, 0.5], offset: [0, 1.02, -1.82], color: 0xb02c22 },
      { name: 'moyeu', size: [0.2, 0.2, 0.16], offset: [0, 1.02, -2.12], color: 0x3a3a40 },
      { name: 'helice', size: [1.7, 0.14, 0.06], offset: [0, 1.02, -2.2], color: 0x6a6a72, anim: 'prop' },
      { name: 'aileL', size: [2.3, 0.13, 0.95], offset: [-1.45, 1.12, -0.1], color: 0xf0efe8 },
      { name: 'aileR', size: [2.3, 0.13, 0.95], offset: [1.45, 1.12, -0.1], color: 0xf0efe8 },
      { name: 'bandeL', size: [2.3, 0.05, 0.2], offset: [-1.45, 1.2, -0.1], color: 0xd23c30 },
      { name: 'bandeR', size: [2.3, 0.05, 0.2], offset: [1.45, 1.2, -0.1], color: 0xd23c30 },
      { name: 'cabine', size: [0.52, 0.4, 0.85], offset: [0, 1.42, -0.35], color: 0x2a3a4a },
      { name: 'derive', size: [0.11, 0.75, 0.65], offset: [0, 1.6, 1.42], color: 0xd23c30 },
      { name: 'planL', size: [0.9, 0.11, 0.45], offset: [-0.52, 1.16, 1.5], color: 0xf0efe8 },
      { name: 'planR', size: [0.9, 0.11, 0.45], offset: [0.52, 1.16, 1.5], color: 0xf0efe8 },
      { name: 'trainL', size: [0.14, 0.5, 0.14], offset: [-0.5, 0.45, -0.6], color: 0x3a3a40 },
      { name: 'trainR', size: [0.14, 0.5, 0.14], offset: [0.5, 0.45, -0.6], color: 0x3a3a40 },
      { name: 'roueL', size: [0.28, 0.28, 0.16], offset: [-0.5, 0.18, -0.6], color: 0x1c1c20 },
      { name: 'roueR', size: [0.28, 0.28, 0.16], offset: [0.5, 0.18, -0.6], color: 0x1c1c20 },
      { name: 'roulette', size: [0.2, 0.2, 0.12], offset: [0, 0.16, 1.35], color: 0x1c1c20 },
    ],
    { rideable: true, aircraft: true, machine: true, seats: 2 }),

  // --- Véhicules ------------------------------------------------------------
  // Tous regardent vers -Z, comme les créatures. Les roues tournent avec la
  // distance parcourue, la tourelle du tank suit le regard du pilote.
  tank: M('Tank', false, 120, 0, 2.6, 1.9, 0, 0, 0, [],
    [
      { name: 'caisse', size: [2.4, 0.7, 4.0], offset: [0, 0.75, 0], color: 0x56653a },
      { name: 'glacis', size: [2.3, 0.3, 0.6], offset: [0, 0.95, -2.1], color: 0x4a5832 },
      { name: 'chenilleL', size: [0.55, 0.75, 4.3], offset: [-1.3, 0.38, 0], color: 0x2a2a26 },
      { name: 'chenilleR', size: [0.55, 0.75, 4.3], offset: [1.3, 0.38, 0], color: 0x2a2a26 },
      ...[-1.5, -0.5, 0.5, 1.5].flatMap((z): MobPart[] => [
        { name: 'galetL', size: [0.6, 0.32, 0.32], offset: [-1.3, 0.3, z], color: 0x55554a, anim: 'wheel' },
        { name: 'galetR', size: [0.6, 0.32, 0.32], offset: [1.3, 0.3, z], color: 0x55554a, anim: 'wheel' },
      ]),
      { name: 'tourelle', size: [1.7, 0.6, 1.8], offset: [0, 1.4, 0.2], color: 0x5f7040, anim: 'turret' },
      { name: 'trappe', size: [0.6, 0.12, 0.6], offset: [0.3, 1.76, 0.5], color: 0x4a5832, anim: 'turret' },
      { name: 'etoile', size: [0.3, 0.3, 0.04], offset: [-0.86, 1.45, 0.2], color: 0xe8e8e0, anim: 'turret' },
      { name: 'canon', size: [0.22, 0.22, 2.4], offset: [0, 1.42, -1.9], color: 0x4a5832, anim: 'turret' },
      { name: 'bouche', size: [0.32, 0.32, 0.3], offset: [0, 1.42, -3.05], color: 0x2e3620, anim: 'turret' },
    ],
    { rideable: true, machine: true, vehicle: { max: 8, reverse: 4, accel: 5, brake: 14, drag: 4, turn: 1.3, tracks: true, cannon: true, seat: 0.55 } }),

  lamborghini: M('Lamborghini', false, 60, 0, 2.0, 1.1, 0, 0, 0, [],
    [
      { name: 'caisse', size: [1.9, 0.42, 3.8], offset: [0, 0.45, 0], color: 0x9ad81e },
      { name: 'capot', size: [1.8, 0.16, 1.2], offset: [0, 0.72, -1.2], color: 0xa8e42e },
      { name: 'cabine', size: [1.4, 0.36, 1.5], offset: [0, 0.84, 0.15], color: 0x1a2230 },
      { name: 'toit', size: [1.3, 0.06, 1.1], offset: [0, 1.04, 0.25], color: 0x9ad81e },
      { name: 'aileron', size: [1.8, 0.08, 0.4], offset: [0, 1.0, 1.75], color: 0x141414 },
      { name: 'mat1', size: [0.1, 0.25, 0.1], offset: [-0.6, 0.8, 1.75], color: 0x141414 },
      { name: 'mat2', size: [0.1, 0.25, 0.1], offset: [0.6, 0.8, 1.75], color: 0x141414 },
      { name: 'ouieL', size: [0.04, 0.18, 0.5], offset: [-0.96, 0.55, 0.6], color: 0x141414 },
      { name: 'ouieR', size: [0.04, 0.18, 0.5], offset: [0.96, 0.55, 0.6], color: 0x141414 },
      { name: 'phareL', size: [0.4, 0.08, 0.05], offset: [-0.6, 0.6, -1.91], color: 0xfff6c0 },
      { name: 'phareR', size: [0.4, 0.08, 0.05], offset: [0.6, 0.6, -1.91], color: 0xfff6c0 },
      { name: 'feuL', size: [0.5, 0.08, 0.05], offset: [-0.6, 0.6, 1.91], color: 0xe01010 },
      { name: 'feuR', size: [0.5, 0.08, 0.05], offset: [0.6, 0.6, 1.91], color: 0xe01010 },
      ...wheels(0.85, 1.25, 0xc8c8d0),
    ],
    { rideable: true, machine: true, vehicle: { max: 30, reverse: 7, accel: 13, brake: 26, drag: 3, turn: 2.0, seat: 0.2 }, seats: 2 }),

  tesla: M('Tesla', false, 60, 0, 2.0, 1.45, 0, 0, 0, [],
    [
      { name: 'caisse', size: [1.9, 0.55, 4.2], offset: [0, 0.5, 0], color: 0xe8e8ec },
      { name: 'cabine', size: [1.7, 0.5, 2.2], offset: [0, 1.02, 0.2], color: 0x101820 },
      { name: 'toit', size: [1.6, 0.05, 1.8], offset: [0, 1.29, 0.25], color: 0x0c1218 },
      { name: 'capot', size: [1.85, 0.1, 1.0], offset: [0, 0.82, -1.55], color: 0xf0f0f4 },
      { name: 'coffre', size: [1.85, 0.1, 0.8], offset: [0, 0.82, 1.7], color: 0xf0f0f4 },
      { name: 'phareL', size: [0.5, 0.06, 0.05], offset: [-0.62, 0.68, -2.11], color: 0xe0f0ff },
      { name: 'phareR', size: [0.5, 0.06, 0.05], offset: [0.62, 0.68, -2.11], color: 0xe0f0ff },
      { name: 'logo', size: [0.12, 0.12, 0.04], offset: [0, 0.62, -2.11], color: 0xc0202a },
      { name: 'feux', size: [1.6, 0.06, 0.05], offset: [0, 0.72, 2.11], color: 0xd01010 },
      ...wheels(0.85, 1.4, 0x3a3a40),
    ],
    { rideable: true, machine: true, vehicle: { max: 26, reverse: 7, accel: 18, brake: 26, drag: 3, turn: 2.0, seat: 0.35 }, seats: 5 }),

  porsche: M('Porsche', false, 60, 0, 2.0, 1.25, 0, 0, 0, [],
    [
      { name: 'caisse', size: [1.8, 0.45, 4.0], offset: [0, 0.45, 0], color: 0xc8202a },
      { name: 'capot', size: [1.7, 0.14, 1.2], offset: [0, 0.74, -1.3], color: 0xd42a32 },
      { name: 'cabine', size: [1.4, 0.42, 1.6], offset: [0, 0.95, 0.2], color: 0x1a2230 },
      { name: 'toit', size: [1.3, 0.08, 1.2], offset: [0, 1.2, 0.25], color: 0xc8202a },
      { name: 'poupe', size: [1.6, 0.18, 1.0], offset: [0, 0.8, 1.4], color: 0xc8202a },
      { name: 'aileron', size: [1.5, 0.06, 0.3], offset: [0, 0.96, 1.8], color: 0xa01820 },
      { name: 'phareL', size: [0.32, 0.22, 0.06], offset: [-0.62, 0.66, -2.0], color: 0xfff6c0 },
      { name: 'phareR', size: [0.32, 0.22, 0.06], offset: [0.62, 0.66, -2.0], color: 0xfff6c0 },
      { name: 'feux', size: [1.6, 0.07, 0.05], offset: [0, 0.68, 2.01], color: 0xd01010 },
      ...wheels(0.8, 1.3, 0xd8d8e0),
    ],
    { rideable: true, machine: true, vehicle: { max: 28, reverse: 7, accel: 14, brake: 28, drag: 3, turn: 2.3, seat: 0.25 }, seats: 4 }),

  // --- Aéronefs -----------------------------------------------------------------
  // Comme le petit avion : le nez vers -Z, et pas de demi-tour au rendu.
  fighter_jet: M('Avion de chasse', false, 60, 0, 1.6, 1.6, 0, 0, 0, [],
    [
      { name: 'fuselage', size: [0.9, 0.7, 4.6], offset: [0, 1.0, 0], color: 0x7d8790 },
      { name: 'nez', size: [0.6, 0.5, 1.1], offset: [0, 0.98, -2.8], color: 0x6a737c },
      { name: 'pointe', size: [0.3, 0.3, 0.5], offset: [0, 0.96, -3.55], color: 0x3a3f44 },
      { name: 'verriere', size: [0.6, 0.38, 1.2], offset: [0, 1.48, -1.3], color: 0x2a4a6a },
      { name: 'aileL', size: [2.6, 0.1, 1.8], offset: [-1.7, 0.95, 0.5], color: 0x737d86 },
      { name: 'aileR', size: [2.6, 0.1, 1.8], offset: [1.7, 0.95, 0.5], color: 0x737d86 },
      { name: 'missileL', size: [0.16, 0.16, 1.2], offset: [-2.4, 0.82, 0.4], color: 0xe8e8e0 },
      { name: 'missileR', size: [0.16, 0.16, 1.2], offset: [2.4, 0.82, 0.4], color: 0xe8e8e0 },
      { name: 'deriveL', size: [0.1, 1.0, 0.9], offset: [-0.4, 1.7, 2.0], color: 0x6a737c },
      { name: 'deriveR', size: [0.1, 1.0, 0.9], offset: [0.4, 1.7, 2.0], color: 0x6a737c },
      { name: 'planL', size: [1.1, 0.08, 0.7], offset: [-0.9, 1.0, 2.1], color: 0x737d86 },
      { name: 'planR', size: [1.1, 0.08, 0.7], offset: [0.9, 1.0, 2.1], color: 0x737d86 },
      { name: 'tuyere', size: [0.7, 0.6, 0.3], offset: [0, 1.0, 2.4], color: 0x2a2a2e },
      { name: 'flamme', size: [0.45, 0.4, 0.1], offset: [0, 1.0, 2.56], color: 0xffa040 },
      { name: 'cocarde', size: [0.04, 0.3, 0.3], offset: [-0.46, 1.1, 0.6], color: 0x2a50c0 },
      { name: 'trainAv', size: [0.12, 0.55, 0.12], offset: [0, 0.4, -2.0], color: 0x3a3a40 },
      { name: 'roueAv', size: [0.14, 0.24, 0.24], offset: [0, 0.14, -2.0], color: 0x1c1c20 },
      { name: 'roueL', size: [0.16, 0.26, 0.26], offset: [-0.5, 0.15, 0.6], color: 0x1c1c20 },
      { name: 'roueR', size: [0.16, 0.26, 0.26], offset: [0.5, 0.15, 0.6], color: 0x1c1c20 },
    ],
    { rideable: true, aircraft: true, machine: true, seats: 1, flight: { max: 48, accel: 16, brake: 18, drag: 2.5, stall: 13, missiles: true } }),

  helicopter: M('Hélicoptère', false, 50, 0, 1.8, 2.1, 0, 0, 0, [],
    [
      { name: 'cabine', size: [1.5, 1.3, 2.4], offset: [0, 1.15, -0.2], color: 0xd8a020 },
      { name: 'vitre', size: [1.3, 0.8, 0.6], offset: [0, 1.35, -1.55], color: 0x2a4a6a },
      { name: 'queue', size: [0.36, 0.36, 3.0], offset: [0, 1.45, 2.4], color: 0xc89418 },
      { name: 'derive', size: [0.1, 0.8, 0.5], offset: [0, 1.85, 3.75], color: 0xc89418 },
      { name: 'rotorQueue', size: [0.06, 1.0, 0.14], offset: [0.24, 1.75, 3.75], color: 0x3a3a40, anim: 'tailrotor' },
      { name: 'mat', size: [0.2, 0.4, 0.2], offset: [0, 1.98, -0.2], color: 0x3a3a40 },
      { name: 'pale1', size: [6.4, 0.06, 0.3], offset: [0, 2.2, -0.2], color: 0x2a2a2e, anim: 'rotor' },
      { name: 'pale2', size: [0.3, 0.06, 6.4], offset: [0, 2.2, -0.2], color: 0x2a2a2e, anim: 'rotor' },
      { name: 'patinL', size: [0.12, 0.1, 2.6], offset: [-0.7, 0.06, -0.2], color: 0x3a3a40 },
      { name: 'patinR', size: [0.12, 0.1, 2.6], offset: [0.7, 0.06, -0.2], color: 0x3a3a40 },
      { name: 'jambeL1', size: [0.08, 0.5, 0.08], offset: [-0.6, 0.35, -1.0], color: 0x3a3a40 },
      { name: 'jambeR1', size: [0.08, 0.5, 0.08], offset: [0.6, 0.35, -1.0], color: 0x3a3a40 },
      { name: 'jambeL2', size: [0.08, 0.5, 0.08], offset: [-0.6, 0.35, 0.6], color: 0x3a3a40 },
      { name: 'jambeR2', size: [0.08, 0.5, 0.08], offset: [0.6, 0.35, 0.6], color: 0x3a3a40 },
    ],
    { rideable: true, aircraft: true, machine: true, seats: 4, flight: { max: 16, accel: 10, brake: 14, drag: 6, stall: 0, heli: true } }),

  airbus: M('Airbus', false, 120, 0, 3.0, 3.2, 0, 0, 0, [],
    [
      { name: 'fuselage', size: [2.6, 2.6, 14], offset: [0, 2.3, 0], color: 0xf2f2f4 },
      { name: 'nez', size: [2.2, 2.0, 1.6], offset: [0, 2.15, -7.7], color: 0xf2f2f4 },
      { name: 'cockpit', size: [1.6, 0.5, 0.2], offset: [0, 2.85, -8.5], color: 0x1a2a3a },
      { name: 'bande', size: [2.64, 0.3, 14], offset: [0, 2.6, 0], color: 0x1a3a8a },
      { name: 'hublotsL', size: [0.04, 0.3, 11], offset: [-1.31, 2.95, 0.3], color: 0x2a3a4a },
      { name: 'hublotsR', size: [0.04, 0.3, 11], offset: [1.31, 2.95, 0.3], color: 0x2a3a4a },
      { name: 'aileL', size: [8, 0.2, 2.6], offset: [-5.2, 1.6, 0.6], color: 0xdcdce0 },
      { name: 'aileR', size: [8, 0.2, 2.6], offset: [5.2, 1.6, 0.6], color: 0xdcdce0 },
      { name: 'moteurL', size: [0.9, 0.9, 2.0], offset: [-3.6, 1.1, -0.4], color: 0xbcbcc4 },
      { name: 'moteurR', size: [0.9, 0.9, 2.0], offset: [3.6, 1.1, -0.4], color: 0xbcbcc4 },
      { name: 'entreeL', size: [0.7, 0.7, 0.05], offset: [-3.6, 1.1, -1.42], color: 0x1c1c20 },
      { name: 'entreeR', size: [0.7, 0.7, 0.05], offset: [3.6, 1.1, -1.42], color: 0x1c1c20 },
      { name: 'derive', size: [0.25, 3.0, 2.2], offset: [0, 4.6, 6.2], color: 0x1a3a8a },
      { name: 'planL', size: [3.2, 0.15, 1.4], offset: [-2.2, 2.6, 6.4], color: 0xdcdce0 },
      { name: 'planR', size: [3.2, 0.15, 1.4], offset: [2.2, 2.6, 6.4], color: 0xdcdce0 },
      { name: 'trainAv', size: [0.2, 1.0, 0.2], offset: [0, 0.5, -5.8], color: 0x3a3a40 },
      { name: 'roueAv', size: [0.3, 0.4, 0.4], offset: [0, 0.2, -5.8], color: 0x1c1c20 },
      { name: 'roueL', size: [0.4, 0.5, 0.5], offset: [-1.4, 0.25, 0.8], color: 0x1c1c20 },
      { name: 'roueR', size: [0.4, 0.5, 0.5], offset: [1.4, 0.25, 0.8], color: 0x1c1c20 },
    ],
    { rideable: true, aircraft: true, machine: true, seats: 8, flight: { max: 34, accel: 5, brake: 8, drag: 1.5, stall: 14 } }),

  // Zombie mutant : un colosse de trois blocs, 100 points de vie. Il frappe
  // fort et projette loin ; une barre de vie s'affiche quand il est proche.
  mutant_zombie: M('Zombie mutant', true, 100, 2.0, 1.5, 3.2, 14, 32, 150,
    [
      { key: 'rotten_flesh', min: 6, max: 12 },
      { key: 'iron_ingot', min: 2, max: 6 },
      { key: 'diamond', min: 1, max: 3 },
    ],
    [
      { name: 'head', size: [0.95, 0.9, 0.9], offset: [0, 2.75, -0.35], color: 0x3e6e30, anim: 'head' },
      { name: 'eyeL', size: [0.2, 0.14, 0.06], offset: [-0.24, 2.85, -0.82], color: 0xd02020, anim: 'head' },
      { name: 'eyeR', size: [0.2, 0.14, 0.06], offset: [0.24, 2.85, -0.82], color: 0xd02020, anim: 'head' },
      { name: 'machoire', size: [0.7, 0.16, 0.06], offset: [0, 2.5, -0.82], color: 0x1b2a14, anim: 'head' },
      { name: 'dents', size: [0.6, 0.06, 0.07], offset: [0, 2.6, -0.83], color: 0xe8e0c8, anim: 'head' },
      { name: 'body', size: [1.5, 1.4, 0.9], offset: [0, 1.85, 0], color: 0x2a6a8a },
      { name: 'dos', size: [1.2, 0.5, 0.6], offset: [0, 2.45, 0.25], color: 0x3e6e30 },
      { name: 'armL', size: [0.6, 2.0, 0.6], offset: [-1.1, 1.75, -0.2], color: 0x3e6e30, anim: 'armL' },
      { name: 'armR', size: [0.6, 2.0, 0.6], offset: [1.1, 1.75, -0.2], color: 0x3e6e30, anim: 'armR' },
      { name: 'poingL', size: [0.75, 0.6, 0.75], offset: [-1.1, 0.6, -0.2], color: 0x2e5a24, anim: 'armL' },
      { name: 'poingR', size: [0.75, 0.6, 0.75], offset: [1.1, 0.6, -0.2], color: 0x2e5a24, anim: 'armR' },
      { name: 'legL', size: [0.55, 1.15, 0.55], offset: [-0.4, 0.58, 0], color: 0x2a3a6a, anim: 'legFL' },
      { name: 'legR', size: [0.55, 1.15, 0.55], offset: [0.4, 0.58, 0], color: 0x2a3a6a, anim: 'legFR' },
    ],
    { knockback: 11 }),

  // --- Bateaux, deux-roues, quad -----------------------------------------------
  rowboat: M('Barque', false, 30, 0, 1.4, 0.7, 0, 0, 0, [],
    [
      { name: 'fond', size: [1.3, 0.15, 2.6], offset: [0, 0.1, 0], color: 0x8a5a30 },
      { name: 'bordL', size: [0.12, 0.45, 2.6], offset: [-0.6, 0.35, 0], color: 0x9a6a3a },
      { name: 'bordR', size: [0.12, 0.45, 2.6], offset: [0.6, 0.35, 0], color: 0x9a6a3a },
      { name: 'proue', size: [1.3, 0.45, 0.12], offset: [0, 0.35, -1.25], color: 0x9a6a3a },
      { name: 'poupe', size: [1.3, 0.45, 0.12], offset: [0, 0.35, 1.25], color: 0x9a6a3a },
      { name: 'banc1', size: [1.1, 0.08, 0.3], offset: [0, 0.4, -0.4], color: 0xb07a44 },
      { name: 'banc2', size: [1.1, 0.08, 0.3], offset: [0, 0.4, 0.5], color: 0xb07a44 },
      { name: 'rameL', size: [0.08, 0.08, 1.6], offset: [-0.8, 0.5, 0], color: 0x6a4a2a },
      { name: 'rameR', size: [0.08, 0.08, 1.6], offset: [0.8, 0.5, 0], color: 0x6a4a2a },
    ],
    { rideable: true, machine: true, seats: 2, vehicle: { max: 6, reverse: 2, accel: 4, brake: 6, drag: 1.5, turn: 1.8, boat: true, seat: 0.3 } }),

  speedboat: M('Hors-bord', false, 50, 0, 1.8, 1.0, 0, 0, 0, [],
    [
      { name: 'coque', size: [1.7, 0.5, 4.0], offset: [0, 0.3, 0], color: 0xf2f2f4 },
      { name: 'etrave', size: [1.3, 0.4, 0.9], offset: [0, 0.35, -2.3], color: 0xf2f2f4 },
      { name: 'liseré', size: [1.74, 0.12, 4.0], offset: [0, 0.45, 0], color: 0xd02a2a },
      { name: 'pont', size: [1.5, 0.06, 1.6], offset: [0, 0.58, -1.0], color: 0xe0d6c0 },
      { name: 'parebrise', size: [1.5, 0.4, 0.08], offset: [0, 0.78, -0.4], color: 0x5a8aaa },
      { name: 'siege', size: [1.2, 0.3, 0.6], offset: [0, 0.65, 0.5], color: 0x2a3a5a },
      { name: 'moteur', size: [0.5, 0.7, 0.4], offset: [0, 0.55, 2.15], color: 0x1c1c20 },
    ],
    { rideable: true, machine: true, seats: 4, vehicle: { max: 22, reverse: 4, accel: 10, brake: 10, drag: 2, turn: 1.6, boat: true, seat: 0.4 } }),

  motorbike: M('Moto', false, 30, 0, 0.9, 1.2, 0, 0, 0, [],
    [
      { name: 'cadre', size: [0.36, 0.36, 1.3], offset: [0, 0.72, 0], color: 0xd02a2a },
      { name: 'reservoir', size: [0.46, 0.26, 0.5], offset: [0, 0.98, -0.2], color: 0xe03a3a },
      { name: 'selle', size: [0.36, 0.12, 0.6], offset: [0, 0.98, 0.35], color: 0x1c1c20 },
      { name: 'fourche', size: [0.08, 0.6, 0.08], offset: [0, 0.68, -0.72], color: 0xb0b0b8 },
      { name: 'guidon', size: [0.72, 0.06, 0.06], offset: [0, 1.12, -0.62], color: 0x1c1c20 },
      { name: 'phare', size: [0.2, 0.18, 0.06], offset: [0, 0.95, -0.8], color: 0xfff6c0 },
      { name: 'pot', size: [0.1, 0.1, 0.6], offset: [0.24, 0.4, 0.45], color: 0xb0b0b8 },
      { name: 'roueAv', size: [0.15, 0.62, 0.62], offset: [0, 0.31, -0.75], color: 0x141414, anim: 'wheel' },
      { name: 'roueAr', size: [0.17, 0.62, 0.62], offset: [0, 0.31, 0.75], color: 0x141414, anim: 'wheel' },
    ],
    { rideable: true, machine: true, seats: 2, vehicle: { max: 26, reverse: 3, accel: 14, brake: 22, drag: 3, turn: 2.4, seat: 0.5 } }),

  bicycle: M('Vélo', false, 20, 0, 0.8, 1.1, 0, 0, 0, [],
    [
      { name: 'tube', size: [0.06, 0.06, 1.0], offset: [0, 0.68, 0], color: 0x2a6ad0 },
      { name: 'diagonale', size: [0.06, 0.5, 0.06], offset: [0, 0.45, -0.1], color: 0x2a6ad0 },
      { name: 'potence', size: [0.06, 0.5, 0.06], offset: [0, 0.75, -0.5], color: 0x2a6ad0 },
      { name: 'selle', size: [0.18, 0.06, 0.3], offset: [0, 0.98, 0.3], color: 0x1c1c20 },
      { name: 'guidon', size: [0.5, 0.05, 0.05], offset: [0, 1.0, -0.5], color: 0x1c1c20 },
      { name: 'roueAv', size: [0.06, 0.66, 0.66], offset: [0, 0.33, -0.55], color: 0x2a2a2e, anim: 'wheel' },
      { name: 'roueAr', size: [0.06, 0.66, 0.66], offset: [0, 0.33, 0.55], color: 0x2a2a2e, anim: 'wheel' },
    ],
    { rideable: true, machine: true, seats: 1, vehicle: { max: 9, reverse: 2, accel: 6, brake: 12, drag: 2, turn: 2.6, bell: true, seat: 0.6 } }),

  tandem: M('Tandem', false, 24, 0, 0.8, 1.1, 0, 0, 0, [],
    [
      { name: 'tube', size: [0.06, 0.06, 1.9], offset: [0, 0.68, 0], color: 0x2aa04a },
      { name: 'diagonale1', size: [0.06, 0.5, 0.06], offset: [0, 0.45, -0.45], color: 0x2aa04a },
      { name: 'diagonale2', size: [0.06, 0.5, 0.06], offset: [0, 0.45, 0.45], color: 0x2aa04a },
      { name: 'potence', size: [0.06, 0.5, 0.06], offset: [0, 0.75, -0.95], color: 0x2aa04a },
      { name: 'selle1', size: [0.18, 0.06, 0.3], offset: [0, 0.98, -0.25], color: 0x1c1c20 },
      { name: 'selle2', size: [0.18, 0.06, 0.3], offset: [0, 0.98, 0.65], color: 0x1c1c20 },
      { name: 'guidon1', size: [0.5, 0.05, 0.05], offset: [0, 1.0, -0.95], color: 0x1c1c20 },
      { name: 'guidon2', size: [0.4, 0.05, 0.05], offset: [0, 1.0, 0.35], color: 0x1c1c20 },
      { name: 'roueAv', size: [0.06, 0.66, 0.66], offset: [0, 0.33, -1.0], color: 0x2a2a2e, anim: 'wheel' },
      { name: 'roueAr', size: [0.06, 0.66, 0.66], offset: [0, 0.33, 1.0], color: 0x2a2a2e, anim: 'wheel' },
    ],
    { rideable: true, machine: true, seats: 2, vehicle: { max: 11, reverse: 2, accel: 6, brake: 12, drag: 2, turn: 2.0, bell: true, seat: 0.6 } }),

  scooter: M('Trottinette', false, 15, 0, 0.6, 1.2, 0, 0, 0, [],
    [
      { name: 'plateau', size: [0.25, 0.06, 0.9], offset: [0, 0.16, 0], color: 0x1c1c20 },
      { name: 'colonne', size: [0.06, 1.0, 0.06], offset: [0, 0.66, -0.45], color: 0xd02a2a },
      { name: 'guidon', size: [0.5, 0.05, 0.05], offset: [0, 1.16, -0.45], color: 0x1c1c20 },
      { name: 'garde', size: [0.2, 0.06, 0.2], offset: [0, 0.26, 0.48], color: 0xd02a2a },
      { name: 'roueAv', size: [0.06, 0.22, 0.22], offset: [0, 0.11, -0.45], color: 0x2a2a2e, anim: 'wheel' },
      { name: 'roueAr', size: [0.06, 0.22, 0.22], offset: [0, 0.11, 0.45], color: 0x2a2a2e, anim: 'wheel' },
    ],
    { rideable: true, machine: true, seats: 1, vehicle: { max: 7, reverse: 1.5, accel: 5, brake: 10, drag: 2.5, turn: 3.0, bell: true, seat: 0.8 } }),

  quad: M('Quad', false, 40, 0, 1.3, 1.0, 0, 0, 0, [],
    [
      { name: 'caisse', size: [1.0, 0.4, 1.6], offset: [0, 0.62, 0], color: 0xe07a1a },
      { name: 'selle', size: [0.5, 0.15, 0.8], offset: [0, 0.9, 0.2], color: 0x1c1c20 },
      { name: 'guidon', size: [0.9, 0.06, 0.06], offset: [0, 1.1, -0.55], color: 0x1c1c20 },
      { name: 'colonne', size: [0.08, 0.3, 0.08], offset: [0, 0.95, -0.55], color: 0x3a3a40 },
      { name: 'galerieAv', size: [1.0, 0.06, 0.4], offset: [0, 0.88, -0.75], color: 0x3a3a40 },
      { name: 'galerieAr', size: [1.0, 0.06, 0.4], offset: [0, 0.88, 0.75], color: 0x3a3a40 },
      { name: 'phare', size: [0.5, 0.12, 0.05], offset: [0, 0.7, -0.81], color: 0xfff6c0 },
      ...[-0.6, 0.6].flatMap((z): MobPart[] => [
        { name: 'roue', size: [0.35, 0.55, 0.55], offset: [-0.62, 0.28, z], color: 0x141414, anim: 'wheel' },
        { name: 'roue', size: [0.35, 0.55, 0.55], offset: [0.62, 0.28, z], color: 0x141414, anim: 'wheel' },
      ]),
    ],
    { rideable: true, machine: true, seats: 2, vehicle: { max: 18, reverse: 5, accel: 10, brake: 20, drag: 3, turn: 2.4, seat: 0.5 } }),

  // --- Animaux de compagnie ---------------------------------------------------
  // On les apprivoise avec leur friandise ; ils suivent alors leur maître, et
  // s'assoient sur ordre. Le chien défend son maître contre les monstres.
  dog: M('Chien', false, 16, 3.2, 0.6, 0.85, 4, 12, 1, [],
    [
      { name: 'body', size: [0.4, 0.4, 0.9], offset: [0, 0.55, 0], color: 0xa86b3a },
      { name: 'poitrail', size: [0.42, 0.3, 0.3], offset: [0, 0.52, -0.38], color: 0xe8d8c0 },
      { name: 'head', size: [0.42, 0.38, 0.4], offset: [0, 0.78, -0.62], color: 0xa86b3a, anim: 'head' },
      { name: 'museau', size: [0.2, 0.16, 0.2], offset: [0, 0.7, -0.9], color: 0xc89060, anim: 'head' },
      { name: 'truffe', size: [0.08, 0.06, 0.04], offset: [0, 0.76, -1.0], color: 0x1c1c20, anim: 'head' },
      { name: 'eyeL', size: [0.07, 0.07, 0.04], offset: [-0.11, 0.86, -0.83], color: 0x1c1c20, anim: 'head' },
      { name: 'eyeR', size: [0.07, 0.07, 0.04], offset: [0.11, 0.86, -0.83], color: 0x1c1c20, anim: 'head' },
      { name: 'oreilleL', size: [0.1, 0.16, 0.08], offset: [-0.16, 1.0, -0.6], color: 0x7a4a24, anim: 'head' },
      { name: 'oreilleR', size: [0.1, 0.16, 0.08], offset: [0.16, 1.0, -0.6], color: 0x7a4a24, anim: 'head' },
      { name: 'collier', size: [0.44, 0.08, 0.42], offset: [0, 0.66, -0.42], color: 0xd02a2a },
      { name: 'queue', size: [0.08, 0.08, 0.4], offset: [0, 0.75, 0.62], color: 0xa86b3a, anim: 'tail' },
      { name: 'l1', size: [0.13, 0.36, 0.13], offset: [-0.13, 0.18, -0.32], color: 0x9a5e30, anim: 'legFL' },
      { name: 'l2', size: [0.13, 0.36, 0.13], offset: [0.13, 0.18, -0.32], color: 0x9a5e30, anim: 'legFR' },
      { name: 'l3', size: [0.13, 0.36, 0.13], offset: [-0.13, 0.18, 0.32], color: 0x9a5e30, anim: 'legBL' },
      { name: 'l4', size: [0.13, 0.36, 0.13], offset: [0.13, 0.18, 0.32], color: 0x9a5e30, anim: 'legBR' },
    ],
    { treat: 'bone' }),

  cat: M('Chat', false, 10, 3.4, 0.5, 0.6, 2, 0, 1, [],
    [
      { name: 'body', size: [0.3, 0.3, 0.72], offset: [0, 0.4, 0], color: 0xe0973a },
      { name: 'raie1', size: [0.32, 0.06, 0.1], offset: [0, 0.56, -0.15], color: 0xb06a20 },
      { name: 'raie2', size: [0.32, 0.06, 0.1], offset: [0, 0.56, 0.12], color: 0xb06a20 },
      { name: 'head', size: [0.34, 0.3, 0.3], offset: [0, 0.6, -0.48], color: 0xe0973a, anim: 'head' },
      { name: 'oreilleL', size: [0.08, 0.12, 0.06], offset: [-0.1, 0.8, -0.48], color: 0xb06a20, anim: 'head' },
      { name: 'oreilleR', size: [0.08, 0.12, 0.06], offset: [0.1, 0.8, -0.48], color: 0xb06a20, anim: 'head' },
      { name: 'eyeL', size: [0.07, 0.06, 0.04], offset: [-0.08, 0.64, -0.64], color: 0x3ac850, anim: 'head' },
      { name: 'eyeR', size: [0.07, 0.06, 0.04], offset: [0.08, 0.64, -0.64], color: 0x3ac850, anim: 'head' },
      { name: 'nez', size: [0.05, 0.04, 0.04], offset: [0, 0.56, -0.64], color: 0xe08aa0, anim: 'head' },
      { name: 'collier', size: [0.32, 0.06, 0.3], offset: [0, 0.5, -0.36], color: 0x2a6ad0 },
      { name: 'queue', size: [0.07, 0.07, 0.55], offset: [0, 0.55, 0.6], color: 0xe0973a, anim: 'tail' },
      { name: 'l1', size: [0.09, 0.26, 0.09], offset: [-0.09, 0.13, -0.26], color: 0xd08a30, anim: 'legFL' },
      { name: 'l2', size: [0.09, 0.26, 0.09], offset: [0.09, 0.13, -0.26], color: 0xd08a30, anim: 'legFR' },
      { name: 'l3', size: [0.09, 0.26, 0.09], offset: [-0.09, 0.13, 0.26], color: 0xd08a30, anim: 'legBL' },
      { name: 'l4', size: [0.09, 0.26, 0.09], offset: [0.09, 0.13, 0.26], color: 0xd08a30, anim: 'legBR' },
    ],
    { treat: 'chicken' }),
};

// Œufs du mode « Vole un œuf » : une coquille ovoïde en quatre étages, mouchetée.
ZONES.forEach((z, zi) => RARITIES.forEach((r, ri) => {
  const parts: MobPart[] = [
    { name: 'base', size: [0.5, 0.2, 0.5], offset: [0, 0.1, 0], color: z.shell },
    { name: 'ventre', size: [0.7, 0.4, 0.7], offset: [0, 0.4, 0], color: z.shell },
    { name: 'epaule', size: [0.6, 0.25, 0.6], offset: [0, 0.72, 0], color: z.shell },
    { name: 'sommet', size: [0.38, 0.14, 0.38], offset: [0, 0.91, 0], color: z.shell },
    { name: 'tache1', size: [0.16, 0.14, 0.04], offset: [0.12, 0.5, -0.36], color: r.spots },
    { name: 'tache2', size: [0.04, 0.12, 0.14], offset: [0.36, 0.36, 0.1], color: r.spots },
    { name: 'tache3', size: [0.12, 0.1, 0.04], offset: [-0.15, 0.7, 0.31], color: r.spots },
    { name: 'tache4', size: [0.04, 0.14, 0.12], offset: [-0.36, 0.45, -0.08], color: r.spots },
  ];
  // Plus l'œuf est rare, plus il porte de taches de sa couleur.
  if (ri >= 3) parts.push({ name: 'ceinture', size: [0.72, 0.06, 0.72], offset: [0, 0.55, 0], color: r.spots });
  if (ri >= 6) parts.push({ name: 'couronne', size: [0.42, 0.05, 0.42], offset: [0, 0.99, 0], color: r.spots });
  const n = eggIndex(zi, ri);
  (MOBS as Record<string, MobDef>)[eggKind(n)] = M(`Œuf ${r.name} ${z.name}`, false, 1000, 0, 0.7, 1.0, 0, 0, 0, [], parts, { egg: n });
}));

/** Familier qui sort de l'œuf de chaque zone. */
export const PET_SPECIES = ['Renard', 'Canard', 'Lézard', 'Singe', 'Pingouin', 'Dragonnet', 'Axolotl', 'Mini-dino', 'Alien'];

// Familiers : un petit corps aux couleurs de la zone, une silhouette par
// espèce, et des ornements de la couleur de la rareté.
ZONES.forEach((z, zi) => RARITIES.forEach((r, ri) => {
  const c = z.shell;
  const dark = zi === 8 ? 0x8060ff : 0x202020;
  const parts: MobPart[] = [
    { name: 'body', size: [0.6, 0.45, 0.75], offset: [0, 0.45, 0], color: c },
    { name: 'ventre', size: [0.5, 0.08, 0.6], offset: [0, 0.22, 0], color: r.spots },
    { name: 'head', size: [0.5, 0.45, 0.45], offset: [0, 0.85, -0.4], color: c, anim: 'head' },
    { name: 'eyeL', size: [0.09, 0.11, 0.04], offset: [-0.12, 0.9, -0.63], color: dark, anim: 'head' },
    { name: 'eyeR', size: [0.09, 0.11, 0.04], offset: [0.12, 0.9, -0.63], color: dark, anim: 'head' },
    { name: 'l1', size: [0.14, 0.25, 0.14], offset: [-0.18, 0.125, -0.25], color: c, anim: 'legFL' },
    { name: 'l2', size: [0.14, 0.25, 0.14], offset: [0.18, 0.125, -0.25], color: c, anim: 'legFR' },
    { name: 'l3', size: [0.14, 0.25, 0.14], offset: [-0.18, 0.125, 0.25], color: c, anim: 'legBL' },
    { name: 'l4', size: [0.14, 0.25, 0.14], offset: [0.18, 0.125, 0.25], color: c, anim: 'legBR' },
  ];
  const add = (name: string, size: [number, number, number], offset: [number, number, number], color: number, anim?: MobPart['anim']) =>
    parts.push({ name, size, offset, color, anim });
  switch (zi) {
    case 0: // renard
      add('oreilleL', [0.12, 0.2, 0.08], [-0.15, 1.17, -0.4], c, 'head');
      add('oreilleR', [0.12, 0.2, 0.08], [0.15, 1.17, -0.4], c, 'head');
      add('museau', [0.2, 0.14, 0.14], [0, 0.78, -0.68], 0xffffff, 'head');
      add('queue', [0.18, 0.18, 0.5], [0, 0.55, 0.6], c, 'tail');
      break;
    case 1: // canard
      add('bec', [0.26, 0.08, 0.24], [0, 0.8, -0.72], 0xf0a020, 'head');
      add('aileL', [0.08, 0.3, 0.5], [-0.34, 0.5, 0], c, 'wingL');
      add('aileR', [0.08, 0.3, 0.5], [0.34, 0.5, 0], c, 'wingR');
      break;
    case 2: // lézard
      add('queue', [0.15, 0.12, 0.8], [0, 0.35, 0.75], c, 'tail');
      add('crete', [0.06, 0.12, 0.5], [0, 0.74, 0], r.spots);
      break;
    case 3: // singe
      add('oreilleL', [0.1, 0.18, 0.18], [-0.3, 0.88, -0.4], 0xd8b080, 'head');
      add('oreilleR', [0.1, 0.18, 0.18], [0.3, 0.88, -0.4], 0xd8b080, 'head');
      add('visage', [0.32, 0.26, 0.04], [0, 0.8, -0.63], 0xd8b080, 'head');
      add('queue', [0.08, 0.08, 0.7], [0, 0.6, 0.65], c, 'tail');
      break;
    case 4: // pingouin
      add('plastron', [0.44, 0.36, 0.06], [0, 0.48, -0.39], 0xffffff);
      add('bec', [0.16, 0.08, 0.16], [0, 0.8, -0.68], 0xf0a020, 'head');
      add('aileL', [0.06, 0.32, 0.4], [-0.33, 0.5, 0], 0x203040, 'wingL');
      add('aileR', [0.06, 0.32, 0.4], [0.33, 0.5, 0], 0x203040, 'wingR');
      break;
    case 5: // dragonnet
      add('corneL', [0.08, 0.2, 0.08], [-0.15, 1.17, -0.32], 0xffe0a0, 'head');
      add('corneR', [0.08, 0.2, 0.08], [0.15, 1.17, -0.32], 0xffe0a0, 'head');
      add('aileL', [0.5, 0.06, 0.4], [-0.55, 0.7, 0.05], 0xff6020, 'wingL');
      add('aileR', [0.5, 0.06, 0.4], [0.55, 0.7, 0.05], 0xff6020, 'wingR');
      add('queue', [0.14, 0.14, 0.6], [0, 0.45, 0.65], c, 'tail');
      break;
    case 6: // axolotl
      add('branchieL', [0.08, 0.28, 0.08], [-0.3, 0.98, -0.35], 0xff80b0, 'head');
      add('branchieR', [0.08, 0.28, 0.08], [0.3, 0.98, -0.35], 0xff80b0, 'head');
      add('nageoire', [0.06, 0.3, 0.5], [0, 0.5, 0.6], 0xff80b0, 'tail');
      break;
    case 7: // mini-dino
      add('plaque1', [0.08, 0.2, 0.16], [0, 0.77, -0.15], r.spots);
      add('plaque2', [0.08, 0.24, 0.16], [0, 0.79, 0.1], r.spots);
      add('plaque3', [0.08, 0.18, 0.16], [0, 0.76, 0.33], r.spots);
      add('queue', [0.2, 0.18, 0.6], [0, 0.42, 0.65], c, 'tail');
      break;
    case 8: // alien
      add('antenneL', [0.05, 0.3, 0.05], [-0.15, 1.22, -0.4], 0x40ff80, 'head');
      add('antenneR', [0.05, 0.3, 0.05], [0.15, 1.22, -0.4], 0x40ff80, 'head');
      add('boutL', [0.1, 0.1, 0.1], [-0.15, 1.4, -0.4], r.spots, 'head');
      add('boutR', [0.1, 0.1, 0.1], [0.15, 1.4, -0.4], r.spots, 'head');
      add('oeil3', [0.1, 0.1, 0.04], [0, 1.0, -0.63], 0x40ff80, 'head');
      break;
  }
  if (ri >= 3) add('collier', [0.52, 0.08, 0.47], [0, 0.66, -0.4], r.spots, 'head');
  if (ri >= 5) add('couronne', [0.3, 0.1, 0.3], [0, 1.13, -0.4], r.spots, 'head');
  if (ri >= 7) add('aureole', [0.5, 0.04, 0.5], [0, 1.4, -0.4], 0xfff080, 'head');
  const n = eggIndex(zi, ri);
  (MOBS as Record<string, MobDef>)[petKind(n)] = M(`${PET_SPECIES[zi]} ${r.name} ${z.name}`, false, 1000, 0, 0.7, 1.0, 0, 0, 0, [], parts, { egg: n, pet: true });
}));

// Gardiens des zones : ils dorment sur leurs nids et poursuivent les voleurs.
const GUARDIAN_MODELS: { width: number; height: number; parts: MobPart[] }[] = [
  { width: 1.4, height: 2.9, parts: [ // poule géante
    { name: 'body', size: [1.2, 1.0, 1.4], offset: [0, 1.3, 0], color: 0xf4f4f4 },
    { name: 'queue', size: [0.9, 0.6, 0.3], offset: [0, 1.75, 0.75], color: 0xe8e8e8 },
    { name: 'head', size: [0.7, 0.8, 0.7], offset: [0, 2.2, -0.75], color: 0xf4f4f4, anim: 'head' },
    { name: 'bec', size: [0.34, 0.2, 0.34], offset: [0, 2.15, -1.25], color: 0xf0a020, anim: 'head' },
    { name: 'crete', size: [0.16, 0.32, 0.45], offset: [0, 2.75, -0.75], color: 0xe02020, anim: 'head' },
    { name: 'barbillon', size: [0.16, 0.25, 0.14], offset: [0, 1.9, -1.15], color: 0xe02020, anim: 'head' },
    { name: 'eyeL', size: [0.06, 0.14, 0.14], offset: [-0.36, 2.35, -0.9], color: 0x101010, anim: 'head' },
    { name: 'eyeR', size: [0.06, 0.14, 0.14], offset: [0.36, 2.35, -0.9], color: 0x101010, anim: 'head' },
    { name: 'aileL', size: [0.15, 0.7, 1.0], offset: [-0.68, 1.4, 0], color: 0xe8e8e8, anim: 'wingL' },
    { name: 'aileR', size: [0.15, 0.7, 1.0], offset: [0.68, 1.4, 0], color: 0xe8e8e8, anim: 'wingR' },
    { name: 'l1', size: [0.16, 0.8, 0.16], offset: [-0.3, 0.4, 0], color: 0xf0c020, anim: 'legFL' },
    { name: 'l2', size: [0.16, 0.8, 0.16], offset: [0.3, 0.4, 0], color: 0xf0c020, anim: 'legFR' },
  ] },
  { width: 1.2, height: 2.8, parts: [ // cygne
    { name: 'body', size: [1.1, 0.8, 1.6], offset: [0, 1.0, 0], color: 0xffffff },
    { name: 'cou', size: [0.3, 1.2, 0.3], offset: [0, 1.9, -0.7], color: 0xffffff },
    { name: 'head', size: [0.4, 0.35, 0.55], offset: [0, 2.6, -0.85], color: 0xffffff, anim: 'head' },
    { name: 'bec', size: [0.18, 0.15, 0.35], offset: [0, 2.55, -1.25], color: 0xf07020, anim: 'head' },
    { name: 'eyeL', size: [0.04, 0.08, 0.08], offset: [-0.21, 2.65, -0.95], color: 0x101010, anim: 'head' },
    { name: 'eyeR', size: [0.04, 0.08, 0.08], offset: [0.21, 2.65, -0.95], color: 0x101010, anim: 'head' },
    { name: 'aileL', size: [0.12, 0.6, 1.3], offset: [-0.6, 1.2, 0.1], color: 0xf0f0f0, anim: 'wingL' },
    { name: 'aileR', size: [0.12, 0.6, 1.3], offset: [0.6, 1.2, 0.1], color: 0xf0f0f0, anim: 'wingR' },
    { name: 'l1', size: [0.15, 0.6, 0.15], offset: [-0.3, 0.3, 0], color: 0x202020, anim: 'legFL' },
    { name: 'l2', size: [0.15, 0.6, 0.15], offset: [0.3, 0.3, 0], color: 0x202020, anim: 'legFR' },
  ] },
  { width: 1.8, height: 2.3, parts: [ // scorpion
    { name: 'body', size: [1.4, 0.6, 1.8], offset: [0, 0.7, 0], color: 0xc07030 },
    { name: 'head', size: [1.0, 0.5, 0.6], offset: [0, 0.7, -1.15], color: 0xa05a20, anim: 'head' },
    { name: 'eyeL', size: [0.12, 0.12, 0.04], offset: [-0.25, 0.85, -1.46], color: 0x101010, anim: 'head' },
    { name: 'eyeR', size: [0.12, 0.12, 0.04], offset: [0.25, 0.85, -1.46], color: 0x101010, anim: 'head' },
    { name: 'pinceL', size: [0.45, 0.35, 0.8], offset: [-0.85, 0.7, -1.7], color: 0xa05a20, anim: 'armL' },
    { name: 'pinceR', size: [0.45, 0.35, 0.8], offset: [0.85, 0.7, -1.7], color: 0xa05a20, anim: 'armR' },
    { name: 'q1', size: [0.38, 0.38, 0.6], offset: [0, 1.0, 1.1], color: 0xc07030 },
    { name: 'q2', size: [0.35, 0.8, 0.35], offset: [0, 1.6, 1.35], color: 0xc07030 },
    { name: 'q3', size: [0.32, 0.32, 0.6], offset: [0, 2.05, 1.0], color: 0xc07030 },
    { name: 'dard', size: [0.2, 0.35, 0.2], offset: [0, 1.85, 0.62], color: 0x401010 },
    { name: 'l1', size: [0.14, 0.6, 0.14], offset: [-0.8, 0.3, -0.4], color: 0x904a18, anim: 'legFL' },
    { name: 'l2', size: [0.14, 0.6, 0.14], offset: [0.8, 0.3, -0.4], color: 0x904a18, anim: 'legFR' },
    { name: 'l3', size: [0.14, 0.6, 0.14], offset: [-0.8, 0.3, 0.2], color: 0x904a18, anim: 'legFR' },
    { name: 'l4', size: [0.14, 0.6, 0.14], offset: [0.8, 0.3, 0.2], color: 0x904a18, anim: 'legFL' },
    { name: 'l5', size: [0.14, 0.6, 0.14], offset: [-0.8, 0.3, 0.7], color: 0x904a18, anim: 'legBL' },
    { name: 'l6', size: [0.14, 0.6, 0.14], offset: [0.8, 0.3, 0.7], color: 0x904a18, anim: 'legBR' },
  ] },
  { width: 1.6, height: 3.2, parts: [ // gorille
    { name: 'body', size: [1.4, 1.3, 1.0], offset: [0, 1.75, 0], color: 0x2a2a2a },
    { name: 'torse', size: [1.0, 0.8, 0.1], offset: [0, 1.65, -0.53], color: 0x555555 },
    { name: 'head', size: [0.8, 0.8, 0.8], offset: [0, 2.8, -0.3], color: 0x2a2a2a, anim: 'head' },
    { name: 'visage', size: [0.6, 0.45, 0.1], offset: [0, 2.7, -0.73], color: 0x606060, anim: 'head' },
    { name: 'eyeL', size: [0.12, 0.08, 0.04], offset: [-0.15, 2.85, -0.79], color: 0xffffff, anim: 'head' },
    { name: 'eyeR', size: [0.12, 0.08, 0.04], offset: [0.15, 2.85, -0.79], color: 0xffffff, anim: 'head' },
    { name: 'brasL', size: [0.45, 1.6, 0.45], offset: [-0.95, 1.45, -0.1], color: 0x2a2a2a, anim: 'armL' },
    { name: 'brasR', size: [0.45, 1.6, 0.45], offset: [0.95, 1.45, -0.1], color: 0x2a2a2a, anim: 'armR' },
    { name: 'l1', size: [0.5, 1.1, 0.5], offset: [-0.4, 0.55, 0.1], color: 0x222222, anim: 'legFL' },
    { name: 'l2', size: [0.5, 1.1, 0.5], offset: [0.4, 0.55, 0.1], color: 0x222222, anim: 'legFR' },
  ] },
  { width: 1.6, height: 3.4, parts: [ // yéti
    { name: 'body', size: [1.4, 1.4, 1.0], offset: [0, 1.8, 0], color: 0xf0f4ff },
    { name: 'head', size: [0.9, 0.85, 0.85], offset: [0, 2.95, -0.25], color: 0xf0f4ff, anim: 'head' },
    { name: 'visage', size: [0.6, 0.5, 0.1], offset: [0, 2.85, -0.71], color: 0x80b0e0, anim: 'head' },
    { name: 'eyeL', size: [0.12, 0.1, 0.04], offset: [-0.15, 3.0, -0.77], color: 0x101040, anim: 'head' },
    { name: 'eyeR', size: [0.12, 0.1, 0.04], offset: [0.15, 3.0, -0.77], color: 0x101040, anim: 'head' },
    { name: 'corneL', size: [0.14, 0.4, 0.14], offset: [-0.45, 3.5, -0.25], color: 0xd0c0a0, anim: 'head' },
    { name: 'corneR', size: [0.14, 0.4, 0.14], offset: [0.45, 3.5, -0.25], color: 0xd0c0a0, anim: 'head' },
    { name: 'brasL', size: [0.5, 1.6, 0.5], offset: [-1.0, 1.5, -0.1], color: 0xe8eef8, anim: 'armL' },
    { name: 'brasR', size: [0.5, 1.6, 0.5], offset: [1.0, 1.5, -0.1], color: 0xe8eef8, anim: 'armR' },
    { name: 'l1', size: [0.55, 1.1, 0.55], offset: [-0.4, 0.55, 0.1], color: 0xe0e8f4, anim: 'legFL' },
    { name: 'l2', size: [0.55, 1.1, 0.55], offset: [0.4, 0.55, 0.1], color: 0xe0e8f4, anim: 'legFR' },
  ] },
  { width: 1.6, height: 2.6, parts: [ // Cerbère, trois têtes
    { name: 'body', size: [1.1, 1.0, 2.0], offset: [0, 1.4, 0], color: 0x1a1a1a },
    { name: 'tete1', size: [0.55, 0.55, 0.7], offset: [-0.6, 2.1, -1.2], color: 0x222222, anim: 'head' },
    { name: 'tete2', size: [0.6, 0.6, 0.75], offset: [0, 2.3, -1.25], color: 0x222222, anim: 'head' },
    { name: 'tete3', size: [0.55, 0.55, 0.7], offset: [0.6, 2.1, -1.2], color: 0x222222, anim: 'head' },
    { name: 'oeil1', size: [0.3, 0.08, 0.04], offset: [-0.6, 2.2, -1.56], color: 0xff3010, anim: 'head' },
    { name: 'oeil2', size: [0.34, 0.08, 0.04], offset: [0, 2.42, -1.63], color: 0xff3010, anim: 'head' },
    { name: 'oeil3', size: [0.3, 0.08, 0.04], offset: [0.6, 2.2, -1.56], color: 0xff3010, anim: 'head' },
    { name: 'collier', size: [1.5, 0.15, 0.3], offset: [0, 1.85, -0.9], color: 0xff7010 },
    { name: 'queue', size: [0.2, 0.2, 0.9], offset: [0, 1.7, 1.4], color: 0x1a1a1a, anim: 'tail' },
    { name: 'l1', size: [0.3, 0.9, 0.3], offset: [-0.35, 0.45, -0.7], color: 0x1a1a1a, anim: 'legFL' },
    { name: 'l2', size: [0.3, 0.9, 0.3], offset: [0.35, 0.45, -0.7], color: 0x1a1a1a, anim: 'legFR' },
    { name: 'l3', size: [0.3, 0.9, 0.3], offset: [-0.35, 0.45, 0.7], color: 0x1a1a1a, anim: 'legBL' },
    { name: 'l4', size: [0.3, 0.9, 0.3], offset: [0.35, 0.45, 0.7], color: 0x1a1a1a, anim: 'legBR' },
  ] },
  { width: 2.4, height: 1.9, parts: [ // crabe géant
    { name: 'body', size: [2.0, 0.8, 1.4], offset: [0, 1.0, 0], color: 0xd03020 },
    { name: 'tigeL', size: [0.1, 0.5, 0.1], offset: [-0.35, 1.6, -0.55], color: 0xd03020 },
    { name: 'tigeR', size: [0.1, 0.5, 0.1], offset: [0.35, 1.6, -0.55], color: 0xd03020 },
    { name: 'eyeL', size: [0.2, 0.2, 0.2], offset: [-0.35, 1.9, -0.55], color: 0x101010, anim: 'head' },
    { name: 'eyeR', size: [0.2, 0.2, 0.2], offset: [0.35, 1.9, -0.55], color: 0x101010, anim: 'head' },
    { name: 'pinceL', size: [0.6, 0.5, 0.8], offset: [-1.3, 1.1, -1.0], color: 0xe04030, anim: 'armL' },
    { name: 'pinceR', size: [0.6, 0.5, 0.8], offset: [1.3, 1.1, -1.0], color: 0xe04030, anim: 'armR' },
    { name: 'l1', size: [0.15, 0.8, 0.15], offset: [-1.05, 0.4, -0.3], color: 0xb02818, anim: 'legFL' },
    { name: 'l2', size: [0.15, 0.8, 0.15], offset: [1.05, 0.4, -0.3], color: 0xb02818, anim: 'legFR' },
    { name: 'l3', size: [0.15, 0.8, 0.15], offset: [-1.05, 0.4, 0.15], color: 0xb02818, anim: 'legFR' },
    { name: 'l4', size: [0.15, 0.8, 0.15], offset: [1.05, 0.4, 0.15], color: 0xb02818, anim: 'legFL' },
    { name: 'l5', size: [0.15, 0.8, 0.15], offset: [-1.05, 0.4, 0.55], color: 0xb02818, anim: 'legBL' },
    { name: 'l6', size: [0.15, 0.8, 0.15], offset: [1.05, 0.4, 0.55], color: 0xb02818, anim: 'legBR' },
  ] },
  { width: 1.8, height: 3.6, parts: [ // T-Rex
    { name: 'body', size: [1.2, 1.4, 2.2], offset: [0, 2.1, 0], color: 0x5a7a3a },
    { name: 'ventre', size: [1.0, 0.6, 1.6], offset: [0, 1.6, -0.1], color: 0xa0b070 },
    { name: 'head', size: [1.0, 1.0, 1.4], offset: [0, 3.1, -1.6], color: 0x5a7a3a, anim: 'head' },
    { name: 'dents', size: [0.9, 0.12, 1.0], offset: [0, 2.55, -1.75], color: 0xffffff, anim: 'head' },
    { name: 'eyeL', size: [0.04, 0.14, 0.14], offset: [-0.51, 3.3, -1.6], color: 0xf0d020, anim: 'head' },
    { name: 'eyeR', size: [0.04, 0.14, 0.14], offset: [0.51, 3.3, -1.6], color: 0xf0d020, anim: 'head' },
    { name: 'brasL', size: [0.15, 0.4, 0.15], offset: [-0.5, 2.0, -1.0], color: 0x5a7a3a, anim: 'armL' },
    { name: 'brasR', size: [0.15, 0.4, 0.15], offset: [0.5, 2.0, -1.0], color: 0x5a7a3a, anim: 'armR' },
    { name: 'q1', size: [0.6, 0.6, 1.4], offset: [0, 2.2, 1.7], color: 0x5a7a3a, anim: 'tail' },
    { name: 'q2', size: [0.4, 0.4, 1.2], offset: [0, 2.1, 2.9], color: 0x5a7a3a, anim: 'tail' },
    { name: 'l1', size: [0.5, 1.4, 0.6], offset: [-0.45, 0.7, 0.2], color: 0x4a6a2a, anim: 'legFL' },
    { name: 'l2', size: [0.5, 1.4, 0.6], offset: [0.45, 0.7, 0.2], color: 0x4a6a2a, anim: 'legFR' },
  ] },
  { width: 1.0, height: 3.3, parts: [ // extraterrestre
    { name: 'body', size: [0.7, 1.2, 0.5], offset: [0, 1.7, 0], color: 0x90c0a0 },
    { name: 'head', size: [1.0, 0.9, 0.9], offset: [0, 2.8, 0], color: 0x90c0a0, anim: 'head' },
    { name: 'eyeL', size: [0.3, 0.2, 0.04], offset: [-0.22, 2.85, -0.46], color: 0x050510, anim: 'head' },
    { name: 'eyeR', size: [0.3, 0.2, 0.04], offset: [0.22, 2.85, -0.46], color: 0x050510, anim: 'head' },
    { name: 'antenneL', size: [0.06, 0.4, 0.06], offset: [-0.3, 3.45, 0], color: 0x90c0a0, anim: 'head' },
    { name: 'antenneR', size: [0.06, 0.4, 0.06], offset: [0.3, 3.45, 0], color: 0x90c0a0, anim: 'head' },
    { name: 'boutL', size: [0.14, 0.14, 0.14], offset: [-0.3, 3.7, 0], color: 0x40ff80, anim: 'head' },
    { name: 'boutR', size: [0.14, 0.14, 0.14], offset: [0.3, 3.7, 0], color: 0x40ff80, anim: 'head' },
    { name: 'brasL', size: [0.2, 1.2, 0.2], offset: [-0.48, 1.6, 0], color: 0x80b090, anim: 'armL' },
    { name: 'brasR', size: [0.2, 1.2, 0.2], offset: [0.48, 1.6, 0], color: 0x80b090, anim: 'armR' },
    { name: 'l1', size: [0.25, 1.1, 0.25], offset: [-0.2, 0.55, 0], color: 0x80b090, anim: 'legFL' },
    { name: 'l2', size: [0.25, 1.1, 0.25], offset: [0.2, 0.55, 0], color: 0x80b090, anim: 'legFR' },
  ] },
];
ZONES.forEach((z, zi) => {
  const g = GUARDIAN_MODELS[zi];
  const name = z.guardianName.replace(/^(le |la |l’)/, '');
  (MOBS as Record<string, MobDef>)[z.guardian] = M(name.charAt(0).toUpperCase() + name.slice(1), false, 1000, 0, g.width, g.height, 0, 0, 0, [], g.parts, { guardian: zi });
});

// --- Modèle de vol ---------------------------------------------------------
// Volontairement « arcade » : on vole là où l'on regarde, et la seule chose à
// surveiller est la vitesse. Un modèle réaliste demanderait un manche, des
// gouvernes et un compensateur — hors de portée d'un enfant à la souris.
/** Le petit avion : les autres aéronefs précisent leur propre `flight`. */
export const PLANE_FLIGHT: FlightSpec = { max: 26, accel: 9, brake: 13, drag: 2.2, stall: 9 };

/** Longueur d'une laisse, en blocs : au-delà, la bête est rappelée. */
export const LEASH_RANGE = 5;
/** Au-delà, la bête est ramenée d'un coup au bout de sa corde. */
const LEASH_SNAP = 14;

export function coloredBox(w: number, h: number, d: number, color: number): BoxGeometry {
  const g = new BoxGeometry(w, h, d);
  const n = g.attributes.position.count;
  const arr = new Uint8Array(n * 3);
  const r = (color >> 16) & 255, gg = (color >> 8) & 255, b = color & 255;
  for (let i = 0; i < n; i++) {
    // Légère variation par face pour éviter l'aspect « plat ».
    arr[i * 3] = r;
    arr[i * 3 + 1] = gg;
    arr[i * 3 + 2] = b;
  }
  g.setAttribute('tint', new BufferAttribute(arr, 3, true));
  return g;
}

export interface DropRequest {
  x: number;
  y: number;
  z: number;
  stack: ItemStack;
}

export class Mob {
  readonly kind: MobKind;
  readonly def: MobDef;
  readonly group = new Group();
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  health: number;
  onGround = false;
  inWater = false;
  /** Cible de déplacement courante. */
  private wanderTimer = 0;
  private wanderYaw = 0;
  private wanderMove = false;
  private attackCooldown = 0;
  private jumpCooldown = 0;
  aggro = false;
  fuse = -1;
  hurtFlash = 0;
  age = 0;
  /**
   * Cible prioritaire d'un gardien, choisie par le jeu : un golem de fer
   * frappe les créatures hostiles autour de lui plutôt que le joueur.
   */
  threat: Mob | null = null;
  /** Phase de rebond, pour les créatures qui sautillent. */
  private hopTimer = 0;
  /** Mouton déjà tondu : il ne rendra plus de laine. */
  shorn = false;
  /** Secondes de combustion restantes. La lave allume, l'eau éteint. */
  burning = 0;
  /** Tenue en laisse par le joueur : elle le suit. */
  leashed = false;
  /**
   * Point d'attache d'une laisse nouée, en coordonnées de bloc. La créature
   * reste dans son rayon.
   */
  leashPost: { x: number; y: number; z: number } | null = null;
  /** Accumulateur des dégâts du feu, pour n'en infliger qu'un par seconde. */
  private burnTick = 0;
  /** La créature est morte en brûlant : sa viande sort cuite. */
  private diedBurning = false;
  /** Son butin a déjà été répandu : on ne le rend pas deux fois. */
  lootDropped = false;
  /** Montée par le joueur : elle obéit aux commandes plutôt qu'à son IA. */
  ridden = false;
  /** Commande du cavalier : direction souhaitée dans le repère du monde, et saut. */
  driveX = 0;
  driveZ = 0;
  driveJump = false;
  /** Commandes propres au vol : cap et assiette visés, et frein. */
  driveYaw = 0;
  drivePitch = 0;
  driveBrake = false;
  /** Vitesse air de l'engin piloté (vitesse signée pour un véhicule). */
  airspeed = 0;
  /** Commandes d'un véhicule : accélérateur (-1 marche arrière … 1) et volant. */
  throttle = 0;
  steer = 0;
  /** Orientation de la tourelle dans le repère du monde (même convention que `yaw`). */
  turretYaw = 0;
  /** Distance parcourue par les roues, pour les faire tourner. */
  private wheelTurn = 0;
  /** Identifiant partagé en multijoueur (vide en solo). */
  uid = '';
  /**
   * Copie d'une créature qu'un autre joueur fait vivre : elle ne pense ni ne
   * bouge d'elle-même, elle glisse vers le dernier état reçu.
   */
  puppet = false;
  /** Joueur qui la fait vivre (multijoueur), et dimension où elle est. */
  ownerId = 0;
  dimension = 'overworld';
  /** Dernier état envoyé, pour ne publier que ce qui change. */
  lastSnapKey = '';
  lastSnapAge = 0;
  /** Sa disparition a déjà été annoncée (ou ne doit pas l'être). */
  goneSent = false;
  /** Figée par le souffle de glace : secondes restantes. */
  frozen = 0;
  /**
   * Œuf : 0 dans son nid, 1 porté, 2 en incubation dans une base, 3 familier
   * éclos, 4 tombé par terre (coup de batte).
   */
  eggState = 0;
  /** Base de l'emplacement (-1 hors base). */
  eggBase = -1;
  /** Emplacement dans la base ; hors base, numéro du nid d'origine. */
  eggSlot = -1;
  /** Incubation, de 0 à 1. */
  growth = 0;
  /** Taille (0 petit, 1 moyen, 2 gros) et mutation (0 normal, 1 doré, 2 cristal). */
  size = 0;
  mutation = 0;
  /** Gardien : vitesse du moment, pour animer la course. */
  guardSpeed = 0;
  /** Joueur qui porte l'œuf. */
  carrier = 0;
  /** Animal de compagnie apprivoisé : il suit son maître. */
  tamed = false;
  /** Assis sur ordre : il ne bouge plus. */
  sitting = false;
  private target = new Vector3();
  private targetYaw = 0;
  private targetPitch = 0;
  private targetRoll = 0;
  private targetTurret = 0;
  /** Assiette et inclinaison du modèle, pour le rendu. */
  private pitch = 0;
  private roll = 0;
  /** Téléportation demandée par un coup reçu (enderman). */
  private blinkPending = false;
  private blinkCooldown = 0;
  /** Plan de vol du boss : angle sur l'orbite, phase de piqué, altitude visée. */
  private orbitAngle = 0;
  private diving = false;
  private diveTimer = 6;
  private flyTargetY = 0;
  private walkPhase = 0;
  private parts: { mesh: Mesh; anim: MobPart['anim']; base: Vector3; name: string }[] = [];
  material: ShaderMaterial;
  dead = false;
  private rnd: () => number;

  constructor(kind: MobKind, x: number, y: number, z: number, env: EnvUniforms, seed: number) {
    this.kind = kind;
    this.def = MOBS[kind];
    this.health = this.def.health;
    this.position.set(x, y, z);
    this.rnd = mulberry32(seed);
    this.material = createEntityMaterial(env);

    for (const p of this.def.parts) {
      const mesh = new Mesh(coloredBox(p.size[0], p.size[1], p.size[2], p.color), this.material);
      mesh.position.set(p.offset[0], p.offset[1], p.offset[2]);
      this.group.add(mesh);
      this.parts.push({ mesh, anim: p.anim, base: mesh.position.clone(), name: p.name });
    }
    this.group.position.copy(this.position);
    this.wanderYaw = this.rnd() * Math.PI * 2;
  }

  get eyeY(): number {
    return this.position.y + this.def.height * 0.85;
  }

  update(dt: number, world: World, playerPos: Vector3, playerReachable: boolean, dayFactor: number, onDamagePlayer: (dmg: number) => void, onExplode: (m: Mob) => void): void {
    this.age += dt;
    // Un engin piloté a sa propre physique : ni décision, ni errance, ni
    // poursuite. Le brancher dans la chaîne commune reviendrait à laisser
    // l'errance écraser les commandes une image sur deux.
    // Un œuf ne pense pas : le jeu le déplace (tapis, porteur, socle).
    if (this.def.egg !== undefined) {
      this.placeEgg(world, dayFactor);
      return;
    }
    // Un gardien obéit au mode de jeu, qui le déplace.
    if (this.def.guardian !== undefined) {
      this.placeGuardian(dt, world, dayFactor);
      return;
    }
    if (this.def.aircraft && this.ridden) {
      if (this.def.flight?.heli) this.updateHelicopter(dt, world, dayFactor);
      else this.updateAircraft(dt, world, dayFactor);
      return;
    }
    // Un véhicule garé obéit à la même physique, commandes au neutre : il
    // finit sa course en roue libre au lieu de s'arrêter net.
    if (this.def.vehicle) {
      this.updateVehicle(dt, world, dayFactor, this.def.vehicle);
      return;
    }
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.jumpCooldown > 0) this.jumpCooldown -= dt;

    const d = this.def;
    // Un gardien vise sa menace ; tout le monde vise le joueur.
    // Le chien apprivoisé défend son maître, comme le golem son village.
    const guarding = (d.guard === true || (this.tamed && this.kind === 'dog' && !this.sitting)) && this.threat !== null && !this.threat.dead;
    const focus = guarding ? this.threat!.position : playerPos;
    const toPlayer = tmpVec.copy(focus).sub(this.position);
    const dist = toPlayer.length();

    // --- Décision ---
    let wishX = 0, wishZ = 0;
    if (this.ridden) {
      this.aggro = false;
    } else if (guarding) {
      this.aggro = true;
    } else if (d.hostile && playerReachable && dist < d.aggroRange) {
      this.aggro = true;
    } else if (dist > d.aggroRange * 1.6 || (!d.hostile && !d.retaliates)) {
      this.aggro = false;
    }

    if (this.ridden) {
      // Sous la selle, la monture n'écoute plus qu'une chose : le cavalier.
      // Ce cas doit venir avant l'errance, qui écraserait sinon la commande.
      wishX = this.driveX;
      wishZ = this.driveZ;
      if (wishX !== 0 || wishZ !== 0) this.yaw = Math.atan2(wishX, wishZ);
      if (this.driveJump && this.onGround) this.velocity.y = 9.5;
    } else if (d.orbit) {
      // Le boss suit son propre plan de vol : ni errance ni poursuite directe.
      this.aggro = true;
      const [radius, height] = d.orbit;
      this.diveTimer -= dt;
      if (this.diveTimer <= 0) {
        this.diving = !this.diving;
        // Un piqué court, puis une longue remontée : le joueur a le temps de riposter.
        this.diveTimer = this.diving ? 3.5 : 7 + this.rnd() * 5;
      }

      let tx: number, ty: number, tz: number;
      if (this.diving) {
        tx = focus.x; ty = focus.y + 1.2; tz = focus.z;
      } else {
        // Point courant de l'orbite autour de l'origine de l'île.
        this.orbitAngle += dt * (d.speed / Math.max(8, radius));
        tx = Math.cos(this.orbitAngle) * radius;
        tz = Math.sin(this.orbitAngle) * radius;
        ty = height + Math.sin(this.age * 0.4) * 3;
      }
      const dx = tx - this.position.x, dz = tz - this.position.z;
      const len = Math.hypot(dx, dz) || 1;
      wishX = dx / len;
      wishZ = dz / len;
      this.yaw = Math.atan2(dx, dz);
      this.flyTargetY = ty;

      if (dist < 4 + d.width * 0.5 && this.attackCooldown <= 0) {
        this.attackCooldown = 1.4;
        onDamagePlayer(d.damage);
      }
    } else if (this.aggro && dist > 0.05) {
      this.yaw = Math.atan2(toPlayer.x, toPlayer.z);
      const drive = this.kind === 'creeper' && this.fuse >= 0 ? 0 : 1;
      wishX = (toPlayer.x / dist) * drive;
      wishZ = (toPlayer.z / dist) * drive;

      if (this.kind === 'creeper') {
        if (dist < 2.6) {
          if (this.fuse < 0) this.fuse = 0;
          this.fuse += dt;
          if (this.fuse >= 1.5) { onExplode(this); this.dead = true; return; }
        } else if (this.fuse >= 0) {
          this.fuse = Math.max(-1, this.fuse - dt * 2);
        }
      } else if (dist < 1.4 + d.width * 0.5 && this.attackCooldown <= 0 && d.damage > 0) {
        this.attackCooldown = 1.1;
        if (guarding) {
          const t = this.threat!;
          t.hurt(d.damage);
          const k = d.knockback ?? 4;
          t.velocity.x += (toPlayer.x / dist) * k;
          t.velocity.z += (toPlayer.z / dist) * k;
          t.velocity.y += k * 0.45;
        } else {
          onDamagePlayer(d.damage);
        }
      }
    } else if (this.tamed) {
      // Animal de compagnie : assis, il attend ; sinon il suit son maître, et
      // le rejoint d'un bond s'il s'est trop éloigné.
      if (!this.sitting) {
        const tx = playerPos.x - this.position.x, tz = playerPos.z - this.position.z;
        const dd = Math.hypot(tx, tz);
        if (dd > 18) {
          this.position.set(playerPos.x + 1, playerPos.y + 0.2, playerPos.z);
          this.velocity.set(0, 0, 0);
        } else if (dd > 2.6) {
          wishX = tx / dd;
          wishZ = tz / dd;
          this.yaw = Math.atan2(wishX, wishZ);
        }
      }
    } else if (this.leashPost || this.leashed) {
      // Au bout de la laisse : la bête vaque librement dans son rayon, et se
      // fait rappeler dès qu'elle le dépasse.
      const ancre = this.leashPost
        ? { x: this.leashPost.x + 0.5, z: this.leashPost.z + 0.5 }
        : { x: playerPos.x, z: playerPos.z };
      const ax = ancre.x - this.position.x;
      const az = ancre.z - this.position.z;
      const longueur = Math.hypot(ax, az);
      // Trop distancée, la bête serait perdue : la corde la ramène d'un coup.
      // Sans ce rappel, une vache lente décroche dès qu'on marche vite.
      if (longueur > LEASH_SNAP) {
        this.position.x = ancre.x - (ax / longueur) * LEASH_RANGE * 0.6;
        this.position.z = ancre.z - (az / longueur) * LEASH_RANGE * 0.6;
        this.velocity.set(0, 0, 0);
      }
      if (longueur > LEASH_RANGE) {
        wishX = ax / longueur;
        wishZ = az / longueur;
        this.yaw = Math.atan2(wishX, wishZ);
      } else {
        this.wanderTimer -= dt;
        if (this.wanderTimer <= 0) {
          this.wanderTimer = 2 + this.rnd() * 4;
          this.wanderMove = this.rnd() < 0.5;
          this.wanderYaw += (this.rnd() - 0.5) * 2.4;
        }
        if (this.wanderMove) {
          this.yaw = this.wanderYaw;
          wishX = Math.sin(this.wanderYaw) * 0.35;
          wishZ = Math.cos(this.wanderYaw) * 0.35;
        }
      }
    } else if (!d.machine) {
      // Errance. Un engin garé, lui, ne bouge pas tout seul.
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        // L'idiot repart dans une autre direction toutes les demi-secondes.
        this.wanderTimer = d.erratic ? 0.3 + this.rnd() * 0.9 : 2 + this.rnd() * 5;
        this.wanderMove = this.rnd() < (d.erratic ? 0.9 : 0.65);
        this.wanderYaw += (this.rnd() - 0.5) * (d.erratic ? 5 : 2.4);
      }
      if (this.wanderMove) {
        this.yaw = this.wanderYaw;
        wishX = Math.sin(this.wanderYaw) * 0.45;
        wishZ = Math.cos(this.wanderYaw) * 0.45;
      }
    }

    // --- Téléportation ---
    if (this.blinkCooldown > 0) this.blinkCooldown -= dt;
    if (this.blinkPending && this.blinkCooldown <= 0) {
      this.blinkPending = false;
      this.blinkCooldown = 1.4;
      this.blink(world);
    }

    // --- Feu ---
    // La lave met le feu ; l'eau l'éteint. Le compte à rebours survit à la
    // sortie du bain : une créature qui s'échappe de la lave brûle encore.
    const auxPieds = blockAt(world, this.position.x, this.position.y + 0.2, this.position.z);
    if (auxPieds === B.lava) this.burning = 6;
    if (this.burning > 0) {
      this.burning -= dt;
      if (auxPieds === B.water) {
        this.burning = 0;
      } else {
        this.burnTick += dt;
        while (this.burnTick >= 1) {
          this.burnTick -= 1;
          if (this.hurt(2)) { this.diedBurning = true; this.dead = true; return; }
        }
      }
    }

    // Figée par la glace : elle ne bouge plus tant que ça dure.
    if (this.frozen > 0) {
      this.frozen -= dt;
      wishX = 0;
      wishZ = 0;
      this.velocity.x *= 0.5;
      this.velocity.z *= 0.5;
    }

    // --- Physique ---
    this.inWater = isLiquid(world, this.position.x, this.position.y + 0.2, this.position.z);
    // Une créature qui sautille n'avance qu'en l'air : au sol elle prend son élan.
    const airborne = d.hops === true && !this.onGround && !this.inWater;
    const grounded = d.hops === true && this.onGround && !this.inWater;
    // Une monture doit dépasser la course à pied (5,9 m/s), sinon elle ne sert
    // à rien : 2,1 × 3,4 ≈ 7,1 m/s.
    let speed = this.ridden ? d.speed * 3.4 : d.speed * (this.aggro ? 1 : 0.7);
    if (d.hops) speed *= airborne ? 1 : 0.15;
    if (d.aquatic && !this.inWater) speed *= 0.3; // échoué : presque immobile
    this.velocity.x += (wishX * speed - this.velocity.x) * Math.min(1, (grounded ? 3 : 9) * dt);
    this.velocity.z += (wishZ * speed - this.velocity.z) * Math.min(1, (grounded ? 3 : 9) * dt);

    if (d.flies) {
      // Vol libre : la créature vise l'altitude de sa cible, et s'écarte du sol.
      const want = d.orbit ? this.flyTargetY
        : this.aggro ? focus.y + 1.2
          : this.position.y + Math.sin(this.age * 0.8) * 1.5;
      let climb = clampNum(want - this.position.y, -1, 1);
      // Quelque chose juste sous les pieds — roche ou lave : on prend de
      // l'altitude, une braise ne se pose jamais.
      if (blockUnder(world, this.position) !== 0) climb = 1;
      this.velocity.y += (climb * d.speed - this.velocity.y) * Math.min(1, 5 * dt);
    } else if (d.aquatic) {
      // Nage : flottabilité neutre dans l'eau, chute lourde à l'air libre.
      if (this.inWater) {
        const dy = focus.y + 0.5 - this.position.y;
        const climb = this.aggro ? clampNum(dy, -1, 1) : Math.sin(this.age * 0.6) * 0.4;
        this.velocity.y += (climb * d.speed * 0.8 - this.velocity.y) * Math.min(1, 4 * dt);
      } else {
        this.velocity.y -= GRAVITY * dt;
      }
    } else if (this.inWater) {
      this.velocity.y += 14 * dt;
      this.velocity.y *= 0.86;
    } else {
      this.velocity.y -= GRAVITY * dt;
      if (this.velocity.y < -TERMINAL_VELOCITY) this.velocity.y = -TERMINAL_VELOCITY;
    }

    // Rebond régulier du « bloop » : c'est sa seule façon d'avancer.
    if (d.hops) {
      this.hopTimer -= dt;
      if (this.onGround && this.hopTimer <= 0) {
        this.velocity.y = this.aggro ? 8.4 : 6.4;
        this.hopTimer = this.aggro ? 0.55 : 1.4 + this.rnd() * 1.6;
      }
    }

    const box: Box = { x: this.position.x, y: this.position.y, z: this.position.z, width: d.width, height: d.height };
    const res = moveBox(world, box, this.velocity, dt, 0.55);
    // Franchit les marches d'un bloc.
    if ((res.hitX || res.hitZ) && res.onGround && this.jumpCooldown <= 0 && !d.hops && !d.flies) {
      this.velocity.y = 7.2;
      this.jumpCooldown = 0.6;
    }
    this.position.set(box.x, box.y, box.z);
    this.onGround = res.onGround;

    if (this.position.y < -8) { this.dead = true; return; }

    // --- Rendu ---
    const planar = Math.hypot(this.velocity.x, this.velocity.z);
    this.walkPhase += dt * (2.5 + planar * 2.6);
    this.group.position.copy(this.position);
    // Les modèles regardent vers -Z, alors que `yaw` suit la convention
    // `atan2(dx, dz)` du reste du jeu. Sans ce demi-tour, toutes les créatures
    // avançaient à reculons et ne montraient jamais que leur arrière-train —
    // le modèle du joueur applique déjà la même correction.
    // L'avion garé garde la convention de son vol (voir `updateAircraft`).
    this.group.rotation.y = this.yaw + (d.aircraft ? 0 : Math.PI);
    this.animate(planar);

    const l = world.getLight(Math.floor(this.position.x), Math.floor(this.position.y + 1), Math.floor(this.position.z));
    voxelLightColor(l >> 4, l & 15, dayFactor, lightColor);
    (this.material.uniforms.uLight.value as Color).copy(lightColor);
    const flashing = this.kind === 'creeper' && this.fuse >= 0 ? (Math.sin(this.fuse * 26) * 0.5 + 0.5) * 0.9 : 0;
    // Une créature en feu vacille : c'est ce qui la rend lisible de loin.
    const flammes = this.burning > 0 ? 0.45 + Math.sin(this.age * 18) * 0.2 : 0;
    this.material.uniforms.uFlash.value = Math.max(this.hurtFlash, flashing, flammes);
  }

  /**
   * Vol piloté. L'avion suit le regard du pilote ; la vitesse fait tout le
   * reste. Au-dessus de la vitesse de décrochage il tient sa trajectoire, en
   * dessous la portance s'efface et il retombe.
   */
  private updateAircraft(dt: number, world: World, dayFactor: number): void {
    const F = this.def.flight ?? PLANE_FLIGHT;
    if (this.driveJump) this.airspeed = Math.min(F.max, this.airspeed + F.accel * dt);
    else if (this.driveBrake) this.airspeed = Math.max(0, this.airspeed - F.brake * dt);
    else this.airspeed = Math.max(0, this.airspeed - F.drag * dt);

    // Cap et assiette visés, lissés : sans ça, un coup de souris ferait pivoter
    // l'avion instantanément et le vol serait illisible.
    const dYaw = wrapAngle(this.driveYaw - this.yaw);
    const suivi = Math.min(1, 5 * dt);
    this.yaw = wrapAngle(this.yaw + dYaw * suivi);
    this.pitch += (this.drivePitch - this.pitch) * suivi;

    const cp = Math.cos(this.pitch);
    const dx = -Math.sin(this.yaw) * cp;
    const dy = -Math.sin(this.pitch);
    const dz = -Math.cos(this.yaw) * cp;

    // Portance. Elle vaut 1 dès la vitesse de décrochage — l'avion tient alors
    // exactement la trajectoire visée — et s'effondre au carré en dessous : un
    // décrochage doit se creuser vite, sinon l'avion plane indéfiniment moteur
    // coupé et la vitesse cesse d'être un enjeu.
    const v = Math.min(1, this.airspeed / F.stall);
    const portance = v * v;
    this.velocity.x = dx * this.airspeed;
    this.velocity.z = dz * this.airspeed;
    this.velocity.y += (dy * this.airspeed - this.velocity.y) * Math.min(1, 6 * dt) * portance;
    this.velocity.y -= GRAVITY * dt * (1 - portance);
    if (this.velocity.y < -TERMINAL_VELOCITY) this.velocity.y = -TERMINAL_VELOCITY;

    // L'inclinaison suit le taux de virage : l'avion se penche dans ses virages.
    // Un cap qui croît tourne à gauche, et une rotation positive sur Z abaisse
    // l'aile gauche.
    const vise = clampNum(dYaw * 2.2, -0.7, 0.7);
    this.roll += (vise - this.roll) * Math.min(1, 4 * dt);

    const d = this.def;
    const box: Box = { x: this.position.x, y: this.position.y, z: this.position.z, width: d.width, height: d.height };
    const res = moveBox(world, box, this.velocity, dt, 0.55);
    this.position.set(box.x, box.y, box.z);
    this.onGround = res.onGround;
    // Un choc contre le relief coupe l'élan : on ne traverse pas une colline.
    if (res.hitX || res.hitZ) this.airspeed *= 0.3;
    // Au sol, les roues freinent toutes seules.
    if (res.onGround && !this.driveJump) this.airspeed = Math.max(0, this.airspeed - F.drag * 2 * dt);
    if (this.position.y < -8) { this.dead = true; return; }

    this.group.position.copy(this.position);
    // Le cap de l'avion suit la convention de la caméra — on avance vers
    // (-sin, -cos) — et le modèle regarde déjà vers -Z : aucun demi-tour,
    // contrairement aux créatures. Avec le demi-tour, l'avion volait la queue
    // la première. L'ordre YXZ fait tourner l'assiette et l'inclinaison dans le
    // repère déjà orienté par le cap.
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(-this.pitch, this.yaw, this.roll);
    this.walkPhase += dt * (2 + this.airspeed);
    this.animate(this.airspeed);

    const l = world.getLight(Math.floor(this.position.x), Math.floor(this.position.y + 1), Math.floor(this.position.z));
    voxelLightColor(l >> 4, l & 15, dayFactor, lightColor);
    (this.material.uniforms.uLight.value as Color).copy(lightColor);
    this.material.uniforms.uFlash.value = this.hurtFlash;
  }

  /**
   * Hélicoptère. Il tient en l'air tout seul : `driveX`/`driveZ` le déplacent
   * dans le repère de son cap (qui suit le regard), le saut le fait monter et
   * l'accroupissement descendre. Il penche dans le sens où il avance.
   */
  private updateHelicopter(dt: number, world: World, dayFactor: number): void {
    const F = this.def.flight!;
    const dYaw = wrapAngle(this.driveYaw - this.yaw);
    this.yaw = wrapAngle(this.yaw + dYaw * Math.min(1, 3 * dt));
    // Avant (-sin, -cos) et droite (cos, -sin), dans la convention de la caméra.
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const wantX = (fx * this.driveZ + rx * this.driveX) * F.max;
    const wantZ = (fz * this.driveZ + rz * this.driveX) * F.max;
    const k = Math.min(1, 2.5 * dt);
    this.velocity.x += (wantX - this.velocity.x) * k;
    this.velocity.z += (wantZ - this.velocity.z) * k;
    const climb = this.driveJump ? 7 : this.driveBrake ? -6 : 0;
    this.velocity.y += (climb - this.velocity.y) * Math.min(1, 4 * dt);
    this.airspeed = Math.hypot(this.velocity.x, this.velocity.z);

    // Il pique du nez pour avancer, et s'incline dans les dérapages.
    this.pitch += (this.driveZ * 0.25 - this.pitch) * Math.min(1, 3 * dt);
    this.roll += (-this.driveX * 0.25 - this.roll) * Math.min(1, 3 * dt);

    const d = this.def;
    const box: Box = { x: this.position.x, y: this.position.y, z: this.position.z, width: d.width, height: d.height };
    const res = moveBox(world, box, this.velocity, dt, 0.55);
    this.position.set(box.x, box.y, box.z);
    this.onGround = res.onGround;
    if (this.position.y < -8) { this.dead = true; return; }

    this.group.position.copy(this.position);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(-this.pitch, this.yaw, this.roll);
    this.animate(10);
    const l = world.getLight(Math.floor(this.position.x), Math.floor(this.position.y + 1), Math.floor(this.position.z));
    voxelLightColor(l >> 4, l & 15, dayFactor, lightColor);
    (this.material.uniforms.uLight.value as Color).copy(lightColor);
    this.material.uniforms.uFlash.value = this.hurtFlash;
  }

  /**
   * Conduite. L'accélérateur pousse vers la vitesse de pointe, le volant fait
   * tourner d'autant mieux qu'on roule vite ; un tank, lui, pivote sur ses
   * chenilles même à l'arrêt.
   */
  private updateVehicle(dt: number, world: World, dayFactor: number, v: VehicleSpec): void {
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    let speed = this.airspeed;
    const t = this.throttle;
    if (this.driveBrake) {
      speed -= Math.sign(speed) * Math.min(Math.abs(speed), v.brake * dt);
    } else if (t > 0) {
      // Appuyer en avant alors qu'on recule freine d'abord.
      speed += (speed < 0 ? v.brake : v.accel) * t * dt;
    } else if (t < 0) {
      speed += (speed > 0 ? v.brake : v.accel) * t * dt;
    } else {
      speed -= Math.sign(speed) * Math.min(Math.abs(speed), v.drag * dt);
    }
    speed = clampNum(speed, -v.reverse, v.max);

    this.inWater = isLiquid(world, this.position.x, this.position.y + 0.3, this.position.z);
    // Un bateau flotte : sous la ligne de flottaison il remonte, posé sur
    // l'eau il y reste. Sur la terre ferme, il se traîne.
    const afloat = v.boat === true && (this.inWater || isLiquid(world, this.position.x, this.position.y - 0.08, this.position.z));
    if (v.boat) {
      if (!afloat) speed = clampNum(speed, -1, 1.5);
    } else if (this.inWater) {
      // Dans l'eau, ça patine : on avance au pas.
      speed = clampNum(speed, -2, 3);
    }

    // Le braquage s'inverse en marche arrière, comme au volant.
    const grip = v.tracks ? 1 : clampNum(speed / 5, -1, 1);
    this.yaw = wrapAngle(this.yaw - this.steer * v.turn * grip * dt);

    this.velocity.x = Math.sin(this.yaw) * speed;
    this.velocity.z = Math.cos(this.yaw) * speed;
    if (v.boat && this.inWater) {
      this.velocity.y = Math.min(2.5, this.velocity.y + 18 * dt);
    } else if (afloat) {
      this.velocity.y = Math.max(0, this.velocity.y) * 0.5;
    } else if (this.inWater) {
      this.velocity.y += (-1 - this.velocity.y) * Math.min(1, 3 * dt);
    } else {
      this.velocity.y -= GRAVITY * dt;
      if (this.velocity.y < -TERMINAL_VELOCITY) this.velocity.y = -TERMINAL_VELOCITY;
    }

    const d = this.def;
    const box: Box = { x: this.position.x, y: this.position.y, z: this.position.z, width: d.width, height: d.height };
    // Un véhicule grimpe d'un bloc sans sauter : la route n'est pas plate.
    const res = moveBox(world, box, this.velocity, dt, 1.05);
    const moved = Math.hypot(box.x - this.position.x, box.z - this.position.z);
    this.position.set(box.x, box.y, box.z);
    this.onGround = res.onGround;
    // Un mur arrête net : on ne garde pas sa vitesse contre la falaise.
    if (res.hitX || res.hitZ) speed *= 0.2;
    this.airspeed = Math.abs(speed) < 0.02 && t === 0 ? 0 : speed;
    if (this.position.y < -8) { this.dead = true; return; }

    // Lave : un véhicule brûle comme le reste.
    const auxPieds = blockAt(world, this.position.x, this.position.y + 0.2, this.position.z);
    if (auxPieds === B.lava) {
      this.burnTick += dt;
      if (this.burnTick >= 1) { this.burnTick -= 1; if (this.hurt(4)) return; }
    }

    this.wheelTurn += moved * Math.sign(speed || 1) / 0.25;
    if (v.cannon) {
      const want = this.ridden ? this.driveYaw : this.yaw;
      this.turretYaw = wrapAngle(this.turretYaw + wrapAngle(want - this.turretYaw) * Math.min(1, 4 * dt));
    }

    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw + Math.PI, 0);
    this.animate(Math.abs(speed));

    const l = world.getLight(Math.floor(this.position.x), Math.floor(this.position.y + 1), Math.floor(this.position.z));
    voxelLightColor(l >> 4, l & 15, dayFactor, lightColor);
    (this.material.uniforms.uLight.value as Color).copy(lightColor);
    this.material.uniforms.uFlash.value = this.hurtFlash;
  }

  /**
   * Vue depuis le siège : toit et vitrage, vus de l'intérieur, boucheraient
   * tout le haut de l'écran. On les masque tant que le pilote est dedans.
   */
  setInterior(hidden: boolean): void {
    for (const p of this.parts) {
      if (p.name === 'toit' || p.name === 'cabine') p.mesh.visible = !hidden;
    }
  }

  /** Œuf ou familier : taille, rotation, lumière, éclat de la rareté. */
  private placeEgg(world: World, dayFactor: number): void {
    const sz = SIZES[this.size]?.scale ?? 1;
    // Un œuf en incubation gonfle doucement jusqu'à l'éclosion.
    const scale = this.def.pet ? sz * 1.1 : sz * (this.eggState === 2 ? 0.9 + this.growth * 0.25 : 0.9);
    this.group.position.copy(this.position);
    this.group.scale.setScalar(scale);
    if (this.def.pet) {
      // Le familier regarde l'entrée de la base et remue la tête.
      this.group.rotation.set(0, this.yaw + Math.PI, 0);
      this.animate(0);
    } else {
      // Un œuf près d'éclore tremble.
      const shake = this.eggState === 2 && this.growth > 0.85 ? Math.sin(this.age * 30) * 0.12 : 0;
      this.group.rotation.set(0, this.age * (this.eggState === 2 ? 0.6 : 0), shake);
    }
    const l = world.getLight(Math.floor(this.position.x), Math.floor(this.position.y + 1), Math.floor(this.position.z));
    voxelLightColor(l >> 4, l & 15, dayFactor, lightColor);
    (this.material.uniforms.uLight.value as Color).copy(lightColor);
    // Les raretés légendaires et au-delà scintillent de leur couleur ; une
    // mutation brille d'or ou de cristal.
    const r = RARITIES[(this.def.egg ?? 0) % RARITIES.length];
    const mut = MUTATIONS[this.mutation] ?? MUTATIONS[0];
    const glow = Math.max(r.glow, mut.glow);
    const color = this.mutation === 1 ? 0xffc820 : this.mutation === 2 ? 0x80f0ff : r.spots;
    (this.material.uniforms.uFlashColor.value as Color).setHex(color);
    this.material.uniforms.uFlash.value = glow > 0 ? glow + Math.sin(this.age * 4) * 0.12 : 0;
  }

  /** Gardien : posé où le jeu l'a mis, il s'anime selon sa vitesse. */
  private placeGuardian(dt: number, world: World, dayFactor: number): void {
    this.walkPhase += dt * this.guardSpeed * 1.4;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw + Math.PI, 0);
    this.animate(this.guardSpeed);
    const l = world.getLight(Math.floor(this.position.x), Math.floor(this.position.y + 1), Math.floor(this.position.z));
    voxelLightColor(l >> 4, l & 15, dayFactor, lightColor);
    (this.material.uniforms.uLight.value as Color).copy(lightColor);
    this.material.uniforms.uFlash.value = 0;
  }

  /** Cap et assiette actuels (pour asseoir pilote et passagers). */
  attitude(): { yaw: number; pitch: number } {
    return { yaw: this.yaw, pitch: this.def.aircraft ? this.pitch : 0 };
  }

  /** Bout du canon, dans le monde : là d'où part l'obus. */
  muzzle(out: Vector3): Vector3 {
    if (this.def.aircraft) {
      // Sous le nez de l'appareil, dans l'axe de son vol.
      const cp = Math.cos(this.pitch);
      const L = this.def.height + 2.5;
      return out.set(
        this.position.x - Math.sin(this.yaw) * cp * L,
        this.position.y + this.def.height * 0.45 - Math.sin(this.pitch) * L,
        this.position.z - Math.cos(this.yaw) * cp * L,
      );
    }
    const a = this.turretYaw;
    return out.set(
      this.position.x + Math.sin(a) * 3.2,
      this.position.y + 1.42,
      this.position.z + Math.cos(a) * 3.2,
    );
  }

  private animate(planar: number): void {
    const d = this.def;
    if (d.treat) {
      // Collier visible une fois apprivoisé ; assis, l'arrière-train se pose.
      for (const p of this.parts) if (p.name === 'collier') p.mesh.visible = this.tamed;
      this.group.rotation.x = this.sitting ? -0.35 : 0;
      if (this.sitting) planar = 0;
    }
    // Une masse gélatineuse s'écrase à l'atterrissage et s'étire en l'air.
    if (d.hops) {
      const squash = this.onGround ? 1 - Math.min(0.3, Math.max(0, this.hopTimer) * 0.4) : 1 + Math.min(0.28, Math.abs(this.velocity.y) * 0.03);
      this.group.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    }
    // Les tentacules ondulent en permanence, même à l'arrêt.
    const swing = d.aquatic
      ? Math.sin(this.age * 3.2) * 0.45
      : Math.sin(this.walkPhase * 2.4) * Math.min(0.7, 0.18 + planar * 0.22);
    // Battement d'ailes : plus ample et plus lent que la marche.
    const flap = Math.sin(this.age * 2.2) * 0.55;
    if (d.aquatic) this.group.rotation.x = Math.sin(this.age * 1.3) * 0.12 - (this.inWater ? 0 : 0.3);
    for (const p of this.parts) {
      switch (p.anim) {
        case 'legFL':
        case 'legBR':
        case 'armR':
          p.mesh.rotation.x = swing;
          break;
        case 'legFR':
        case 'legBL':
        case 'armL':
          p.mesh.rotation.x = -swing;
          break;
        case 'head':
          p.mesh.rotation.y = Math.sin(this.age * 0.7) * 0.15;
          break;
        // Les ailes pivotent autour de l'axe Z, sinon elles battraient d'avant
        // en arrière au lieu de haut en bas.
        case 'wingL':
          p.mesh.rotation.z = flap;
          break;
        case 'wingR':
          p.mesh.rotation.z = -flap;
          break;
        case 'tail':
          // Décalage de phase par tronçon : la queue ondule, elle ne pivote pas
          // d'un bloc.
          p.mesh.rotation.y = Math.sin(this.age * 1.7 - p.base.z * 0.35) * 0.28;
          break;
        // L'hélice tourne d'autant plus vite que l'avion va vite, et continue
        // de tourner au ralenti moteur coupé.
        case 'prop':
          p.mesh.rotation.z = this.age * (6 + this.airspeed * 3.2);
          break;
        case 'wheel':
          p.mesh.rotation.x = -this.wheelTurn;
          break;
        // Rotor : il tourne vite en vol, au ralenti posé sans pilote.
        case 'rotor':
          p.mesh.rotation.y = this.age * (this.ridden ? 22 : 2);
          break;
        case 'tailrotor':
          p.mesh.rotation.x = this.age * (this.ridden ? 30 : 3);
          break;
        case 'turret': {
          // Pivot au centre de la tourelle, dans le repère du véhicule.
          const a = wrapAngle(this.turretYaw - this.yaw);
          const cz = 0.2;
          const bx = p.base.x, bz = p.base.z - cz;
          p.mesh.rotation.y = a;
          p.mesh.position.set(bx * Math.cos(a) + bz * Math.sin(a), p.base.y, -bx * Math.sin(a) + bz * Math.cos(a) + cz);
          continue;
        }
        default:
          break;
      }
      // Ailes et queue s'articulent à leur emplanture, pas en leur centre.
      if (p.anim === 'wingL' || p.anim === 'wingR') {
        const w = (p.mesh.geometry as BoxGeometry).parameters.width;
        const sign = p.anim === 'wingL' ? -1 : 1;
        const pivotX = p.base.x - sign * (w / 2);
        const a = p.mesh.rotation.z;
        p.mesh.position.set(pivotX + sign * (w / 2) * Math.cos(a), p.base.y + sign * (w / 2) * Math.sin(a), p.base.z);
        continue;
      }
      if (p.anim === 'tail') {
        const dz = (p.mesh.geometry as BoxGeometry).parameters.depth;
        const a = p.mesh.rotation.y;
        p.mesh.position.set(
          p.base.x + Math.sin(a) * (dz / 2),
          p.base.y,
          p.base.z - dz / 2 + Math.cos(a) * (dz / 2),
        );
        continue;
      }
      if (p.anim && p.anim !== 'head' && p.anim !== 'none' && p.anim !== 'prop' && p.anim !== 'wheel' && p.anim !== 'rotor' && p.anim !== 'tailrotor') {
        // Pivot au sommet de la pièce plutôt qu'en son centre.
        const h = (p.mesh.geometry as BoxGeometry).parameters.height;
        const r = p.mesh.rotation.x;
        p.mesh.position.set(p.base.x, p.base.y - (h / 2) * (1 - Math.cos(r)), p.base.z + (h / 2) * Math.sin(r));
      }
    }
  }

  /** Cherche un sol libre dans un rayon de huit blocs et s'y pose. */
  private blink(world: World): void {
    for (let t = 0; t < 12; t++) {
      const a = this.rnd() * Math.PI * 2;
      const r = 4 + this.rnd() * 5;
      const x = Math.floor(this.position.x + Math.cos(a) * r);
      const z = Math.floor(this.position.z + Math.sin(a) * r);
      for (let dy = 3; dy >= -3; dy--) {
        const y = Math.floor(this.position.y) + dy;
        if (y < 2 || y >= WORLD_HEIGHT - 4) continue;
        if (!isSolidAt(world, x + 0.5, y - 1, z + 0.5)) continue;
        let clear = true;
        for (let h = 0; h < Math.ceil(this.def.height); h++) {
          if (world.getBlock(x, y + h, z) !== 0) { clear = false; break; }
        }
        if (!clear) continue;
        this.position.set(x + 0.5, y, z + 0.5);
        this.velocity.set(0, 0, 0);
        this.group.position.copy(this.position);
        return;
      }
    }
  }

  hurt(amount: number): boolean {
    this.health -= amount;
    this.hurtFlash = 1;
    this.aggro = true;
    // L'enderman ne encaisse pas : il se dérobe d'un pas de côté.
    if (this.def.blinks) this.blinkPending = true;
    if (this.health <= 0) {
      this.dead = true;
      return true;
    }
    return false;
  }

  rollDrops(): DropRequest[] {
    const out: DropRequest[] = [];
    for (const d of this.def.drops) {
      const n = d.min + Math.floor(this.rnd() * (d.max - d.min + 1));
      if (n <= 0) continue;
      // Morte dans les flammes, la bête rend sa viande déjà cuite.
      const def = itemOf(this.diedBurning && d.cookable ? d.cookable : d.key);
      out.push({ x: this.position.x, y: this.position.y + 0.5, z: this.position.z, stack: makeStack(def, n) });
    }
    return out;
  }

  dispose(): void {
    for (const p of this.parts) p.mesh.geometry.dispose();
    this.material.dispose();
  }

  // --- Multijoueur -------------------------------------------------------------

  /** État à publier pour les autres joueurs. */
  snapshot(): Snap {
    const f = (this.burning > 0 ? 1 : 0) | (this.shorn ? 2 : 0) | (this.ridden ? 4 : 0)
      | (this.hurtFlash > 0.5 ? 8 : 0) | (this.fuse >= 0 ? 16 : 0) | (this.tamed ? 32 : 0) | (this.sitting ? 64 : 0);
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const s: Snap = {
      u: this.uid, k: this.kind, d: this.dimension,
      x: r2(this.position.x), y: r2(this.position.y), z: r2(this.position.z),
      yw: r2(this.yaw), h: Math.round(this.health * 10) / 10, f,
    };
    if (this.def.machine || this.def.guardian !== undefined) s.a = r2(this.airspeed);
    if (this.def.vehicle?.cannon) s.ty = r2(this.turretYaw);
    if (this.def.aircraft) { s.p = r2(this.pitch); s.r = r2(this.roll); }
    if (this.leashPost) s.lp = [this.leashPost.x, this.leashPost.y, this.leashPost.z];
    if (this.def.egg !== undefined) {
      s.es = this.eggState; s.eb = this.eggBase; s.ep = this.eggSlot; s.eg = Math.round(this.growth * 1000) / 1000; s.ec = this.carrier;
      s.em = this.size + this.mutation * 3;
    }
    return s;
  }

  /** Reçoit l'état publié par le propriétaire. `snap` : saute directement dessus. */
  applySnapshot(s: Snap, snap = false): void {
    this.target.set(s.x, s.y, s.z);
    this.targetYaw = s.yw ?? this.targetYaw;
    if (s.h !== undefined) {
      if (s.h < this.health - 0.01) this.hurtFlash = 1;
      this.health = s.h;
    }
    const f = s.f ?? 0;
    this.burning = f & 1 ? 1 : 0;
    this.shorn = (f & 2) !== 0;
    this.ridden = (f & 4) !== 0;
    if (f & 8) this.hurtFlash = Math.max(this.hurtFlash, 0.8);
    this.fuse = f & 16 ? Math.max(0, this.fuse) : -1;
    this.tamed = (f & 32) !== 0;
    this.sitting = (f & 64) !== 0;
    if (this.def.egg !== undefined) {
      this.size = (s.em ?? 0) % 3;
      this.mutation = Math.floor((s.em ?? 0) / 3) % 3;
      this.eggState = s.es ?? 0;
      this.eggBase = s.eb ?? -1;
      this.eggSlot = s.ep ?? -1;
      this.growth = s.eg ?? 0;
      this.carrier = s.ec ?? 0;
    }
    if (s.a !== undefined) this.airspeed = s.a;
    if (s.ty !== undefined) this.targetTurret = s.ty;
    if (s.p !== undefined) this.targetPitch = s.p;
    if (s.r !== undefined) this.targetRoll = s.r;
    this.leashPost = s.lp ? { x: s.lp[0], y: s.lp[1], z: s.lp[2] } : null;
    if (snap) {
      this.position.copy(this.target);
      this.yaw = this.targetYaw;
      this.turretYaw = this.targetTurret;
      this.pitch = this.targetPitch;
      this.roll = this.targetRoll;
      this.velocity.set(0, 0, 0);
    }
  }

  /** Copie : glisse vers l'état reçu, s'anime, s'éclaire. */
  updatePuppet(dt: number, world: World, dayFactor: number): void {
    this.age += dt;
    if (this.def.egg !== undefined) {
      if (this.position.distanceToSquared(this.target) > 400) this.position.copy(this.target);
      else this.position.lerp(this.target, Math.min(1, 12 * dt));
      this.yaw = this.targetYaw;
      this.placeEgg(world, dayFactor);
      return;
    }
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    if (this.fuse >= 0) this.fuse += dt;
    const k = Math.min(1, 10 * dt);
    const before = this.position.clone();
    // Trop loin (téléportation, rattrapage) : on saute plutôt que de glisser.
    if (this.position.distanceToSquared(this.target) > 400) this.position.copy(this.target);
    else this.position.lerp(this.target, k);
    this.yaw = wrapAngle(this.yaw + wrapAngle(this.targetYaw - this.yaw) * k);
    this.turretYaw = wrapAngle(this.turretYaw + wrapAngle(this.targetTurret - this.turretYaw) * k);
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.roll += (this.targetRoll - this.roll) * k;
    const planar = Math.hypot(this.position.x - before.x, this.position.z - before.z) / Math.max(dt, 1e-3);
    this.velocity.set((this.position.x - before.x) / Math.max(dt, 1e-3), (this.position.y - before.y) / Math.max(dt, 1e-3), (this.position.z - before.z) / Math.max(dt, 1e-3));
    this.onGround = Math.abs(this.velocity.y) < 0.5;

    this.group.position.copy(this.position);
    if (this.def.aircraft) {
      this.group.rotation.order = 'YXZ';
      this.group.rotation.set(-this.pitch, this.yaw, this.roll);
      this.walkPhase += dt * (2 + this.airspeed);
    } else {
      this.group.rotation.set(0, this.yaw + Math.PI, 0);
      this.walkPhase += dt * (2.5 + planar * 2.6);
    }
    if (this.def.vehicle) this.wheelTurn += planar * dt * Math.sign(this.airspeed || 1) / 0.25;
    this.animate(this.def.machine ? Math.abs(this.airspeed) : planar);

    const l = world.getLight(Math.floor(this.position.x), Math.floor(this.position.y + 1), Math.floor(this.position.z));
    voxelLightColor(l >> 4, l & 15, dayFactor, lightColor);
    (this.material.uniforms.uLight.value as Color).copy(lightColor);
    const flashing = this.kind === 'creeper' && this.fuse >= 0 ? (Math.sin(this.fuse * 26) * 0.5 + 0.5) * 0.9 : 0;
    const flammes = this.burning > 0 ? 0.45 + Math.sin(this.age * 18) * 0.2 : 0;
    this.material.uniforms.uFlash.value = Math.max(this.hurtFlash, flashing, flammes);
  }
}

/** Objet lâché au sol, attiré par le joueur puis ramassé. */
export class ItemEntity {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly object: Object3D;
  stack: ItemStack;
  age = 0;
  pickupDelay = 0.4;
  dead = false;
  private mesh: Mesh;

  constructor(x: number, y: number, z: number, stack: ItemStack, env: EnvUniforms, atlasColor: number) {
    this.position.set(x, y, z);
    this.stack = stack;
    const mat = createEntityMaterial(env);
    mat.uniforms.uOpacity.value = 1;
    this.mesh = new Mesh(coloredBox(0.28, 0.28, 0.28, atlasColor), mat);
    this.object = new Group();
    this.object.add(this.mesh);
    this.object.position.copy(this.position);
    this.velocity.set((Math.random() - 0.5) * 1.6, 2.4, (Math.random() - 0.5) * 1.6);
  }

  update(dt: number, world: World, playerPos: Vector3, dayFactor: number): void {
    this.age += dt;
    if (this.pickupDelay > 0) this.pickupDelay -= dt;

    this.velocity.y -= GRAVITY * 0.7 * dt;
    const box: Box = { x: this.position.x, y: this.position.y, z: this.position.z, width: 0.28, height: 0.28 };
    const res = moveBox(world, box, this.velocity, dt, 0);
    this.position.set(box.x, box.y, box.z);
    if (res.onGround) {
      this.velocity.x *= Math.pow(0.02, dt);
      this.velocity.z *= Math.pow(0.02, dt);
    }

    // Attraction vers le joueur à courte distance.
    const d = tmpVec.copy(playerPos).sub(this.position);
    d.y += 0.9;
    const dist = d.length();
    if (this.pickupDelay <= 0 && dist < 2.2) {
      d.normalize().multiplyScalar(9 * dt * (2.4 - dist));
      this.velocity.add(d);
    }

    this.object.position.set(this.position.x, this.position.y + 0.18 + Math.sin(this.age * 2.6) * 0.06, this.position.z);
    this.object.rotation.y = this.age * 1.6;

    const l = world.getLight(Math.floor(this.position.x), Math.floor(this.position.y), Math.floor(this.position.z));
    voxelLightColor(l >> 4, l & 15, dayFactor, lightColor);
    ((this.mesh.material as ShaderMaterial).uniforms.uLight.value as Color).copy(lightColor);

    if (this.age > 300) this.dead = true;
  }

  canPickup(playerPos: Vector3): boolean {
    if (this.pickupDelay > 0) return false;
    const dx = playerPos.x - this.position.x;
    const dy = playerPos.y + 0.9 - this.position.y;
    const dz = playerPos.z - this.position.z;
    return dx * dx + dy * dy + dz * dz < 1.35;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

function isSolidAt(world: World, x: number, y: number, z: number): boolean {
  const b = world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
  return b > 0 && IS_SOLID[b] !== 0;
}

/** Bloc immédiatement sous une position, air compris. */
function blockUnder(world: World, p: Vector3): number {
  return world.getBlock(Math.floor(p.x), Math.floor(p.y - 0.6), Math.floor(p.z));
}

function isLiquid(world: World, x: number, y: number, z: number): boolean {
  const b = world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
  return b > 0 && RENDER_KIND[b] === RenderKind.Liquid;
}

/** Identifiant du bloc à une position flottante. */
function blockAt(world: World, x: number, y: number, z: number): number {
  return world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
}

/** Couleur représentative d'un objet, utilisée par les entités « objet au sol ». */
export function itemColor(def: ItemDef): number {
  return def.color === 0xffffff ? 0xbfbfbf : def.color;
}

/** Emplacement libre au sol pour l'apparition d'une créature. */
export function findSpawnSpot(
  world: World,
  cx: number,
  cz: number,
  minY: number,
  maxY: number,
  rnd: () => number,
  needSky: boolean,
  width: number,
  height: number,
): Vector3 | null {
  for (let attempt = 0; attempt < 12; attempt++) {
    const x = Math.floor(cx + (rnd() - 0.5) * 56);
    const z = Math.floor(cz + (rnd() - 0.5) * 56);
    for (let t = 0; t < 8; t++) {
      const y = Math.floor(minY + rnd() * (maxY - minY));
      if (y < 2 || y >= WORLD_HEIGHT - 3) continue;
      const ground = world.getBlock(x, y - 1, z);
      if (ground <= 0 || !IS_SOLID[ground]) continue;
      if (ground === B.water || ground === B.lava) continue;
      let clear = true;
      for (let h = 0; h < Math.ceil(height); h++) {
        const b = world.getBlock(x, y + h, z);
        if (b !== 0) { clear = false; break; }
      }
      if (!clear) continue;
      const light = world.getLight(x, y, z);
      const sky = light >> 4;
      const blockLight = light & 15;
      if (needSky && sky < 9) continue;
      if (!needSky && (blockLight > 7 || sky > 7)) continue;
      void width;
      return new Vector3(x + 0.5, y, z + 0.5);
    }
  }
  return null;
}

/** Emplacement immergé pour une créature aquatique (kraken). */
export function findWaterSpawnSpot(
  world: World,
  cx: number,
  cz: number,
  rnd: () => number,
  height: number,
): Vector3 | null {
  for (let attempt = 0; attempt < 16; attempt++) {
    const x = Math.floor(cx + (rnd() - 0.5) * 72);
    const z = Math.floor(cz + (rnd() - 0.5) * 72);
    // On descend depuis la surface jusqu'à trouver une colonne d'eau assez haute.
    for (let y = SEA_LEVEL - 2; y > SEA_LEVEL - 26; y--) {
      if (y < 4) break;
      let deep = true;
      for (let h = 0; h < Math.ceil(height) + 1; h++) {
        if (world.getBlock(x, y + h, z) !== B.water) { deep = false; break; }
      }
      if (!deep) continue;
      if (world.getBlock(x, y - 1, z) === 0) continue;
      return new Vector3(x + 0.5, y, z + 0.5);
    }
  }
  return null;
}

/** Ramène un écart d'angle dans [-π, π] : un cap ne fait jamais le tour long. */
function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const tmpVec = new Vector3();
const lightColor = new Color();
