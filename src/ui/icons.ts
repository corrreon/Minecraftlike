/**
 * Icônes d'inventaire générées à la volée.
 *
 * Les blocs sont rendus en cube isométrique à partir des tuiles de l'atlas ;
 * les objets (outils, minerais, nourriture…) sont dessinés en pixel art
 * procédural à partir de leur couleur dominante.
 */

import { BLOCKS, BOX_TEX, MAX_BOXES, RenderKind } from '../world/blocks';
import { ITEMS, type ItemDef } from '../items/items';
import type { Atlas } from '../render/atlas';
import { TILE } from '../render/atlas';

const SIZE = 32;

type Px = (x: number, y: number, r: number, g: number, b: number, a?: number) => void;

function newCanvas(): { canvas: HTMLCanvasElement; data: ImageData; put: Px } {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  const data = ctx.createImageData(SIZE, SIZE);
  const put: Px = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    const i = (y * SIZE + x) * 4;
    data.data[i] = r;
    data.data[i + 1] = g;
    data.data[i + 2] = b;
    data.data[i + 3] = a;
  };
  return { canvas, data, put };
}

function finish(canvas: HTMLCanvasElement, data: ImageData): string {
  canvas.getContext('2d')!.putImageData(data, 0, 0);
  return canvas.toDataURL();
}

function sampleTile(tile: Uint8Array, u: number, v: number, tint: number, shade: number): [number, number, number, number] {
  const x = Math.min(TILE - 1, Math.max(0, Math.floor(u * TILE)));
  const y = Math.min(TILE - 1, Math.max(0, Math.floor(v * TILE)));
  const i = (y * TILE + x) * 4;
  const tr = ((tint >> 16) & 255) / 255;
  const tg = ((tint >> 8) & 255) / 255;
  const tb = (tint & 255) / 255;
  return [tile[i] * tr * shade, tile[i + 1] * tg * shade, tile[i + 2] * tb * shade, tile[i + 3]];
}

function blockIcon(def: ItemDef, atlas: Atlas): string {
  const block = BLOCKS[def.block];
  const { canvas, data, put } = newCanvas();
  const tint = block.tint || 0xffffff;

  if (block.render === RenderKind.Cross) {
    // Plante : on affiche simplement la texture agrandie.
    const tile = atlas.tileData(block.layers.side);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const [r, g, b, a] = sampleTile(tile, x / SIZE, y / SIZE, tint, 1);
        if (a > 100) put(x, y, r, g, b, 255);
      }
    }
    return finish(canvas, data);
  }

  // Un meuble se montre de face : on cherche la boîte qui porte la façade.
  let topLayer = block.layers.top;
  let leftLayer = block.layers.side;
  let rightLayer = block.layers.side;
  if (block.front) {
    for (let k = 0; k < MAX_BOXES; k++) {
      const o = (block.id * MAX_BOXES + k) * 4;
      if (BOX_TEX[o + 3] !== BOX_TEX[o + 2]) { leftLayer = BOX_TEX[o + 3]; rightLayer = BOX_TEX[o + 2]; break; }
    }
  } else if (block.boxTextures) {
    // Djembé, bureau… : la boîte la plus parlante est la deuxième.
    const o = (block.id * MAX_BOXES + Math.min(1, block.boxTextures.length - 1)) * 4;
    topLayer = BOX_TEX[o];
    leftLayer = rightLayer = BOX_TEX[o + 2];
  }
  const top = atlas.tileData(topLayer);
  const side = atlas.tileData(leftLayer);
  const sideR = atlas.tileData(rightLayer);
  const H = SIZE / 2; // demi-largeur du cube

  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      // Face supérieure (losange).
      const a1 = px / H;
      const b1 = (py - H / 2) / (H / 2);
      const s = (a1 - b1) / 2;
      const t = (a1 + b1) / 2;
      if (s >= 0 && s <= 1 && t >= 0 && t <= 1) {
        const [r, g, b, al] = sampleTile(top, s, t, tint, 1);
        if (al > 40) put(px, py, r, g, b, 255);
        continue;
      }
      // Face gauche.
      const ls = px / H;
      const lt = (py - H / 2 - (H / 2) * ls) / H;
      if (ls >= 0 && ls <= 1 && lt >= 0 && lt <= 1) {
        const [r, g, b, al] = sampleTile(side, ls, lt, tint, 0.74);
        if (al > 40) put(px, py, r, g, b, 255);
        continue;
      }
      // Face droite.
      const rs = (px - H) / H;
      const rt = (py - H + (H / 2) * rs) / H;
      if (rs >= 0 && rs <= 1 && rt >= 0 && rt <= 1) {
        const [r, g, b, al] = sampleTile(sideR, rs, rt, tint, 0.55);
        if (al > 40) put(px, py, r, g, b, 255);
      }
    }
  }
  return finish(canvas, data);
}

/** Trace un rectangle en coordonnées 16×16, mis à l'échelle 2×. */
function rect(put: Px, x: number, y: number, w: number, h: number, c: number, shade = 1): void {
  const r = ((c >> 16) & 255) * shade;
  const g = ((c >> 8) & 255) * shade;
  const b = (c & 255) * shade;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const bx = (x + xx) * 2;
      const by = (y + yy) * 2;
      put(bx, by, r, g, b);
      put(bx + 1, by, r, g, b);
      put(bx, by + 1, r, g, b);
      put(bx + 1, by + 1, r, g, b);
    }
  }
}

const HANDLE = 0x8a6a3a;

function toolIcon(def: ItemDef): string {
  const { canvas, data, put } = newCanvas();
  const c = def.color;
  const kind = def.tool?.kind ?? 'pickaxe';

  // Manche en diagonale, du bas-gauche vers le haut-droite.
  for (let i = 0; i < 9; i++) rect(put, 4 + i, 12 - i, 1, 1, HANDLE, 1 - i * 0.02);

  switch (kind) {
    case 'pickaxe':
      rect(put, 9, 2, 5, 1, c);
      rect(put, 8, 3, 2, 1, c, 0.85);
      rect(put, 13, 3, 2, 1, c, 0.85);
      rect(put, 11, 3, 2, 2, c);
      break;
    case 'axe':
      rect(put, 10, 2, 4, 4, c);
      rect(put, 9, 3, 1, 3, c, 0.8);
      rect(put, 14, 3, 1, 2, c, 0.7);
      break;
    case 'shovel':
      rect(put, 11, 2, 4, 4, c);
      rect(put, 12, 6, 2, 1, c, 0.8);
      break;
    case 'sword':
      for (let i = 0; i < 9; i++) rect(put, 5 + i, 11 - i, 2, 2, c, 0.9 + i * 0.01);
      rect(put, 3, 12, 4, 1, 0x6a4a2a);
      rect(put, 4, 13, 2, 2, 0x6a4a2a);
      break;
    case 'shears':
      rect(put, 5, 3, 2, 7, c);
      rect(put, 9, 3, 2, 7, c, 0.85);
      rect(put, 6, 10, 4, 2, 0x4a4a4a);
      rect(put, 4, 12, 3, 3, 0x8a2a2a);
      rect(put, 9, 12, 3, 3, 0x8a2a2a);
      break;
    default:
      rect(put, 9, 2, 5, 5, c);
      break;
  }
  return finish(canvas, data);
}

function rainbowize(data: ImageData): void {
  const bands = [0xe03030, 0xf08020, 0xf0d020, 0x40c040, 0x30b0e0, 0x3050d0, 0x9040c0];
  for (let y = 0; y < SIZE; y++) {
    const c = bands[Math.floor((y / SIZE) * bands.length)];
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      if (data.data[i + 3] === 0) continue;
      const shade = (data.data[i] + data.data[i + 1] + data.data[i + 2]) / (3 * 210);
      data.data[i] = Math.min(255, ((c >> 16) & 255) * shade);
      data.data[i + 1] = Math.min(255, ((c >> 8) & 255) * shade);
      data.data[i + 2] = Math.min(255, (c & 255) * shade);
    }
  }
}

function armorIcon(def: ItemDef): string {
  const { canvas, data, put } = newCanvas();
  const c = def.color;
  switch (def.armor?.slot) {
    case 0: // casque
      rect(put, 4, 3, 8, 2, c);
      rect(put, 3, 5, 10, 4, c, 0.9);
      rect(put, 3, 9, 3, 3, c, 0.75);
      rect(put, 10, 9, 3, 3, c, 0.75);
      break;
    case 1: // plastron
      rect(put, 3, 3, 10, 3, c);
      rect(put, 2, 4, 2, 7, c, 0.8);
      rect(put, 12, 4, 2, 7, c, 0.8);
      rect(put, 4, 6, 8, 7, c, 0.92);
      break;
    case 2: // jambières
      rect(put, 3, 3, 10, 3, c);
      rect(put, 3, 6, 4, 8, c, 0.88);
      rect(put, 9, 6, 4, 8, c, 0.88);
      break;
    default: // bottes
      rect(put, 3, 6, 4, 6, c, 0.9);
      rect(put, 9, 6, 4, 6, c, 0.9);
      rect(put, 2, 11, 6, 3, c, 0.75);
      rect(put, 8, 11, 6, 3, c, 0.75);
      break;
  }
  // L'armure ultime porte les couleurs de l'arc-en-ciel, une bande par rangée.
  if (def.key.startsWith('rainbow_')) rainbowize(data);
  return finish(canvas, data);
}

/** Armes, munitions et véhicules : des silhouettes reconnaissables. */
function gearIcon(def: ItemDef): string {
  const { canvas, data, put } = newCanvas();
  const c = def.color;
  switch (def.key) {
    case 'pistol':
      rect(put, 3, 5, 10, 3, c, 1.1);
      rect(put, 9, 8, 3, 5, 0x5a3a20);
      rect(put, 7, 8, 2, 2, c, 0.7);
      rect(put, 3, 5, 1, 1, 0xd8d8d8);
      break;
    case 'machine_gun':
      rect(put, 1, 6, 14, 3, c, 1.15);
      rect(put, 0, 7, 2, 1, 0x6a6a70);
      rect(put, 6, 9, 3, 5, 0x6a6a70);
      rect(put, 11, 9, 3, 4, 0x5a3a20);
      rect(put, 12, 4, 2, 2, c, 0.8);
      break;
    case 'bazooka':
      rect(put, 1, 5, 14, 4, c, 1.1);
      rect(put, 0, 4, 2, 6, c, 0.7);
      rect(put, 7, 9, 2, 4, 0x3a3a3a);
      rect(put, 5, 3, 3, 2, 0x2a2a2a);
      break;
    case 'bullets':
      for (const x of [3, 7, 11]) { rect(put, x, 6, 2, 7, 0xc89030); rect(put, x, 4, 2, 2, 0xb06a30); }
      break;
    case 'rocket':
      rect(put, 6, 3, 4, 9, c, 1.05);
      rect(put, 7, 1, 2, 2, 0xc03020);
      rect(put, 4, 10, 2, 3, c, 0.7);
      rect(put, 10, 10, 2, 3, c, 0.7);
      break;
    case 'tank_shell':
      rect(put, 5, 5, 6, 9, 0xc89030);
      rect(put, 5, 2, 6, 3, c);
      rect(put, 6, 1, 4, 1, c, 0.8);
      break;
    case 'fighter_jet':
      rect(put, 7, 1, 2, 13, c, 1.1);
      rect(put, 2, 7, 12, 2, c);
      rect(put, 4, 6, 8, 1, c, 0.9);
      rect(put, 5, 12, 6, 2, c, 0.85);
      rect(put, 7, 3, 2, 3, 0x2a4a6a);
      rect(put, 7, 14, 2, 1, 0xffa040);
      break;
    case 'helicopter':
      rect(put, 1, 3, 14, 1, 0x2a2a2e);
      rect(put, 7, 4, 2, 2, 0x3a3a40);
      rect(put, 3, 6, 7, 5, c);
      rect(put, 3, 7, 3, 3, 0x2a4a6a);
      rect(put, 10, 7, 5, 2, c, 0.85);
      rect(put, 14, 5, 1, 4, 0x3a3a40);
      rect(put, 2, 12, 9, 1, 0x3a3a40);
      break;
    case 'airbus':
      rect(put, 1, 6, 14, 4, c);
      rect(put, 0, 7, 1, 2, c, 0.9);
      rect(put, 2, 7, 12, 1, 0x1a3a8a);
      rect(put, 6, 10, 4, 4, c, 0.85);
      rect(put, 13, 2, 2, 4, 0x1a3a8a);
      for (const x of [3, 5, 7, 9, 11]) rect(put, x, 6, 1, 1, 0x2a3a4a);
      break;
    case 'mutant_zombie_spawn_egg':
      rect(put, 6, 2, 4, 2, c, 1.1);
      rect(put, 4, 4, 8, 8, c);
      rect(put, 5, 12, 6, 2, c, 0.85);
      for (const [x, y] of [[5, 5], [9, 6], [6, 9], [10, 10], [7, 3]] as const) rect(put, x, y, 2, 1, 0x1b2a14);
      break;
    case 'rowboat':
    case 'speedboat':
      rect(put, 1, 8, 14, 3, c);
      rect(put, 2, 11, 12, 2, c, 0.8);
      rect(put, 0, 7, 2, 2, c, 0.9);
      if (def.key === 'speedboat') { rect(put, 6, 5, 4, 3, 0x5a8aaa); rect(put, 1, 9, 14, 1, 0xd02a2a); }
      else { rect(put, 3, 6, 1, 6, 0x6a4a2a); rect(put, 12, 6, 1, 6, 0x6a4a2a); }
      break;
    case 'motorbike':
    case 'bicycle':
    case 'tandem':
    case 'scooter': {
      const big = def.key === 'scooter' ? 2 : 4;
      const x2 = def.key === 'tandem' ? 12 : 11;
      rect(put, 1, 14 - big, big, big, 0x2a2a2e);
      rect(put, x2, 14 - big, big, big, 0x2a2a2e);
      if (def.key === 'scooter') { rect(put, 2, 12, 11, 1, c); rect(put, 3, 3, 1, 9, c); rect(put, 1, 3, 4, 1, 0x1c1c20); }
      else {
        rect(put, 3, 8, x2 - 2, 2, c);
        rect(put, 3, 5, 1, 4, c);
        rect(put, 1, 4, 4, 1, 0x1c1c20);
        rect(put, 9, 6, 3, 1, 0x1c1c20);
        if (def.key === 'tandem') rect(put, 6, 6, 3, 1, 0x1c1c20);
        if (def.key === 'motorbike') rect(put, 5, 6, 5, 3, c, 1.15);
      }
      break;
    }
    case 'quad':
      rect(put, 2, 6, 12, 4, c);
      rect(put, 5, 4, 5, 2, 0x1c1c20);
      rect(put, 1, 10, 4, 4, 0x141414);
      rect(put, 11, 10, 4, 4, 0x141414);
      rect(put, 2, 3, 3, 1, 0x1c1c20);
      break;
    case 'tank':
      rect(put, 1, 9, 14, 4, 0x2a2a26);
      rect(put, 2, 7, 12, 3, c);
      rect(put, 5, 4, 6, 3, c, 1.15);
      rect(put, 11, 5, 5, 1, c, 0.8);
      for (const x of [2, 5, 8, 11]) rect(put, x, 11, 2, 1, 0x6a6a60);
      break;
    default: {
      // Voiture : caisse basse, cabine vitrée, deux roues.
      rect(put, 1, 7, 14, 4, c);
      rect(put, 4, 4, 7, 3, 0x2a3a4a);
      rect(put, 4, 4, 7, 1, c, 0.85);
      rect(put, 1, 7, 2, 1, 0xfff6c0);
      rect(put, 2, 10, 3, 3, 0x141414);
      rect(put, 11, 10, 3, 3, 0x141414);
      break;
    }
  }
  return finish(canvas, data);
}

function simpleIcon(def: ItemDef): string {
  const { canvas, data, put } = newCanvas();
  const c = def.color;
  switch (def.icon) {
    case 'gem':
      rect(put, 6, 3, 4, 1, c, 1.15);
      rect(put, 4, 4, 8, 3, c);
      rect(put, 5, 7, 6, 3, c, 0.85);
      rect(put, 6, 10, 4, 2, c, 0.7);
      rect(put, 6, 4, 2, 2, c, 1.35);
      break;
    case 'ingot':
      rect(put, 4, 6, 8, 2, c, 1.1);
      rect(put, 3, 8, 10, 3, c);
      rect(put, 4, 11, 8, 1, c, 0.75);
      rect(put, 5, 7, 3, 1, c, 1.4);
      break;
    case 'nugget':
      rect(put, 6, 4, 4, 2, c, 1.1);
      rect(put, 4, 6, 8, 4, c);
      rect(put, 5, 10, 6, 2, c, 0.8);
      rect(put, 6, 6, 2, 1, c, 1.35);
      break;
    case 'dust':
      for (const [x, y] of [[5, 5], [8, 4], [10, 6], [4, 8], [7, 8], [10, 9], [6, 11], [9, 11]] as const) {
        rect(put, x, y, 2, 2, c, 0.8 + ((x * y) % 5) * 0.08);
      }
      break;
    case 'seed':
      for (const [x, y] of [[5, 6], [8, 5], [7, 9], [10, 8]] as const) rect(put, x, y, 2, 2, c);
      break;
    case 'stick':
      for (let i = 0; i < 9; i++) rect(put, 4 + i, 12 - i, 2, 2, c, 0.85 + i * 0.015);
      break;
    case 'food':
      rect(put, 5, 4, 6, 2, c, 1.12);
      rect(put, 4, 6, 8, 5, c);
      rect(put, 5, 11, 6, 2, c, 0.78);
      rect(put, 6, 6, 2, 2, c, 1.32);
      break;
    default:
      rect(put, 4, 4, 8, 8, c);
      rect(put, 4, 4, 8, 1, c, 1.25);
      rect(put, 4, 11, 8, 1, c, 0.7);
      break;
  }
  return finish(canvas, data);
}

const cache = new Map<number, string>();

export function buildIcons(atlas: Atlas): void {
  cache.clear();
  for (const def of ITEMS) {
    if (def.id === 0) continue;
    let url: string;
    if (def.icon === 'block') url = blockIcon(def, atlas);
    else if (def.icon === 'tool') url = toolIcon(def);
    else if (def.icon === 'armor') url = armorIcon(def);
    else if (def.icon === 'gun' || def.icon === 'ammo' || def.icon === 'vehicle') url = gearIcon(def);
    else url = simpleIcon(def);
    cache.set(def.id, url);
  }
}

export function iconFor(def: ItemDef | null | undefined): string {
  if (!def) return '';
  return cache.get(def.id) ?? '';
}
