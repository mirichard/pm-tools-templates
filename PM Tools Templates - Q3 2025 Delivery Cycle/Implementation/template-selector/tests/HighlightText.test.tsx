import React from 'react';
import { render } from '@testing-library/react';
import { HighlightText } from '../src/components/HighlightText';
import { highlightLiteralParts } from '../src/components/highlightLiteralParts';

test('treats search metacharacters as literal text, including invalid regex syntax', () => {
  const { container, rerender } = render(<HighlightText text="A[ a+ aa a+" highlight="[" />);
  expect(container.querySelector('mark')?.textContent).toBe('[');
  rerender(<HighlightText text="A[ a+ aa a+" highlight="a+" />);
  expect(Array.from(container.querySelectorAll('mark'), element => element.textContent)).toEqual(['a+', 'a+']);
});

test('highlights repeated case-insensitive matches and preserves the original text', () => {
  const text = 'PM pm Éé ß İ';
  const { container } = render(<HighlightText text={text} highlight="pm" />);
  expect(Array.from(container.querySelectorAll('mark'), element => element.textContent)).toEqual(['PM', 'pm']);
  expect(container.textContent).toBe(text);
  expect(highlightLiteralParts('Éé ß İ', 'é')).toEqual([
    { text: 'É', matched: true }, { text: 'é', matched: true }, { text: ' ß İ', matched: false }
  ]);
});

test('regex-like nested repetitions remain literal and do not execute a pattern', () => {
  const text = 'a'.repeat(100_000) + '!';
  expect(highlightLiteralParts(text, '(a+)+$')).toEqual([{ text, matched: false }]);
});
