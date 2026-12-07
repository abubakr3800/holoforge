import { describe, expect, it } from 'vitest';
import { formatLength, parseLength } from './units';

describe('formatLength', () => {
  it('shows metres, centimetres and millimetres without trailing zeros', () => {
    expect(formatLength(3.2, 'm')).toBe('3.2');
    expect(formatLength(3.2, 'cm')).toBe('320');
    expect(formatLength(3.2, 'mm')).toBe('3200');
    expect(formatLength(0.2, 'cm')).toBe('20');
    expect(formatLength(0.125, 'm')).toBe('0.125');
  });
});

describe('parseLength', () => {
  it('reads plain numbers in the field unit', () => {
    expect(parseLength('6', 'm')).toBe(6);
    expect(parseLength('320', 'cm')).toBe(3.2);
    expect(parseLength('2400', 'mm')).toBe(2.4);
  });
  it('lets a typed suffix override the field unit', () => {
    expect(parseLength('30 cm', 'm')).toBe(0.3);
    expect(parseLength('1.5m', 'mm')).toBe(1.5);
  });
  it('accepts a comma decimal and Arabic digits', () => {
    expect(parseLength('2,5', 'm')).toBe(2.5);
    expect(parseLength('٣٫٢', 'm')).toBe(3.2);
  });
  it('rounds to a millimetre and rejects text', () => {
    expect(parseLength('1.23456', 'm')).toBe(1.235);
    expect(parseLength('abc', 'm')).toBeNull();
    expect(parseLength('', 'm')).toBeNull();
    expect(parseLength('1..2', 'm')).toBeNull();
  });
});
