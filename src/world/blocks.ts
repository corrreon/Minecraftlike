/**
 * Registre des blocs.
 *
 * Ce module est importé aussi bien par le thread principal que par les workers :
 * il ne doit donc dépendre ni de THREE ni du DOM. Les index de textures sont
 * dérivés de l'ordre d'enregistrement, ce qui garantit que les deux côtés
 * calculent exactement les mêmes valeurs sans avoir à se les échanger.
 */

export const enum RenderKind {
  /** Rien à dessiner (air). */
  None = 0,
  /** Cube plein classique, éligible au greedy meshing. */
  Cube = 1,
  /** Deux quads croisés (fleurs, hautes herbes, torches…). */
  Cross = 2,
  /** Fluide : surface légèrement abaissée et animée. */
  Liquid = 3,
  /**
   * Barrière : la forme se déduit des voisins au maillage — poteau central plus
   * une paire de lisses vers chaque côté raccordé. Décrire les seize
   * combinaisons dans la table des blocs aurait coûté seize identifiants par
   * matériau ; il n'en reste qu'une poignée sur les 256 disponibles.
   */
  Fence = 4,
}

export const enum RenderLayer {
  Opaque = 0,
  /** Alpha testé : feuillages, verre gravé, croix. */
  Cutout = 1,
  /** Alpha blend trié : eau, glace. */
  Translucent = 2,
}

export type ToolKind = 'none' | 'pickaxe' | 'axe' | 'shovel' | 'sword' | 'shears';

export interface FaceTextures {
  top: string;
  bottom: string;
  side: string;
  /** Face avant d'un meuble orienté (écran, façade) ; par défaut : `side`. */
  front?: string;
}

/** Jeu de textures d'une boîte, quand les pièces d'un meuble diffèrent. */
export type BoxTextures = Partial<FaceTextures>;

export interface BlockDef {
  id: number;
  key: string;
  name: string;
  render: RenderKind;
  layer: RenderLayer;
  /** Bloque le passage du joueur. */
  solid: boolean;
  /** Masque totalement les faces voisines et la lumière. */
  opaque: boolean;
  /** Atténuation de la lumière traversante (0 = transparent parfait). */
  lightFilter: number;
  /** Lumière émise, 0..15. */
  emission: number;
  /** Dureté en « secondes à mains nues », -1 = incassable. */
  hardness: number;
  tool: ToolKind;
  /** Si vrai, aucun butin sans l'outil adapté. */
  needsTool: boolean;
  /** Clé d'objet lâché (par défaut : le bloc lui-même). */
  drop?: string;
  dropCount?: [number, number];
  /** Le bloc tombe s'il n'est pas supporté. */
  gravity: boolean;
  /** Le bloc peut être remplacé en posant dessus (herbe haute, eau…). */
  replaceable: boolean;
  /** Le joueur peut nager / traverser (fluides). */
  fluid: boolean;
  /** Dégâts par seconde au contact. */
  contactDamage: number;
  /** Groupe sonore utilisé par le moteur audio procédural. */
  sound: 'stone' | 'wood' | 'grass' | 'sand' | 'gravel' | 'glass' | 'wool' | 'liquid' | 'metal';
  /** Teinte appliquée à la texture (feuillage, herbe) au format 0xRRGGBB, ou 0 pour aucune. */
  tint: number;
  /** Faces texturées. */
  textures: FaceTextures;
  /** Index de couche dans le tableau de textures, résolu à l'initialisation. */
  layers: { top: number; bottom: number; side: number };
  /** Le bloc peut brûler / être détruit par la lave. */
  flammable: boolean;
  /** Emprise verticale du bloc, en fraction de voxel. Une dalle vaut 0→0,5. */
  minY: number;
  maxY: number;
  /**
   * Découpage du bloc en boîtes, en fraction de voxel, quand une seule ne
   * suffit pas : un escalier en demande deux. Vide pour un cube ou une dalle,
   * que `minY`/`maxY` décrivent déjà.
   */
  boxes?: Box[];
  /**
   * Quarts de tour appliqués à la texture de la face du dessus. Sert aux blocs
   * dont le motif a un sens — l'oreiller d'un lit pointe vers la tête.
   */
  rotTop: number;
  /** On y grimpe : le contact remplace la chute par une montée contrôlée. */
  climbable: boolean;
  /** Textures propres à chaque boîte (dans l'ordre de `boxes`). */
  boxTextures?: BoxTextures[];
  /** Côté vers lequel regarde la face avant (`textures.front`). */
  front?: 'north' | 'south' | 'west' | 'east';
  /**
   * La texture s'étire sur chaque face de boîte au lieu d'en montrer un
   * morceau à l'échelle : un écran de 6 pixels de haut doit montrer tout
   * l'écran, pas son coin.
   */
  stretch: boolean;
}

/** Boîte élémentaire d'une forme, en fraction de voxel. */
export type Box = readonly [number, number, number, number, number, number];

const TEXTURE_ORDER: string[] = [];
const TEXTURE_INDEX = new Map<string, number>();

function tex(name: string): number {
  let i = TEXTURE_INDEX.get(name);
  if (i === undefined) {
    i = TEXTURE_ORDER.length;
    TEXTURE_ORDER.push(name);
    TEXTURE_INDEX.set(name, i);
  }
  return i;
}

export const BLOCKS: BlockDef[] = [];
export const BLOCK_BY_KEY = new Map<string, BlockDef>();

interface BlockOptions {
  name: string;
  textures: string | Partial<FaceTextures>;
  render?: RenderKind;
  layer?: RenderLayer;
  solid?: boolean;
  opaque?: boolean;
  lightFilter?: number;
  emission?: number;
  hardness?: number;
  tool?: ToolKind;
  needsTool?: boolean;
  drop?: string;
  dropCount?: [number, number];
  gravity?: boolean;
  replaceable?: boolean;
  fluid?: boolean;
  contactDamage?: number;
  sound?: BlockDef['sound'];
  tint?: number;
  flammable?: boolean;
  minY?: number;
  maxY?: number;
  boxes?: Box[];
  rotTop?: number;
  climbable?: boolean;
  boxTextures?: BoxTextures[];
  front?: BlockDef['front'];
  stretch?: boolean;
}

function define(key: string, o: BlockOptions): BlockDef {
  const t: FaceTextures =
    typeof o.textures === 'string'
      ? { top: o.textures, bottom: o.textures, side: o.textures }
      : {
          top: o.textures.top ?? o.textures.side ?? 'missing',
          bottom: o.textures.bottom ?? o.textures.top ?? o.textures.side ?? 'missing',
          side: o.textures.side ?? o.textures.top ?? 'missing',
          front: o.textures.front,
        };

  const render = o.render ?? RenderKind.Cube;
  const opaque = o.opaque ?? (render === RenderKind.Cube && (o.layer ?? RenderLayer.Opaque) === RenderLayer.Opaque);

  const def: BlockDef = {
    id: BLOCKS.length,
    key,
    name: o.name,
    render,
    layer: o.layer ?? RenderLayer.Opaque,
    solid: o.solid ?? render === RenderKind.Cube,
    opaque,
    lightFilter: o.lightFilter ?? (opaque ? 15 : 0),
    emission: o.emission ?? 0,
    hardness: o.hardness ?? 1,
    tool: o.tool ?? 'none',
    needsTool: o.needsTool ?? false,
    drop: o.drop,
    dropCount: o.dropCount,
    gravity: o.gravity ?? false,
    replaceable: o.replaceable ?? false,
    fluid: o.fluid ?? false,
    contactDamage: o.contactDamage ?? 0,
    sound: o.sound ?? 'stone',
    tint: o.tint ?? 0,
    flammable: o.flammable ?? false,
    minY: o.minY ?? 0,
    maxY: o.maxY ?? 1,
    boxes: o.boxes,
    rotTop: o.rotTop ?? 0,
    climbable: o.climbable ?? false,
    boxTextures: o.boxTextures,
    front: o.front,
    stretch: o.stretch ?? false,
    textures: t,
    layers: { top: tex(t.top), bottom: tex(t.bottom), side: tex(t.side) },
  };
  BLOCKS.push(def);
  BLOCK_BY_KEY.set(key, def);
  return def;
}

const FOLIAGE_TINT = 0x528e2e;
const GRASS_TINT = 0x51803c;

// ---------------------------------------------------------------------------
// L'ordre de déclaration fixe les identifiants numériques : ne jamais insérer
// au milieu sous peine de casser les sauvegardes existantes.
// ---------------------------------------------------------------------------

define('air', {
  name: 'Air',
  textures: 'air',
  render: RenderKind.None,
  solid: false,
  opaque: false,
  lightFilter: 0,
  hardness: 0,
  replaceable: true,
});

define('stone', { name: 'Pierre', textures: 'stone', hardness: 1.5, tool: 'pickaxe', needsTool: true, drop: 'cobblestone' });
define('grass_block', {
  name: 'Bloc d’herbe',
  textures: { top: 'grass_top', bottom: 'dirt', side: 'grass_side' },
  hardness: 0.6,
  tool: 'shovel',
  drop: 'dirt',
  sound: 'grass',
  tint: GRASS_TINT,
});
define('dirt', { name: 'Terre', textures: 'dirt', hardness: 0.5, tool: 'shovel', sound: 'gravel' });
define('coarse_dirt', { name: 'Terre stérile', textures: 'coarse_dirt', hardness: 0.5, tool: 'shovel', sound: 'gravel' });
define('cobblestone', { name: 'Pierre taillée', textures: 'cobblestone', hardness: 2, tool: 'pickaxe', needsTool: true });
define('bedrock', { name: 'Bedrock', textures: 'bedrock', hardness: -1 });
define('sand', { name: 'Sable', textures: 'sand', hardness: 0.5, tool: 'shovel', gravity: true, sound: 'sand' });
define('red_sand', { name: 'Sable rouge', textures: 'red_sand', hardness: 0.5, tool: 'shovel', gravity: true, sound: 'sand' });
define('gravel', { name: 'Gravier', textures: 'gravel', hardness: 0.6, tool: 'shovel', gravity: true, sound: 'gravel' });
define('clay', { name: 'Argile', textures: 'clay', hardness: 0.6, tool: 'shovel', drop: 'clay_ball', dropCount: [4, 4], sound: 'gravel' });

define('water', {
  name: 'Eau',
  textures: 'water',
  render: RenderKind.Liquid,
  layer: RenderLayer.Translucent,
  solid: false,
  opaque: false,
  lightFilter: 2,
  hardness: -1,
  fluid: true,
  replaceable: true,
  sound: 'liquid',
});
define('lava', {
  name: 'Lave',
  textures: 'lava',
  render: RenderKind.Liquid,
  layer: RenderLayer.Opaque,
  solid: false,
  opaque: false,
  lightFilter: 0,
  emission: 15,
  hardness: -1,
  fluid: true,
  replaceable: true,
  contactDamage: 4,
  sound: 'liquid',
});

define('coal_ore', { name: 'Minerai de charbon', textures: 'coal_ore', hardness: 3, tool: 'pickaxe', needsTool: true, drop: 'coal' });
define('iron_ore', { name: 'Minerai de fer', textures: 'iron_ore', hardness: 3, tool: 'pickaxe', needsTool: true, drop: 'raw_iron' });
define('gold_ore', { name: 'Minerai d’or', textures: 'gold_ore', hardness: 3, tool: 'pickaxe', needsTool: true, drop: 'raw_gold' });
define('diamond_ore', { name: 'Minerai de diamant', textures: 'diamond_ore', hardness: 3, tool: 'pickaxe', needsTool: true, drop: 'diamond' });
define('redstone_ore', { name: 'Minerai de redstone', textures: 'redstone_ore', hardness: 3, tool: 'pickaxe', needsTool: true, drop: 'redstone', dropCount: [4, 5] });
define('lapis_ore', { name: 'Minerai de lapis', textures: 'lapis_ore', hardness: 3, tool: 'pickaxe', needsTool: true, drop: 'lapis', dropCount: [4, 8] });
define('emerald_ore', { name: 'Minerai d’émeraude', textures: 'emerald_ore', hardness: 3, tool: 'pickaxe', needsTool: true, drop: 'emerald' });

define('oak_log', { name: 'Bûche de chêne', textures: { top: 'oak_log_top', side: 'oak_log' }, hardness: 2, tool: 'axe', sound: 'wood', flammable: true });
define('birch_log', { name: 'Bûche de bouleau', textures: { top: 'birch_log_top', side: 'birch_log' }, hardness: 2, tool: 'axe', sound: 'wood', flammable: true });
define('spruce_log', { name: 'Bûche de sapin', textures: { top: 'spruce_log_top', side: 'spruce_log' }, hardness: 2, tool: 'axe', sound: 'wood', flammable: true });
define('jungle_log', { name: 'Bûche d’acajou', textures: { top: 'jungle_log_top', side: 'jungle_log' }, hardness: 2, tool: 'axe', sound: 'wood', flammable: true });

define('oak_leaves', {
  name: 'Feuilles de chêne',
  textures: 'oak_leaves',
  layer: RenderLayer.Cutout,
  opaque: false,
  lightFilter: 1,
  hardness: 0.2,
  tool: 'shears',
  drop: 'oak_sapling',
  dropCount: [0, 1],
  sound: 'grass',
  tint: FOLIAGE_TINT,
  flammable: true,
});
define('birch_leaves', {
  name: 'Feuilles de bouleau',
  textures: 'birch_leaves',
  layer: RenderLayer.Cutout,
  opaque: false,
  lightFilter: 1,
  hardness: 0.2,
  tool: 'shears',
  drop: 'birch_sapling',
  dropCount: [0, 1],
  sound: 'grass',
  tint: 0x709756,
  flammable: true,
});
define('spruce_leaves', {
  name: 'Feuilles de sapin',
  textures: 'spruce_leaves',
  layer: RenderLayer.Cutout,
  opaque: false,
  lightFilter: 1,
  hardness: 0.2,
  tool: 'shears',
  drop: 'spruce_sapling',
  dropCount: [0, 1],
  sound: 'grass',
  tint: 0x3b5d38,
  flammable: true,
});
define('jungle_leaves', {
  name: 'Feuilles d’acajou',
  textures: 'jungle_leaves',
  layer: RenderLayer.Cutout,
  opaque: false,
  lightFilter: 1,
  hardness: 0.2,
  tool: 'shears',
  drop: 'jungle_sapling',
  dropCount: [0, 1],
  sound: 'grass',
  tint: 0x409720,
  flammable: true,
});

define('oak_planks', { name: 'Planches de chêne', textures: 'oak_planks', hardness: 2, tool: 'axe', sound: 'wood', flammable: true });
define('birch_planks', { name: 'Planches de bouleau', textures: 'birch_planks', hardness: 2, tool: 'axe', sound: 'wood', flammable: true });
define('spruce_planks', { name: 'Planches de sapin', textures: 'spruce_planks', hardness: 2, tool: 'axe', sound: 'wood', flammable: true });
define('jungle_planks', { name: 'Planches d’acajou', textures: 'jungle_planks', hardness: 2, tool: 'axe', sound: 'wood', flammable: true });

define('glass', {
  name: 'Verre',
  textures: 'glass',
  layer: RenderLayer.Cutout,
  opaque: false,
  lightFilter: 0,
  hardness: 0.3,
  drop: 'air',
  sound: 'glass',
});
define('ice', {
  name: 'Glace',
  textures: 'ice',
  layer: RenderLayer.Translucent,
  opaque: false,
  lightFilter: 3,
  hardness: 0.5,
  tool: 'pickaxe',
  drop: 'air',
  sound: 'glass',
});
define('packed_ice', { name: 'Glace compactée', textures: 'packed_ice', hardness: 0.5, tool: 'pickaxe', sound: 'glass' });
define('snow_block', { name: 'Bloc de neige', textures: 'snow', hardness: 0.2, tool: 'shovel', sound: 'sand' });

define('sandstone', { name: 'Grès', textures: { top: 'sandstone_top', bottom: 'sandstone_bottom', side: 'sandstone' }, hardness: 0.8, tool: 'pickaxe', needsTool: true, sound: 'stone' });
define('stone_bricks', { name: 'Pierre taillée sculptée', textures: 'stone_bricks', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('mossy_cobblestone', { name: 'Pierre moussue', textures: 'mossy_cobblestone', hardness: 2, tool: 'pickaxe', needsTool: true });
define('bricks', { name: 'Briques', textures: 'bricks', hardness: 2, tool: 'pickaxe', needsTool: true });
define('obsidian', { name: 'Obsidienne', textures: 'obsidian', hardness: 25, tool: 'pickaxe', needsTool: true });
define('andesite', { name: 'Andésite', textures: 'andesite', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('granite', { name: 'Granite', textures: 'granite', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('diorite', { name: 'Diorite', textures: 'diorite', hardness: 1.5, tool: 'pickaxe', needsTool: true });

define('coal_block', { name: 'Bloc de charbon', textures: 'coal_block', hardness: 5, tool: 'pickaxe', needsTool: true });
define('iron_block', { name: 'Bloc de fer', textures: 'iron_block', hardness: 5, tool: 'pickaxe', needsTool: true, sound: 'metal' });
define('gold_block', { name: 'Bloc d’or', textures: 'gold_block', hardness: 3, tool: 'pickaxe', needsTool: true, sound: 'metal' });
define('diamond_block', { name: 'Bloc de diamant', textures: 'diamond_block', hardness: 5, tool: 'pickaxe', needsTool: true, sound: 'metal' });
define('emerald_block', { name: 'Bloc d’émeraude', textures: 'emerald_block', hardness: 5, tool: 'pickaxe', needsTool: true, sound: 'metal' });
define('lapis_block', { name: 'Bloc de lapis', textures: 'lapis_block', hardness: 3, tool: 'pickaxe', needsTool: true });
define('redstone_block', { name: 'Bloc de redstone', textures: 'redstone_block', hardness: 5, tool: 'pickaxe', needsTool: true });

define('glowstone', { name: 'Pierre lumineuse', textures: 'glowstone', hardness: 0.3, emission: 15, sound: 'glass' });
define('sea_lantern', { name: 'Lanterne aquatique', textures: 'sea_lantern', hardness: 0.3, emission: 15, sound: 'glass' });
define('crafting_table', { name: 'Établi', textures: { top: 'crafting_top', bottom: 'oak_planks', side: 'crafting_side' }, hardness: 2.5, tool: 'axe', sound: 'wood', flammable: true });
define('furnace', { name: 'Four', textures: { top: 'furnace_top', bottom: 'furnace_top', side: 'furnace_front' }, hardness: 3.5, tool: 'pickaxe', needsTool: true });
define('chest', { name: 'Coffre', textures: { top: 'chest_top', bottom: 'chest_top', side: 'chest_side' }, hardness: 2.5, tool: 'axe', sound: 'wood', flammable: true });
define('bookshelf', { name: 'Bibliothèque', textures: { top: 'oak_planks', bottom: 'oak_planks', side: 'bookshelf' }, hardness: 1.5, tool: 'axe', sound: 'wood', flammable: true });
define('tnt', { name: 'TNT', textures: { top: 'tnt_top', bottom: 'tnt_bottom', side: 'tnt_side' }, hardness: 0, sound: 'grass' });
define('pumpkin', { name: 'Citrouille', textures: { top: 'pumpkin_top', bottom: 'pumpkin_top', side: 'pumpkin_side' }, hardness: 1, tool: 'axe', sound: 'wood' });
define('jack_o_lantern', { name: 'Citrouille-lanterne', textures: { top: 'pumpkin_top', bottom: 'pumpkin_top', side: 'jack_o_lantern' }, hardness: 1, emission: 15, tool: 'axe', sound: 'wood' });
define('melon', { name: 'Pastèque', textures: { top: 'melon_top', bottom: 'melon_top', side: 'melon_side' }, hardness: 1, tool: 'axe', drop: 'melon_slice', dropCount: [3, 7], sound: 'wood' });

define('cactus', {
  name: 'Cactus',
  textures: { top: 'cactus_top', bottom: 'cactus_bottom', side: 'cactus_side' },
  hardness: 0.4,
  contactDamage: 1,
  sound: 'wool',
});

for (const [k, n, c] of [
  ['white', 'blanche', 0xeeeeee],
  ['orange', 'orange', 0xe07a2a],
  ['magenta', 'magenta', 0xbd44b3],
  ['light_blue', 'bleu clair', 0x3aafd9],
  ['yellow', 'jaune', 0xe5c327],
  ['lime', 'vert clair', 0x70b919],
  ['pink', 'rose', 0xe98ba5],
  ['gray', 'grise', 0x3e4447],
  ['cyan', 'cyan', 0x158991],
  ['purple', 'violette', 0x792ab0],
  ['blue', 'bleue', 0x2f2fa5],
  ['brown', 'marron', 0x6a4020],
  ['green', 'verte', 0x4f6a1a],
  ['red', 'rouge', 0x9e2b27],
  ['black', 'noire', 0x191919],
] as const) {
  define(`${k}_wool`, {
    name: `Laine ${n}`,
    textures: 'wool',
    hardness: 0.8,
    sound: 'wool',
    tint: c,
    flammable: true,
  });
}

// --- Blocs « croix » (végétation, torches) ---------------------------------

const cross = (key: string, name: string, texture: string, extra: Partial<BlockOptions> = {}) =>
  define(key, {
    name,
    textures: texture,
    render: RenderKind.Cross,
    layer: RenderLayer.Cutout,
    solid: false,
    opaque: false,
    lightFilter: 0,
    hardness: 0,
    replaceable: true,
    sound: 'grass',
    flammable: true,
    ...extra,
  });

cross('tall_grass', 'Herbe haute', 'tall_grass', { tint: GRASS_TINT, drop: 'wheat_seeds', dropCount: [0, 1] });
cross('fern', 'Fougère', 'fern', { tint: 0x487a38, drop: 'air' });
cross('dead_bush', 'Buisson mort', 'dead_bush', { drop: 'stick', dropCount: [0, 2] });
cross('dandelion', 'Pissenlit', 'dandelion');
cross('poppy', 'Coquelicot', 'poppy');
cross('blue_orchid', 'Orchidée bleue', 'blue_orchid');
cross('brown_mushroom', 'Champignon brun', 'brown_mushroom', { emission: 1, flammable: false });
cross('red_mushroom', 'Champignon rouge', 'red_mushroom', { flammable: false });
cross('oak_sapling', 'Pousse de chêne', 'oak_sapling', { tint: FOLIAGE_TINT });
cross('birch_sapling', 'Pousse de bouleau', 'birch_sapling', { tint: 0x709756 });
cross('spruce_sapling', 'Pousse de sapin', 'spruce_sapling', { tint: 0x3b5d38 });
cross('jungle_sapling', 'Pousse d’acajou', 'jungle_sapling', { tint: 0x409720 });
cross('sugar_cane', 'Canne à sucre', 'sugar_cane', { tint: 0x6f984d });
cross('torch', 'Torche', 'torch', {
  emission: 14,
  replaceable: false,
  sound: 'wood',
});
cross('wheat', 'Blé', 'wheat', { drop: 'wheat', flammable: true });

// ---------------------------------------------------------------------------
// Extension « créatif » : palette de couleurs, variantes de pierre et dalles.
// Ajoutée en fin de registre : les identifiants existants ne bougent pas, les
// sauvegardes restent lisibles.
// ---------------------------------------------------------------------------

/** Les 16 teintes standard, partagées par le béton, la terre cuite et le verre. */
export const DYE_COLORS: readonly (readonly [string, string, number])[] = [
  ['white', 'blanc', 0xd8d8d0],
  ['orange', 'orange', 0xe0761f],
  ['magenta', 'magenta', 0xb03bb0],
  ['light_blue', 'bleu clair', 0x3a9cd8],
  ['yellow', 'jaune', 0xe5c327],
  ['lime', 'vert clair', 0x62b118],
  ['pink', 'rose', 0xe08aa5],
  ['gray', 'gris', 0x3a3f44],
  ['light_gray', 'gris clair', 0x8e9294],
  ['cyan', 'cyan', 0x158991],
  ['purple', 'violet', 0x6a24a8],
  ['blue', 'bleu', 0x2a35a0],
  ['brown', 'marron', 0x6a4020],
  ['green', 'vert', 0x4f6a1a],
  ['red', 'rouge', 0x9e2b27],
  ['black', 'noir', 0x15181a],
];

for (const [key, name, color] of DYE_COLORS) {
  define(`${key}_concrete`, {
    name: `Béton ${name}`,
    textures: 'concrete',
    hardness: 1.8,
    tool: 'pickaxe',
    needsTool: true,
    tint: color,
  });
}
for (const [key, name, color] of DYE_COLORS) {
  define(`${key}_terracotta`, {
    name: `Terre cuite ${name}`,
    textures: 'terracotta',
    hardness: 1.25,
    tool: 'pickaxe',
    needsTool: true,
    tint: color,
  });
}
for (const [key, name, color] of DYE_COLORS) {
  define(`${key}_stained_glass`, {
    name: `Verre teinté ${name}`,
    textures: 'stained_glass',
    layer: RenderLayer.Translucent,
    opaque: false,
    lightFilter: 1,
    hardness: 0.3,
    drop: 'air',
    sound: 'glass',
    tint: color,
  });
}

// Variantes de pierre : de quoi bâtir sans tout faire en pierre taillée.
define('smooth_stone', { name: 'Pierre lisse', textures: 'smooth_stone', hardness: 2, tool: 'pickaxe', needsTool: true });
define('polished_granite', { name: 'Granite poli', textures: 'polished_granite', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('polished_diorite', { name: 'Diorite polie', textures: 'polished_diorite', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('polished_andesite', { name: 'Andésite polie', textures: 'polished_andesite', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('cracked_stone_bricks', { name: 'Pierre taillée fissurée', textures: 'cracked_stone_bricks', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('chiseled_stone_bricks', { name: 'Pierre taillée sculptée', textures: 'chiseled_stone_bricks', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('quartz_block', { name: 'Bloc de quartz', textures: 'quartz', hardness: 0.8, tool: 'pickaxe', needsTool: true });
define('quartz_pillar', { name: 'Pilier de quartz', textures: { top: 'quartz_pillar_top', side: 'quartz_pillar' }, hardness: 0.8, tool: 'pickaxe', needsTool: true });
define('prismarine', { name: 'Prismarine', textures: 'prismarine', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('dark_prismarine', { name: 'Prismarine sombre', textures: 'dark_prismarine', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('purpur_block', { name: 'Bloc de purpur', textures: 'purpur', hardness: 1.5, tool: 'pickaxe', needsTool: true });
define('nether_bricks', { name: 'Briques du Nether', textures: 'nether_bricks', hardness: 2, tool: 'pickaxe', needsTool: true });

// Dalles : un bloc de haut sur un demi-voxel. Deux variantes par matériau,
// posée en bas ou en haut selon l'endroit visé.
export const SLAB_MATERIALS: readonly (readonly [string, string, string])[] = [
  ['stone', 'de pierre', 'stone'],
  ['cobblestone', 'de pierre taillée', 'cobblestone'],
  ['stone_brick', 'de pierre sculptée', 'stone_bricks'],
  ['sandstone', 'de grès', 'sandstone'],
  ['brick', 'de briques', 'bricks'],
  ['quartz', 'de quartz', 'quartz'],
  ['oak', 'de chêne', 'oak_planks'],
  ['birch', 'de bouleau', 'birch_planks'],
  ['spruce', 'de sapin', 'spruce_planks'],
  ['jungle', 'd’acajou', 'jungle_planks'],
];

for (const [key, name, texture] of SLAB_MATERIALS) {
  const wood = key === 'oak' || key === 'birch' || key === 'spruce' || key === 'jungle';
  for (const [suffix, minY, maxY] of [['', 0, 0.5], ['_top', 0.5, 1]] as const) {
    define(`${key}_slab${suffix}`, {
      name: `Dalle ${name}${suffix ? ' (haute)' : ''}`,
      textures: texture,
      // Le bloc ne remplit pas son voxel : il ne masque pas les faces voisines,
      // mais il arrête toute la lumière.
      opaque: false,
      lightFilter: 15,
      hardness: wood ? 2 : 2,
      tool: wood ? 'axe' : 'pickaxe',
      needsTool: !wood,
      sound: wood ? 'wood' : 'stone',
      flammable: wood,
      drop: `${key}_slab`,
      minY,
      maxY,
    });
  }
}

// ---------------------------------------------------------------------------
// Escaliers
// ---------------------------------------------------------------------------

/**
 * Un escalier est fait de deux boîtes : une dalle basse qui couvre tout le
 * voxel, et une demi-marche posée dessus, du côté haut. `facing` désigne ce
 * côté haut — celui contre lequel on bute et qu'on gravit.
 *
 * Quatre orientations suffisent ; on renonce aux escaliers retournés, qui
 * doubleraient le nombre d'identifiants pour un usage nettement plus rare.
 */
export const STAIR_FACINGS = ['north', 'south', 'west', 'east'] as const;
export type StairFacing = (typeof STAIR_FACINGS)[number];

/** Demi-marche haute, selon le côté relevé. */
const STEP_BOX: Record<StairFacing, Box> = {
  north: [0, 0.5, 0, 1, 1, 0.5],
  south: [0, 0.5, 0.5, 1, 1, 1],
  west: [0, 0.5, 0, 0.5, 1, 1],
  east: [0.5, 0.5, 0, 1, 1, 1],
};

export const STAIR_MATERIALS: readonly (readonly [string, string, string])[] = [
  ['cobblestone', 'de pierre taillée', 'cobblestone'],
  ['stone_brick', 'de pierre sculptée', 'stone_bricks'],
  ['sandstone', 'de grès', 'sandstone'],
  ['brick', 'de briques', 'bricks'],
  ['oak', 'de chêne', 'oak_planks'],
  ['spruce', 'de sapin', 'spruce_planks'],
];

for (const [key, name, texture] of STAIR_MATERIALS) {
  const wood = key === 'oak' || key === 'spruce';
  for (const facing of STAIR_FACINGS) {
    define(`${key}_stairs_${facing}`, {
      name: `Escalier ${name}`,
      textures: texture,
      // Comme la dalle : ne masque pas les faces voisines, mais arrête la lumière.
      opaque: false,
      lightFilter: 15,
      hardness: 2,
      tool: wood ? 'axe' : 'pickaxe',
      needsTool: !wood,
      sound: wood ? 'wood' : 'stone',
      flammable: wood,
      // Une seule clé d'objet pour les quatre orientations.
      drop: `${key}_stairs`,
      boxes: [[0, 0, 0, 1, 0.5, 1], STEP_BOX[facing]],
    });
  }
}

// ---------------------------------------------------------------------------
// Nether et End
// ---------------------------------------------------------------------------

define('netherrack', {
  name: 'Netherrack', textures: 'netherrack', hardness: 0.4, tool: 'pickaxe', needsTool: true, flammable: true,
});
define('soul_sand', {
  name: 'Sable des âmes', textures: 'soul_sand', hardness: 0.5, tool: 'shovel', sound: 'sand',
  // Le bloc n'occupe que sept huitièmes de son voxel : on s'y enfonce.
  minY: 0, maxY: 0.875, opaque: false, lightFilter: 15,
});
define('magma_block', {
  name: 'Bloc de magma', textures: 'magma', hardness: 0.5, tool: 'pickaxe', needsTool: true,
  emission: 3, contactDamage: 1,
});
define('glowing_obsidian', {
  name: 'Obsidienne pleurante', textures: 'glowing_obsidian', hardness: 12, tool: 'pickaxe', needsTool: true, emission: 10,
});
define('ancient_debris', {
  name: 'Débris antiques', textures: 'ancient_debris', hardness: 6, tool: 'pickaxe', needsTool: true,
  drop: 'ancient_debris', sound: 'metal',
});
define('netherite_block', {
  name: 'Bloc de netherite', textures: 'netherite_block', hardness: 8, tool: 'pickaxe', needsTool: true, sound: 'metal',
});
define('nether_quartz_ore', {
  name: 'Quartz du Nether', textures: 'nether_quartz_ore', hardness: 3, tool: 'pickaxe', needsTool: true,
  drop: 'quartz', dropCount: [1, 2],
});
define('end_stone', { name: 'Pierre de l’End', textures: 'end_stone', hardness: 3, tool: 'pickaxe', needsTool: true });

/**
 * Cadre du portail de l'End. Ne se casse pas : c'est le repère de la salle du
 * portail, et le remplir d'yeux ouvre le passage.
 */
define('end_portal_frame', {
  name: 'Cadre de portail', textures: { top: 'end_portal_frame_top', side: 'end_portal_frame' },
  hardness: -1, emission: 1,
});
define('end_portal_frame_filled', {
  name: 'Cadre de portail (œil)', textures: { top: 'end_portal_frame_eye', side: 'end_portal_frame' },
  hardness: -1, emission: 6,
});

/**
 * Blocs de portail. Traversables, lumineux, incassables à la main : c'est le
 * jeu qui les pose et les retire.
 */
define('nether_portal', {
  name: 'Portail du Nether', textures: 'nether_portal',
  render: RenderKind.Cube, layer: RenderLayer.Translucent,
  solid: false, opaque: false, lightFilter: 0, emission: 11, hardness: -1, replaceable: false, sound: 'glass',
});
/**
 * Cristal de l'End, planté au sommet des colonnes d'obsidienne. Tant qu'il en
 * reste un, le dragon se régénère : c'est le vrai enjeu du combat.
 */
define('end_crystal', {
  name: 'Cristal de l’End', textures: 'end_crystal',
  layer: RenderLayer.Cutout, opaque: false, lightFilter: 0, emission: 14,
  hardness: 0.4, drop: 'air', sound: 'glass',
});
/** Trophée déposé par le dragon, à récupérer à la pioche. */
define('dragon_egg', {
  name: 'Œuf de dragon', textures: 'dragon_egg', emission: 4, hardness: 3, tool: 'pickaxe', sound: 'stone',
});

define('end_portal', {
  name: 'Portail de l’End', textures: 'end_portal',
  render: RenderKind.Cube, layer: RenderLayer.Translucent,
  solid: false, opaque: false, lightFilter: 0, emission: 15, hardness: -1, sound: 'glass',
});

// ---------------------------------------------------------------------------
// Menuiserie : porte, portillon, lit
// ---------------------------------------------------------------------------

/**
 * Les trois familles partagent la même convention d'orientation que les
 * escaliers : `facing` désigne la direction vers laquelle le bloc « regarde ».
 *
 * - une porte est un panneau mince plaqué contre le bord `facing` du voxel ;
 *   ouverte, le panneau pivote d'un quart de tour et se plaque sur le côté ;
 * - un portillon fermé barre le passage à mi-hauteur ; ouvert, il ne reste que
 *   les deux montants, et on passe ;
 * - un lit occupe le bas du voxel, la tête portant l'oreiller.
 */
export const FACINGS = ['north', 'south', 'west', 'east'] as const;
export type Facing = (typeof FACINGS)[number];

/** Quart de tour à appliquer à la texture du dessus, par orientation. */
const FACING_ROT: Record<Facing, number> = { north: 0, south: 2, west: 3, east: 1 };

const T = 3 / 16; // épaisseur d'un panneau de porte

/** Panneau plaqué contre le bord `facing`. */
const PANEL: Record<Facing, Box> = {
  north: [0, 0, 0, 1, 1, T],
  south: [0, 0, 1 - T, 1, 1, 1],
  west: [0, 0, 0, T, 1, 1],
  east: [1 - T, 0, 0, 1, 1, 1],
};
const LT = 2 / 16; // épaisseur d'une échelle
/** Panneau d'échelle, plaqué contre le mur porteur. */
const LADDER_PANEL: Record<Facing, Box> = {
  north: [0, 0, 0, 1, 1, LT],
  south: [0, 0, 1 - LT, 1, 1, 1],
  west: [0, 0, 0, LT, 1, 1],
  east: [1 - LT, 0, 0, 1, 1, 1],
};
/** Quart de tour dans le sens horaire : la porte ouverte se plaque sur ce côté. */
const OPEN_OF: Record<Facing, Facing> = { north: 'east', east: 'south', south: 'west', west: 'north' };

for (const facing of FACINGS) {
  for (const [half, texture, label] of [['lower', 'door_lower', 'bas'], ['upper', 'door_upper', 'haut']] as const) {
    for (const [state, box] of [['closed', PANEL[facing]], ['open', PANEL[OPEN_OF[facing]]]] as const) {
      define(`oak_door_${facing}_${half}_${state}`, {
        name: `Porte de chêne (${label})`,
        textures: texture,
        layer: RenderLayer.Cutout,
        opaque: false,
        lightFilter: 0,
        hardness: 3,
        tool: 'axe',
        sound: 'wood',
        flammable: true,
        // Une seule clé d'objet pour les seize variantes, et seule la moitié
        // basse la rend : sinon casser une porte donnerait deux portes.
        drop: half === 'lower' ? 'oak_door' : 'air',
        boxes: [box],
      });
    }
  }
}

/** Montants du portillon ouvert : le passage est libre entre les deux. */
const GATE_POSTS: Record<Facing, [Box, Box]> = {
  north: [[0, 0.3, 0, 2 / 16, 1, T], [14 / 16, 0.3, 0, 1, 1, T]],
  south: [[0, 0.3, 1 - T, 2 / 16, 1, 1], [14 / 16, 0.3, 1 - T, 1, 1, 1]],
  west: [[0, 0.3, 0, T, 1, 2 / 16], [0, 0.3, 14 / 16, T, 1, 1]],
  east: [[1 - T, 0.3, 0, 1, 1, 2 / 16], [1 - T, 0.3, 14 / 16, 1, 1, 1]],
};
/** Battant fermé : une barrière pleine à mi-hauteur, en travers du passage. */
const GATE_LEAF: Record<Facing, Box> = {
  north: [0, 0.3, 0, 1, 1, T],
  south: [0, 0.3, 1 - T, 1, 1, 1],
  west: [0, 0.3, 0, T, 1, 1],
  east: [1 - T, 0.3, 0, 1, 1, 1],
};

for (const facing of FACINGS) {
  for (const state of ['closed', 'open'] as const) {
    define(`oak_fence_gate_${facing}_${state}`, {
      name: 'Portillon de chêne',
      textures: 'oak_planks',
      opaque: false,
      lightFilter: 0,
      // Ouvert, le portillon ne barre plus rien : les montants sont décoratifs.
      solid: state === 'closed',
      hardness: 2,
      tool: 'axe',
      sound: 'wood',
      flammable: true,
      drop: 'oak_fence_gate',
      boxes: state === 'closed' ? [GATE_LEAF[facing]] : GATE_POSTS[facing],
    });
  }
}

for (const facing of FACINGS) {
  for (const [half, top, label] of [['foot', 'bed_foot', 'pied'], ['head', 'bed_head', 'tête']] as const) {
    define(`red_bed_${facing}_${half}`, {
      name: `Lit rouge (${label})`,
      textures: { top, bottom: 'oak_planks', side: 'bed_side' },
      opaque: false,
      lightFilter: 15,
      hardness: 0.4,
      sound: 'wool',
      flammable: true,
      // Comme la porte : une seule des deux moitiés rend l'objet.
      drop: half === 'foot' ? 'red_bed' : 'air',
      // La tête d'un lit orienté « north » a son oreiller au nord : la texture
      // du dessus tourne avec l'orientation.
      rotTop: FACING_ROT[facing],
      minY: 0,
      maxY: 0.5625,
    });
  }
}

/**
 * Échelle : un panneau ajouré plaqué contre le mur qui la porte. `facing`
 * désigne le côté où se trouve ce mur — la même convention que la porte.
 *
 * Elle ne bloque pas le passage : on entre dedans, et c'est justement le
 * contact qui déclenche l'escalade.
 */
for (const facing of FACINGS) {
  define(`ladder_${facing}`, {
    name: 'Échelle',
    textures: 'ladder',
    layer: RenderLayer.Cutout,
    solid: false,
    opaque: false,
    lightFilter: 0,
    climbable: true,
    hardness: 0.4,
    tool: 'axe',
    sound: 'wood',
    flammable: true,
    drop: 'ladder',
    boxes: [LADDER_PANEL[facing]],
  });
}

/**
 * Barrière. Un seul identifiant : sa silhouette est recalculée à chaque
 * maillage d'après ses voisins. Elle est plus haute qu'un bloc pour qu'on ne
 * l'enjambe pas — c'est tout l'intérêt d'un enclos.
 */
define('oak_fence', {
  name: 'Barrière de chêne',
  textures: 'oak_planks',
  render: RenderKind.Fence,
  layer: RenderLayer.Cutout,
  solid: true,
  opaque: false,
  lightFilter: 0,
  hardness: 2,
  tool: 'axe',
  sound: 'wood',
  flammable: true,
});

/**
 * Trappe. Fermée, c'est un panneau au sol qu'on foule ; ouverte, il bascule à
 * la verticale contre l'un des quatre côtés.
 *
 * L'état fermé ne retient pas son orientation : elle serait invisible, et
 * quatre identifiants de plus pour une information qu'on ne voit pas était un
 * luxe que le budget ne permettait plus.
 */
const TRAPDOOR_SHUT: Box = [0, 0, 0, 1, 3 / 16, 1];

define('oak_trapdoor_closed', {
  name: 'Trappe de chêne',
  textures: 'trapdoor',
  layer: RenderLayer.Cutout,
  solid: true,
  opaque: false,
  lightFilter: 0,
  hardness: 3,
  tool: 'axe',
  sound: 'wood',
  flammable: true,
  drop: 'oak_trapdoor',
  boxes: [TRAPDOOR_SHUT],
});
for (const facing of FACINGS) {
  define(`oak_trapdoor_open_${facing}`, {
    name: 'Trappe de chêne',
    textures: 'trapdoor',
    layer: RenderLayer.Cutout,
    // Ouverte, elle ne porte plus rien : on tombe au travers, et c'est le but.
    solid: false,
    opaque: false,
    lightFilter: 0,
    hardness: 3,
    tool: 'axe',
    sound: 'wood',
    flammable: true,
    drop: 'oak_trapdoor',
    boxes: [PANEL[facing]],
  });
}

/**
 * Lucky bloc. Ce qu'il rend est tiré au sort à la casse, du trésor à la
 * mauvaise surprise ; c'est le jeu qui décide, pas la table de butin.
 */
define('lucky_block', {
  name: 'Lucky bloc',
  textures: 'lucky_block',
  hardness: 1.2,
  sound: 'wood',
  emission: 3,
  drop: 'air',
});

/** Carottes : une culture, comme le blé. */
define('carrots', {
  name: 'Carottes',
  textures: 'carrots',
  render: RenderKind.Cross,
  layer: RenderLayer.Cutout,
  solid: false,
  opaque: false,
  lightFilter: 0,
  hardness: 0,
  sound: 'grass',
  flammable: true,
  drop: 'carrot',
  dropCount: [1, 3],
});

// ---------------------------------------------------------------------------
// Identifiants sur 16 bits : tout ce qui suit dépasse l'ancienne limite de 256.
// ---------------------------------------------------------------------------

/** Premier bloc ajouté après le passage aux identifiants 16 bits. */
export const FIRST_V2_BLOCK = BLOCKS.length;

/**
 * Fait tourner une boîte dessinée « face avant au nord » (vers -Z) pour
 * qu'elle regarde vers `facing`. On tourne autour du centre du voxel.
 */
function turn(b: Box, facing: Facing): Box {
  const map = (x: number, z: number): [number, number] => {
    switch (facing) {
      case 'north': return [x, z];
      case 'south': return [1 - x, 1 - z];
      case 'west': return [z, 1 - x];
      case 'east': return [1 - z, x];
    }
  };
  const [ax, az] = map(b[0], b[2]);
  const [bx, bz] = map(b[3], b[5]);
  return [Math.min(ax, bx), b[1], Math.min(az, bz), Math.max(ax, bx), b[4], Math.max(az, bz)];
}

interface FurnitureSpec {
  key: string;
  name: string;
  boxes: Box[];
  boxTextures: BoxTextures[];
  hardness?: number;
  emission?: number;
  sound?: BlockDef['sound'];
  solid?: boolean;
  tool?: ToolKind;
}

/** Un meuble orienté : quatre identifiants, un par direction de sa façade. */
function furniture(spec: FurnitureSpec): void {
  for (const facing of FACINGS) {
    define(`${spec.key}_${facing}`, {
      name: spec.name,
      textures: spec.boxTextures[0].side ?? 'missing',
      layer: RenderLayer.Cutout,
      opaque: false,
      lightFilter: 0,
      solid: spec.solid ?? true,
      hardness: spec.hardness ?? 1,
      tool: spec.tool ?? 'pickaxe',
      sound: spec.sound ?? 'metal',
      emission: spec.emission ?? 0,
      drop: spec.key,
      boxes: spec.boxes.map((b) => turn(b, facing)),
      boxTextures: spec.boxTextures,
      front: facing,
      stretch: true,
    });
  }
}

// --- Coin gamer -------------------------------------------------------------

/** Console de salon posée sur son socle, l'écran tourné vers le joueur. */
furniture({
  key: 'switch2',
  name: 'Console Switch 2',
  boxes: [
    [0.18, 0, 0.42, 0.82, 0.3, 0.62],
    [0.06, 0.18, 0.46, 0.94, 0.62, 0.52],
  ],
  boxTextures: [
    { top: 'switch_dock', side: 'switch_dock', front: 'switch_dock_front' },
    { top: 'switch_back', side: 'switch_back', bottom: 'switch_back', front: 'switch_screen' },
  ],
  hardness: 0.6,
  emission: 4,
});

/** Tour de PC gamer : vitre latérale, ventilateurs et bandeaux lumineux. */
furniture({
  key: 'gaming_pc',
  name: 'PC gamer',
  boxes: [[0.24, 0, 0.08, 0.76, 0.94, 0.92]],
  boxTextures: [{ top: 'pc_top', bottom: 'pc_dark', side: 'pc_side', front: 'pc_front' }],
  hardness: 1.5,
  emission: 8,
});

/** Écran gamer et son clavier rétroéclairé. */
furniture({
  key: 'gaming_monitor',
  name: 'Écran gamer',
  boxes: [
    [0.34, 0, 0.56, 0.66, 0.05, 0.8],
    [0.46, 0.05, 0.64, 0.54, 0.34, 0.7],
    [0.02, 0.28, 0.56, 0.98, 0.86, 0.64],
    [0.08, 0, 0.06, 0.92, 0.06, 0.36],
  ],
  boxTextures: [
    { side: 'pc_dark' },
    { side: 'pc_dark' },
    { side: 'pc_dark', front: 'monitor_screen' },
    { top: 'keyboard_rgb', side: 'pc_dark' },
  ],
  hardness: 1,
  emission: 6,
});

/** Siège gamer : piétement étoile, vérin, assise, haut dossier baquet. */
furniture({
  key: 'gaming_chair',
  name: 'Siège gamer',
  boxes: [
    [0.14, 0, 0.14, 0.86, 0.08, 0.86],
    [0.44, 0.08, 0.44, 0.56, 0.36, 0.56],
    [0.12, 0.36, 0.1, 0.88, 0.5, 0.86],
    [0.14, 0.5, 0.74, 0.86, 1, 0.9],
  ],
  boxTextures: [
    { side: 'chair_black' },
    { side: 'pc_dark' },
    { top: 'chair_seat', side: 'chair_black' },
    { side: 'chair_black', top: 'chair_black', front: 'chair_back' },
  ],
  hardness: 0.8,
  sound: 'wool',
  tool: 'axe',
});

/** Bureau gamer : un plateau noir cerclé de lumière sur deux pieds pleins. */
define('gaming_desk', {
  name: 'Bureau gamer',
  textures: 'desk_top',
  layer: RenderLayer.Cutout,
  opaque: false,
  lightFilter: 0,
  hardness: 1.5,
  tool: 'axe',
  sound: 'wood',
  emission: 3,
  boxes: [
    [0, 0.8, 0, 1, 0.92, 1],
    [0.04, 0, 0.1, 0.14, 0.8, 0.9],
    [0.86, 0, 0.1, 0.96, 0.8, 0.9],
  ],
  boxTextures: [
    { top: 'desk_top', bottom: 'pc_dark', side: 'desk_edge' },
    { side: 'pc_dark' },
    { side: 'pc_dark' },
  ],
  stretch: true,
});

/** Lampe RGB : un cube de lumière aux couleurs de l'arc-en-ciel. */
define('rgb_lamp', { name: 'Lampe RGB', textures: 'rgb_lamp', hardness: 0.3, emission: 15, sound: 'glass' });

/** Djembé : fût de bois sculpté, peau tendue. Clic droit pour en jouer. */
define('djembe', {
  name: 'Djembé',
  textures: 'djembe_side',
  layer: RenderLayer.Cutout,
  opaque: false,
  lightFilter: 0,
  hardness: 0.8,
  tool: 'axe',
  sound: 'wood',
  flammable: true,
  boxes: [
    [0.3, 0, 0.3, 0.7, 0.42, 0.7],
    [0.2, 0.42, 0.2, 0.8, 0.92, 0.8],
    [0.18, 0.84, 0.18, 0.82, 0.94, 0.82],
  ],
  boxTextures: [
    { side: 'djembe_wood', top: 'djembe_wood', bottom: 'djembe_wood' },
    { side: 'djembe_side', top: 'djembe_skin', bottom: 'djembe_wood' },
    { side: 'djembe_rim', top: 'djembe_skin', bottom: 'djembe_wood' },
  ],
  stretch: true,
});

// --- Bases secrètes -----------------------------------------------------------

/**
 * Faux blocs : ils ont l'air pleins, mais on passe au travers. Un mur de
 * pierre qui n'en est pas un, une pelouse qui cache un puits.
 */
define('fake_stone_bricks', {
  name: 'Fausse brique de pierre', textures: 'stone_bricks', solid: false, hardness: 1.5, tool: 'pickaxe',
});
define('fake_bookshelf', {
  name: 'Fausse bibliothèque',
  textures: { top: 'oak_planks', bottom: 'oak_planks', side: 'bookshelf' },
  solid: false, hardness: 1.5, tool: 'axe', sound: 'wood', flammable: true,
});
define('fake_grass', {
  name: 'Fausse herbe',
  textures: { top: 'grass_top', bottom: 'dirt', side: 'grass_side' },
  solid: false, hardness: 0.6, tool: 'shovel', sound: 'grass', tint: GRASS_TINT,
});

/**
 * Portes secrètes : fermées, rien ne les distingue d'un mur. Un clic droit (ou
 * un levier voisin) les escamote dans le sol, avec toutes leurs voisines.
 */
const SUNK: Box = [0, 0, 0, 1, 1 / 16, 1];
for (const [key, name, textures, sound, tool] of [
  ['secret_bookshelf', 'Bibliothèque secrète', { top: 'oak_planks', bottom: 'oak_planks', side: 'bookshelf' }, 'wood', 'axe'],
  ['secret_stone', 'Mur secret', { top: 'stone_bricks', bottom: 'stone_bricks', side: 'stone_bricks' }, 'stone', 'pickaxe'],
] as const) {
  define(`${key}_closed`, { name, textures, hardness: 2, tool, sound, drop: key });
  define(`${key}_open`, {
    name, textures, layer: RenderLayer.Cutout, opaque: false, lightFilter: 0,
    solid: false, hardness: 2, tool, sound, drop: key, boxes: [SUNK],
  });
}

/** Levier : il ouvre et ferme les portes secrètes alentour. */
for (const state of ['off', 'on'] as const) {
  const z0 = state === 'off' ? 0.56 : 0.32;
  define(`lever_${state}`, {
    name: 'Levier',
    textures: 'cobblestone',
    layer: RenderLayer.Cutout,
    opaque: false,
    lightFilter: 0,
    solid: false,
    hardness: 0.5,
    sound: 'stone',
    emission: state === 'on' ? 5 : 0,
    drop: 'lever',
    boxes: [
      [0.3, 0, 0.24, 0.7, 0.12, 0.76],
      [0.45, 0.12, z0, 0.55, 0.58, z0 + 0.1],
      [0.42, 0.58, z0 - 0.03, 0.58, 0.72, z0 + 0.13],
    ],
    boxTextures: [
      { side: 'cobblestone' },
      { side: 'lever_handle' },
      { side: state === 'on' ? 'lever_knob_on' : 'lever_knob_off' },
    ],
    stretch: true,
  });
}

// --- Mode « Vole un œuf » --------------------------------------------------------

/** Tapis roulant : les œufs y défilent de zone en zone. */
define('conveyor', { name: 'Tapis roulant', textures: { top: 'conveyor', bottom: 'smooth_stone', side: 'conveyor_side' }, hardness: -1, sound: 'metal' });
/** Tapis administratif : il ne tourne que pendant l'Admin Abuse. */
define('admin_conveyor', { name: 'Tapis administratif', textures: { top: 'admin_conveyor', bottom: 'smooth_stone', side: 'conveyor_side' }, hardness: -1, sound: 'metal', emission: 6 });
/** Socle d'une base : un œuf y pousse et rapporte des pièces. */
define('egg_pedestal', {
  name: 'Socle à œuf',
  textures: { top: 'pedestal_top', side: 'quartz', bottom: 'quartz' },
  layer: RenderLayer.Cutout, opaque: false, lightFilter: 0, hardness: -1, sound: 'stone',
  boxes: [[0.12, 0, 0.12, 0.88, 0.25, 0.88], [0.25, 0.25, 0.25, 0.75, 0.5, 0.75]],
});
/** Totem d'une base : clic droit pour la prendre. */
define('base_totem', { name: 'Totem de base', textures: { top: 'gold_block', bottom: 'gold_block', side: 'base_totem' }, hardness: -1, sound: 'wood', emission: 4 });
/** Bouton de verrou : ferme la base derrière une barrière laser. */
define('base_lock', { name: 'Verrou de base', textures: { top: 'iron_block', bottom: 'iron_block', side: 'base_lock' }, hardness: -1, sound: 'metal', emission: 3 });
/** Barrière laser : infranchissable tant que la base est verrouillée. */
define('laser', {
  name: 'Barrière laser', textures: 'laser', layer: RenderLayer.Translucent, opaque: false, lightFilter: 0,
  hardness: -1, sound: 'glass', emission: 10, drop: 'air',
});

export const AIR = 0;
export const BLOCK_COUNT = BLOCKS.length;

/** Table dense pour les accès chauds du mailleur (évite les indirections d'objet). */
export const IS_OPAQUE = new Uint8Array(BLOCK_COUNT);
export const IS_SOLID = new Uint8Array(BLOCK_COUNT);
export const LIGHT_FILTER = new Uint8Array(BLOCK_COUNT);
export const EMISSION = new Uint8Array(BLOCK_COUNT);
export const RENDER_KIND = new Uint8Array(BLOCK_COUNT);
export const RENDER_LAYER = new Uint8Array(BLOCK_COUNT);
export const IS_FLUID = new Uint8Array(BLOCK_COUNT);
export const IS_REPLACEABLE = new Uint8Array(BLOCK_COUNT);
export const TINTS = new Uint32Array(BLOCK_COUNT);
/** Emprise verticale : 1 quand le bloc remplit son voxel. */
export const MIN_Y = new Float32Array(BLOCK_COUNT);
export const MAX_Y = new Float32Array(BLOCK_COUNT);
/** Le bloc n'occupe pas tout son voxel : géométrie et collision à part. */
export const IS_PARTIAL = new Uint8Array(BLOCK_COUNT);
/** Nombre de boîtes composant le bloc (1 pour un cube ou une dalle, 2 pour un escalier). */
export const SHAPE_COUNT = new Uint8Array(BLOCK_COUNT);
/** Boîtes aplaties : six flottants par boîte, quatre boîtes par bloc au plus. */
export const MAX_BOXES = 4;
export const SHAPE_BOXES = new Float32Array(BLOCK_COUNT * MAX_BOXES * 6);
/** [top, bottom, side] aplatis par identifiant de bloc. */
export const TEX_LAYERS = new Uint16Array(BLOCK_COUNT * 3);
/** Quarts de tour de la texture du dessus, 0..3. */
export const ROT_TOP = new Uint8Array(BLOCK_COUNT);
/** Le bloc se grimpe (échelle). */
export const IS_CLIMBABLE = new Uint8Array(BLOCK_COUNT);
/** Portillon : une barrière voisine s'y raccorde. */
export const IS_GATE = new Uint8Array(BLOCK_COUNT);
/** Textures par boîte : [dessus, dessous, côté, façade] × MAX_BOXES. */
export const BOX_TEX = new Uint16Array(BLOCK_COUNT * MAX_BOXES * 4);
/** Direction de la façade : 0 aucune, 1 nord (-Z), 2 sud (+Z), 3 ouest (-X), 4 est (+X). */
export const FRONT_DIR = new Uint8Array(BLOCK_COUNT);
/** Textures étirées sur chaque face (meubles). */
export const STRETCH_UV = new Uint8Array(BLOCK_COUNT);
const FRONT_CODE = { north: 1, south: 2, west: 3, east: 4 } as const;

for (const b of BLOCKS) {
  IS_OPAQUE[b.id] = b.opaque ? 1 : 0;
  IS_SOLID[b.id] = b.solid ? 1 : 0;
  LIGHT_FILTER[b.id] = b.lightFilter;
  EMISSION[b.id] = b.emission;
  RENDER_KIND[b.id] = b.render;
  RENDER_LAYER[b.id] = b.layer;
  IS_FLUID[b.id] = b.fluid ? 1 : 0;
  IS_REPLACEABLE[b.id] = b.replaceable ? 1 : 0;
  TINTS[b.id] = b.tint;
  MIN_Y[b.id] = b.minY;
  MAX_Y[b.id] = b.maxY;
  const boxes: Box[] = b.boxes ?? [[0, b.minY, 0, 1, b.maxY, 1]];
  SHAPE_COUNT[b.id] = boxes.length;
  for (let k = 0; k < boxes.length && k < MAX_BOXES; k++) {
    SHAPE_BOXES.set(boxes[k], (b.id * MAX_BOXES + k) * 6);
  }
  IS_PARTIAL[b.id] = b.boxes !== undefined || b.minY > 0 || b.maxY < 1 ? 1 : 0;
  TEX_LAYERS[b.id * 3 + 0] = b.layers.top;
  TEX_LAYERS[b.id * 3 + 1] = b.layers.bottom;
  TEX_LAYERS[b.id * 3 + 2] = b.layers.side;
  ROT_TOP[b.id] = b.rotTop;
  IS_CLIMBABLE[b.id] = b.climbable ? 1 : 0;
  IS_GATE[b.id] = b.key.startsWith('oak_fence_gate_') ? 1 : 0;
  FRONT_DIR[b.id] = b.front ? FRONT_CODE[b.front] : 0;
  STRETCH_UV[b.id] = b.stretch ? 1 : 0;
  for (let k = 0; k < MAX_BOXES; k++) {
    const bt = b.boxTextures?.[k];
    const top = bt?.top ?? bt?.side ?? b.textures.top;
    const side = bt?.side ?? b.textures.side;
    const o = (b.id * MAX_BOXES + k) * 4;
    BOX_TEX[o] = tex(top);
    BOX_TEX[o + 1] = tex(bt?.bottom ?? bt?.top ?? bt?.side ?? b.textures.bottom);
    BOX_TEX[o + 2] = tex(side);
    BOX_TEX[o + 3] = tex(bt?.front ?? (bt ? side : b.textures.front ?? side));
  }
}

export const TEXTURE_NAMES: readonly string[] = TEXTURE_ORDER;

export function blockId(key: string): number {
  const b = BLOCK_BY_KEY.get(key);
  if (!b) throw new Error(`Bloc inconnu : ${key}`);
  return b.id;
}

export function block(id: number): BlockDef {
  return BLOCKS[id] ?? BLOCKS[0];
}

/** Raccourcis fréquemment utilisés par la génération de terrain. */
export const B = {
  air: 0,
  stone: blockId('stone'),
  grass: blockId('grass_block'),
  dirt: blockId('dirt'),
  coarse_dirt: blockId('coarse_dirt'),
  cobblestone: blockId('cobblestone'),
  bedrock: blockId('bedrock'),
  sand: blockId('sand'),
  red_sand: blockId('red_sand'),
  gravel: blockId('gravel'),
  clay: blockId('clay'),
  water: blockId('water'),
  lava: blockId('lava'),
  coal_ore: blockId('coal_ore'),
  iron_ore: blockId('iron_ore'),
  gold_ore: blockId('gold_ore'),
  diamond_ore: blockId('diamond_ore'),
  redstone_ore: blockId('redstone_ore'),
  lapis_ore: blockId('lapis_ore'),
  emerald_ore: blockId('emerald_ore'),
  oak_log: blockId('oak_log'),
  birch_log: blockId('birch_log'),
  spruce_log: blockId('spruce_log'),
  jungle_log: blockId('jungle_log'),
  oak_leaves: blockId('oak_leaves'),
  birch_leaves: blockId('birch_leaves'),
  spruce_leaves: blockId('spruce_leaves'),
  jungle_leaves: blockId('jungle_leaves'),
  snow: blockId('snow_block'),
  ice: blockId('ice'),
  packed_ice: blockId('packed_ice'),
  sandstone: blockId('sandstone'),
  andesite: blockId('andesite'),
  granite: blockId('granite'),
  diorite: blockId('diorite'),
  cactus: blockId('cactus'),
  tall_grass: blockId('tall_grass'),
  fern: blockId('fern'),
  dead_bush: blockId('dead_bush'),
  dandelion: blockId('dandelion'),
  poppy: blockId('poppy'),
  blue_orchid: blockId('blue_orchid'),
  brown_mushroom: blockId('brown_mushroom'),
  red_mushroom: blockId('red_mushroom'),
  sugar_cane: blockId('sugar_cane'),
  pumpkin: blockId('pumpkin'),
  melon: blockId('melon'),
  torch: blockId('torch'),
  glowstone: blockId('glowstone'),
  obsidian: blockId('obsidian'),
  mossy_cobblestone: blockId('mossy_cobblestone'),
  // Matériaux de structures (villages, épaves, portails engloutis).
  oak_planks: blockId('oak_planks'),
  birch_planks: blockId('birch_planks'),
  spruce_planks: blockId('spruce_planks'),
  jungle_planks: blockId('jungle_planks'),
  glass: blockId('glass'),
  stone_bricks: blockId('stone_bricks'),
  cracked_stone_bricks: blockId('cracked_stone_bricks'),
  bricks: blockId('bricks'),
  chest: blockId('chest'),
  crafting_table: blockId('crafting_table'),
  furnace: blockId('furnace'),
  bookshelf: blockId('bookshelf'),
  prismarine: blockId('prismarine'),
  dark_prismarine: blockId('dark_prismarine'),
  sea_lantern: blockId('sea_lantern'),
  jack_o_lantern: blockId('jack_o_lantern'),
  quartz_block: blockId('quartz_block'),
  wheat: blockId('wheat'),
  oak_slab: blockId('oak_slab'),
  spruce_slab: blockId('spruce_slab'),
  cobblestone_slab: blockId('cobblestone_slab'),
  sandstone_slab: blockId('sandstone_slab'),
  white_wool: blockId('white_wool'),
  red_wool: blockId('red_wool'),
  brown_terracotta: blockId('brown_terracotta'),
  // Nether et End.
  netherrack: blockId('netherrack'),
  soul_sand: blockId('soul_sand'),
  magma_block: blockId('magma_block'),
  glowing_obsidian: blockId('glowing_obsidian'),
  ancient_debris: blockId('ancient_debris'),
  netherite_block: blockId('netherite_block'),
  nether_quartz_ore: blockId('nether_quartz_ore'),
  end_stone: blockId('end_stone'),
  end_portal_frame: blockId('end_portal_frame'),
  end_portal_frame_filled: blockId('end_portal_frame_filled'),
  nether_portal: blockId('nether_portal'),
  oak_fence: blockId('oak_fence'),
  oak_fence_gate: blockId('oak_fence_gate_north_closed'),
  carrots: blockId('carrots'),
  lucky_block: blockId('lucky_block'),
  end_portal: blockId('end_portal'),
  nether_bricks: blockId('nether_bricks'),
  purpur_block: blockId('purpur_block'),
  end_crystal: blockId('end_crystal'),
  dragon_egg: blockId('dragon_egg'),
} as const;
