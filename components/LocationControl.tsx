import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '../store/useSettingsStore';
import { useAppContextStore } from '../store/useAppContextStore';

export function LocateIcon() {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/>
    <path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>
  </svg>;
}

export function LocationControl({ onOpenMap }: { onOpenMap: () => void }) {
  const { t } = useTranslation();
  const { language, locationEnabled, setLocationEnabled } = useSettingsStore();
  const { location, locationStatus, locationIssue, refreshLocation } = useAppContextStore();
  const busy = locationStatus === 'loading' || locationStatus === 'labeling';
  const fix = locationEnabled && location?.lat !== undefined && location.lng !== undefined ? location : undefined;
  const coordinates = fix && `${fix.lat!.toFixed(3)}, ${fix.lng!.toFixed(3)}`;
  const title = fix?.label || fix?.nearbyCity || (fix ? coordinates
    : locationEnabled && busy ? t('location.locating') : t('map.title'));
  const subtitle = !locationEnabled ? 'off' : fix?.source === 'cache' ? 'cached'
    : fix ? (fix.approximate ? 'approximate' : 'precise')
    : busy ? undefined : locationIssue || 'unavailableShort';
  const action = !locationEnabled ? t('location.enable') : t('location.refresh');
  return (
    <div className="ll-photo-material flex max-w-[calc(100%_-_6.75rem)] items-center rounded-2xl">
      <button type="button" onClick={onOpenMap} aria-label={t('map.title')} aria-describedby="ll-location"
        className="min-w-0 flex-1 py-2.5 ps-3.5 pe-2.5 text-start">
        <span id="ll-location" className="block" aria-live="polite" aria-atomic="true">
          <bdi className="block truncate text-[13px] font-semibold leading-tight">{fix?.nearbyCity && '≈ '}{title}</bdi>
          <span className="mt-1 block truncate text-[10px] text-white/80">
            {fix?.nearbyCity && fix.source !== 'cache' ? <bdi>{coordinates}</bdi> : subtitle ? t('location.' + subtitle) : t('map.title')} ↗
          </span>
        </span>
      </button>
      <button type="button" data-locate disabled={busy} title={action} aria-label={action} aria-busy={busy}
        onClick={() => locationEnabled ? void refreshLocation(language) : setLocationEnabled(true)}
        className="ll-pressable grid h-11 w-11 shrink-0 place-items-center rounded-e-2xl border-s border-white/15 disabled:opacity-55">
        <LocateIcon />
      </button>
    </div>
  );
}
