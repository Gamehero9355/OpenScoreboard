import { describe, expect, it } from 'vitest';
import {
  fieldsWithTwoGroups,
  moveInSequence,
  moveToSequence,
  sequenceDropTarget,
} from '../src/frontend/lib/customSequence';

describe('fieldsWithTwoGroups', () => {
  it('finds the field two groups are pinned to', () => {
    expect(fieldsWithTwoGroups([{ fieldId: '1' }, { fieldId: '1' }], ['1', '2'])).toEqual(['1']);
  });

  it('leaves groups on their own field alone', () => {
    expect(fieldsWithTwoGroups([{ fieldId: '1' }, { fieldId: '2' }], ['1', '2'])).toEqual([]);
  });

  it('counts an unpinned group on the field that already has one', () => {
    expect(fieldsWithTwoGroups([{ fieldId: '1' }, { fieldId: null }], ['1', '2'])).toEqual(['1']);
  });

  it('finds both fields when neither group is pinned', () => {
    expect(fieldsWithTwoGroups([{ fieldId: null }, { fieldId: null }], ['1', '2'])).toEqual([
      '1',
      '2',
    ]);
  });

  it('ignores a single group', () => {
    expect(fieldsWithTwoGroups([{ fieldId: null }], ['1', '2'])).toEqual([]);
  });
});

describe('moveInSequence', () => {
  it('moves an entry across the group border', () => {
    expect(moveInSequence(['g1a', 'g1b', 'g2a', 'g2b'], 2, -1)).toEqual([
      'g1a',
      'g2a',
      'g1b',
      'g2b',
    ]);
  });

  it('returns the same array at the ends', () => {
    const games = ['a', 'b'];

    expect(moveInSequence(games, 0, -1)).toBe(games);
    expect(moveInSequence(games, 1, 1)).toBe(games);
  });
});

describe('moveToSequence', () => {
  it('moves an entry to the top of the list', () => {
    expect(moveToSequence(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });

  it('moves an entry to the bottom of the list', () => {
    expect(moveToSequence(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  });

  it('moves an entry one place across the group border', () => {
    expect(moveToSequence(['g1a', 'g1b', 'g2a', 'g2b'], 2, 1)).toEqual([
      'g1a',
      'g2a',
      'g1b',
      'g2b',
    ]);
  });

  it('returns the same array for a move that changes nothing', () => {
    const games = ['a', 'b'];

    expect(moveToSequence(games, 0, 0)).toBe(games);
    expect(moveToSequence(games, -1, 0)).toBe(games);
    expect(moveToSequence(games, 0, 2)).toBe(games);
  });
});

describe('sequenceDropTarget', () => {
  // Four rows, 100 px each: row N spans y = N*100 .. N*100+100.
  const boxes = [0, 1, 2, 3].map((position) => ({ top: position * 100, height: 100 }));

  it('lands two places up when the centre passes two midpoints above', () => {
    // Dragging row 3 up to a centre of 140 passes only the top row's
    // midpoint (50), so the row lands at index 1 -- two places up.
    expect(sequenceDropTarget(boxes, 3, 140)).toBe(1);

    // Dragging up to a centre of 40 passes no midpoint at all: top place.
    expect(sequenceDropTarget(boxes, 2, 40)).toBe(0);
    expect(sequenceDropTarget(boxes, 3, 40)).toBe(0);
  });

  it('lands two places down when the centre passes two midpoints below', () => {
    expect(sequenceDropTarget(boxes, 0, 260)).toBe(2);
    expect(sequenceDropTarget(boxes, 0, 360)).toBe(3);
  });

  it('keeps one place each way', () => {
    expect(sequenceDropTarget(boxes, 2, 140)).toBe(1);
    expect(sequenceDropTarget(boxes, 1, 260)).toBe(2);
  });

  it('stays in place before any midpoint is passed', () => {
    expect(sequenceDropTarget(boxes, 2, 250)).toBe(2);
    expect(sequenceDropTarget(boxes, 0, 50)).toBe(0);
  });

  it('matches moveToSequence for an upward drag over two rows', () => {
    const target = sequenceDropTarget(boxes, 3, 140);

    expect(moveToSequence(['a', 'b', 'c', 'd'], 3, target)).toEqual(['a', 'd', 'b', 'c']);
  });
});
