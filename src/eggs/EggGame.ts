/**
 * Mode « Vole un œuf » : la règle du jeu.
 *
 * - Les œufs naissent dans leur zone et défilent sur le tapis roulant. On les
 *   achète au passage (clic droit), on les rapporte dans sa base, où ils se
 *   posent d'eux-mêmes sur un socle libre.
 * - Sur son socle, un œuf grandit et rapporte des pièces chaque seconde.
 * - Les autres joueurs peuvent voler les œufs d'une base non verrouillée. Le
 *   voleur doit rentrer chez lui : si le propriétaire le rattrape, l'œuf
 *   revient à sa place.
 * - Le bouton de verrou ferme la base une minute derrière une barrière laser.
 * - Admin Abuse : tous les dimanches de 16 h à 18 h (ou à la demande de
 *   l'administrateur), boosters ×2 et tapis administratif.
 *
 * Cette classe ne connaît du jeu que ce que lui passe `EggHost`.
 */

import { Vector3 } from 'three';
import type { Mob, MobKind } from '../entities/Entities';
import type { BaseInfo } from '../net/Multiplayer';
import {
  ADMIN_BELT_X, BASES, BELT_X, BELT_Z0, BELT_Z1, GROUND, RAINBOW_EGG, ZONES, ZONE_LEN,
  baseAt, entrance, lockPos, pedestals, totemPos, type EggZone,
} from './layout';

export interface EggHost {
  readonly mobs: Mob[];
  readonly playerPos: Vector3;
  readonly sneaking: boolean;
  /** Notre identifiant dans la partie (1 en solo). */
  readonly meId: number;
  /** Pseudo : c'est lui qui désigne le propriétaire d'une base. */
  readonly meName: string;
  readonly online: boolean;
  /** Ce client fait naître les œufs du tapis (un seul joueur à la fois). */
  isSpawner(): boolean;
  /** Joueurs présents (pour reconnaître un porteur disparu). */
  playerPresent(id: number): boolean;
  playerName(id: number): string;
  addMob(kind: MobKind, x: number, y: number, z: number): Mob;
  /** Demande au serveur une créature d'un autre joueur, puis `onOwned`. */
  claim(m: Mob, action: string): void;
  setBlock(x: number, y: number, z: number, id: number): void;
  getBlock(x: number, y: number, z: number): number;
  blockId(key: string): number;
  toast(text: string, kind?: 'info' | 'warn' | 'error', ms?: number): void;
  sound(kind: 'click' | 'coin' | 'alarm'): void;
  sendBase(index: number, op: 'claim' | 'lock', until?: number): void;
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
/** Durée d'un verrouillage de base. */
const LOCK_TIME = 60_000;
/** Distance à laquelle le propriétaire rattrape son voleur. */
const CATCH_RANGE = 2.6;
const MAX_BELT_EGGS = 45;

export function eggZone(m: Mob): EggZone {
  const t = m.def.egg ?? 0;
  return t >= ZONES.length ? RAINBOW_EGG : ZONES[t];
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
  /** Vols déjà signalés, pour n'avertir qu'une fois. */
  private warned = new Set<string>();
  private wasAdmin = false;
  /** Dernière demande de base : on n'insiste pas à chaque image. */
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

  /** Revenu par seconde de toute la base. */
  get income(): number {
    return this.incomeRate;
  }

  carrying(): Mob | null {
    for (const m of this.host.mobs) {
      if (m.def.egg !== undefined && !m.dead && m.eggState === 1 && m.carrier === this.host.meId) return m;
    }
    return null;
  }

  price(m: Mob): number {
    return Math.round(eggZone(m).price * (m.giant ? 2 : 1));
  }

  incomeOf(m: Mob): number {
    return eggZone(m).income * (1 + m.growth * 2) * (m.giant ? 3 : 1) * (this.adminActive ? 2 : 1);
  }

  sellPrice(m: Mob): number {
    return Math.round(eggZone(m).price * 0.6 * (1 + m.growth) * (m.giant ? 2 : 1));
  }

  isLocked(base: number): boolean {
    return (this.bases[base]?.lock ?? 0) > Date.now();
  }

  /** Socles occupés d'une base, par numéro. */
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
        this.spawnEgg(this.rollTier(admin), BELT_X, admin);
      }
      if (admin) {
        this.adminTimer -= dt;
        if (this.adminTimer <= 0 && onBelt < MAX_BELT_EGGS) {
          this.adminTimer = ADMIN_SPAWN_EVERY;
          // Le tapis administratif ne porte que du rare, et l'œuf arc-en-ciel.
          const tier = Math.random() < 0.18 ? ZONES.length : 5 + Math.floor(Math.random() * 4);
          this.spawnEgg(tier, ADMIN_BELT_X, true);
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

      if (m.puppet) {
        // Un œuf de notre base emporté par un autre : on prévient, et on le
        // reprend si l'on rattrape le voleur.
        if (m.eggState === 1 && m.eggBase === myBase && myBase >= 0 && m.carrier !== h.meId) {
          if (!this.warned.has(m.uid)) {
            this.warned.add(m.uid);
            h.toast(`⚠ ${h.playerName(m.carrier)} vole ton œuf ${eggZone(m).name} ! Rattrape-le !`, 'warn', 5000);
            h.sound('alarm');
          }
          if (m.position.distanceTo(h.playerPos) < CATCH_RANGE + 2.2) h.claim(m, 'egg-recover');
        }
        continue;
      }
      this.updateOwnedEgg(m, dt, admin);
    }
    this.incomeRate = rate;
    this.coins += rate * dt;

    // Verrou expiré : on retire la barrière laser de sa base.
    if (myBase >= 0 && !this.isLocked(myBase)) this.setLasers(myBase, false);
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
      if (m.carrier !== h.meId) {
        // Porteur parti : un œuf volé rentre chez lui, un œuf acheté disparaît.
        if (!h.playerPresent(m.carrier)) this.returnHome(m);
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
        this.host.toast('Ta base est pleine : vends un œuf (accroupi + clic droit dessus).', 'warn', 4000);
      }
      return;
    }
    const stolen = m.eggBase >= 0 && m.eggBase !== base;
    m.eggState = 2;
    m.eggBase = base;
    m.eggSlot = slot;
    m.carrier = 0;
    this.host.sound('coin');
    this.host.toast(stolen ? `Œuf ${eggZone(m).name} volé avec succès ! 😈` : `Œuf ${eggZone(m).name} posé : il rapporte ${Math.round(this.incomeOf(m))} pièces/s.`);
  }

  /** Remet un œuf sur son socle d'origine, ou le fait disparaître. */
  private returnHome(m: Mob): void {
    const taken = this.taken(m.eggBase);
    if (m.eggBase >= 0 && m.eggSlot >= 0 && !taken.has(m.eggSlot)) {
      m.eggState = 2;
      m.carrier = 0;
    } else {
      m.dead = true;
    }
  }

  private rollTier(admin: boolean): number {
    // ×2 chance : les œufs rares (désert et au-delà) sortent deux fois plus.
    const w = ZONES.map((z, i) => z.weight * (admin && i >= 2 ? 2 : 1));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
    return 0;
  }

  private spawnEgg(tier: number, beltX: number, admin: boolean): void {
    const zone = tier >= ZONES.length ? RAINBOW_EGG : ZONES[tier];
    // Chaque œuf naît dans sa zone ; ceux du tapis administratif partent du début.
    const z = beltX === BELT_X ? BELT_Z0 + Math.min(tier, ZONES.length - 1) * ZONE_LEN + 0.5 : BELT_Z0 + 0.5;
    const m = this.host.addMob(`egg_${zone.key}`, beltX + 0.5, GROUND + 1, z);
    m.eggState = 0;
    // ×2 gros œuf pendant l'Admin Abuse.
    m.giant = Math.random() < (admin ? 0.14 : 0.07);
  }

  // --- Clics droits -------------------------------------------------------------------

  /** Clic droit sur un œuf. Vrai si le clic a servi. */
  interact(m: Mob): boolean {
    const h = this.host;
    const z = eggZone(m);
    const mine = this.myBase;
    if (m.eggState === 1) return true;
    if (mine < 0) { h.toast('Prends d’abord une base : clic droit sur un totem libre.', 'warn'); return true; }
    if (m.eggState === 0) {
      if (this.carrying()) { h.toast('Tu portes déjà un œuf : rapporte-le dans ta base.', 'warn'); return true; }
      const p = this.price(m);
      if (this.coins < p) { h.toast(`Œuf ${z.name}${m.giant ? ' GÉANT' : ''} : ${fmt(p)} pièces. Il t’en manque ${fmt(p - this.coins)}.`, 'warn', 2500); return true; }
      if (m.puppet) h.claim(m, 'egg-buy');
      else this.onOwned(m, 'egg-buy');
      return true;
    }
    // Sur un socle.
    if (m.eggBase === mine) {
      if (h.sneaking) {
        if (m.puppet) h.claim(m, 'egg-sell');
        else this.onOwned(m, 'egg-sell');
      } else {
        h.toast(`Œuf ${z.name}${m.giant ? ' GÉANT' : ''} : +${fmt(this.incomeOf(m))}/s, croissance ${Math.round(m.growth * 100)} %. Accroupi + clic droit pour le vendre ${fmt(this.sellPrice(m))}.`, 'info', 3500);
      }
      return true;
    }
    if (this.isLocked(m.eggBase)) { h.toast('Base verrouillée : barrière laser ! Reviens plus tard.', 'warn'); return true; }
    if (this.carrying()) { h.toast('Tu portes déjà un œuf.', 'warn'); return true; }
    if (m.puppet) h.claim(m, 'egg-steal');
    else this.onOwned(m, 'egg-steal');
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
      h.toast(`Œuf ${eggZone(m).name} acheté ! Rapporte-le dans ta base.`);
    } else if (action === 'egg-steal') {
      if (m.eggState !== 2 || m.eggBase === this.myBase || this.isLocked(m.eggBase)) return;
      m.eggState = 1;
      m.carrier = h.meId;
      h.sound('alarm');
      h.toast('Vite, cours jusqu’à ta base avant qu’on te rattrape !', 'warn', 3500);
    } else if (action === 'egg-recover') {
      if (m.eggState !== 1 || m.carrier === h.meId) return;
      this.returnHome(m);
      h.sound('coin');
      h.toast('Voleur rattrapé : ton œuf est de retour !');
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
    if (key === 'base_totem') {
      const i = BASES.findIndex((b) => { const [tx, tz] = totemPos(b); return tx === x && tz === z; });
      if (i < 0) return false;
      if (!h.online) { h.toast('En solo, la base 1 est à toi. Ouvre la partie aux amis pour jouer à plusieurs !'); return true; }
      const cur = this.bases[i];
      if (cur && cur.name !== cleanName(h.meName)) { h.toast(`Cette base appartient à ${cur.name}.`, 'warn'); return true; }
      h.sendBase(i, 'claim');
      h.toast(`Base ${i + 1} : elle est à toi !`);
      return true;
    }
    if (key === 'base_lock') {
      const i = BASES.findIndex((b) => { const [lx, lz] = lockPos(b); return lx === x && lz === z; });
      if (i < 0) return false;
      if (i !== this.myBase) { h.toast('Ce n’est pas ta base.', 'warn'); return true; }
      if (this.isLocked(i)) { h.toast(`Déjà verrouillée (encore ${Math.ceil(((this.bases[i]?.lock ?? 0) - Date.now()) / 1000)} s).`); return true; }
      const until = Date.now() + LOCK_TIME;
      if (h.online) h.sendBase(i, 'lock', until);
      this.bases[i] = { name: this.bases[i]?.name ?? cleanName(h.meName), lock: until };
      this.setLasers(i, true);
      h.sound('alarm');
      h.toast('🔒 Base verrouillée pendant une minute.');
      return true;
    }
    return false;
  }

  private setLasers(base: number, on: boolean): void {
    const h = this.host;
    const d = entrance(BASES[base]);
    const laser = h.blockId('laser');
    for (let z = d.z0; z <= d.z1; z++) {
      for (let y = GROUND + 1; y <= GROUND + 2; y++) {
        const cur = h.getBlock(d.x, y, z);
        if (on && cur === 0) h.setBlock(d.x, y, z, laser);
        else if (!on && cur === laser) h.setBlock(d.x, y, z, 0);
      }
    }
  }

  private autoClaim(): void {
    // La base n'est à nous qu'une fois le serveur d'accord : il renvoie la
    // liste à jour, qu'il ait accepté ou non.
    if (Date.now() - this.claimAt < 3000) return;
    this.claimAt = Date.now();
    const i = this.bases.findIndex((b) => b === null);
    if (i < 0) return;
    this.host.sendBase(i, 'claim');
    this.host.toast(`Ta base : la n° ${i + 1}. Achète des œufs sur le tapis et rapporte-les !`, 'info', 5000);
  }

  // --- Admin ----------------------------------------------------------------------------

  /** Déclenche (ou arrête) l'Admin Abuse pour `minutes`. */
  startAdmin(minutes: number): void {
    this.adminUntil = minutes > 0 ? Date.now() + minutes * 60_000 : 0;
    if (this.host.online) this.host.sendAdmin(this.adminUntil);
  }

  /** Ligne du bandeau : pièces, revenu, base, et l'Admin Abuse en cours. */
  hudText(): string {
    const lines = [`💰 ${fmt(this.coins)} pièces  ·  +${fmt(this.income)}/s`];
    const mine = this.myBase;
    lines.push(mine >= 0 ? `🏠 Base ${mine + 1}${this.isLocked(mine) ? ' · 🔒' : ''}` : '🏠 Pas de base : clic droit sur un totem');
    const carried = this.carrying();
    if (carried) lines.push(`🥚 Tu portes : œuf ${eggZone(carried).name}`);
    if (this.adminActive) {
      const fin = this.adminUntil > Date.now() ? this.adminUntil : nextSundayEnd();
      lines.push(`⚡ ADMIN ABUSE (${Math.ceil((fin - Date.now()) / 60_000)} min) : ×2 chance · ×2 vitesse · ×2 argent · ×2 gros œuf · ×2 croissance · tapis admin`);
    }
    return lines.join('\n');
  }
}

function nextSundayEnd(): number {
  const d = new Date();
  d.setHours(18, 0, 0, 0);
  return d.getTime();
}

/** Nombre lisible : 12 345, 1,2 M. */
export function fmt(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} M`;
  return Math.floor(n).toLocaleString('fr-FR');
}
