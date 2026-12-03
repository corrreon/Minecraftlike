/**
 * Mode « Vole un œuf » : la règle du jeu.
 *
 * - Chaque zone du tapis fait naître ses œufs, en neuf raretés : commun, peu
 *   commun, rare, épique, légendaire, mythique, secret, éternel, divin.
 * - On attrape un œuf sur le tapis (clic droit, contre des pièces), on le
 *   rapporte dans son enclos, où il se pose de lui-même sur un socle libre.
 * - Sur son socle, l'œuf grandit et rapporte des pièces chaque seconde. Un œuf
 *   posé dans un enclos ne se prend plus : seul son propriétaire peut le vendre.
 * - Admin Abuse : tous les dimanches de 16 h à 18 h (ou à la demande de
 *   l'administrateur), boosters ×2 et tapis administratif.
 *
 * Cette classe ne connaît du jeu que ce que lui passe `EggHost`.
 */

import { Vector3 } from 'three';
import type { Mob, MobKind } from '../entities/Entities';
import type { BaseInfo } from '../net/Multiplayer';
import {
  ADMIN_BELT_X, BASES, BELT_X, BELT_Z0, BELT_Z1, GROUND, RARITIES, ZONES, ZONE_LEN,
  baseAt, eggIndex, eggKind, eggParts, pedestals, totemPos, zoneMult, type EggZone, type Rarity,
} from './layout';

export interface EggHost {
  readonly mobs: Mob[];
  readonly playerPos: Vector3;
  readonly sneaking: boolean;
  /** Notre identifiant dans la partie (1 en solo). */
  readonly meId: number;
  /** Pseudo : c'est lui qui désigne le propriétaire d'un enclos. */
  readonly meName: string;
  readonly online: boolean;
  /** Ce client fait naître les œufs du tapis (un seul joueur à la fois). */
  isSpawner(): boolean;
  /** Joueurs présents (pour reconnaître un porteur disparu). */
  playerPresent(id: number): boolean;
  addMob(kind: MobKind, x: number, y: number, z: number): Mob;
  /** Demande au serveur une créature d'un autre joueur, puis `onOwned`. */
  claim(m: Mob, action: string): void;
  toast(text: string, kind?: 'info' | 'warn' | 'error', ms?: number): void;
  sound(kind: 'click' | 'coin' | 'alarm'): void;
  sendBase(index: number, op: 'claim'): void;
  sendAdmin(until: number): void;
}

/** Vitesse des tapis, en blocs par seconde. */
const BELT_SPEED = 2.4;
const ADMIN_BELT_SPEED = 3.2;
/** Un œuf du tapis naît toutes les N secondes. */
const SPAWN_EVERY = 1.6;
const ADMIN_SPAWN_EVERY = 2.2;
/** Croissance complète en trois minutes. */
const GROW_TIME = 180;
const MAX_BELT_EGGS = 45;
/** Prix et revenu d'un œuf commun de la première zone. */
const BASE_PRICE = 10;
const BASE_INCOME = 1;

export function eggZone(m: Mob): EggZone {
  return ZONES[eggParts(m.def.egg ?? 0).zone];
}

export function eggRarity(m: Mob): Rarity {
  return RARITIES[eggParts(m.def.egg ?? 0).rarity];
}

/** Nom complet : « œuf légendaire du volcan ». */
export function eggName(m: Mob): string {
  return `œuf ${eggRarity(m).name} ${eggZone(m).name}${m.giant ? ' GÉANT' : ''}`;
}

/** Admin Abuse programmé : le dimanche, de 16 h à 18 h (heure de l'appareil). */
export function scheduledAdminAbuse(now = new Date()): boolean {
  return now.getDay() === 0 && now.getHours() >= 16 && now.getHours() < 18;
}

/** Même nettoyage du pseudo que le serveur, pour s'y reconnaître. */
export function cleanName(s: string): string {
  return s.replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 16) || 'Joueur';
}

export class EggGame {
  coins = 0;
  bases: BaseInfo[] = Array.from({ length: BASES.length }, () => null);
  /** Admin Abuse déclenché à la main, jusqu'à cette date (ms). */
  adminUntil = 0;
  private spawnTimer = 0;
  private adminTimer = 0;
  private incomeRate = 0;
  private warned = new Set<string>();
  private wasAdmin = false;
  /** Dernière demande d'enclos : on n'insiste pas à chaque image. */
  private claimAt = 0;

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

  /** Revenu par seconde de tout l'enclos. */
  get income(): number {
    return this.incomeRate;
  }

  carrying(): Mob | null {
    for (const m of this.host.mobs) {
      if (m.def.egg !== undefined && !m.dead && m.eggState === 1 && m.carrier === this.host.meId) return m;
    }
    return null;
  }

  private value(m: Mob): number {
    const { zone, rarity } = eggParts(m.def.egg ?? 0);
    return zoneMult(zone) * RARITIES[rarity].mult;
  }

  price(m: Mob): number {
    return Math.round(BASE_PRICE * this.value(m) * (m.giant ? 2 : 1));
  }

  incomeOf(m: Mob): number {
    return BASE_INCOME * this.value(m) * (1 + m.growth * 2) * (m.giant ? 3 : 1) * (this.adminActive ? 2 : 1);
  }

  sellPrice(m: Mob): number {
    return Math.round(BASE_PRICE * this.value(m) * 0.6 * (1 + m.growth) * (m.giant ? 2 : 1));
  }

  /** Socles occupés d'un enclos, par numéro. */
  private taken(base: number): Set<number> {
    const out = new Set<number>();
    for (const m of this.host.mobs) {
      if (m.def.egg !== undefined && !m.dead && m.eggState === 2 && m.eggBase === base) out.add(m.eggSlot);
    }
    return out;
  }

  // --- Boucle -------------------------------------------------------------------------

  update(dt: number): void {
    const h = this.host;
    const admin = this.adminActive;
    if (admin !== this.wasAdmin) {
      this.wasAdmin = admin;
      h.toast(admin ? '⚡ ADMIN ABUSE ! Boosters ×2 et tapis administratif ouvert !' : 'Fin de l’Admin Abuse.', admin ? 'warn' : 'info', 6000);
      if (admin) h.sound('alarm');
    }
    if (h.online && this.myBase < 0 && this.bases.some((b) => b === null)) this.autoClaim();

    // Naissance des œufs : un seul joueur s'en charge.
    if (h.isSpawner()) {
      this.spawnTimer -= dt;
      const onBelt = h.mobs.filter((m) => m.def.egg !== undefined && !m.dead && m.eggState === 0).length;
      if (this.spawnTimer <= 0 && onBelt < MAX_BELT_EGGS) {
        this.spawnTimer = SPAWN_EVERY;
        // Chaque zone fait naître ses œufs, de n'importe quelle rareté.
        this.spawnEgg(Math.floor(Math.random() * ZONES.length), this.rollRarity(admin, 0), BELT_X, admin);
      }
      if (admin) {
        this.adminTimer -= dt;
        if (this.adminTimer <= 0 && onBelt < MAX_BELT_EGGS) {
          this.adminTimer = ADMIN_SPAWN_EVERY;
          // Le tapis administratif ne porte que du légendaire et au-delà.
          this.spawnEgg(Math.floor(Math.random() * ZONES.length), this.rollRarity(admin, 4), ADMIN_BELT_X, admin);
        }
      }
    }

    const myBase = this.myBase;
    let rate = 0;
    for (const m of h.mobs) {
      if (m.def.egg === undefined || m.dead) continue;
      // Revenu : chaque joueur compte les œufs posés chez lui, quel que soit
      // le client qui les fait vivre.
      if (m.eggState === 2 && m.eggBase === myBase && myBase >= 0) rate += this.incomeOf(m);
      if (!m.puppet) this.updateOwnedEgg(m, dt, admin);
    }
    this.incomeRate = rate;
    this.coins += rate * dt;
  }

  private updateOwnedEgg(m: Mob, dt: number, admin: boolean): void {
    const h = this.host;
    if (m.eggState === 0) {
      const adminBelt = Math.abs(m.position.x - (ADMIN_BELT_X + 0.5)) < 0.6;
      m.position.z += (adminBelt ? ADMIN_BELT_SPEED : BELT_SPEED) * dt;
      m.position.y = GROUND + 1;
      if (m.position.z > BELT_Z1 + 0.5) m.dead = true;
      return;
    }
    if (m.eggState === 1) {
      // Porteur parti sans rentrer : l'œuf est perdu.
      if (m.carrier !== h.meId) {
        if (!h.playerPresent(m.carrier)) m.dead = true;
        return;
      }
      m.position.set(h.playerPos.x, h.playerPos.y + 2.2, h.playerPos.z);
      const mine = this.myBase;
      if (mine >= 0 && baseAt(h.playerPos.x, h.playerPos.z) === mine) this.putOnPedestal(m, mine);
      return;
    }
    // Sur son socle : il grandit, posé sur le dessus.
    const b = BASES[m.eggBase];
    const slot = b ? pedestals(b)[m.eggSlot] : undefined;
    if (slot) m.position.set(slot[0] + 0.5, GROUND + 1.5, slot[1] + 0.5);
    m.growth = Math.min(1, m.growth + (dt / GROW_TIME) * (admin ? 2 : 1));
  }

  private putOnPedestal(m: Mob, base: number): void {
    const taken = this.taken(base);
    const slot = pedestals(BASES[base]).findIndex((_, i) => !taken.has(i));
    if (slot < 0) {
      if (!this.warned.has(`plein-${m.uid}`)) {
        this.warned.add(`plein-${m.uid}`);
        this.host.toast('Ton enclos est plein : vends un œuf (accroupi + clic droit dessus).', 'warn', 4000);
      }
      return;
    }
    m.eggState = 2;
    m.eggBase = base;
    m.eggSlot = slot;
    m.carrier = 0;
    this.host.sound('coin');
    this.host.toast(`${capital(eggName(m))} posé : il rapporte ${fmt(this.incomeOf(m))} pièces/s.`);
  }

  /** Tirage de la rareté. ×2 chance : à partir de « rare », deux fois plus souvent. */
  private rollRarity(admin: boolean, min: number): number {
    const w = RARITIES.map((r, i) => (i < min ? 0 : r.weight * (admin && i >= 2 ? 2 : 1)));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
    return min;
  }

  private spawnEgg(zone: number, rarity: number, beltX: number, admin: boolean): void {
    // Sur le tapis principal, l'œuf naît dans sa zone ; le tapis administratif
    // part du début.
    const z = beltX === BELT_X ? BELT_Z0 + zone * ZONE_LEN + 0.5 : BELT_Z0 + 0.5;
    const m = this.host.addMob(eggKind(eggIndex(zone, rarity)) as MobKind, beltX + 0.5, GROUND + 1, z);
    m.eggState = 0;
    // ×2 gros œuf pendant l'Admin Abuse.
    m.giant = Math.random() < (admin ? 0.14 : 0.07);
  }

  // --- Clics droits -------------------------------------------------------------------

  /** Clic droit sur un œuf. Vrai si le clic a servi. */
  interact(m: Mob): boolean {
    const h = this.host;
    const mine = this.myBase;
    if (m.eggState === 1) return true;
    if (m.eggState === 2) {
      // Un œuf posé dans un enclos ne se prend pas : seul son propriétaire peut le vendre.
      if (m.eggBase !== mine) {
        const owner = this.bases[m.eggBase]?.name;
        h.toast(`Cet œuf est dans l’enclos ${owner ? `de ${owner}` : 'd’un autre joueur'} : on ne peut pas le prendre.`, 'warn', 2500);
        return true;
      }
      if (h.sneaking) {
        if (m.puppet) h.claim(m, 'egg-sell');
        else this.onOwned(m, 'egg-sell');
      } else {
        h.toast(`${capital(eggName(m))} : +${fmt(this.incomeOf(m))}/s, croissance ${Math.round(m.growth * 100)} %. Accroupi + clic droit pour le vendre ${fmt(this.sellPrice(m))}.`, 'info', 3500);
      }
      return true;
    }
    // Sur le tapis : on l'attrape, contre des pièces.
    if (mine < 0) { h.toast('Prends d’abord un enclos : clic droit sur un totem libre.', 'warn'); return true; }
    if (this.carrying()) { h.toast('Tu portes déjà un œuf : rapporte-le dans ton enclos.', 'warn'); return true; }
    const p = this.price(m);
    if (this.coins < p) { h.toast(`${capital(eggName(m))} : ${fmt(p)} pièces. Il t’en manque ${fmt(p - this.coins)}.`, 'warn', 2500); return true; }
    if (m.puppet) h.claim(m, 'egg-buy');
    else this.onOwned(m, 'egg-buy');
    return true;
  }

  /** La créature nous est confiée pour l'action demandée : on l'applique. */
  onOwned(m: Mob, action: string): void {
    const h = this.host;
    if (action === 'egg-buy') {
      const p = this.price(m);
      if (m.eggState !== 0 || this.coins < p || this.carrying()) return;
      this.coins -= p;
      m.eggState = 1;
      m.eggBase = -1;
      m.carrier = h.meId;
      h.sound('coin');
      h.toast(`${capital(eggName(m))} attrapé ! Rapporte-le dans ton enclos.`);
    } else if (action === 'egg-sell') {
      if (m.eggState !== 2 || m.eggBase !== this.myBase) return;
      const v = this.sellPrice(m);
      this.coins += v;
      m.dead = true;
      h.sound('coin');
      h.toast(`Œuf vendu ${fmt(v)} pièces.`);
    }
  }

  /** Clic droit sur un bloc du mode. Vrai si le clic a servi. */
  useBlock(key: string, x: number, z: number): boolean {
    const h = this.host;
    if (key !== 'base_totem') return false;
    const i = BASES.findIndex((b) => { const [tx, tz] = totemPos(b); return tx === x && tz === z; });
    if (i < 0) return false;
    if (!h.online) { h.toast('En solo, l’enclos 1 est à toi. Ouvre la partie aux amis pour jouer à plusieurs !'); return true; }
    const cur = this.bases[i];
    if (cur && cur.name !== cleanName(h.meName)) { h.toast(`Cet enclos appartient à ${cur.name}.`, 'warn'); return true; }
    h.sendBase(i, 'claim');
    h.toast(`Enclos ${i + 1} : il est à toi !`);
    return true;
  }

  private autoClaim(): void {
    // L'enclos n'est à nous qu'une fois le serveur d'accord : il renvoie la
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

  /** Lignes du bandeau : pièces, revenu, enclos, et l'Admin Abuse en cours. */
  hudText(): string {
    const lines = [`💰 ${fmt(this.coins)} pièces  ·  +${fmt(this.income)}/s`];
    const mine = this.myBase;
    lines.push(mine >= 0 ? `🏠 Enclos ${mine + 1}` : '🏠 Pas d’enclos : clic droit sur un totem libre');
    const carried = this.carrying();
    if (carried) lines.push(`🥚 Tu portes : ${eggName(carried)}`);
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

/** Nombre lisible : 12 345, 1,2 M, 3,4 Md. */
export function fmt(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.', ',')} Md`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} M`;
  return Math.floor(n).toLocaleString('fr-FR');
}
