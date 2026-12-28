// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocationControl } from '../components/LocationControl';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useAppContextStore } from '../store/useAppContextStore';
import { useSettingsStore } from '../store/useSettingsStore';

vi.mock('../components/HomeView', () => ({
  HomeView: () => React.createElement('main', { 'data-testid': 'home-stub' }),
}));

import App from '../App';

const english = JSON.parse(fs.readFileSync(
  path.join(process.cwd(), 'public/locales/en/translation.json'),
  'utf8',
));

describe('location bootstrap', () => {
  const testI18n = createInstance();

  beforeEach(async () => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
    await testI18n.init({
      lng: 'en',
      fallbackLng: 'en',
      resources: { en: { translation: english } },
    });
    useSettingsStore.setState({ language: 'en', locationEnabled: true });
    useAppContextStore.getState().clearLocation();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'geolocation');
  });

  test('can retry after denial and displays coordinates before a delayed name arrives', async () => {
    const user = userEvent.setup();
    const getCurrentPosition = vi.fn()
      .mockImplementationOnce((_ok, reject) => reject({ code: 1 }))
      .mockImplementationOnce(ok => ok({ coords: { latitude: 39.8822, longitude: 116.4066, accuracy: 15 } }));
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    let finish!: (response: Response) => void;
    const reverse = new Promise<Response>(resolve => { finish = resolve; });
    // The app also initializes translations. Give each unrelated request an independent body.
    const fetcher = vi.fn((url: string) => String(url).startsWith('/api/location/reverse?')
      ? reverse : Promise.resolve(Response.json({})));
    vi.stubGlobal('fetch', fetcher);
    render(<I18nextProvider i18n={testI18n}><App /><LocationControl onOpenMap={() => undefined} /></I18nextProvider>);
    expect(await screen.findByText(/Allow location/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: english.location.refresh }));
    expect(await screen.findByText('39.882, 116.407')).toBeVisible();
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.some(([url]) => String(url).startsWith('/api/location/reverse?'))).toBe(true);
    finish(Response.json({ data: { label: 'Temple of Heaven, Beijing', coverArea: 'Beijing' } }));
    expect(await screen.findByText('Temple of Heaven, Beijing')).toBeInTheDocument();
    expect(useAppContextStore.getState().location?.coverArea).toBe('Beijing');
  });

  test('switching off location invalidates a pending fix', async () => {
    let resolve!: PositionCallback;
    const getCurrentPosition = vi.fn((ok: PositionCallback) => { resolve = ok; });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    const api = vi.fn();
    vi.stubGlobal('fetch', api);
    const pending = useAppContextStore.getState().refreshLocation('en');
    useAppContextStore.getState().clearLocation();
    resolve({ coords: { latitude: 12, longitude: 34, accuracy: 5 } } as GeolocationPosition);
    expect((await pending).source).toBe('none');
    expect(useAppContextStore.getState().location).toBeUndefined();
    expect(api).not.toHaveBeenCalled();
    expect(localStorage.getItem('lorelens_location_v2')).toBeNull();
  });

  test('requests location when the app opens even if the home view has no location logic', async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: {
          latitude: 31.2304,
          longitude: 121.4737,
          accuracy: 12,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      });
    });
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));

    render(
      <I18nextProvider i18n={testI18n}>
        <App />
      </I18nextProvider>,
    );

    await waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
  });
});
