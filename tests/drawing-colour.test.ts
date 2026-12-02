import { describe, expect, it } from 'vitest';
import { withAlpha } from '@/chart/theme';
import { joinColor, splitColor } from '@/lib/drawings/color';

describe('drawing colour opacity', () => {
  it('splits and joins colours with an opacity', () => {
    expect(splitColor('#2962ff')).toEqual({ rgb: '#2962ff', alpha: 1 });
    expect(splitColor('#2962ff80')).toEqual({ rgb: '#2962ff', alpha: 0.5 });
    expect(splitColor('#2962ff00').alpha).toBe(0);
    expect(splitColor('red')).toEqual({ rgb: 'red', alpha: 1 });
    expect(joinColor('#2962ff', 1)).toBe('#2962ff');
    expect(joinColor('#2962ff', 0.5)).toBe('#2962ff80');
    expect(joinColor('#2962ff80', 0.25)).toBe('#2962ff40');
    expect(joinColor('#2962ff', 7)).toBe('#2962ff');
    expect(joinColor('#2962ff', -1)).toBe('#2962ff00');
    expect(splitColor(joinColor('#2962ff', 0.3)).alpha).toBe(0.3);
  });

  it('multiplies a colour’s own opacity into fills', () => {
    expect(withAlpha('#ff0000', 0.5)).toBe('rgba(255,0,0,0.5)');
    expect(withAlpha('#ff000080', 0.5)).toBe('rgba(255,0,0,0.251)');
    expect(withAlpha('not a colour', 0.5)).toBe('not a colour');
  });
});
