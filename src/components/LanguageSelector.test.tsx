// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { LanguageSelector } from './LanguageSelector';
import type { SupportedLanguage } from '@/i18n';

let mockLanguage: SupportedLanguage = 'en';

vi.mock('@/i18n', () => ({
  useTranslation: () => {
    const [lang, setLang] = useState<SupportedLanguage>(mockLanguage);
    return {
      language: lang,
      setLanguage: (code: SupportedLanguage) => {
        mockLanguage = code;
        setLang(code);
      },
      isRtl: lang === 'ar',
      t: (_key: string, fallback?: string) => fallback ?? _key,
    };
  },
}));

describe('LanguageSelector accessibility (WCAG 2.5.3)', () => {
  afterEach(() => {
    cleanup();
    mockLanguage = 'en';
  });

  it('includes visible language label and short code in dropdown button aria-label and updates on selection', () => {
    render(<LanguageSelector variant="dropdown" />);

    const trigger = screen.getByRole('button', { name: /switch language/i });
    const initialLabel = trigger.getAttribute('aria-label') ?? '';
    expect(initialLabel).toContain('Switch Language');
    expect(initialLabel).toContain('English');
    expect(initialLabel).toContain('EN');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: /deutsch/i }));

    const updatedLabel = trigger.getAttribute('aria-label') ?? '';
    expect(updatedLabel).toContain('Deutsch');
    expect(updatedLabel).toContain('DE');
  });

  it('includes visible language label and short code in compact button aria-label', () => {
    render(<LanguageSelector variant="compact" />);

    const trigger = screen.getByRole('button', { name: /switch language/i });
    const label = trigger.getAttribute('aria-label') ?? '';
    expect(label).toContain('Switch Language');
    expect(label).toContain('English');
    expect(label).toContain('EN');
  });

  it('preserves Change Language accessible name when collapsed', () => {
    render(<LanguageSelector isCollapsed={true} />);

    const trigger = screen.getByRole('button', { name: /change language/i });
    expect(trigger).toHaveAttribute('aria-label', 'Change Language');
  });
});
