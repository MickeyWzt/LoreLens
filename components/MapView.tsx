
import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { useTranslation } from 'react-i18next';
import type { HistoryItem } from '../types';
import { IconChevronDown } from './Icons';
import { LocateIcon } from './LocationControl';
import { useSettingsStore } from '../store/useSettingsStore';
import { useHistoryStore } from '../store/useHistoryStore';
import { useAppContextStore } from '../store/useAppContextStore';
import { getPaletteThemeColors } from '../utils/palettes';

interface MapViewProps {
  onClose: () => void;
  onSelect: (item: HistoryItem) => void;
}

export const MapView: React.FC<MapViewProps> = ({ onClose, onSelect }) => {
  const { t } = useTranslation();
  const { theme, language, accentColor } = useSettingsStore();
  const { records, history } = useHistoryStore();
  const locationEnabled = useSettingsStore(state => state.locationEnabled);
  const currentLocation = useAppContextStore(state => locationEnabled ? state.location : undefined);
  const { refreshLocation, locationStatus, locationIssue } = useAppContextStore();
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const isDark = theme === 'dark';
  const palette = getPaletteThemeColors(accentColor, theme);

  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    // Filter items with location
    const locations = records.filter((record) => (
      record.status === 'complete'
      && record.result
      && record.location?.lat !== undefined
      && record.location.lng !== undefined
    ));
    const hasCurrentLocation = currentLocation?.lat !== undefined && currentLocation.lng !== undefined;
    const defaultCenter: [number, number] = hasCurrentLocation
      ? [currentLocation.lat!, currentLocation.lng!]
      : locations.length > 0
        ? [locations[0].location!.lat!, locations[0].location!.lng!]
        : [20, 0];

    // Initialize Map
    const map = L.map(mapContainerRef.current, {
        center: defaultCenter,
        zoom: hasCurrentLocation || locations.length > 0 ? 12 : 2,
        zoomControl: false,
        attributionControl: true
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        className: isDark ? 'll-tiles-night' : '',
        referrerPolicy: 'strict-origin-when-cross-origin',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Custom Icon with escaped/sanitized thumbnail parameter
    const escapeHtml = (unsafe: string) => {
        return unsafe
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    };

    const createIcon = (thumbnail?: string) => {
        if (thumbnail) {
             const escapedThumb = escapeHtml(thumbnail);
             return L.divIcon({
                className: 'custom-pin',
                html: `<div style="width: 48px; height: 48px; border-radius: 50%; border: 3px solid white; overflow: hidden; box-shadow: 0 4px 10px rgba(0,0,0,0.5); background: #333;">
                         <img src="${escapedThumb}" style="width: 100%; height: 100%; object-fit: cover;" />
                       </div>
                       <div style="position: absolute; bottom: -8px; left: 50%; transform: translateX(-50%); width: 0; height: 0; border-left: 8px solid transparent; border-right: 8px solid transparent; border-top: 10px solid white;"></div>`,
                iconSize: [48, 56],
                iconAnchor: [24, 56],
                popupAnchor: [0, -60]
            });
        }
        return L.divIcon({
            className: 'custom-pin',
            html: `<div style="width: 24px; height: 24px; border-radius: 50%; background: ${palette.accent}; border: 2px solid white; box-shadow: 0 2px 5px rgba(0,0,0,0.5);"></div>`,
            iconSize: [24, 24],
            iconAnchor: [12, 12],
            popupAnchor: [0, -12]
        });
    };

    const markers = L.markerClusterGroup({
        chunkedLoading: true,
        showCoverageOnHover: false,
        spiderfyOnMaxZoom: true
    });

    // Add Markers safely
    locations.forEach(item => {
        if (item.location?.lat !== undefined && item.location.lng !== undefined && item.result) {
            const marker = L.marker([item.location.lat, item.location.lng], {
                icon: createIcon(item.thumbnail)
            });

            const titleEscaped = escapeHtml(item.result.title);
            const essenceEscaped = escapeHtml(item.result.essence);
            const mapUriEscaped = item.result.mapUri ? escapeHtml(item.result.mapUri) : '';
            const isSafeUri = !mapUriEscaped || mapUriEscaped.startsWith('http://') || mapUriEscaped.startsWith('https://');

            const popupContent = `
                <div class="text-sm font-sans w-48 ${isDark ? 'text-white' : 'text-gray-900'}">
                    <h3 class="font-bold text-base mb-1 truncate">${titleEscaped}</h3>
                    <p class="text-gray-500 line-clamp-2 text-xs leading-relaxed mb-2">${essenceEscaped}</p>
                    ${isSafeUri && mapUriEscaped ? `<a href="${mapUriEscaped}" target="_blank" rel="noopener noreferrer" class="text-blue-500 hover:text-blue-600 font-medium no-underline inline-block">${t('map.openMaps')}</a>` : ''}
                </div>
            `;
            const popup = document.createElement('div');
            popup.innerHTML = popupContent;
            const entry = history.find(row => row.id === item.id);
            if (entry) {
              const open = document.createElement('button');
              open.textContent = t('field.open');
              open.className = 'mt-2 text-sm font-semibold text-[var(--ll-accent)]';
              open.onclick = () => selectRef.current(entry);
              popup.append(open);
            }
            marker.bindPopup(popup);
            markers.addLayer(marker);
        }
    });
    
    map.addLayer(markers);

    if (hasCurrentLocation) {
      L.circleMarker([currentLocation.lat!, currentLocation.lng!], {
        radius: 8,
        color: '#fff',
        weight: 3,
        fillColor: palette.accent,
        fillOpacity: 1,
      }).addTo(map).bindTooltip(t(currentLocation.source === 'cache' ? 'location.cached' : 'map.currentLocation'));
    }

    // History can be far away. Don't crop out the traveler's own marker.
    if (locations.length > 0) {
        const bounds = markers.getBounds();
        if (hasCurrentLocation) bounds.extend([currentLocation.lat!, currentLocation.lng!]);
        map.fitBounds(bounds, { paddingTopLeft: [48, 100], paddingBottomRight: [48, 68], maxZoom: 15 });
    }

    mapInstanceRef.current = map;

    return () => {
        if (mapInstanceRef.current) {
            mapInstanceRef.current.remove();
            mapInstanceRef.current = null;
        }
    };
  }, [accentColor, currentLocation, history, language, records, theme, t]);

  const hasMapData = records.some((record) => (
    record.status === 'complete' && record.location?.lat !== undefined && record.location.lng !== undefined
  )) || (currentLocation?.lat !== undefined && currentLocation.lng !== undefined);

  const locate = async () => {
    const fix = await refreshLocation(language);
    if (fix.lat !== undefined && fix.lng !== undefined) {
      requestAnimationFrame(() => mapInstanceRef.current?.setView([fix.lat!, fix.lng!], fix.approximate ? 11 : 15));
    }
  };

  return (
    <div role="region" aria-label={t('map.title')} className="absolute inset-0 z-30 flex flex-col bg-[var(--ll-canvas)]">
        {/* Header - Z-index increased to 2000 to sit above Leaflet controls */}
        <div className="ll-material absolute inset-x-4 top-[max(1rem,env(safe-area-inset-top))] z-[2000] flex items-center justify-between rounded-2xl px-4 py-3">
            <div className="min-w-0 pe-3">
              <h1 className="font-serif text-2xl tracking-[-0.03em] text-[var(--ll-text)]">{t('map.title')}</h1>
              {currentLocation?.lat !== undefined && currentLocation.lng !== undefined && (
                <p className="mt-1 truncate text-xs text-[var(--ll-text)]" aria-live="polite">
                  {t(currentLocation.source === 'cache' ? 'location.cached' : currentLocation.approximate ? 'location.approximate' : 'map.currentLocation')}
                  {currentLocation.nearbyCity && <> · ≈ <bdi>{currentLocation.nearbyCity}</bdi></>}
                  {' · '}<bdi>{currentLocation.label || `${currentLocation.lat.toFixed(3)}, ${currentLocation.lng.toFixed(3)}`}</bdi>
                </p>
              )}
            </div>
            <button 
                aria-label={t('aria.close')}
                onClick={onClose} 
                className="ll-pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--ll-border)] bg-[var(--ll-surface-soft)] text-[var(--ll-text)] transition-transform duration-150"
            >
                <IconChevronDown className="w-6 h-6" />
            </button>
        </div>
        
        <div ref={mapContainerRef} className="w-full h-full" />
        {locationEnabled && (
          <button type="button" aria-label={t('location.refresh')} onClick={() => void locate()}
            disabled={locationStatus === 'loading' || locationStatus === 'labeling'}
            className="ll-material absolute end-4 bottom-28 z-[1000] grid size-12 place-items-center rounded-2xl text-[var(--ll-text)] disabled:opacity-60">
            <LocateIcon />
          </button>
        )}
        {(!hasMapData || (locationEnabled && locationIssue)) && (
          <div role="status" className="ll-material pointer-events-none mx-auto max-w-lg absolute start-4 end-20 bottom-16 z-[1000] rounded-2xl p-4 text-center text-sm font-medium text-[var(--ll-text)]">
            {locationEnabled && locationIssue ? t(locationIssue === 'denied' ? 'location.help' : 'location.' + locationIssue)
              : locationStatus === 'loading' ? t('location.locating') : t('map.empty')}
          </div>
        )}
    </div>
  );
};
