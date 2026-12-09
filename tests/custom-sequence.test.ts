import { describe, expect, it } from 'vitest';
import { fieldsWithTwoGroups, moveInSequence } from '../src/frontend/lib/customSequence';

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
