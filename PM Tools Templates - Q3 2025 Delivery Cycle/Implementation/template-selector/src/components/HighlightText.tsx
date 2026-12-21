import React from 'react';
import { highlightLiteralParts } from './highlightLiteralParts';

interface HighlightTextProps {
  text: string;
  highlight: string;
}

export const HighlightText: React.FC<HighlightTextProps> = ({ text, highlight }) => {
  if (!highlight.trim()) {
    return <span>{text}</span>;
  }

  return (
    <span>
      {highlightLiteralParts(text, highlight).map((part, i) => (
        part.matched ? (
          <mark key={i} className="highlight">{part.text}</mark>
        ) : (
          <span key={i}>{part.text}</span>
        )
      ))}
    </span>
  );
};
