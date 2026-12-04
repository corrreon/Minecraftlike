/**
 * Mode « Vole un œuf » : la règle du jeu, sur le modèle de « Steal an Egg ».
 *
 * 1. Explorer : le couloir du nord traverse neuf zones. On n'entre dans une
 *    zone qu'avec assez de vitesse (porte dorée).
 * 2. Prendre : chaque zone a ses nids. On prend un œuf (clic droit), un seul
 *    à la fois, et il faut une place libre dans sa base.
 * 3. Fuir : le gardien de la zone se lance à la poursuite du voleur. S'il le
 *    touche, l'œuf retourne au nid. Porter un œuf ralentit ; les autres
 *    joueurs peuvent le faire tomber d'un coup (clic gauche).
 * 4. Éclore : rapporté dans sa base, l'œuf se pose sur un emplacement libre et
 *    éclot au bout de son temps d'incubation.
 * 5. Gagner : chaque familier rapporte des pièces par seconde.
 * 6. Améliorer : le tapis roulant de la base entraîne la vitesse ; le totem
 *    agrandit la base. Les œufs et familiers d'une base sont intouchables.
 *
 * Admin Abuse : tous les dimanches de 16 h à 18 h (ou à la demande de
 * l'administrateur) : ×2 chance, ×2 vitesse, ×2 argent, ×2 gros œuf,
 * ×2 croissance et le tapis roulant administratif.
 *
 * Cette classe ne connaît du jeu que ce que lui passe `EggHost`.
 */

import type { Vector3 } from 'three';
import type { Mob, MobKind } from '../entities/Entities';
import type { BaseInfo } from '../net/Multiplayer';
import {
  ADMIN_TREAD_GAIN, BASES, BASE_LEVELS, CARRY_MUL, GROUND, MUTATIONS, NESTS_PER_ZONE, NEST_COUNT,
  RARITIES, SIZES, SPECIES, TREAD_LEVELS, ZONES, baseAt, eggIndex, eggKind, eggParts, gateZ, guardianHome,
  entrance, guardianSpeed, nestPos, pedestals, petKind, rarityWeights, speedMul, totemPos, zoneAt, zoneMult,
  type EggZone, type Rarity,
} from './layout';

export interface EggHost {
  readonly mobs: Mob[];
  readonly playerPos: Vector3;
  readonly playerVel: Vector3;
  readonly playerDead: boolean;
  /** Cap du joueur (il regarde vers (-sin, -cos)). */
  readonly playerYaw: number;
  readonly sneaking: boolean;
  /** Mode créatif (l'administrateur visite) : les portes de vitesse le laissent passer. */
  readonly creative: boolean;
  /** Notre identifiant dans la partie (1 en solo). */
  readonly meId: number;
  /** Pseudo : c'est lui qui désigne le propriétaire d'une base. */
  readonly meName: string;
  readonly online: boolean;
  /** Bloc sous les pieds du joueur. */
  groundKey(): string;
  /** Ce client fait naître les œufs et mène les gardiens (un seul joueur à la fois). */
  isSpawner(): boolean;
  /** Joueurs présents (pour reconnaître un porteur disparu). */
  playerPresent(id: number): boolean;
  /** Position d'un joueur (nous ou un autre), ou null. */
  playerPosOf(id: number): Vector3 | null;
  /** Déplace le joueur (tapis, porte de vitesse). */
  movePlayer(x: number, z: number): void;
  addMob(kind: MobKind, x: number, y: number, z: number): Mob;
  /** Demande au serveur une créature d'un autre joueur, puis `onOwned`. */
  claim(m: Mob, action: string): void;
  toast(text: string, kind?: 'info' | 'warn' | 'error', ms?: number): void;
  sound(kind: 'click' | 'coin' | 'alarm' | 'hit'): void;
  sendBase(index: number, op: 'claim'): void;
  sendAdmin(until: number): void;
}

/** Progression d'un joueur, sauvegardée avec lui. */
export interface EggProfile {
  coins: number;
  speed: number;
  tread: number;
  base: number;
  index: number[];
}

/** Un œuf porté retourne au nid au bout de 90 s. */
const CARRY_TIMEOUT = 90;
/** Un œuf tombé par terre retourne au nid au bout de 10 s. */
const DROP_TIMEOUT = 10;
/** Coup de batte : un toutes les 8 s, jusqu'à 6 blocs. */
const BAT_COOLDOWN = 8;
const BAT_RANGE = 6;
/** Gardien : temps de réaction, durée de poursuite, portée de la prise. */
const GUARD_REACT = 0.7;
const GUARD_CHASE = 18;
const GUARD_REACH = 1.3;
/** Un nid vidé se remplit au bout de 15 à 35 s. */
const NEST_RESPAWN_MIN = 15;
const NEST_RESPAWN_MAX = 35;

export function eggZone(m: Mob): EggZone {
  return ZONES[eggParts(m.def.egg ?? 0).zone];
}

export function eggRarity(m: Mob): Rarity {
  return RARITIES[eggParts(m.def.egg ?? 0).rarity];
}

/** Nom complet : « œuf légendaire du volcan (gros, doré) », « Renard rare de la forêt ». */
export function eggName(m: Mob): string {
  const extra = [SIZES[m.size]?.name, MUTATIONS[m.mutation]?.name].filter((s) => s).join(', ');
  const base = m.def.pet ? m.def.name : `œuf ${eggRarity(m).name} ${eggZone(m).name}`;
  return extra ? `${base} (${extra})` : base;
}

/** Admin Abuse programmé : le dimanche, de 16 h à 18 h (heure de l'appareil). */
export function scheduledAdminAbuse(now = new Date()): boolean {
  return now.getDay() === 0 && now.getHours() >= 16 && now.getHours() < 18;
}

/** Même nettoyage du pseudo que le serveur, pour s'y reconnaître. */
export function cleanName(s: string): string {
  return s.replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 16) || 'Joueur';
}

type GuardMode = 'idle' | 'alert' | 'chase' | 'return';
interface GuardState { mode: GuardMode; t: number; target: number; patrol: number; wait: number }

export class EggGame {
  coins = 0;
  /** Score de vitesse, gagné sur le tapis. */
  speed = 0;
  /** Niveau du tapis et de la base (index dans les tableaux de niveaux). */
  tread = 0;
  baseLevel = 0;
  /** Espèces de familiers découvertes (numéros d'œuf). */
  discovered = new Set<number>();
  bases: BaseInfo[] = Array.from({ length: BASES.length }, () => null);
  /** Admin Abuse déclenché à la main, jusqu'à cette date (ms). */
  adminUntil = 0;
  private incomeRate = 0;
  private wasAdmin = false;
  /** Dernière demande de base : on n'insiste pas à chaque image. */
  private claimAt = 0;
  private nestTimers = new Float32Array(NEST_COUNT).map(() => Math.random() * 3);
  private guards = new Map<string, GuardState>();
  /** Œufs portés ou tombés : depuis quand (ms). */
  private since = new Map<string, number>();
  private batReady = 0;
  /** Œuf que l'on portait à l'image précédente. */
  private lastCarried: string | null = null;
  private toastAt = new Map<string, number>();
  private chasedBy: string | null = null;
  /** Position tenue sur le tapis (dans son axe). */
  private treadZ: number | null = null;

  constructor(private host: EggHost) {}

  // --- État -------------------------------------------------------------------------

  get myBase(): number {
    if (!this.host.online) return 0;
    const me = cleanName(this.host.meName);
    return this.bases.findIndex((b) => b?.name === me);
  }

  get adminActive(): boolean {
    return scheduledAdminAbuse() || this.adminUntil > Date.now();
  }

  /** Vitesse qui compte (×2 pendant l'Admin Abuse). */
  get effectiveSpeed(): number {
    return this.speed * (this.adminActive ? 2 : 1);
  }

  /** Multiplicateur de déplacement du joueur. */
  moveMul(): number {
    return speedMul(this.effectiveSpeed) * (this.carrying() ? CARRY_MUL : 1);
  }

  get income(): number {
    return this.incomeRate;
  }

  get slots(): number {
    return BASE_LEVELS[this.baseLevel].slots;
  }

  profile(): EggProfile {
    return { coins: Math.floor(this.coins), speed: Math.floor(this.speed), tread: this.tread, base: this.baseLevel, index: [...this.discovered] };
  }

  loadProfile(p: Partial<EggProfile> | undefined, coins: number | undefined): void {
    this.coins = Math.max(0, p?.coins ?? coins ?? 0);
    this.speed = Math.max(0, p?.speed ?? 0);
    this.tread = Math.min(TREAD_LEVELS.length - 1, Math.max(0, p?.tread ?? 0));
    this.baseLevel = Math.min(BASE_LEVELS.length - 1, Math.max(0, p?.base ?? 0));
    this.discovered = new Set((p?.index ?? []).filter((n) => n >= 0 && n < SPECIES));
  }

  carrying(): Mob | null {
    for (const m of this.host.mobs) {
      if (m.def.egg !== undefined && !m.def.pet && !m.dead && m.eggState === 1 && m.carrier === this.host.meId) return m;
    }
    return null;
  }

  private value(m: Mob): number {
    const { zone, rarity } = eggParts(m.def.egg ?? 0);
    return RARITIES[rarity].income * zoneMult(zone) * (SIZES[m.size]?.mult ?? 1) * (MUTATIONS[m.mutation]?.mult ?? 1);
  }

  /** Revenu d'un familier, en pièces par seconde (un œuf ne rapporte rien). */
  incomeOf(m: Mob): number {
    return Math.round(this.value(m)) * (this.adminActive ? 2 : 1);
  }

  sellPrice(m: Mob): number {
    return Math.round(this.value(m) * 30);
  }

  /** Durée d'incubation, en secondes (deux fois moins pendant l'Admin Abuse). */
  hatchTime(m: Mob): number {
    return eggRarity(m).hatch;
  }

  /** Emplacements occupés (œufs et familiers) d'une base. */
  private taken(base: number): Set<number> {
    const out = new Set<number>();
    for (const m of this.host.mobs) {
      if (m.def.egg !== undefined && !m.dead && (m.eggState === 2 || m.eggState === 3) && m.eggBase === base) out.add(m.eggSlot);
    }
    return out;
  }

  private freeSlot(base: number): number {
    const taken = this.taken(base);
    for (let i = 0; i < this.slots; i++) if (!taken.has(i)) return i;
    return -1;
  }

  /** Bulle d'information, pas plus d'une fois toutes les `ms` pour une même clé. */
  private say(key: string, text: string, kind: 'info' | 'warn' = 'info', ms = 3000): void {
    const now = Date.now();
    if ((this.toastAt.get(key) ?? 0) > now) return;
    this.toastAt.set(key, now + ms);
    this.host.toast(text, kind, ms);
  }

  // --- Boucle -------------------------------------------------------------------------

  update(dt: number): void {
    const h = this.host;
    const admin = this.adminActive;
    if (admin !== this.wasAdmin) {
      this.wasAdmin = admin;
      h.toast(admin ? '⚡ ADMIN ABUSE ! ×2 chance, ×2 vitesse, ×2 argent, ×2 gros œuf, ×2 croissance, et le tapis administratif est ouvert !' : 'Fin de l’Admin Abuse.', admin ? 'warn' : 'info', 7000);
      if (admin) h.sound('alarm');
    }
    if (h.online && this.myBase < 0 && this.bases.some((b) => b === null)) this.autoClaim();
    if (h.isSpawner()) this.spawn(dt, admin);

    const myBase = this.myBase;
    let rate = 0;
    for (const m of h.mobs) {
      if (m.dead) continue;
      if (m.def.guardian !== undefined) {
        if (!m.puppet) this.updateGuardian(m, dt);
        continue;
      }
      if (m.def.egg === undefined) continue;
      if (m.def.pet && m.eggBase === myBase && myBase >= 0) {
        // Chaque joueur compte les familiers de sa base, quel que soit le
        // client qui les fait vivre.
        rate += this.incomeOf(m);
        const n = m.def.egg;
        if (!this.discovered.has(n)) {
          this.discovered.add(n);
          h.toast(`📖 Nouvelle espèce : ${m.def.name} ! (${this.discovered.size}/${SPECIES})`, 'info', 4000);
        }
      }
      if (m.def.pet) { if (!m.puppet) this.updatePet(m); continue; }
      if (!m.puppet) this.updateOwnedEgg(m, dt, admin);
      else if (m.eggState === 1 && m.carrier === h.meId) h.claim(m, 'egg-keep'); // il nous revient : c'est nous qui le portons
    }
    this.incomeRate = rate;
    this.coins = Math.min(1e12, this.coins + rate * dt);

    this.updateCarrier();
    this.updateTreadmill(dt);
    this.updateGates();
  }

  /** Remplit les nids et réveille les gardiens. Un seul client s'en charge. */
  private spawn(dt: number, admin: boolean): void {
    const h = this.host;
    const filled = new Uint8Array(NEST_COUNT);
    const guarded = new Uint8Array(ZONES.length);
    for (const m of h.mobs) {
      if (m.dead) continue;
      if (m.def.guardian !== undefined) {
        // Deux joueurs se sont crus chargés des gardiens : on retire le doublon.
        if (guarded[m.def.guardian] && !m.puppet) m.dead = true;
        guarded[m.def.guardian] = 1;
        continue;
      }
      if (m.def.egg === undefined || m.def.pet) continue;
      if (m.eggState === 0 || m.eggState === 1 || m.eggState === 4) {
        if (m.eggSlot < 0 || m.eggSlot >= NEST_COUNT) continue;
        if (filled[m.eggSlot] && m.eggState === 0 && !m.puppet) { m.dead = true; continue; }
        filled[m.eggSlot] = 1;
      }
    }
    for (let z = 0; z < ZONES.length; z++) {
      if (guarded[z]) continue;
      const [x, gz] = guardianHome(z);
      h.addMob(ZONES[z].guardian as MobKind, x + 0.5, GROUND + 1, gz + 0.5);
    }
    for (let n = 0; n < NEST_COUNT; n++) {
      if (filled[n]) {
        this.nestTimers[n] = NEST_RESPAWN_MIN + Math.random() * (NEST_RESPAWN_MAX - NEST_RESPAWN_MIN);
        continue;
      }
      this.nestTimers[n] -= dt;
      if (this.nestTimers[n] > 0) continue;
      const zone = Math.floor(n / NESTS_PER_ZONE);
      const [x, z] = nestPos(n);
      const m = h.addMob(eggKind(eggIndex(zone, this.rollRarity(zone, admin))) as MobKind, x + 0.5, GROUND + 1.5, z + 0.5);
      m.eggState = 0;
      m.eggBase = -1;
      m.eggSlot = n;
      m.size = this.rollSize(admin);
      m.mutation = this.rollMutation();
    }
  }

  /** Tirage de la rareté selon la zone. ×2 chance : au-delà de « peu commun », deux fois plus souvent. */
  private rollRarity(zone: number, admin: boolean): number {
    const w = rarityWeights(zone).map((v, i) => v * (admin && i >= 2 ? 2 : 1));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
    return 0;
  }

  /** ×2 gros œuf : les tailles moyenne et grosse, deux fois plus souvent. */
  private rollSize(admin: boolean): number {
    const k = admin ? 2 : 1;
    const r = Math.random();
    if (r < SIZES[2].chance * k) return 2;
    if (r < (SIZES[2].chance + SIZES[1].chance) * k) return 1;
    return 0;
  }

  private rollMutation(): number {
    const r = Math.random();
    if (r < MUTATIONS[2].chance) return 2;
    if (r < MUTATIONS[2].chance + MUTATIONS[1].chance) return 1;
    return 0;
  }

  private toNest(m: Mob): void {
    m.eggState = 0;
    m.eggBase = -1;
    m.carrier = 0;
    this.since.delete(m.uid);
    if (m.eggSlot < 0 || m.eggSlot >= NEST_COUNT) { m.dead = true; return; }
    const [x, z] = nestPos(m.eggSlot);
    m.position.set(x + 0.5, GROUND + 1.5, z + 0.5);
  }

  private updateOwnedEgg(m: Mob, dt: number, admin: boolean): void {
    const h = this.host;
    switch (m.eggState) {
      case 0: {
        if (m.eggSlot < 0 || m.eggSlot >= NEST_COUNT) { m.dead = true; return; }
        const [x, z] = nestPos(m.eggSlot);
        m.position.set(x + 0.5, GROUND + 1.5, z + 0.5);
        return;
      }
      case 1: {
        if (!this.since.has(m.uid)) this.since.set(m.uid, Date.now());
        if (m.carrier !== h.meId) {
          // Porté par un autre (l'œuf nous a été confié en route) : il suit
          // son porteur, ou retourne au nid si celui-ci est parti.
          const p = h.playerPosOf(m.carrier);
          if (!p || !h.playerPresent(m.carrier)) { this.toNest(m); return; }
          m.position.set(p.x, p.y + 2.2, p.z);
          return;
        }
        m.position.set(h.playerPos.x, h.playerPos.y + 2.2, h.playerPos.z);
        if (h.playerDead) {
          this.toNest(m);
          h.toast('Tu as lâché l’œuf : il est retourné dans son nid.', 'warn');
          return;
        }
        if (Date.now() - (this.since.get(m.uid) ?? 0) > CARRY_TIMEOUT * 1000) {
          this.toNest(m);
          h.toast('Trop long ! L’œuf est retourné dans son nid.', 'warn');
          return;
        }
        // Touché par le gardien de sa zone : l'œuf retourne au nid.
        const zone = eggParts(m.def.egg ?? 0).zone;
        for (const g of h.mobs) {
          if (g.dead || g.def.guardian !== zone || g.airspeed < 0.5) continue;
          const d = Math.hypot(g.position.x - h.playerPos.x, g.position.z - h.playerPos.z);
          if (d < GUARD_REACH + g.def.width / 2) {
            this.toNest(m);
            h.sound('hit');
            h.toast(`Attrapé par ${ZONES[zone].guardianName} ! L’œuf retourne dans son nid.`, 'warn', 3500);
            return;
          }
        }
        const mine = this.myBase;
        const here = baseAt(h.playerPos.x, h.playerPos.z);
        if (mine >= 0 && here === mine) this.deposit(m, mine);
        else if (here >= 0) this.say('erreur', `Ce n’est pas ta base ! La tienne est la n° ${mine + 1}, sous la colonne de lumière verte : suis la flèche en haut de l’écran.`, 'warn', 4000);
        return;
      }
      case 2: {
        this.placeInBase(m);
        m.growth = Math.min(1, m.growth + (dt / this.hatchTime(m)) * (admin ? 2 : 1));
        if (m.growth >= 1) this.hatch(m);
        return;
      }
      case 4: {
        // Tombé par terre : n'importe qui peut le ramasser, sinon il rentre au nid.
        if (!this.since.has(m.uid)) this.since.set(m.uid, Date.now());
        m.position.y = GROUND + 1;
        if (Date.now() - (this.since.get(m.uid) ?? 0) > DROP_TIMEOUT * 1000) this.toNest(m);
        return;
      }
      default:
        m.dead = true;
    }
  }

  private placeInBase(m: Mob): void {
    const b = BASES[m.eggBase];
    const slot = b ? pedestals(b)[m.eggSlot] : undefined;
    if (!slot) { m.dead = true; return; }
    m.position.set(slot[0] + 0.5, GROUND + 1.5, slot[1] + 0.5);
    // Tourné vers l'entrée de la base.
    m.yaw = b.door > 0 ? 0 : Math.PI;
  }

  private updatePet(m: Mob): void {
    if (m.eggState !== 3) m.eggState = 3;
    this.placeInBase(m);
  }

  private deposit(m: Mob, base: number): void {
    const slot = this.freeSlot(base);
    if (slot < 0) {
      this.say('plein', 'Ta base est pleine : agrandis-la (accroupi + clic droit sur le totem) ou vends un familier.', 'warn', 4000);
      return;
    }
    m.eggState = 2;
    m.eggBase = base;
    m.eggSlot = slot;
    m.carrier = 0;
    m.growth = 0;
    this.since.delete(m.uid);
    this.host.sound('coin');
    const t = Math.ceil(this.hatchTime(m) / (this.adminActive ? 2 : 1));
    this.host.toast(`${capital(eggName(m))} déposé ! Il éclot dans ${duration(t)}.`, 'info', 4000);
  }

  private hatch(egg: Mob): void {
    const n = egg.def.egg ?? 0;
    const pet = this.host.addMob(petKind(n) as MobKind, egg.position.x, egg.position.y, egg.position.z);
    pet.eggState = 3;
    pet.eggBase = egg.eggBase;
    pet.eggSlot = egg.eggSlot;
    pet.size = egg.size;
    pet.mutation = egg.mutation;
    pet.growth = 1;
    egg.dead = true;
    if (egg.eggBase === this.myBase) {
      this.host.sound('coin');
      this.host.toast(`🐣 Éclosion ! ${capital(eggName(pet))} : +${fmt(this.incomeOf(pet))} pièces/s.`, 'info', 4500);
    }
  }

  // --- Gardiens -----------------------------------------------------------------------

  private updateGuardian(g: Mob, dt: number): void {
    const h = this.host;
    const zone = g.def.guardian ?? 0;
    let st = this.guards.get(g.uid);
    if (!st) { st = { mode: 'idle', t: 0, target: 0, patrol: Math.floor(Math.random() * NESTS_PER_ZONE), wait: 0 }; this.guards.set(g.uid, st); }
    // Un œuf de sa zone est emporté : le gardien réagit.
    let carrier = 0;
    for (const m of h.mobs) {
      if (!m.dead && m.def.egg !== undefined && !m.def.pet && m.eggState === 1 && eggParts(m.def.egg).zone === zone) { carrier = m.carrier; break; }
    }
    if (carrier && (st.mode === 'idle' || st.mode === 'return')) { st.mode = 'alert'; st.t = GUARD_REACT; st.target = carrier; }
    const [hx, hz] = guardianHome(zone);
    let tx = hx + 0.5, tz = hz + 0.5, speed = 0;
    switch (st.mode) {
      case 'alert':
        st.t -= dt;
        if (st.t <= 0) { st.mode = 'chase'; st.t = GUARD_CHASE; }
        break;
      case 'chase': {
        st.t -= dt;
        const p = h.playerPosOf(st.target);
        // Il abandonne au bout de 18 s, quand le voleur se réfugie dans une
        // base, ou quand l'œuf n'est plus porté par lui.
        if (!p || st.t <= 0 || carrier !== st.target || baseAt(p.x, p.z) >= 0) { st.mode = 'return'; break; }
        tx = p.x; tz = p.z;
        speed = guardianSpeed(zone);
        break;
      }
      case 'return':
        speed = guardianSpeed(zone) * 0.7;
        if (Math.hypot(g.position.x - tx, g.position.z - tz) < 1) st.mode = 'idle';
        break;
      case 'idle': {
        // Ronde tranquille d'un nid à l'autre.
        const [nx, nz] = nestPos(zone * NESTS_PER_ZONE + st.patrol);
        tx = nx + 0.5 + 2; tz = nz + 0.5;
        if (Math.hypot(g.position.x - tx, g.position.z - tz) < 0.8) {
          st.wait -= dt;
          if (st.wait <= 0) { st.patrol = (st.patrol + 1) % NESTS_PER_ZONE; st.wait = 2 + Math.random() * 3; }
        } else {
          speed = 1.4;
        }
        break;
      }
    }
    const dx = tx - g.position.x, dz = tz - g.position.z;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, speed * dt);
    if (d > 0.05 && step > 0) {
      g.position.x += (dx / d) * step;
      g.position.z += (dz / d) * step;
      g.yaw = Math.atan2(dx, dz);
    }
    g.position.y = GROUND + 1;
    g.guardSpeed = step > 0 ? speed : 0;
    // Publié aux autres joueurs : « en chasse » (c'est lui qui fait tomber l'œuf).
    g.airspeed = st.mode === 'chase' ? 1 : 0;
  }

  // --- Joueur -------------------------------------------------------------------------

  /** Œuf perdu sans le savoir (coup de batte) ; gardien aux trousses. */
  private updateCarrier(): void {
    const h = this.host;
    const c = this.carrying();
    if (this.lastCarried && !c) {
      const m = h.mobs.find((x) => x.uid === this.lastCarried);
      if (m && !m.dead && (m.eggState === 4 || (m.eggState === 1 && m.carrier !== h.meId))) h.toast('Bam ! On t’a fait tomber ton œuf !', 'warn', 3500);
    }
    this.lastCarried = c ? c.uid : null;
    this.chasedBy = null;
    if (c) {
      const zone = eggParts(c.def.egg ?? 0).zone;
      for (const g of h.mobs) {
        if (!g.dead && g.def.guardian === zone && g.airspeed > 0.5) { this.chasedBy = ZONES[zone].guardianName; break; }
      }
    }
  }

  /** Tapis roulant : on court sur place, et la vitesse monte. */
  private updateTreadmill(dt: number): void {
    const h = this.host;
    const key = h.groundKey();
    if (key !== 'conveyor' && key !== 'admin_conveyor') { this.treadZ = null; return; }
    const p = h.playerPos;
    let gain = 0;
    if (key === 'admin_conveyor') {
      if (!this.adminActive) { this.say('admintapis', 'Le tapis administratif ne s’ouvre que pendant l’Admin Abuse (le dimanche, de 16 h à 18 h).'); return; }
      gain = ADMIN_TREAD_GAIN;
    } else {
      const b = baseAt(p.x, p.z);
      if (b < 0) return;
      if (b !== this.myBase) { this.say('autretapis', 'Ce tapis est celui d’un autre joueur : entraîne-toi sur le tien !'); return; }
      gain = TREAD_LEVELS[this.tread].gain;
    }
    // Le tapis ramène le coureur d'autant qu'il avance : il court sur place.
    // On ne le retient que dans l'axe du tapis : un pas de côté, et il en sort.
    const v = h.playerVel;
    if (this.treadZ === null) this.treadZ = p.z;
    if (Math.hypot(v.x, v.z) < 1) return;
    h.movePlayer(p.x, this.treadZ);
    this.speed += gain * dt;
  }

  /** Portes de vitesse : pas assez rapide, on est repoussé hors de la zone. */
  private updateGates(): void {
    const h = this.host;
    if (h.creative) return;
    const p = h.playerPos;
    const zone = zoneAt(Math.floor(p.z), p.x);
    if (zone <= 0) return;
    const req = ZONES[zone].req;
    if (this.effectiveSpeed >= req) return;
    h.movePlayer(p.x, gateZ(zone) - 1.2);
    this.say('porte', `🚧 ${ZONES[zone].title} : il faut ${fmt(req)} de vitesse (tu as ${fmt(this.effectiveSpeed)}). Entraîne-toi sur le tapis de ta base !`, 'warn', 3500);
  }

  // --- Clics -------------------------------------------------------------------------

  /** Clic droit sur un œuf ou un familier. Vrai si le clic a servi. */
  interact(m: Mob): boolean {
    const h = this.host;
    const mine = this.myBase;
    if (m.eggState === 1) {
      if (m.carrier !== h.meId) h.toast('Cet œuf est porté par un autre joueur : fais-le tomber d’un coup (clic gauche) !', 'info', 3000);
      return true;
    }
    if (m.eggState === 2 || m.eggState === 3) {
      // Un œuf ou un familier dans une base ne se prend pas.
      if (m.eggBase !== mine) {
        const owner = this.bases[m.eggBase]?.name;
        h.toast(`${capital(eggName(m))} est dans la base ${owner ? `de ${owner}` : 'd’un autre joueur'} : on ne peut pas le prendre.`, 'warn', 3000);
        return true;
      }
      if (m.eggState === 2) {
        const left = (1 - m.growth) * this.hatchTime(m) / (this.adminActive ? 2 : 1);
        h.toast(`${capital(eggName(m))} : éclosion dans ${duration(Math.ceil(left))}.`, 'info', 3000);
        return true;
      }
      if (h.sneaking) {
        if (m.puppet) h.claim(m, 'pet-sell');
        else this.onOwned(m, 'pet-sell');
      } else {
        h.toast(`${capital(eggName(m))} : +${fmt(this.incomeOf(m))} pièces/s. Accroupi + clic droit pour le vendre ${fmt(this.sellPrice(m))} pièces.`, 'info', 3500);
      }
      return true;
    }
    // Dans un nid, ou tombé par terre : on le prend.
    if (mine < 0) { h.toast('Prends d’abord une base : clic droit sur un totem libre.', 'warn'); return true; }
    if (this.carrying()) { h.toast('Tu portes déjà un œuf : rapporte-le dans ta base.', 'warn'); return true; }
    if (this.freeSlot(mine) < 0) { h.toast('Ta base est pleine : agrandis-la au totem, ou vends un familier.', 'warn', 3500); return true; }
    if (m.puppet) h.claim(m, 'egg-take');
    else this.onOwned(m, 'egg-take');
    return true;
  }

  /** Clic gauche sur un œuf : le coup de batte fait tomber l'œuf d'un porteur. */
  hit(m: Mob): void {
    const h = this.host;
    if (m.def.pet || m.eggState !== 1 || m.carrier === h.meId) return;
    if (Date.now() < this.batReady) { this.say('batte', `Batte en recharge (${Math.ceil((this.batReady - Date.now()) / 1000)} s).`); return; }
    if (m.position.distanceTo(h.playerPos) > BAT_RANGE + 2.2) return;
    if (baseAt(m.position.x, m.position.z) >= 0) { this.say('refuge', 'Pas de coup dans une base : c’est un refuge.'); return; }
    this.batReady = Date.now() + BAT_COOLDOWN * 1000;
    h.sound('hit');
    if (m.puppet) h.claim(m, 'egg-knock');
    else this.onOwned(m, 'egg-knock');
  }

  /** La créature nous est confiée pour l'action demandée : on l'applique. */
  onOwned(m: Mob, action: string): void {
    const h = this.host;
    if (action === 'egg-take') {
      if ((m.eggState !== 0 && m.eggState !== 4) || this.carrying()) {
        if (m.eggState === 1) h.toast('Trop tard : quelqu’un d’autre l’a pris !', 'warn');
        return;
      }
      const mine = this.myBase;
      if (mine < 0 || this.freeSlot(mine) < 0) return;
      m.eggState = 1;
      m.eggBase = -1;
      m.carrier = h.meId;
      this.since.set(m.uid, Date.now());
      h.sound('click');
      const zone = eggParts(m.def.egg ?? 0).zone;
      h.toast(`${capital(eggName(m))} pris ! Cours le déposer dans ta base — attention à ${ZONES[zone].guardianName} !`, 'info', 4000);
    } else if (action === 'egg-knock') {
      if (m.eggState !== 1 || m.carrier === h.meId) return;
      m.eggState = 4;
      m.carrier = 0;
      m.position.y = GROUND + 1;
      this.since.set(m.uid, Date.now());
      h.toast('Bam ! L’œuf est tombé : ramasse-le vite (clic droit) !', 'info', 3000);
    } else if (action === 'pet-sell') {
      if (m.eggState !== 3 || m.eggBase !== this.myBase) return;
      const v = this.sellPrice(m);
      this.coins += v;
      m.dead = true;
      h.sound('coin');
      h.toast(`Familier vendu ${fmt(v)} pièces.`);
    }
    // « egg-keep » : l'œuf que l'on porte nous revient, rien d'autre à faire.
  }

  /** Clic droit sur un bloc du mode. Vrai si le clic a servi. */
  useBlock(key: string, x: number, z: number): boolean {
    const h = this.host;
    if (key === 'base_totem') {
      const i = BASES.findIndex((b) => { const [tx, tz] = totemPos(b); return tx === x && tz === z; });
      if (i < 0) return false;
      const cur = h.online ? this.bases[i] : (i === 0 ? { name: cleanName(h.meName), lock: 0 } : null);
      if (!h.online && i !== 0) { h.toast('En solo, ta base est la première (la plus à l’ouest, côté couloir). Ouvre la partie aux amis pour jouer à plusieurs !'); return true; }
      if (cur && cur.name !== cleanName(h.meName)) { h.toast(`Cette base appartient à ${cur.name}.`, 'warn'); return true; }
      if (!cur) { h.sendBase(i, 'claim'); h.toast(`Base ${i + 1} : elle est à toi !`); return true; }
      if (h.sneaking) this.upgradeBase();
      else {
        const next = BASE_LEVELS[this.baseLevel + 1];
        h.toast(`🏠 Base niveau ${this.baseLevel + 1} : ${this.slots} emplacements.${next ? ` Accroupi + clic droit : ${next.slots} emplacements pour ${fmt(next.cost)} pièces.` : ' Niveau maximum !'}`, 'info', 4000);
      }
      return true;
    }
    if (key === 'conveyor') {
      const i = baseAt(x + 0.5, z + 0.5);
      if (i < 0 || i !== this.myBase) return false;
      if (h.sneaking) this.upgradeTread();
      else {
        const next = TREAD_LEVELS[this.tread + 1];
        h.toast(`🏃 Tapis niveau ${this.tread + 1} : +${fmt(TREAD_LEVELS[this.tread].gain)} de vitesse par seconde de course.${next ? ` Accroupi + clic droit : +${fmt(next.gain)}/s pour ${fmt(next.cost)} pièces.` : ' Niveau maximum !'}`, 'info', 4500);
      }
      return true;
    }
    return false;
  }

  private upgradeBase(): void {
    const next = BASE_LEVELS[this.baseLevel + 1];
    if (!next) { this.host.toast('Ta base est déjà au niveau maximum.'); return; }
    if (this.coins < next.cost) { this.host.toast(`Il te manque ${fmt(next.cost - this.coins)} pièces.`, 'warn'); return; }
    this.coins -= next.cost;
    this.baseLevel++;
    this.host.sound('coin');
    this.host.toast(`🏠 Base agrandie : ${this.slots} emplacements !`);
  }

  private upgradeTread(): void {
    const next = TREAD_LEVELS[this.tread + 1];
    if (!next) { this.host.toast('Ton tapis est déjà au niveau maximum.'); return; }
    if (this.coins < next.cost) { this.host.toast(`Il te manque ${fmt(next.cost - this.coins)} pièces.`, 'warn'); return; }
    this.coins -= next.cost;
    this.tread++;
    this.host.sound('coin');
    this.host.toast(`🏃 Tapis amélioré : +${fmt(next.gain)} de vitesse par seconde !`);
  }

  private autoClaim(): void {
    // La base n'est à nous qu'une fois le serveur d'accord : il renvoie la
    // liste à jour, qu'il ait accepté ou non.
    if (Date.now() - this.claimAt < 3000) return;
    this.claimAt = Date.now();
    const i = this.bases.findIndex((b) => b === null);
    if (i < 0) return;
    this.host.sendBase(i, 'claim');
  }

  // --- Admin ----------------------------------------------------------------------------

  /** Déclenche (ou arrête) l'Admin Abuse pour `minutes`. */
  startAdmin(minutes: number): void {
    this.adminUntil = minutes > 0 ? Date.now() + minutes * 60_000 : 0;
    if (this.host.online) this.host.sendAdmin(this.adminUntil);
  }

  /** Description de ce que l'on vise. */
  describe(m: Mob): string {
    if (m.def.guardian !== undefined) return `⚠ ${m.def.name}, gardien de la zone ${ZONES[m.def.guardian].title}`;
    if (m.def.egg === undefined) return '';
    const name = eggName(m);
    switch (m.eggState) {
      case 0: return `🥚 ${name} · clic droit pour le prendre`;
      case 1: return `🥚 ${name} · porté`;
      case 2: return `🥚 ${name} · éclosion ${Math.round(m.growth * 100)} %`;
      case 3: return `🐾 ${name} · +${fmt(this.incomeOf(m))}/s`;
      default: return `🥚 ${name} · tombé par terre !`;
    }
  }

  /** Flèche vers l'entrée de sa base, dans le sens où l'on regarde. */
  wayHome(): string | null {
    const b = BASES[this.myBase];
    if (!b) return null;
    const p = this.host.playerPos;
    const door = entrance(b);
    const tx = (door.x0 + door.x1) / 2 + 0.5, tz = door.z + 0.5 + b.door * 2;
    const inside = baseAt(p.x, p.z) === this.myBase;
    if (inside) return null;
    const dx = tx - p.x, dz = tz - p.z;
    const dist = Math.hypot(dx, dz);
    // Angle de la cible par rapport au regard (sens horaire, vu de dessus).
    const yaw = this.host.playerYaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const ang = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
    const arrows = ['⬆️', '↗️', '➡️', '↘️', '⬇️', '↙️', '⬅️', '↖️'];
    const i = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
    return `🏠 Ta base (n° ${this.myBase + 1}) : ${arrows[i]} ${Math.round(dist)} blocs`;
  }

  /** Lignes du bandeau : pièces, vitesse, base, objectif, Admin Abuse. */
  hudText(): string {
    const lines = [`💰 ${fmt(this.coins)} pièces  ·  +${fmt(this.income)}/s`];
    const mine = this.myBase;
    const used = mine >= 0 ? this.taken(mine).size : 0;
    lines.push(`⚡ Vitesse ${fmt(this.effectiveSpeed)}  ·  🏠 ${mine >= 0 ? `Base ${used}/${this.slots}` : 'pas de base'}  ·  📖 ${this.discovered.size}/${SPECIES}`);
    const carried = this.carrying();
    if (carried) {
      const left = Math.max(0, CARRY_TIMEOUT - (Date.now() - (this.since.get(carried.uid) ?? Date.now())) / 1000);
      lines.push(`🥚 ${capital(eggName(carried))} : ramène-le à ta base ! (${Math.ceil(left)} s)`);
      const way = this.wayHome();
      if (way) lines.push(way);
      if (this.chasedBy) lines.push(`⚠ ${capital(this.chasedBy)} te poursuit !`);
    } else if (mine < 0) {
      lines.push('Objectif : prends une base (clic droit sur un totem libre)');
    } else if (used === 0 && this.discovered.size === 0) {
      lines.push('Objectif : va au nord, dans la Forêt, et prends un œuf dans un nid');
    } else {
      const next = ZONES.find((z) => z.req > this.effectiveSpeed);
      if (next) lines.push(`Prochaine zone : ${next.title} (${fmt(next.req)} de vitesse) — entraîne-toi sur ton tapis`);
    }
    if (this.adminActive) {
      const fin = this.adminUntil > Date.now() ? this.adminUntil : todayAt18();
      lines.push(`⚡ ADMIN ABUSE (${Math.ceil((fin - Date.now()) / 60_000)} min) : ×2 chance · ×2 vitesse · ×2 argent · ×2 gros œuf · ×2 croissance · tapis admin`);
    }
    return lines.join('\n');
  }
}

function todayAt18(): number {
  const d = new Date();
  d.setHours(18, 0, 0, 0);
  return d.getTime();
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function duration(s: number): string {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** Nombre lisible : 12 345, 1,2 M, 3,4 Md. */
export function fmt(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.', ',')} Md`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} M`;
  return Math.floor(n).toLocaleString('fr-FR');
}
