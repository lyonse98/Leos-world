// Story metadata persisted on story_library (Erik, Dec 31, 2026):
// tags + intrinsic compellingness score travel with the row so
// future users/areas inherit the judgment instead of recomputing
// it from client-side registries alone. The stored score is the
// story's own quality; distance, heading, and heard-state remain
// serve-time context and are never baked into the row.

import { tagsFor } from '../data/routeTags';
import { STORY_SHAPE, type StoryShapeEntry } from '../data/storyShape';
import { isTier1HouseException } from '../data/tier1HouseExceptions';

export const COMPELLING_SCORE_VERSION = 'compelling-v1';

export interface StoryMetadata {
  tags: string[];
  compellingScore: number;
  compellingScoreVersion: string;
}

function derivedShape(storyText: string): StoryShapeEntry {
  const words = storyText.trim().split(/\s+/).filter(Boolean).length;
  const opening = storyText.slice(0, 280);
  return {
    lengthClass: words < 170 ? 'short' : words <= 300 ? 'mid' : 'long',
    shapeClass: opening.includes('?') ? 'question-led' : 'chronicle',
    presenceBand: /\b(I|my|me)\b/.test(storyText) ? 'present' : 'thin',
  };
}

/** Intrinsic compellingness: the Dec 31 score without serve-time
 * distance/heading/heard adjustments. */
export function intrinsicCompellingScore(args: {
  placeKey: string;
  placeName?: string;
  angle: string;
  storyText?: string;
}): number {
  const shape =
    STORY_SHAPE[`${args.placeKey}|${args.angle}`] ??
    derivedShape(args.storyText ?? '');
  let score = 30;
  score += { scene: 8, 'question-led': 7, 'then-now': 5, chronicle: 2, plaque: -4 }[
    shape.shapeClass
  ];
  score += { present: 4, thin: 1, zero: -2 }[shape.presenceBand];
  score += shape.lengthClass === 'mid' ? 2 : shape.lengthClass === 'long' ? 1 : 0;
  if (/event|people|cultural|legends|archival|ambient|recent/.test(args.angle)) score += 4;
  if (/origin/.test(args.angle)) score -= 2;
  if (args.placeName && isTier1HouseException(args.placeName)) score += 6;
  return Math.round(score * 10) / 10;
}

export function storyMetadataFor(args: {
  placeKey: string;
  placeName?: string;
  angle: string;
  storyText?: string;
  source?: string;
  tags?: string[];
  compellingScore?: number;
}): StoryMetadata {
  const registered = tagsFor(args.placeKey, args.angle);
  const tags = [
    ...registered.topics,
    ...(registered.tone ? [`tone:${registered.tone}`] : []),
    ...(registered.toneSecondary ? [`tone-secondary:${registered.toneSecondary}`] : []),
    `angle:${args.angle}`,
    ...(args.source ? [`source:${args.source}`] : []),
    ...(args.tags ?? []),
  ]
    .map(t => t.trim())
    .filter(Boolean);
  return {
    tags: [...new Set(tags)],
    compellingScore: args.compellingScore ?? intrinsicCompellingScore(args),
    compellingScoreVersion: COMPELLING_SCORE_VERSION,
  };
}
