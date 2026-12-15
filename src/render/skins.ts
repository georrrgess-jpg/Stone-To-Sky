// Tower tier look + the cosmetic skin hook. Visual only: nothing here reads or changes simulation state.
import type { TowerDef } from '../types';

type Ctx = CanvasRenderingContext2D;

/** What a tower (and its shots) should look like at a level/branch. Built by towerTierLook(). */
export interface TierLook {
  lvl: number; branch: number;
  /** Accent colour: gold at level 1, the branch colour (teal / amber) at a final. */
  col: string; rgb: string;
  /** Material of the added structure, climbing a tier with each level: wood -> bronze -> gold (or stone -> iron -> steel). */
  plate: string; plateDark: string; rivet: string;
  /** Silhouette multiplier, extra crew shown, extra barrels/orbs, projectile count and size. */
  height: number; crew: number; orbs: number; volley: number; shotScale: number;
  /** Glow strength 0..1 (0 at level 0). */
  glow: number;
  /** A skin may recolour the accents; set by applySkin(). */
  skin?: string;
}

const BRANCH = ['#34b7c9', '#f08a24'];
const BRANCH_RGB = ['52,183,201', '240,138,36'];
const PLATES: Record<string, string[]> = {
  wood: ['#8a6a45', '#b8864a', '#e0b85a'], clay: ['#a8683f', '#c98a4a', '#e6bd5e'], stone: ['#8d867b', '#b7b0a2', '#e3d6a5'],
  iron: ['#6f747c', '#9aa1ab', '#d9dee6'], steel: ['#7d8791', '#b6c0cc', '#e8eef5'], tech: ['#5b6a86', '#7fb4d8', '#bff4ff'],
};

/**
 * The shared tier descriptor used for tower ornaments and projectile styling. Skins layer on top of it: call
 * applySkin() with the result to let a registered skin change the palette. (def, lvl, branch) in; pure function out.
 */
export function towerTierLook(def: TowerDef, lvl: number, branch: number): TierLook {
  const L = Math.max(0, Math.min(2, lvl | 0)), b = branch === 1 ? 1 : 0;
  const pl = PLATES[def.material] || PLATES.wood;
  const col = L >= 2 ? BRANCH[b] : '#ffe08a';
  return {
    lvl: L, branch: L >= 2 ? b : -1, col, rgb: L >= 2 ? BRANCH_RGB[b] : '255,224,138',
    plate: pl[L], plateDark: L === 0 ? '#5a3f28' : L === 1 ? '#6a4a22' : '#7a5a18', rivet: L >= 2 ? '#fff6c8' : '#e9e2d0',
    height: 1 + 0.06 * L, crew: L, orbs: L >= 2 ? 3 : 0, volley: 1 + L, shotScale: 1 + 0.15 * L + (b && L >= 2 ? 0.1 : 0), glow: L === 0 ? 0 : L === 1 ? 0.35 : 0.8,
  };
}

/**
 * A skin hook. `look` lets a skin recolour the tier accents (return a changed copy); `ornaments` draws extra pieces
 * on the tower after the sprite, in the tower's local frame: (0,0) is the ground point under the tower, y grows down,
 * the tower stands about `h` px tall. `t` is the render clock in seconds.
 */
export interface SkinHook {
  look?(look: TierLook, def: TowerDef): TierLook;
  ornaments?(c: Ctx, def: TowerDef, lvl: number, t: number, look: TierLook, h: number): void;
}

/** Registry: skin id -> hook. The cosmetic-skins module fills this; it is empty here. */
export const SKIN_HOOKS: Record<string, SkinHook> = {};

/**
 * Apply a skin to a tower. Returns the (possibly recoloured) look, and draws the skin's ornaments when `c` is given.
 * Unknown or empty skin ids leave the look unchanged.
 */
export function applySkin(c: Ctx | null, def: TowerDef, skinId: string | undefined, lvl: number, t: number, look?: TierLook, h = 100): TierLook {
  let lk = look || towerTierLook(def, lvl, -1);
  const hook = skinId ? SKIN_HOOKS[skinId] : undefined;
  if (!hook) return lk;
  if (hook.look) lk = hook.look(lk, def) || lk;
  if (c && hook.ornaments) hook.ornaments(c, def, lvl, t, lk, h);
  return lk;
}
