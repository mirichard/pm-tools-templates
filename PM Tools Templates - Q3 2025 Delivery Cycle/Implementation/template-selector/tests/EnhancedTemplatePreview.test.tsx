import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { EnhancedTemplatePreview } from '../src/components/EnhancedTemplatePreview';

test('preview displays template metadata and section markup as literal text', async () => {
  const marker = '<img src=x onerror="window.previewInjected=1">';
  const template = {
    id: 'hostile-fixture', name: marker, description: marker,
    methodology: 'Agile', category: 'Planning', complexity: 'beginner' as const,
    tags: [], lastUpdated: '2026-12-21', author: 'Fixture', rating: 4, usageCount: 1,
    metadata: { complexity: marker }, sections: [{ title: marker, content: marker }]
  };
  const { container } = render(<EnhancedTemplatePreview template={template}
    onClose={jest.fn()} onUse={jest.fn()} showAnalytics={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  await waitFor(() => expect(container.querySelector('.section-content')?.textContent).toBe(marker), { timeout: 3000 });
  expect(container.querySelector('.template-render h1')?.textContent).toBe(marker);
  expect(container.querySelector('.template-render img')).toBeNull();
  expect(container.querySelector('.template-render [onerror]')).toBeNull();
  expect(container.querySelector('.template-structure')?.textContent).toContain('Risk Assessment');
});
