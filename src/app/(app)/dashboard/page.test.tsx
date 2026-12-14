// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';

vi.mock('next/link', () => ({
  default: ({ href, prefetch, children, ...rest }: any) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/context/ProjectContext', () => ({
  useProject: () => ({
    selectedProject: null,
    canView: () => true,
  }),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
    isRtl: false,
  }),
}));

import DashboardPage from './page';

describe('DashboardPage RSC prefetch discipline & abort cleanup', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        projects: [
          {
            id: 'p-1',
            name: 'Recent Tower',
            client: 'Client',
            engineer: 'Eng',
            location: 'Dubai',
            buildings: [{ id: 'b-1', name: 'B1', floors: 2, apartmentsPerFloor: 4 }],
            apartmentTemplates: [],
            loadLibraryItems: [],
          },
        ],
      }),
    });
  });

  it('sets prefetch={false} on every Link so mounting Dashboard does not fire 14 eager RSC prefetches', async () => {
    const { container } = render(<DashboardPage />);

    await waitFor(() => {
      expect(container.textContent).toContain('Recent Tower');
    });

    const links = Array.from(container.querySelectorAll('a'));
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) {
      expect(link.getAttribute('data-prefetch')).toBe('false');
    }
  });

  it('passes AbortSignal to /api/projects?all=true and aborts on unmount', () => {
    let capturedSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal as AbortSignal | undefined;
      return new Promise(() => {}); // keep pending until unmount
    });

    const { unmount } = render(<DashboardPage />);
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });
});
