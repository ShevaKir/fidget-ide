import { describe, expect, it } from 'vitest';
import { moveTool, placeTools } from './placement';

const defaults = [
  { id: 'sessions', side: 'left' as const },
  { id: 'files', side: 'left' as const },
  { id: 'changes', side: 'left' as const },
  { id: 'inspector', side: 'right' as const },
  { id: 'git', side: 'right' as const },
];

describe('placeTools', () => {
  it('uses the default sides before the first move', () => {
    expect(placeTools(null, defaults)).toEqual({
      left: ['sessions', 'files', 'changes'],
      right: ['inspector', 'git'],
    });
  });

  it('keeps the saved order, drops gone windows and adds new ones to their side', () => {
    const saved = { left: ['files', 'removed', 'sessions'], right: ['changes', 'inspector'] };
    expect(placeTools(saved, defaults)).toEqual({
      left: ['files', 'sessions'],
      right: ['changes', 'inspector', 'git'],
    });
  });

  it('keeps a window once when a broken save lists it twice', () => {
    const saved = { left: ['files'], right: ['files'] };
    expect(placeTools(saved, defaults).right).not.toContain('files');
  });
});

describe('moveTool', () => {
  const placement = { left: ['sessions', 'files', 'changes'], right: ['inspector', 'git'] };

  it('moves down and up within a side', () => {
    expect(moveTool(placement, 'sessions', 'left', 3).left).toEqual([
      'files',
      'changes',
      'sessions',
    ]);
    expect(moveTool(placement, 'changes', 'left', 0).left).toEqual([
      'changes',
      'sessions',
      'files',
    ]);
    expect(moveTool(placement, 'files', 'left', 2)).toEqual(placement);
  });

  it('moves to the other side at the drop position', () => {
    expect(moveTool(placement, 'changes', 'right', 1)).toEqual({
      left: ['sessions', 'files'],
      right: ['inspector', 'changes', 'git'],
    });
  });

  it('ignores an unknown window', () => {
    expect(moveTool(placement, 'nope', 'right', 0)).toBe(placement);
  });
});
