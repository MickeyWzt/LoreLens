import { create } from 'zustand';
import type { LocationSnapshot } from '../types';
import { addLocationLabel, clearLocationCache, resolveLocation, type LocationIssue } from '../services/locationService';

interface AppContextState {
  location?: LocationSnapshot;
  locationIssue?: LocationIssue;
  locationStatus: 'idle' | 'loading' | 'labeling' | 'ready';
  ensureLocation: (language: string) => Promise<LocationSnapshot>;
  refreshLocation: (language: string) => Promise<LocationSnapshot>;
  clearLocation: (issue?: LocationIssue) => void;
}

export const useAppContextStore = create<AppContextState>((set, get) => {
  let pending: Promise<LocationSnapshot> | undefined;
  let version = 0;
  const none = (): LocationSnapshot => ({ source: 'none', approximate: true, capturedAt: Date.now() });

  function refreshLocation(language: string) {
    if (pending) return pending;
    const current = ++version;
    set({ locationStatus: 'loading', locationIssue: undefined });
    pending = resolveLocation().then(async ({ issue, ...fix }) => {
      if (version !== current) {
        if (get().locationStatus === 'idle') clearLocationCache();
        return none();
      }
      if (fix.source === 'none' || fix.label) {
        set({ location: fix, locationIssue: issue, locationStatus: 'ready' });
        return fix;
      }
      // A working GPS fix is useful immediately, even when the place-name service is slow.
      set({ location: fix, locationStatus: 'labeling' });
      const labeled = await addLocationLabel(fix, language);
      if (version !== current) return none();
      set({ location: labeled, locationStatus: 'ready' });
      return labeled;
    }).catch(() => {
      const location = none();
      if (version === current) set({ location, locationStatus: 'ready', locationIssue: 'unavailableShort' });
      return location;
    }).finally(() => {
      if (version === current) pending = undefined;
    });
    return pending;
  }

  return {
    locationStatus: 'idle',
    ensureLocation: async language => {
      if (pending) return pending;
      const { location } = get();
      if (location && Date.now() - location.capturedAt < 5 * 60_000) return location;
      return refreshLocation(language);
    },
    refreshLocation,
    clearLocation: issue => {
      ++version;
      pending = undefined;
      clearLocationCache();
      set({ location: issue ? none() : undefined, locationIssue: issue, locationStatus: issue ? 'ready' : 'idle' });
    },
  };
});
