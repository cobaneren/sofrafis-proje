import {
  Drumstick,
  Leaf,
  Milk,
  Package,
  Sprout,
  Wheat,
} from 'lucide-react';
import type { PantryCategory } from '../../types/app';

export interface PantryCategoryStyle {
  color: string;
  bg: string;
  Icon: typeof Leaf;
}

export const PANTRY_CATEGORY_META: Record<PantryCategory, PantryCategoryStyle> = {
  sebze_meyve: {
    color: 'var(--cobalt)',
    bg: 'var(--cobalt-soft)',
    Icon: Leaf,
  },
  et_tavuk: {
    color: 'var(--color-protein)',
    bg: 'var(--color-protein-soft)',
    Icon: Drumstick,
  },
  sut_kahvalti: {
    color: 'var(--color-water)',
    bg: 'var(--color-water-soft)',
    Icon: Milk,
  },
  bakliyat: {
    color: 'var(--color-carb)',
    bg: 'var(--color-carb-soft)',
    Icon: Sprout,
  },
  kuru_gida: {
    color: 'var(--color-fat)',
    bg: 'var(--color-fat-soft)',
    Icon: Wheat,
  },
  diger: {
    color: 'var(--color-plan)',
    bg: 'var(--color-plan-soft)',
    Icon: Package,
  },
};
