import type { ToolPlacement } from '../../../shared/layout';
import type { ToolSide } from '../store/layout';

/**
 * Where tool windows sit (D-116): the user's saved placement, without windows that no
 * longer exist, plus new windows at the end of their default side.
 */
export function placeTools(
  saved: ToolPlacement | null,
  defaults: { id: string; side: ToolSide }[],
): ToolPlacement {
  const known = new Set(defaults.map((tool) => tool.id));
  const seen = new Set<string>();
  const keep = (ids: string[]) =>
    ids.filter((id) => {
      if (!known.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  const placement = { left: keep(saved?.left ?? []), right: keep(saved?.right ?? []) };
  for (const tool of defaults) {
    if (!seen.has(tool.id)) placement[tool.side].push(tool.id);
  }
  return placement;
}

/**
 * Puts a window at `index` of a side, counted in that side's list before the move, so a
 * drop before the third button lands third whichever side the window came from.
 */
export function moveTool(
  placement: ToolPlacement,
  id: string,
  side: ToolSide,
  index: number,
): ToolPlacement {
  const from: ToolSide | undefined = placement.left.includes(id)
    ? 'left'
    : placement.right.includes(id)
      ? 'right'
      : undefined;
  if (!from) return placement;
  const oldIndex = placement[from].indexOf(id);
  const next = {
    left: placement.left.filter((item) => item !== id),
    right: placement.right.filter((item) => item !== id),
  };
  const target = from === side && oldIndex < index ? index - 1 : index;
  next[side].splice(Math.max(0, Math.min(target, next[side].length)), 0, id);
  return next;
}

export function sideOf(placement: ToolPlacement, id: string): ToolSide | undefined {
  if (placement.left.includes(id)) return 'left';
  if (placement.right.includes(id)) return 'right';
  return undefined;
}
