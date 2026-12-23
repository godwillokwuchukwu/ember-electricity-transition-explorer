import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatNumber } from "../api/formatters";
import { getAreaCoordinates, REGION_COORDS } from "../data/geoCoordinates";

const TILE_LAYERS = {
  dark: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    refUrl: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ",
    maxZoom: 16,
  },
  street: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Source: Esri, TomTom, Garmin, OpenStreetMap contributors",
    maxZoom: 18,
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics",
    maxZoom: 18,
  },
};

const DARK_GOOGLE_MAP_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#0b172a" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#07101f" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#9eb6d6" }] },
  { featureType: "administrative.country", elementType: "geometry.stroke", stylers: [{ color: "#2d4c78" }] },
  { featureType: "administrative.country", elementType: "labels.text.fill", stylers: [{ color: "#cbd5e1" }] },
  { featureType: "administrative.province", elementType: "geometry.stroke", stylers: [{ color: "#1c2e4a" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#06101f" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#4c6a92" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#182840" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
];

const DEFAULT_CENTER = [20, 12];
const DEFAULT_ZOOM = 2;

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isEmissionsMetric(metric) {
  return metric === "emissions_mtco2e" || metric === "emissions_intensity_gco2e_per_kwh";
}

function getTierColor(value, minVal, maxVal, metric) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "#64748b";
  }
  const span = maxVal - minVal;
  const ratio = span > 0 ? Math.max(0, Math.min(1, (Number(value) - minVal) / span)) : 0.5;
  if (isEmissionsMetric(metric)) {
    if (ratio >= 0.72) return "#f87171";
    if (ratio >= 0.42) return "#f59e0b";
    if (ratio >= 0.18) return "#38bdf8";
    return "#34d399";
  }
  if (ratio >= 0.72) return "#34d399";
  if (ratio >= 0.35) return "#38bdf8";
  if (ratio >= 0.12) return "#f59e0b";
  return "#94a3b8";
}

function getPinSize(value, minVal, maxVal, isSelected) {
  const span = maxVal - minVal;
  const ratio =
    value !== null && value !== undefined && span > 0
      ? Math.max(0, Math.min(1, (Number(value) - minVal) / span))
      : 0.25;
  const scaled = Math.round(10 + Math.sqrt(ratio) * 11);
  return isSelected ? Math.max(scaled + 6, 22) : scaled;
}

function buildTooltipHtml(item, metricLabel, unit, year, isRegionHub = false) {
  const formattedVal =
    item.value === null || item.value === undefined ? "—" : formatNumber(item.value, 2);
  const unitText = unit ? ` ${escapeHtml(unit)}` : "";
  const badgeText = isRegionHub ? "REGION" : item.iso3_code || "";
  const badgeHtml = badgeText
    ? ` <span class="geo-tt-iso${isRegionHub ? " is-region" : ""}">${escapeHtml(badgeText)}</span>`
    : "";
  const hint = isRegionHub
    ? `Click hub to zoom &amp; show countries inside · Last yr ${item.last_observation_year}`
    : `Click pin for full country analysis · Last yr ${item.last_observation_year}`;

  return `
    <div class="geo-tt-card">
      <div class="geo-tt-head">
        <strong>#${item.rank} ${escapeHtml(item.area)}</strong>${badgeHtml}
      </div>
      <div class="geo-tt-metric">
        <span>${escapeHtml(metricLabel)} (${year})</span>
        <strong>${formattedVal}${unitText}</strong>
      </div>
      <div class="geo-tt-meta">
        <span>Gen: ${formatNumber(item.generation_twh, 1)} TWh</span>
        <span>Int: ${formatNumber(item.emissions_intensity_gco2e_per_kwh, 0)} g/kWh</span>
      </div>
      <div class="geo-tt-hint">${hint}</div>
    </div>
  `;
}

function loadGoogleMapsScript(apiKey) {
  if (typeof window === "undefined") return Promise.reject(new Error("No window"));
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (window.__emberGoogleMapsPromise) return window.__emberGoogleMapsPromise;

  window.__emberGoogleMapsPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.maps?.Map) resolve(window.google.maps);
      else reject(new Error("Google Maps failed to initialize"));
    };
    script.onerror = () => {
      window.__emberGoogleMapsPromise = null;
      reject(new Error("Google Maps script could not load"));
    };
    document.head.appendChild(script);
  });
  return window.__emberGoogleMapsPromise;
}

export default function InteractiveWorldMap({
  items = [],
  countryItems,
  regionItems,
  areaScope = "countries",
  activeRegion = "",
  metric = "generation_twh",
  metricLabel = "Generation (TWh)",
  unit = "",
  year = 2024,
  selectedArea = "",
  onSelectArea,
  onSelectRegion,
  onSelectCountry,
  mapStyle = "dark",
  resetSignal = 0,
}) {
  const containerRef = useRef(null);
  const leafletMapRef = useRef(null);
  const leafletTileRef = useRef(null);
  const leafletRefTileRef = useRef(null);
  const leafletLayerRef = useRef(null);
  const googleMapRef = useRef(null);
  const googleMarkersRef = useRef([]);
  const googleInfoRef = useRef(null);
  const leafletLibRef = useRef(null);
  const onSelectAreaRef = useRef(onSelectArea);
  const onSelectRegionRef = useRef(onSelectRegion);
  const onSelectCountryRef = useRef(onSelectCountry);
  const prevSelectedRef = useRef("");
  const prevRegionRef = useRef("");
  const hasUserInteractedRef = useRef(false);

  const googleMapsApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();
  const [engineMode, setEngineMode] = useState(googleMapsApiKey ? "google" : "leaflet");
  const [engineError, setEngineError] = useState("");
  const [leafletReady, setLeafletReady] = useState(0);
  const [googleReady, setGoogleReady] = useState(0);
  const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");

  useEffect(() => {
    onSelectAreaRef.current = onSelectArea;
    onSelectRegionRef.current = onSelectRegion;
    onSelectCountryRef.current = onSelectCountry;
  }, [onSelectArea, onSelectRegion, onSelectCountry]);

  // Support both explicit countryItems/regionItems and legacy items prop
  const effectiveCountries = useMemo(() => {
    if (Array.isArray(countryItems)) return countryItems;
    return areaScope === "countries" ? items : [];
  }, [countryItems, areaScope, items]);

  const effectiveRegions = useMemo(() => {
    if (Array.isArray(regionItems)) return regionItems;
    return areaScope === "regions" ? items : [];
  }, [regionItems, areaScope, items]);

  const mappedCountries = useMemo(
    () =>
      effectiveCountries
        .map((item) => {
          const coords = getAreaCoordinates(item);
          return coords ? { item, coords } : null;
        })
        .filter(Boolean),
    [effectiveCountries]
  );

  const mappedRegions = useMemo(
    () =>
      effectiveRegions
        .map((item) => {
          const coords = REGION_COORDS[item.area] || getAreaCoordinates(item);
          return coords ? { item, coords } : null;
        })
        .filter(Boolean),
    [effectiveRegions]
  );

  const { minVal, maxVal } = useMemo(() => {
    const nums = mappedCountries
      .map(({ item }) => Number(item.value))
      .filter((v) => !Number.isNaN(v) && Number.isFinite(v));
    if (nums.length === 0) return { minVal: 0, maxVal: 1 };
    return { minVal: Math.min(...nums), maxVal: Math.max(...nums) };
  }, [mappedCountries]);

  // Decide whether to display subtle mini country name labels on pins
  const showCountryMiniLabels =
    Boolean(activeRegion && activeRegion !== "All" && activeRegion !== "World") ||
    mappedCountries.length <= 28;

  // --- Engine A: Google Maps JavaScript API (when VITE_GOOGLE_MAPS_API_KEY is set) ---
  useEffect(() => {
    if (isJsdom || engineMode !== "google" || !googleMapsApiKey || !containerRef.current) {
      return undefined;
    }
    let cancelled = false;

    loadGoogleMapsScript(googleMapsApiKey)
      .then((maps) => {
        if (cancelled || !containerRef.current) return;
        const map = new maps.Map(containerRef.current, {
          center: { lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1] },
          zoom: DEFAULT_ZOOM,
          minZoom: 2,
          maxZoom: 10,
          mapTypeId: mapStyle === "satellite" ? "hybrid" : "roadmap",
          styles: mapStyle === "dark" ? DARK_GOOGLE_MAP_STYLES : undefined,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: true,
          backgroundColor: "#06101f",
        });
        googleMapRef.current = map;
        googleInfoRef.current = new maps.InfoWindow();
        setEngineError("");
        setGoogleReady((v) => v + 1);
      })
      .catch(() => {
        if (cancelled) return;
        setEngineError("Google Maps key could not load; switched to built-in interactive map.");
        setEngineMode("leaflet");
      });

    return () => {
      cancelled = true;
      googleMarkersRef.current.forEach((m) => m.setMap(null));
      googleMarkersRef.current = [];
      googleMapRef.current = null;
      googleInfoRef.current = null;
    };
  }, [isJsdom, engineMode, googleMapsApiKey]);

  useEffect(() => {
    if (engineMode !== "google" || !googleMapRef.current) return;
    const map = googleMapRef.current;
    map.setMapTypeId(mapStyle === "satellite" ? "hybrid" : "roadmap");
    map.setOptions({ styles: mapStyle === "dark" ? DARK_GOOGLE_MAP_STYLES : null });
  }, [engineMode, mapStyle]);

  useEffect(() => {
    if (engineMode !== "google" || !googleMapRef.current || !window.google?.maps) return;
    const maps = window.google.maps;
    const map = googleMapRef.current;

    googleMarkersRef.current.forEach((m) => m.setMap(null));
    googleMarkersRef.current = [];

    // Plot member/all country pins
    mappedCountries.forEach(({ item, coords }) => {
      const isSelected = item.area === selectedArea;
      const color = getTierColor(item.value, minVal, maxVal, metric);
      const size = getPinSize(item.value, minVal, maxVal, isSelected);
      const marker = new maps.Marker({
        position: { lat: coords.lat, lng: coords.lng },
        map,
        title: `${item.area} (#${item.rank})`,
        zIndex: isSelected ? 999 : 200 - Math.min(item.rank || 199, 199),
        icon: {
          path: maps.SymbolPath.CIRCLE,
          fillColor: color,
          fillOpacity: isSelected ? 0.98 : 0.86,
          strokeColor: isSelected ? "#ffffff" : "#071324",
          strokeWeight: isSelected ? 2.5 : 1.4,
          scale: Math.max(4.5, Math.round(size * 0.5)),
        },
      });
      marker.addListener("click", () => {
        hasUserInteractedRef.current = true;
        if (onSelectCountryRef.current) onSelectCountryRef.current(item.area);
        else onSelectAreaRef.current?.(item.area);
        if (googleInfoRef.current) {
          googleInfoRef.current.setContent(buildTooltipHtml(item, metricLabel, unit, year, false));
          googleInfoRef.current.open(map, marker);
        }
      });
      googleMarkersRef.current.push(marker);
    });

    // Plot distinct diamond region hub pins
    mappedRegions.forEach(({ item, coords }) => {
      const isSelected = item.area === selectedArea || item.area === activeRegion;
      const marker = new maps.Marker({
        position: { lat: coords.lat, lng: coords.lng },
        map,
        title: `${item.area} (Region)`,
        zIndex: isSelected ? 1050 : 600,
        label: {
          text: item.area,
          color: isSelected ? "#ffffff" : "#bae6fd",
          fontSize: "10px",
          fontWeight: "700",
        },
        icon: {
          path: "M 0,-10 L 10,0 L 0,10 L -10,0 Z",
          fillColor: isSelected ? "#38bdf8" : "#0ea5e9",
          fillOpacity: isSelected ? 0.95 : 0.82,
          strokeColor: isSelected ? "#ffffff" : "#06101f",
          strokeWeight: 2,
          scale: isSelected ? 1.15 : 0.95,
        },
      });
      marker.addListener("click", () => {
        hasUserInteractedRef.current = true;
        if (onSelectRegionRef.current) onSelectRegionRef.current(item.area);
        else onSelectAreaRef.current?.(item.area);
        if (googleInfoRef.current) {
          googleInfoRef.current.setContent(buildTooltipHtml(item, metricLabel, unit, year, true));
          googleInfoRef.current.open(map, marker);
        }
      });
      googleMarkersRef.current.push(marker);
    });
  }, [
    engineMode,
    googleReady,
    mappedCountries,
    mappedRegions,
    selectedArea,
    activeRegion,
    metric,
    metricLabel,
    unit,
    year,
    minVal,
    maxVal,
  ]);

  // --- Engine B: Leaflet Slippy Map (default out-of-the-box, zero API key) ---
  useEffect(() => {
    if (isJsdom || engineMode !== "leaflet" || !containerRef.current) return undefined;
    let disposed = false;
    let resizeTimer = null;

    Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")]).then(([leafletMod]) => {
      if (disposed || !containerRef.current) return;
      const L = leafletMod.default || leafletMod;
      leafletLibRef.current = L;

      if (containerRef.current._leaflet_id) {
        containerRef.current._leaflet_id = null;
      }

      const map = L.map(containerRef.current, {
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        minZoom: 2,
        maxZoom: 10,
        worldCopyJump: true,
        zoomControl: true,
        attributionControl: true,
      });

      const cfg = TILE_LAYERS[mapStyle] || TILE_LAYERS.dark;
      const tileLayer = L.tileLayer(cfg.url, {
        attribution: cfg.attribution,
        maxZoom: cfg.maxZoom,
      }).addTo(map);
      const refLayer = cfg.refUrl
        ? L.tileLayer(cfg.refUrl, {
            maxZoom: cfg.maxZoom,
            zIndex: 250,
            opacity: 0.95,
          }).addTo(map)
        : null;

      const markerGroup = L.layerGroup().addTo(map);

      leafletMapRef.current = map;
      leafletTileRef.current = tileLayer;
      leafletRefTileRef.current = refLayer;
      leafletLayerRef.current = markerGroup;
      setLeafletReady((v) => v + 1);

      resizeTimer = setTimeout(() => {
        if (!disposed && leafletMapRef.current) {
          leafletMapRef.current.invalidateSize();
        }
      }, 120);
    });

    return () => {
      disposed = true;
      if (resizeTimer) clearTimeout(resizeTimer);
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletTileRef.current = null;
        leafletRefTileRef.current = null;
        leafletLayerRef.current = null;
      }
    };
  }, [isJsdom, engineMode]);

  useEffect(() => {
    if (engineMode !== "leaflet" || !leafletMapRef.current || !leafletLibRef.current) return;
    const L = leafletLibRef.current;
    const map = leafletMapRef.current;
    const cfg = TILE_LAYERS[mapStyle] || TILE_LAYERS.dark;

    if (leafletTileRef.current) map.removeLayer(leafletTileRef.current);
    if (leafletRefTileRef.current) {
      map.removeLayer(leafletRefTileRef.current);
      leafletRefTileRef.current = null;
    }
    leafletTileRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
    if (cfg.refUrl) {
      leafletRefTileRef.current = L.tileLayer(cfg.refUrl, {
        maxZoom: cfg.maxZoom,
        zIndex: 250,
        opacity: 0.95,
      }).addTo(map);
    }
  }, [engineMode, leafletReady, mapStyle]);

  // Plot both Country Pins (circles) and Region Hub Markers (diamonds/pills)
  useEffect(() => {
    if (engineMode !== "leaflet" || !leafletLayerRef.current || !leafletLibRef.current) return;
    const L = leafletLibRef.current;
    const group = leafletLayerRef.current;
    group.clearLayers();

    // 1. Country Pins (always clickable for individual country analysis!)
    mappedCountries.forEach(({ item, coords }, idx) => {
      const isSelected = item.area === selectedArea;
      const color = getTierColor(item.value, minVal, maxVal, metric);
      const size = getPinSize(item.value, minVal, maxVal, isSelected);
      const showMini = showCountryMiniLabels && !isSelected && idx < 18;

      const iconHtml = isSelected
        ? `
          <div class="geo-pin-icon is-selected" style="--pin-color:${color};--pin-size:${size}px;">
            <span class="geo-pin-pulse"></span>
            <span class="geo-pin-core"></span>
            <span class="geo-pin-label">${escapeHtml(item.area)}</span>
          </div>
        `
        : showMini
          ? `
          <div class="geo-pin-icon" style="--pin-color:${color};--pin-size:${size}px;">
            <span class="geo-pin-core"></span>
            <span class="geo-pin-mini-label">${escapeHtml(item.area)}</span>
          </div>
        `
          : `
          <div class="geo-pin-icon" style="--pin-color:${color};--pin-size:${size}px;">
            <span class="geo-pin-core"></span>
          </div>
        `;

      const icon = L.divIcon({
        className: "geo-div-icon-reset",
        html: iconHtml,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker([coords.lat, coords.lng], {
        icon,
        zIndexOffset: isSelected ? 1200 : Math.max(100, 450 - (item.rank || 300)),
        title: item.area,
        riseOnHover: true,
      });

      marker.bindTooltip(buildTooltipHtml(item, metricLabel, unit, year, false), {
        direction: "top",
        offset: [0, -Math.round(size / 2) - 4],
        opacity: 0.98,
        className: "geo-leaflet-tooltip",
      });

      marker.on("click", () => {
        hasUserInteractedRef.current = true;
        if (onSelectCountryRef.current) onSelectCountryRef.current(item.area);
        else onSelectAreaRef.current?.(item.area);
      });

      marker.addTo(group);
    });

    // 2. Region Hub Markers (distinct diamond/pill icons when viewing regions)
    mappedRegions.forEach(({ item, coords }) => {
      const isSelected = item.area === selectedArea;
      const isActiveReg = item.area === activeRegion;
      const hubHtml = `
        <div class="geo-region-hub${isSelected ? " is-selected" : ""}${isActiveReg ? " is-active-region" : ""}">
          <span class="geo-region-diamond"></span>
          <span class="geo-region-name">${escapeHtml(item.area)}</span>
        </div>
      `;

      const icon = L.divIcon({
        className: "geo-div-icon-reset",
        html: hubHtml,
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });

      const marker = L.marker([coords.lat, coords.lng], {
        icon,
        zIndexOffset: isSelected || isActiveReg ? 1100 : 750,
        title: `${item.area} (Region)`,
        riseOnHover: true,
      });

      marker.bindTooltip(buildTooltipHtml(item, metricLabel, unit, year, true), {
        direction: "top",
        offset: [0, -14],
        opacity: 0.98,
        className: "geo-leaflet-tooltip",
      });

      marker.on("click", () => {
        hasUserInteractedRef.current = true;
        if (onSelectRegionRef.current) onSelectRegionRef.current(item.area);
        else onSelectAreaRef.current?.(item.area);
      });

      marker.addTo(group);
    });
  }, [
    engineMode,
    leafletReady,
    mappedCountries,
    mappedRegions,
    selectedArea,
    activeRegion,
    metric,
    metricLabel,
    unit,
    year,
    minVal,
    maxVal,
    showCountryMiniLabels,
  ]);

  // Smooth flyTo when activeRegion changes (e.g. clicking Africa, Europe, EU, ASEAN pill/hub)
  useEffect(() => {
    if (activeRegion === prevRegionRef.current) return;
    prevRegionRef.current = activeRegion;
    if (!activeRegion || activeRegion === "All" || activeRegion === "World") {
      if (engineMode === "leaflet" && leafletMapRef.current) {
        leafletMapRef.current.flyTo(DEFAULT_CENTER, DEFAULT_ZOOM, { duration: 0.75 });
      }
      if (engineMode === "google" && googleMapRef.current) {
        googleMapRef.current.panTo({ lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1] });
        googleMapRef.current.setZoom(DEFAULT_ZOOM);
      }
      return;
    }
    const target = REGION_COORDS[activeRegion];
    if (!target) return;
    if (engineMode === "leaflet" && leafletMapRef.current) {
      leafletMapRef.current.flyTo([target.lat, target.lng], target.zoom, { duration: 0.85 });
    }
    if (engineMode === "google" && googleMapRef.current) {
      googleMapRef.current.panTo({ lat: target.lat, lng: target.lng });
      googleMapRef.current.setZoom(Math.round(target.zoom));
    }
  }, [engineMode, leafletReady, googleReady, activeRegion]);

  // Smooth flyTo when selectedArea changes (after initial full-world render)
  useEffect(() => {
    if (!selectedArea || selectedArea === prevSelectedRef.current) return;
    const isInitial = !prevSelectedRef.current;
    prevSelectedRef.current = selectedArea;
    if (isInitial && !hasUserInteractedRef.current) return;

    const regTarget = mappedRegions.find(({ item }) => item.area === selectedArea);
    if (regTarget) {
      if (engineMode === "leaflet" && leafletMapRef.current) {
        leafletMapRef.current.flyTo([regTarget.coords.lat, regTarget.coords.lng], regTarget.coords.zoom, {
          duration: 0.85,
        });
      }
      if (engineMode === "google" && googleMapRef.current) {
        googleMapRef.current.panTo({ lat: regTarget.coords.lat, lng: regTarget.coords.lng });
        googleMapRef.current.setZoom(Math.round(regTarget.coords.zoom));
      }
      return;
    }

    const cTarget = mappedCountries.find(({ item }) => item.area === selectedArea);
    if (!cTarget) return;
    if (engineMode === "leaflet" && leafletMapRef.current) {
      leafletMapRef.current.flyTo([cTarget.coords.lat, cTarget.coords.lng], Math.max(4, cTarget.coords.zoom), {
        duration: 0.85,
      });
    }
    if (engineMode === "google" && googleMapRef.current) {
      googleMapRef.current.panTo({ lat: cTarget.coords.lat, lng: cTarget.coords.lng });
      googleMapRef.current.setZoom(Math.max(4, Math.round(cTarget.coords.zoom)));
    }
  }, [engineMode, leafletReady, googleReady, selectedArea, mappedCountries, mappedRegions]);

  // Reset zoom button handler
  useEffect(() => {
    if (resetSignal === 0) return;
    if (engineMode === "leaflet" && leafletMapRef.current) {
      leafletMapRef.current.flyTo(DEFAULT_CENTER, DEFAULT_ZOOM, { duration: 0.7 });
    }
    if (engineMode === "google" && googleMapRef.current) {
      googleMapRef.current.panTo({ lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1] });
      googleMapRef.current.setZoom(DEFAULT_ZOOM);
    }
  }, [engineMode, resetSignal]);

  // Lightweight accessible fallback for Vitest/jsdom
  if (isJsdom) {
    return (
      <div className="geo-map-jsdom" role="region" aria-label="Interactive world map">
        <p className="card-subtitle" style={{ marginBottom: "10px" }}>
          Interactive map pins ({mappedCountries.length} countries
          {mappedRegions.length > 0 ? `, ${mappedRegions.length} regions` : ""} mapped for {year}).
        </p>
        <div className="geo-jsdom-pins">
          {mappedRegions.slice(0, 6).map(({ item }) => (
            <button
              key={`reg-${item.area}`}
              type="button"
              className={`btn${item.area === activeRegion ? " btn-primary" : ""}`}
              onClick={() => (onSelectRegion ? onSelectRegion(item.area) : onSelectArea?.(item.area))}
            >
              ◆ {item.area}
            </button>
          ))}
          {mappedCountries.slice(0, 12).map(({ item }) => (
            <button
              key={`ctry-${item.area}`}
              type="button"
              className={`btn${item.area === selectedArea ? " btn-primary" : ""}`}
              onClick={() => (onSelectCountry ? onSelectCountry(item.area) : onSelectArea?.(item.area))}
            >
              #{item.rank} {item.area}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const legendColors = isEmissionsMetric(metric)
    ? { low: "#34d399", mid: "#f59e0b", high: "#f87171", lowLabel: "Lower", highLabel: "Higher" }
    : { low: "#94a3b8", mid: "#38bdf8", high: "#34d399", lowLabel: "Lower", highLabel: "Higher" };

  return (
    <div className="geo-map-shell">
      {engineError ? (
        <div className="banner banner-info" role="note" style={{ marginBottom: "10px" }}>
          {engineError}
        </div>
      ) : null}

      <div
        ref={containerRef}
        className={`geo-map-canvas geo-map-style-${mapStyle}`}
        role="region"
        aria-label={`Interactive world map showing ${metricLabel} across ${mappedCountries.length} countries and ${mappedRegions.length} regions`}
      />

      <div className="geo-map-footer">
        <div className="geo-legend">
          <span className="geo-legend-label">{legendColors.lowLabel}</span>
          <span
            className="geo-legend-bar"
            style={{
              background: `linear-gradient(90deg, ${legendColors.low}, ${legendColors.mid}, ${legendColors.high})`,
            }}
            aria-hidden="true"
          />
          <span className="geo-legend-label">{legendColors.highLabel}</span>
          <span className="geo-legend-sep">·</span>
          <span className="geo-legend-count num">
            {mappedCountries.length} country pins
            {mappedRegions.length > 0 ? ` · ${mappedRegions.length} region hubs` : ""}
          </span>
        </div>

        <span className="geo-engine-pill">
          <span className="geo-engine-dot" aria-hidden="true" />
          {engineMode === "google" ? "Google Maps Engine" : "Interactive Tile Map"}
        </span>
      </div>
    </div>
  );
}
