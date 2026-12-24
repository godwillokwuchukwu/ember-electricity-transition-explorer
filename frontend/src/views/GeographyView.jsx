import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchOverview, fetchRankings, fetchTimeseries } from "../api/client";
import {
  COMPARISON_PALETTE,
  formatNumber,
  LIGHT_TOOLTIP_STYLE,
  SOURCE_COLORS,
} from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import { DeltaPill, FlipKpiCard } from "../components/BentoPrimitives";
import ChartExplainer from "../components/ChartExplainer";
import CoverageBanner from "../components/CoverageBanner";
import EntityIcon from "../components/EntityIcon";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBlocks";
import TrendSparkline from "../components/TrendSparkline";
import {
  filterRegionCountries,
  getRegionFilterQuery,
  REGION_FILTER_MAP,
  REGION_QUICK_PILLS,
} from "../data/geoCoordinates";
import { useApiQuery } from "../hooks/useApiQuery";

const InteractiveWorldMap = lazy(() => import("../components/InteractiveWorldMap"));

const METRIC_OPTIONS = [
  { key: "generation_twh", label: "Generation (TWh)" },
  { key: "share_of_generation_pct", label: "Share of generation (%)" },
  { key: "share_of_generation_yoy_pp", label: "Share YoY change (pp)" },
  { key: "generation_yoy_twh", label: "Generation YoY change (TWh)" },
  { key: "generation_yoy_pct_derived", label: "Generation YoY % (base ≥1 TWh)" },
  { key: "emissions_mtco2e", label: "Emissions (MtCO2e)" },
  { key: "emissions_intensity_gco2e_per_kwh", label: "Emissions intensity (gCO2e/kWh)" },
  { key: "capacity_gw", label: "Capacity (GW)" },
  { key: "delta_twh", label: "Change vs compare year (TWh)" },
  { key: "delta_pp", label: "Change vs compare year (pp)" },
];

const SHORT_PILL_LABELS = {
  "Latin America and Caribbean": "LatAm & Carib.",
  "North America": "N. America",
  "Middle East": "Middle East",
};

function buildMixDonutData(kpis) {
  if (!kpis) return [];
  const clean = Number(kpis.clean_share_pct);
  const fossil = Number(kpis.fossil_share_pct);
  const solar = Number(kpis.solar_share_pct);
  const wind = Number(kpis.wind_share_pct);
  const coal = Number(kpis.coal_share_pct);

  const hasClean = !Number.isNaN(clean) && kpis.clean_share_pct !== null && kpis.clean_share_pct !== undefined;
  const hasFossil = !Number.isNaN(fossil) && kpis.fossil_share_pct !== null && kpis.fossil_share_pct !== undefined;
  const hasSolar = !Number.isNaN(solar) && kpis.solar_share_pct !== null && kpis.solar_share_pct !== undefined;
  const hasWind = !Number.isNaN(wind) && kpis.wind_share_pct !== null && kpis.wind_share_pct !== undefined;
  const hasCoal = !Number.isNaN(coal) && kpis.coal_share_pct !== null && kpis.coal_share_pct !== undefined;

  if (hasClean && hasFossil && (hasSolar || hasWind) && hasCoal) {
    const windSolar = (hasSolar ? solar : 0) + (hasWind ? wind : 0);
    const otherClean = Math.max(0, clean - windSolar);
    const gasOther = Math.max(0, fossil - coal);
    return [
      { name: "Wind & Solar", value: Number(windSolar.toFixed(1)), color: "#38bdf8" },
      { name: "Other Clean", value: Number(otherClean.toFixed(1)), color: "#34d399" },
      { name: "Coal", value: Number(coal.toFixed(1)), color: "#f97316" },
      { name: "Gas & Other Fossil", value: Number(gasOther.toFixed(1)), color: "#64748b" },
    ].filter((d) => d.value > 0);
  }

  const simple = [];
  if (hasClean && clean > 0) simple.push({ name: "Clean", value: Number(clean.toFixed(1)), color: "#34d399" });
  if (hasFossil && fossil > 0) simple.push({ name: "Fossil", value: Number(fossil.toFixed(1)), color: "#f97316" });
  return simple;
}

function buildAreaNarrative(detail, row) {
  if (!detail?.kpis) return "";
  const k = detail.kpis;
  const parts = [];
  const gen = k.total_generation_twh;
  const clean = k.clean_share_pct;
  const fossil = k.fossil_share_pct;
  const ws =
    k.solar_share_pct !== null && k.solar_share_pct !== undefined &&
    k.wind_share_pct !== null && k.wind_share_pct !== undefined
      ? Number(k.solar_share_pct) + Number(k.wind_share_pct)
      : null;
  const intensity = k.emissions_intensity_gco2e_per_kwh;
  const netImports = k.net_imports_twh;

  if (gen !== null && gen !== undefined) {
    parts.push(
      `In ${detail.year}, ${detail.area} generated ${formatNumber(gen, 1)} TWh of electricity` +
        (row?.rank ? ` (ranked #${row.rank} in the active view).` : ".")
    );
  }
  if (clean !== null && clean !== undefined && fossil !== null && fossil !== undefined) {
    const dominant = Number(clean) >= Number(fossil) ? "clean-led" : "fossil-led";
    parts.push(
      `The power mix is ${dominant}: clean sources supplied ${formatNumber(clean, 1)}%` +
        (ws !== null ? ` (including ${formatNumber(ws, 1)}% from wind and solar)` : "") +
        ` while fossil fuels accounted for ${formatNumber(fossil, 1)}%.`
    );
  }
  if (intensity !== null && intensity !== undefined) {
    parts.push(
      `Lifecycle emissions intensity stands at ${formatNumber(intensity, 0)} gCO2e/kWh` +
        (k.emissions_mtco2e !== null && k.emissions_mtco2e !== undefined
          ? ` (${formatNumber(k.emissions_mtco2e, 1)} MtCO2e total power emissions).`
          : ".")
    );
  }
  if (netImports !== null && netImports !== undefined && Math.abs(Number(netImports)) >= 0.1) {
    const tradeRole = Number(netImports) > 0 ? "net importer" : "net exporter";
    parts.push(
      `Cross-border trade shows ${detail.area} as a ${tradeRole} (${formatNumber(Math.abs(Number(netImports)), 1)} TWh).`
    );
  }
  return parts.join(" ");
}

export default function GeographyView({ filters }) {
  const [areaScope, setAreaScope] = useState("countries");
  const [year, setYear] = useState(filters?.latest_reported_year || 2024);
  const [compareYear, setCompareYear] = useState("");
  const [source, setSource] = useState("Total generation");
  const [metric, setMetric] = useState("generation_twh");
  const [sortOrder, setSortOrder] = useState("desc");
  const [continent, setContinent] = useState("");
  const [emberRegion, setEmberRegion] = useState("");
  const [membership, setMembership] = useState("");
  const [includeTiny, setIncludeTiny] = useState(false);
  const [offset, setOffset] = useState(0);
  const [selectedAreas, setSelectedAreas] = useState([]);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [flippedCards, setFlippedCards] = useState({});
  const [mapStyle, setMapStyle] = useState("street");
  const [mapSearch, setMapSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [inspectedArea, setInspectedArea] = useState("");
  const [activeRegion, setActiveRegion] = useState("");
  const [resetSignal, setResetSignal] = useState(0);

  const filterMenuRef = useRef(null);
  const noteMenuRef = useRef(null);
  const searchWrapRef = useRef(null);
  const limit = 25;

  const toggleFlip = (id) => {
    setFlippedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    if (!filtersOpen && !noteOpen && !searchFocused) return undefined;
    const onMouseDown = (event) => {
      if (filtersOpen && filterMenuRef.current && !filterMenuRef.current.contains(event.target)) {
        setFiltersOpen(false);
      }
      if (noteOpen && noteMenuRef.current && !noteMenuRef.current.contains(event.target)) {
        setNoteOpen(false);
      }
      if (searchFocused && searchWrapRef.current && !searchWrapRef.current.contains(event.target)) {
        setSearchFocused(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setFiltersOpen(false);
        setNoteOpen(false);
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filtersOpen, noteOpen, searchFocused]);

  const yearOptions = useMemo(() => [...(filters?.years || [])].sort((a, b) => b - a), [filters]);
  const sourceOptions = useMemo(() => (filters?.sources || []).map((s) => s.source), [filters]);

  const effectiveCompare =
    metric.startsWith("delta_") && !compareYear ? 2015 : compareYear ? Number(compareYear) : undefined;

  const handleScopeChange = (nextScope) => {
    setAreaScope(nextScope);
    setOffset(0);
    setSelectedAreas([]);
    setInspectedArea("");
    setMapSearch("");
    setSearchFocused(false);
    if (nextScope === "regions") {
      setContinent("");
      setEmberRegion("");
      setMembership("");
      setActiveRegion("World");
    } else {
      setActiveRegion("");
      setResetSignal((n) => n + 1);
    }
  };

  const handleRegionNavigate = (regionName) => {
    if (regionName === "All" || !regionName) {
      setActiveRegion("");
      setEmberRegion("");
      setMembership("");
      setContinent("");
      setOffset(0);
      setInspectedArea("");
      setResetSignal((n) => n + 1);
      return;
    }

    setActiveRegion(regionName);
    setMapSearch("");
    setSearchFocused(false);
    setOffset(0);

    if (areaScope === "countries") {
      const regParams = getRegionFilterQuery(regionName);
      setContinent("");
      setEmberRegion(regParams.ember_region || "");
      setMembership(regParams.membership || "");
      setInspectedArea("");
    } else {
      // In regions mode, inspect the clicked region hub AND show its member countries on the map!
      setInspectedArea(regionName);
    }
  };

  const rankingsQuery = useApiQuery(
    (signal) =>
      fetchRankings(
        {
          area_scope: areaScope,
          year,
          compare_year: effectiveCompare,
          fixed_panel: Boolean(effectiveCompare),
          source,
          metric,
          sort_order: sortOrder,
          continent: areaScope === "countries" ? continent : undefined,
          ember_region: areaScope === "countries" ? emberRegion : undefined,
          membership: areaScope === "countries" ? membership : undefined,
          include_tiny_systems: includeTiny,
          limit,
          offset,
        },
        signal
      ),
    [
      areaScope,
      year,
      effectiveCompare,
      source,
      metric,
      sortOrder,
      continent,
      emberRegion,
      membership,
      includeTiny,
      offset,
    ]
  );

  // Primary map items for current scope (all countries in filter OR all 15 regions)
  const mapQuery = useApiQuery(
    (signal) =>
      fetchRankings(
        {
          area_scope: areaScope,
          year,
          compare_year: effectiveCompare,
          fixed_panel: Boolean(effectiveCompare),
          source,
          metric,
          sort_order: sortOrder,
          continent: areaScope === "countries" ? continent : undefined,
          ember_region: areaScope === "countries" ? emberRegion : undefined,
          membership: areaScope === "countries" ? membership : undefined,
          include_tiny_systems: includeTiny,
          limit: areaScope === "countries" ? 250 : 50,
          offset: 0,
        },
        signal
      ),
    [
      areaScope,
      year,
      effectiveCompare,
      source,
      metric,
      sortOrder,
      continent,
      emberRegion,
      membership,
      includeTiny,
    ]
  );

  // Member countries drilldown query (ALWAYS fetched in Regions mode so countries inside any navigated region show on the map!)
  const regionFilterParams = useMemo(
    () => getRegionFilterQuery(activeRegion),
    [activeRegion]
  );

  const regionCountriesQuery = useApiQuery(
    (signal) =>
      fetchRankings(
        {
          area_scope: "countries",
          year,
          compare_year: effectiveCompare,
          fixed_panel: Boolean(effectiveCompare),
          source,
          metric,
          sort_order: sortOrder,
          ember_region: regionFilterParams.ember_region || undefined,
          membership: regionFilterParams.membership || undefined,
          include_tiny_systems: includeTiny,
          limit: 250,
          offset: 0,
        },
        signal
      ),
    [
      areaScope,
      activeRegion,
      year,
      effectiveCompare,
      source,
      metric,
      sortOrder,
      regionFilterParams.ember_region,
      regionFilterParams.membership,
      includeTiny,
    ],
    areaScope === "regions"
  );

  const data = rankingsQuery.data;

  // Compute displayed country pins and region hubs separately
  const mapCountryItems = useMemo(() => {
    if (areaScope === "countries") {
      const raw = mapQuery.data?.items || data?.items || [];
      return activeRegion === "MENA"
        ? filterRegionCountries(raw, "MENA", filters?.countries)
        : raw;
    }
    const rawMembers = regionCountriesQuery.data?.items || [];
    return activeRegion === "MENA"
      ? filterRegionCountries(rawMembers, "MENA", filters?.countries)
      : rawMembers;
  }, [areaScope, mapQuery.data, data, regionCountriesQuery.data, activeRegion, filters?.countries]);

  const mapRegionItems = useMemo(() => {
    if (areaScope === "regions") return mapQuery.data?.items || data?.items || [];
    return [];
  }, [areaScope, mapQuery.data, data]);

  const allSearchableItems = useMemo(() => {
    if (areaScope === "regions") {
      return [
        ...mapRegionItems.map((item) => ({ ...item, _kind: "region" })),
        ...mapCountryItems.map((item) => ({ ...item, _kind: "country" })),
      ];
    }
    return mapCountryItems.map((item) => ({ ...item, _kind: "country" }));
  }, [areaScope, mapRegionItems, mapCountryItems]);

  const activeInspectedArea = useMemo(() => {
    if (inspectedArea) {
      const inList = allSearchableItems.some((i) => i.area === inspectedArea);
      if (inList || allSearchableItems.length === 0) return inspectedArea;
    }
    if (areaScope === "regions") {
      return activeRegion || mapRegionItems[0]?.area || data?.items?.[0]?.area || "World";
    }
    return mapCountryItems[0]?.area || data?.items?.[0]?.area || "";
  }, [inspectedArea, allSearchableItems, areaScope, activeRegion, mapRegionItems, mapCountryItems, data]);

  const isInspectingRegion = useMemo(
    () => Boolean(REGION_FILTER_MAP[activeInspectedArea]),
    [activeInspectedArea]
  );

  const inspectedRow = useMemo(
    () =>
      mapCountryItems.find((i) => i.area === activeInspectedArea) ||
      mapRegionItems.find((i) => i.area === activeInspectedArea) ||
      null,
    [mapCountryItems, mapRegionItems, activeInspectedArea]
  );

  const inspectedFilterMeta = useMemo(() => {
    if (!activeInspectedArea) return null;
    const pool = [...(filters?.countries || []), ...(filters?.regions || [])];
    return pool.find((a) => a.area === activeInspectedArea) || null;
  }, [filters, activeInspectedArea]);

  const detailYear = useMemo(() => {
    const maxYr = inspectedFilterMeta?.last_year || inspectedRow?.last_observation_year || year;
    const minYr = inspectedFilterMeta?.first_year || 1985;
    return Math.max(minYr, Math.min(year, maxYr));
  }, [year, inspectedFilterMeta, inspectedRow]);

  const areaDetailQuery = useApiQuery(
    (signal) =>
      fetchOverview(
        {
          area: activeInspectedArea,
          year: detailYear,
          fixed_panel: true,
        },
        signal
      ),
    [activeInspectedArea, detailYear],
    Boolean(activeInspectedArea)
  );

  const compareMetric =
    metric === "emissions_mtco2e" ||
    metric === "emissions_intensity_gco2e_per_kwh" ||
    metric === "share_of_generation_pct" ||
    metric === "capacity_gw"
      ? metric
      : "generation_twh";

  const compareQuery = useApiQuery(
    (signal) =>
      fetchTimeseries(
        {
          mode: "compare_areas",
          areas: selectedAreas,
          sources: [source],
          start_year: 2000,
          end_year: filters?.provisional_year || 2025,
          metric: compareMetric,
        },
        signal
      ),
    [selectedAreas.join(","), source, compareMetric],
    selectedAreas.length > 0
  );

  const searchMatches = useMemo(() => {
    const q = mapSearch.trim().toLowerCase();
    if (!q) return allSearchableItems.slice(0, 8);
    return allSearchableItems
      .filter(
        (item) =>
          item.area.toLowerCase().includes(q) ||
          (item.iso3_code && item.iso3_code.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [allSearchableItems, mapSearch]);

  const handleSelectCountry = (countryName) => {
    setInspectedArea(countryName);
    setMapSearch("");
    setSearchFocused(false);
  };

  const handleSelectArea = (areaName, kindHint) => {
    if (kindHint === "region" || REGION_FILTER_MAP[areaName]) {
      handleRegionNavigate(areaName);
      return;
    }
    handleSelectCountry(areaName);
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === "Enter" && searchMatches.length > 0) {
      e.preventDefault();
      handleSelectArea(searchMatches[0].area, searchMatches[0]._kind);
    }
  };

  const toggleSelectedArea = (areaName) => {
    setSelectedAreas((prev) => {
      if (prev.includes(areaName)) return prev.filter((a) => a !== areaName);
      if (prev.length >= 5) return prev;
      return [...prev, areaName];
    });
  };

  const metricLabel = METRIC_OPTIONS.find((m) => m.key === metric)?.label || metric;
  const unit = data?.units?.[metric] || "";
  const activeScopeList = areaScope === "regions" ? mapRegionItems : mapCountryItems;
  const top3 = activeScopeList.slice(0, 3);
  const topLeader = activeScopeList[0] || null;
  const areaDetail = areaDetailQuery.data;
  const donutData = useMemo(() => buildMixDonutData(areaDetail?.kpis), [areaDetail]);
  const narrative = useMemo(
    () => buildAreaNarrative(areaDetail, inspectedRow),
    [areaDetail, inspectedRow]
  );

  const shareBars = useMemo(() => {
    if (!areaDetail?.kpis) return [];
    const k = areaDetail.kpis;
    const ws =
      k.solar_share_pct !== null && k.solar_share_pct !== undefined &&
      k.wind_share_pct !== null && k.wind_share_pct !== undefined
        ? Number(k.solar_share_pct) + Number(k.wind_share_pct)
        : null;
    return [
      { label: "Clean share", val: k.clean_share_pct, color: "#34d399" },
      { label: "Renewables", val: k.renewables_share_pct, color: "#2dd4bf" },
      { label: "Wind & Solar", val: ws, color: "#38bdf8" },
      { label: "Fossil share", val: k.fossil_share_pct, color: "#f97316" },
      { label: "Coal share", val: k.coal_share_pct, color: SOURCE_COLORS.Coal || "#ea580c" },
    ].filter((b) => b.val !== null && b.val !== undefined && !Number.isNaN(Number(b.val)));
  }, [areaDetail]);

  const isComparingInspected = activeInspectedArea && selectedAreas.includes(activeInspectedArea);
  const showBackToRegion =
    Boolean(activeRegion && activeRegion !== "All") &&
    !isInspectingRegion &&
    activeInspectedArea !== activeRegion;

  const memberHeadingLabel =
    activeRegion && activeRegion !== "All" && activeRegion !== "World"
      ? `Countries in ${activeRegion}`
      : "Countries on map";

  return (
    <section aria-labelledby="geo-heading">
      <div className="view-header view-header--with-action">
        <h2 id="geo-heading" className="view-title">
          Geography Comparison
        </h2>

        <div className="view-header-actions">
          {data?.coverage ? (
            <div className="filter-dropdown-wrap" ref={noteMenuRef}>
              <button
                type="button"
                className="filter-dropdown-btn note-dropdown-btn"
                aria-expanded={noteOpen}
                aria-controls="geo-note-panel"
                onClick={() => {
                  setNoteOpen((open) => !open);
                  setFiltersOpen(false);
                }}
              >
                {areaScope === "regions" || data.coverage.includes_provisional_year ? (
                  <span className="note-dot" aria-hidden="true" />
                ) : null}
                <span>Note</span>
                <span className="filter-dropdown-caret" aria-hidden="true">
                  {noteOpen ? "▴" : "▾"}
                </span>
              </button>

              {noteOpen ? (
                <div
                  id="geo-note-panel"
                  className="filter-dropdown-panel note-dropdown-panel"
                  role="region"
                  aria-label="Coverage and data notes"
                >
                  <CoverageBanner coverage={data.coverage} label={`${areaScope} · ${source}`} />
                  {data.notes && data.notes.length > 0 ? (
                    <div className="banner banner-info" role="note" style={{ marginTop: "10px" }}>
                      {data.notes.join(" ")}
                    </div>
                  ) : null}
                  {areaScope === "regions" ? (
                    <div className="banner banner-warn" role="note" style={{ marginTop: "10px" }}>
                      <strong>No group total shown:</strong> Regions overlap (e.g., G20, OECD, EU,
                      Asia, World) and are never added together.
                    </div>
                  ) : null}
                  <div className="filter-dropdown-footer" style={{ justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setNoteOpen(false)}
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="filter-dropdown-wrap" ref={filterMenuRef}>
            <button
              type="button"
              className="filter-dropdown-btn"
              aria-expanded={filtersOpen}
              aria-controls="geo-filters-panel"
              onClick={() => {
                setFiltersOpen((open) => !open);
                setNoteOpen(false);
              }}
            >
              <span>Filters</span>
              <span className="filter-dropdown-caret" aria-hidden="true">
                {filtersOpen ? "▴" : "▾"}
              </span>
            </button>

            {filtersOpen ? (
              <div
                id="geo-filters-panel"
                className="filter-dropdown-panel"
                role="region"
                aria-label="Geography comparison filters"
              >
                <div className="filter-dropdown-grid">
                  <div className="control-group">
                    <label htmlFor="geo-year">Year</label>
                    <select
                      id="geo-year"
                      value={year}
                      onChange={(e) => {
                        setYear(Number(e.target.value));
                        setOffset(0);
                      }}
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                          {y === filters?.provisional_year ? " (prov.)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="control-group">
                    <label htmlFor="geo-compare">Compare yr</label>
                    <select
                      id="geo-compare"
                      value={compareYear}
                      onChange={(e) => {
                        setCompareYear(e.target.value);
                        setOffset(0);
                      }}
                    >
                      <option value="">None</option>
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="control-group">
                    <label htmlFor="geo-source">Source</label>
                    <select
                      id="geo-source"
                      value={source}
                      onChange={(e) => {
                        setSource(e.target.value);
                        setOffset(0);
                      }}
                    >
                      {sourceOptions.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="control-group">
                    <label htmlFor="geo-metric">Metric</label>
                    <select
                      id="geo-metric"
                      value={metric}
                      onChange={(e) => {
                        setMetric(e.target.value);
                        setOffset(0);
                      }}
                    >
                      {METRIC_OPTIONS.map((m) => (
                        <option key={m.key} value={m.key}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="control-group">
                    <label htmlFor="geo-sort">Order</label>
                    <select
                      id="geo-sort"
                      value={sortOrder}
                      onChange={(e) => {
                        setSortOrder(e.target.value);
                        setOffset(0);
                      }}
                    >
                      <option value="desc">Highest first</option>
                      <option value="asc">Lowest first</option>
                    </select>
                  </div>

                  {areaScope === "countries" ? (
                    <>
                      <div className="control-group">
                        <label htmlFor="geo-continent">Continent</label>
                        <select
                          id="geo-continent"
                          value={continent}
                          onChange={(e) => {
                            setContinent(e.target.value);
                            setActiveRegion("");
                            setOffset(0);
                          }}
                        >
                          <option value="">All continents</option>
                          {(filters?.continents || []).map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="control-group">
                        <label htmlFor="geo-ember-region">Ember region</label>
                        <select
                          id="geo-ember-region"
                          value={emberRegion}
                          onChange={(e) => {
                            setEmberRegion(e.target.value);
                            setActiveRegion(e.target.value);
                            setOffset(0);
                          }}
                        >
                          <option value="">All Ember regions</option>
                          {(filters?.ember_regions || []).map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="control-group">
                        <label htmlFor="geo-membership">Membership flag (current)</label>
                        <select
                          id="geo-membership"
                          value={membership}
                          onChange={(e) => {
                            setMembership(e.target.value);
                            setOffset(0);
                          }}
                        >
                          <option value="">None</option>
                          {(filters?.membership_flags || []).map((m) => (
                            <option key={m.key} value={m.key}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  ) : null}
                </div>

                <div className="filter-dropdown-footer">
                  {areaScope === "countries" ? (
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={includeTiny}
                        onChange={(e) => {
                          setIncludeTiny(e.target.checked);
                          setOffset(0);
                        }}
                      />
                      Include tiny systems (&lt; 1 TWh)
                    </label>
                  ) : (
                    <span className="ov-kpi-subcaption">Overlapping regions mode</span>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setFiltersOpen(false)}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {rankingsQuery.loading && !data ? <LoadingState message="Loading rankings…" /> : null}
      {rankingsQuery.error ? (
        <ErrorState error={rankingsQuery.error} onRetry={rankingsQuery.refetch} />
      ) : null}

      {data ? (
        <div className="ov-bento-layout geo-bento-layout">
          {/* Left Main Column */}
          <div className="ov-bento-main">
            {/* Row 1: 4 3D Click-to-Flip KPI Cards */}
            <div className="ov-kpi-row" aria-label="Geography summary KPIs">
              <FlipKpiCard
                label={areaScope === "countries" ? "Countries ranked" : "Regions ranked"}
                value={String(data.pagination.total_count)}
                subCaption={
                  areaScope === "countries"
                    ? `${data.excluded_tiny_systems_count || 0} tiny excluded`
                    : `${mapCountryItems.length} countries on map`
                }
                formula={areaScope === "countries" ? "Distinct countries/economies" : "Regions & blocs"}
                explanation={
                  areaScope === "countries"
                    ? "Countries are kept strictly separate from overlapping regions like World, EU, G20, and OECD to avoid double counting."
                    : "Regions overlap (e.g., Germany appears inside EU, Europe, OECD, G7, G20, and World). Member countries are plotted individually on the map."
                }
                flipped={Boolean(flippedCards.ranked)}
                onToggle={() => toggleFlip("ranked")}
              />
              <FlipKpiCard
                label={areaScope === "countries" ? "Group generation" : "Group total"}
                value={
                  areaScope === "countries" && data.group_summary
                    ? formatNumber(data.group_summary.total_generation_twh, 1)
                    : "Not summed"
                }
                unit={areaScope === "countries" && data.group_summary ? "TWh" : ""}
                subCaption={
                  areaScope === "countries" && data.group_summary
                    ? `${data.group_summary.country_count} countries`
                    : "No group total shown"
                }
                formula={areaScope === "countries" ? "Σ country generation" : "No aggregation"}
                explanation={
                  areaScope === "countries"
                    ? "Sum of reported generation across the filtered countries only. Never mixes in regional summary rows."
                    : "No group total shown: Regions overlap (e.g., G20, OECD, EU, Asia, World) and are never added together."
                }
                flipped={Boolean(flippedCards.groupGen)}
                onToggle={() => toggleFlip("groupGen")}
              />
              <FlipKpiCard
                label="Group intensity"
                value={
                  areaScope === "countries" && data.group_summary
                    ? formatNumber(data.group_summary.group_intensity_gco2e_per_kwh, 0)
                    : "Per-region"
                }
                unit={areaScope === "countries" && data.group_summary ? "gCO2e/kWh" : ""}
                subCaption={
                  areaScope === "countries" ? "Weighted sum/sum" : "Click hub or country pin"
                }
                formula="Σ emissions ÷ Σ generation"
                explanation="Weighted intensity divides summed emissions by summed generation (never an unweighted mean of country intensities)."
                flipped={Boolean(flippedCards.intensity)}
                onToggle={() => toggleFlip("intensity")}
              />
              <FlipKpiCard
                label={sortOrder === "desc" ? "#1 Top leader" : "#1 Lowest value"}
                value={topLeader ? formatNumber(topLeader.value, 1) : "—"}
                unit={unit}
                subCaption={topLeader ? topLeader.area : "No rows"}
                formula={metricLabel}
                explanation={
                  topLeader
                    ? `${topLeader.area} leads the current view (${formatNumber(topLeader.generation_twh, 1)} TWh gen, ${formatNumber(topLeader.emissions_intensity_gco2e_per_kwh, 0)} gCO2e/kWh, last yr ${topLeader.last_observation_year}).`
                    : "No matching geographies for the active filter set."
                }
                flipped={Boolean(flippedCards.leader)}
                onToggle={() => toggleFlip("leader")}
              />
            </div>

            {/* Row 2: Hero Interactive World Map Card */}
            <div className="card geo-map-card">
              <div className="geo-map-toolbar">
                <div>
                  <h3 className="card-title" style={{ margin: 0 }}>
                    Interactive World Map — {source} ({year})
                  </h3>
                  <p className="card-subtitle" style={{ margin: "2px 0 0" }}>
                    Navigate regions to see every country inside them on the map, and click any
                    pin for full analysis.
                  </p>
                </div>

                <div className="geo-toolbar-controls">
                  <div className="segmented" role="group" aria-label="Area scope switch">
                    <button
                      type="button"
                      aria-pressed={areaScope === "countries"}
                      onClick={() => handleScopeChange("countries")}
                    >
                      Countries only
                    </button>
                    <button
                      type="button"
                      aria-pressed={areaScope === "regions"}
                      onClick={() => handleScopeChange("regions")}
                    >
                      Regions &amp; groups
                    </button>
                  </div>

                  <div className="segmented" role="group" aria-label="Map style">
                    {[
                      { key: "street", label: "Light" },
                      { key: "dark", label: "Dark" },
                      { key: "satellite", label: "Satellite" },
                    ].map(({ key: styleKey, label: styleLabel }) => (
                      <button
                        key={styleKey}
                        type="button"
                        aria-pressed={mapStyle === styleKey}
                        onClick={() => setMapStyle(styleKey)}
                      >
                        {styleLabel}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="btn geo-reset-btn"
                    onClick={() => {
                      setResetSignal((n) => n + 1);
                      if (areaScope === "countries") handleRegionNavigate("All");
                    }}
                    title="Reset map zoom to world view"
                  >
                    Reset
                  </button>
                </div>
              </div>

              {/* Quick Region Navigation Strip */}
              <div className="geo-region-strip" role="navigation" aria-label="Navigate by region">
                {REGION_QUICK_PILLS.map((reg) => {
                  const isActive =
                    reg === "All"
                      ? !activeRegion || activeRegion === "All" || activeRegion === "World"
                      : activeRegion === reg;
                  return (
                    <button
                      key={reg}
                      type="button"
                      className={`geo-region-pill${isActive ? " is-active" : ""}`}
                      aria-pressed={isActive}
                      onClick={() => handleRegionNavigate(reg)}
                    >
                      {SHORT_PILL_LABELS[reg] || reg}
                    </button>
                  );
                })}
              </div>

              {/* Unified Search Bar + Quick Metric Picker */}
              <div className="geo-map-search-bar">
                <div className="geo-search-wrap" ref={searchWrapRef}>
                  <span className="geo-search-icon" aria-hidden="true">
                    ⌕
                  </span>
                  <input
                    type="search"
                    className="geo-search-input"
                    aria-label="Search country or region on map"
                    placeholder={
                      areaScope === "regions"
                        ? "Search region or member country (e.g., Africa, Nigeria, Europe, DEU)…"
                        : "Search country or ISO-3 (e.g., Nigeria, China, DEU, Japan)…"
                    }
                    value={mapSearch}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => {
                      setMapSearch(e.target.value);
                      setSearchFocused(true);
                    }}
                    onKeyDown={handleSearchKeyDown}
                  />

                  {searchFocused && searchMatches.length > 0 ? (
                    <ul className="geo-search-dropdown" role="listbox" aria-label="Matching areas">
                      {searchMatches.map((item) => (
                        <li
                          key={`${item._kind}-${item.area}`}
                          role="option"
                          aria-selected={item.area === activeInspectedArea}
                        >
                          <button
                            type="button"
                            className={`geo-search-item${item.area === activeInspectedArea ? " is-active" : ""}`}
                            onClick={() => handleSelectArea(item.area, item._kind)}
                          >
                            <span className="geo-search-item-left">
                              <EntityIcon
                                type={item._kind === "region" ? "region" : "country"}
                                name={item.area}
                                iso3={item.iso3_code}
                                size="sm"
                              />
                              <strong>{item.area}</strong>
                              <span className="geo-iso-pill">
                                {item._kind === "region" ? "REGION" : item.iso3_code || "CTRY"}
                              </span>
                            </span>
                            <span className="geo-search-item-right num">
                              #{item.rank} · {formatNumber(item.value, 1)} {unit}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>

                <select
                  className="geo-quick-metric"
                  aria-label="Quick map metric selector"
                  value={metric}
                  onChange={(e) => {
                    setMetric(e.target.value);
                    setOffset(0);
                  }}
                >
                  {METRIC_OPTIONS.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {mapQuery.loading && mapCountryItems.length === 0 && mapRegionItems.length === 0 ? (
                <LoadingState message="Loading map pins…" />
              ) : (
                <Suspense fallback={<LoadingState message="Loading interactive world map…" />}>
                  <InteractiveWorldMap
                    countryItems={mapCountryItems}
                    regionItems={mapRegionItems}
                    areaScope={areaScope}
                    activeRegion={activeRegion}
                    metric={metric}
                    metricLabel={metricLabel}
                    unit={unit}
                    year={year}
                    selectedArea={activeInspectedArea}
                    onSelectArea={handleSelectArea}
                    onSelectRegion={handleRegionNavigate}
                    onSelectCountry={handleSelectCountry}
                    mapStyle={mapStyle}
                    resetSignal={resetSignal}
                  />
                </Suspense>
              )}
            </div>

            {/* Row 3: 3 "Top Country / Region" Leader Cards */}
            {top3.length > 0 ? (
              <div className="geo-top3-row" aria-label="Top 3 ranked areas">
                {top3.map((item, idx) => {
                  const isActive = item.area === activeInspectedArea;
                  const dotColors = ["#34d399", "#38bdf8", "#f59e0b"];
                  return (
                    <button
                      key={item.area}
                      type="button"
                      className={`card geo-top3-card${isActive ? " is-active" : ""}`}
                      onClick={() => handleSelectArea(item.area, areaScope === "regions" ? "region" : "country")}
                      aria-pressed={isActive}
                    >
                      <span className="geo-top3-head">
                        <span className="geo-top3-eyebrow">
                          Top {areaScope === "countries" ? "Country" : "Region"} #{item.rank}
                        </span>
                        <span className="badge badge-muted num">
                          {item.iso3_code || item.last_observation_year}
                        </span>
                      </span>
                      <span className="geo-top3-val-row">
                        <strong className="geo-top3-val num">{formatNumber(item.value, 1)}</strong>
                        {unit ? <span className="geo-top3-unit">{unit}</span> : null}
                      </span>
                      <span className="geo-top3-name">
                        <EntityIcon
                          type={areaScope === "regions" ? "region" : "country"}
                          name={item.area}
                          iso3={item.iso3_code}
                          size="sm"
                        />
                        <strong>{item.area}</strong>
                      </span>
                      <span className="geo-top3-foot num">
                        <span>{formatNumber(item.generation_twh, 1)} TWh gen</span>
                        <span>{formatNumber(item.emissions_intensity_gco2e_per_kwh, 0)} g/kWh</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Row 4: Ranked Table + Multi-Area Comparison */}
            {data.items.length === 0 ? (
              <EmptyState />
            ) : (
              <div className="card ov-bottom-card">
                <div className="chart-header">
                  <div>
                    <h3 className="card-title">
                      Ranked {areaScope === "countries" ? "countries & economies" : "regions & groups"}
                    </h3>
                    <p className="card-subtitle" style={{ marginBottom: 0 }}>
                      {areaScope === "regions"
                        ? "Click any region name to zoom the map and display every country inside it, or tick up to 5 to compare."
                        : "Click any area name to fly the map pin & inspect full analysis, or tick up to 5 checkboxes to compare trends below."}
                    </p>
                  </div>
                  {selectedAreas.length > 0 ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setSelectedAreas([])}
                    >
                      Clear comparison ({selectedAreas.length})
                    </button>
                  ) : null}
                </div>

                <div className="table-scroll">
                  <table className="data-table">
                    <caption>
                      {source} ranked by {metricLabel} ({year})
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Compare</th>
                        <th scope="col" className="align-right">
                          Rank
                        </th>
                        <th scope="col">Area</th>
                        <th scope="col" className="align-right">
                          Last yr
                        </th>
                        <th scope="col" className="align-right">
                          {metricLabel}
                        </th>
                        {metric !== "generation_twh" ? (
                          <th scope="col" className="align-right">
                            Generation (TWh)
                          </th>
                        ) : null}
                        <th scope="col" className="align-right">
                          Intensity
                        </th>
                        <th scope="col" className="align-right">
                          Yearly Trend
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((row) => {
                        const checked = selectedAreas.includes(row.area);
                        const isInspected = row.area === activeInspectedArea;
                        return (
                          <tr
                            key={row.area}
                            className={[
                              row.is_tiny_system ? "row-warning" : "",
                              isInspected ? "geo-row-selected" : "",
                            ]
                              .filter(Boolean)
                              .join(" ") || undefined}
                          >
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Compare ${row.area}`}
                                checked={checked}
                                disabled={!checked && selectedAreas.length >= 5}
                                onChange={() => toggleSelectedArea(row.area)}
                              />
                            </td>
                            <td className="align-right num">{row.rank}</td>
                            <td>
                              <button
                                type="button"
                                className="geo-area-link-btn"
                                onClick={() =>
                                  handleSelectArea(
                                    row.area,
                                    areaScope === "regions" ? "region" : "country"
                                  )
                                }
                              >
                                <span className="entity-cell">
                                  <EntityIcon
                                    type={areaScope === "regions" ? "region" : "country"}
                                    name={row.area}
                                    iso3={row.iso3_code}
                                    size="md"
                                  />
                                  <span className="entity-text-stack">
                                    <strong>{row.area}</strong>
                                    <span className="entity-sub">
                                      {row.iso3_code || (areaScope === "regions" ? "Region" : "—")}
                                    </span>
                                  </span>
                                </span>
                              </button>{" "}
                              {row.is_tiny_system ? (
                                <span className="badge badge-warn">Tiny &lt;1 TWh</span>
                              ) : null}
                            </td>
                            <td className="align-right num">{row.last_observation_year}</td>
                            <td className="align-right num">{formatNumber(row.value, 2)}</td>
                            {metric !== "generation_twh" ? (
                              <td className="align-right num">{formatNumber(row.generation_twh, 1)}</td>
                            ) : null}
                            <td className="align-right num">
                              {formatNumber(row.emissions_intensity_gco2e_per_kwh, 0)}
                            </td>
                            <td className="align-right">
                              <TrendSparkline
                                values={row.yearly_trend}
                                invertColor={
                                  metric === "emissions_mtco2e" ||
                                  metric === "emissions_intensity_gco2e_per_kwh"
                                }
                                label={`${row.area} yearly trend`}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="pagination-bar">
                  <span>
                    Showing {data.pagination.offset + 1}–
                    {data.pagination.offset + data.pagination.returned_count} of{" "}
                    {data.pagination.total_count}
                  </span>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="button"
                      className="btn"
                      disabled={offset === 0}
                      onClick={() => setOffset((o) => Math.max(0, o - limit))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={offset + limit >= data.pagination.total_count}
                      onClick={() => setOffset((o) => o + limit)}
                    >
                      Next
                    </button>
                  </div>
                </div>

                <div style={{ marginTop: "14px" }}>
                  <ChartExplainer
                    measures={`${source} ranked by ${metricLabel} across ${areaScope === "countries" ? "countries/economies" : "regions & groups"} in ${year}.`}
                    solves="Separates individual countries from overlapping regional totals while letting you drill from any region directly into its member countries on the map."
                    shows={`Displays ${mapCountryItems.length} country pins${mapRegionItems.length > 0 ? ` and ${mapRegionItems.length} region hubs` : ""} across ${data.pagination.total_count} ranked ${areaScope}.`}
                    watchOuts="Static EU/G20/OECD/ASEAN filters reflect current membership across all years. Overlapping regions are never summed together."
                  />
                </div>
              </div>
            )}

            {selectedAreas.length > 0 ? (
              <div className="card ov-bottom-card">
                <h3 className="card-title">
                  Multi-area comparison: {source} ({compareMetric})
                </h3>
                {compareQuery.loading ? <LoadingState message="Loading comparison chart…" /> : null}
                {compareQuery.error ? (
                  <ErrorState error={compareQuery.error} onRetry={compareQuery.refetch} />
                ) : null}
                {compareQuery.data ? (
                  <>
                    <CoverageBanner
                      coverage={compareQuery.data.coverage}
                      label={selectedAreas.join(", ")}
                    />
                    <div className="chart-container" style={{ marginTop: "12px" }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={compareQuery.data.points}
                          margin={{ top: 10, right: 20, bottom: 8, left: 8 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="year" tick={{ fontSize: 12, fill: "#64748b" }} />
                          <YAxis tick={{ fontSize: 12, fill: "#64748b" }} />
                          <Tooltip
                            contentStyle={LIGHT_TOOLTIP_STYLE}
                            formatter={(val, name) => [
                              val === null || val === undefined ? "—" : formatNumber(val, 2),
                              name,
                            ]}
                          />
                          <Legend wrapperStyle={{ fontSize: "0.78rem", color: "#475569" }} />
                          {compareQuery.data.areas.map((a, idx) => (
                            <Line
                              key={a}
                              type="monotone"
                              dataKey={a}
                              stroke={COMPARISON_PALETTE[idx % COMPARISON_PALETTE.length]}
                              strokeWidth={2.2}
                              dot={false}
                            />
                          ))}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    <ChartExplainer
                      measures={`Side-by-side trend of ${source} (${compareMetric}) across ${selectedAreas.join(", ")}.`}
                      solves="Lets analysts benchmark trajectories directly while surfacing differing final reporting years."
                      shows={`Tracks ${compareQuery.data.points.length} calendar years across ${compareQuery.data.areas.length} selected ${areaScope}.`}
                      watchOuts="Check the banner above if selected areas end in different years. Never mix countries and regions."
                    />
                    <AccessibleDataTable
                      caption={`Multi-area comparison (${source}, ${compareMetric})`}
                      rows={[...compareQuery.data.points].reverse()}
                      columns={[
                        { key: "year", label: "Year" },
                        ...compareQuery.data.areas.map((a) => ({
                          key: a,
                          label: a,
                          format: "number",
                          decimals: 2,
                          align: "right",
                        })),
                      ]}
                    />
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Right Rail: Live Full Country / Region Analysis Panel + Region Countries Browser */}
          <aside className="ov-bento-rail geo-detail-rail" aria-label="Selected area full analysis">
            {/* Card 1: Selected Area Hero Telemetry */}
            <div className="card ov-balance-card geo-detail-hero">
              <div className="ov-rail-head">
                <span className="geo-detail-title-wrap">
                  <EntityIcon
                    type={isInspectingRegion ? "region" : "country"}
                    name={activeInspectedArea}
                    iso3={inspectedRow?.iso3_code}
                    size="md"
                  />
                  <h3 className="card-title" style={{ margin: 0 }}>
                    {activeInspectedArea || "Select a pin"}
                  </h3>
                </span>
                <span style={{ display: "inline-flex", gap: "5px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                  <span className="badge badge-muted num">
                    {isInspectingRegion ? "REGION" : inspectedRow?.iso3_code || "CTRY"}
                  </span>
                  {inspectedRow?.rank ? (
                    <span className="badge badge-accent num">#{inspectedRow.rank}</span>
                  ) : null}
                </span>
              </div>

              {showBackToRegion ? (
                <button
                  type="button"
                  className="geo-breadcrumb-btn"
                  onClick={() => setInspectedArea(activeRegion)}
                >
                  ← Back to {activeRegion} (region)
                </button>
              ) : null}

              <div className="geo-detail-subrow">
                <span className="ov-kpi-subcaption num">
                  {detailYear} data
                  {inspectedRow?.last_observation_year && inspectedRow.last_observation_year !== year
                    ? ` (last yr ${inspectedRow.last_observation_year})`
                    : ""}
                </span>
                {activeInspectedArea ? (
                  <button
                    type="button"
                    className={`btn geo-compare-btn${isComparingInspected ? " btn-primary" : ""}`}
                    disabled={!isComparingInspected && selectedAreas.length >= 5}
                    onClick={() => toggleSelectedArea(activeInspectedArea)}
                  >
                    {isComparingInspected ? "✓ Comparing" : "+ Compare"}
                  </button>
                ) : null}
              </div>

              {areaDetailQuery.loading && !areaDetail ? (
                <LoadingState message={`Loading ${activeInspectedArea} analysis…`} />
              ) : areaDetailQuery.error ? (
                <ErrorState error={areaDetailQuery.error} onRetry={areaDetailQuery.refetch} />
              ) : areaDetail?.kpis ? (
                <>
                  <div className="ov-kpi-label" style={{ marginTop: "10px" }}>
                    Total generation
                  </div>
                  <div className="ov-balance-val-row">
                    <strong className="ov-balance-val num">
                      {formatNumber(areaDetail.kpis.total_generation_twh, 1)}
                    </strong>
                    <span className="ov-balance-unit">TWh</span>
                  </div>
                  <DeltaPill value={areaDetail.kpis.total_generation_yoy_twh} unit="TWh" />

                  <div className="ov-balance-divider" />

                  <div className="geo-detail-dual">
                    <div>
                      <span className="ov-kpi-label">Emissions</span>
                      <div className="geo-dual-val num">
                        {formatNumber(areaDetail.kpis.emissions_mtco2e, 1)}{" "}
                        <span>MtCO2e</span>
                      </div>
                    </div>
                    <div>
                      <span className="ov-kpi-label">Intensity</span>
                      <div className="geo-dual-val num">
                        {formatNumber(areaDetail.kpis.emissions_intensity_gco2e_per_kwh, 0)}{" "}
                        <span>g/kWh</span>
                      </div>
                    </div>
                  </div>

                  <div className="geo-detail-grid">
                    <div className="geo-mini-kpi">
                      <span>Clean share</span>
                      <strong className="num" style={{ color: "#34d399" }}>
                        {formatNumber(areaDetail.kpis.clean_share_pct, 1)}%
                      </strong>
                    </div>
                    <div className="geo-mini-kpi">
                      <span>Renewables</span>
                      <strong className="num" style={{ color: "#2dd4bf" }}>
                        {formatNumber(areaDetail.kpis.renewables_share_pct, 1)}%
                      </strong>
                    </div>
                    <div className="geo-mini-kpi">
                      <span>Fossil share</span>
                      <strong className="num" style={{ color: "#f97316" }}>
                        {formatNumber(areaDetail.kpis.fossil_share_pct, 1)}%
                      </strong>
                    </div>
                    <div className="geo-mini-kpi">
                      <span>Coal share</span>
                      <strong className="num">
                        {formatNumber(areaDetail.kpis.coal_share_pct, 1)}%
                      </strong>
                    </div>
                  </div>
                </>
              ) : (
                <p className="ov-kpi-subcaption" style={{ marginTop: "10px" }}>
                  Click any country pin or region hub on the map to inspect its full Ember profile.
                </p>
              )}
            </div>

            {/* Card 2: Member Countries Browser (click any country in the active region!) */}
            {mapCountryItems.length > 0 && (areaScope === "regions" || activeRegion) ? (
              <div className="card geo-members-card" aria-label={memberHeadingLabel}>
                <div className="ov-rail-head" style={{ marginBottom: "8px" }}>
                  <h3 className="card-title" style={{ margin: 0 }}>
                    {memberHeadingLabel}
                  </h3>
                  <span className="badge badge-accent num">{mapCountryItems.length}</span>
                </div>
                <p className="ov-kpi-subcaption" style={{ marginBottom: "8px" }}>
                  Click any country to inspect its live profile &amp; highlight its pin on the map.
                </p>
                <ul className="geo-members-list">
                  {mapCountryItems.map((c) => {
                    const active = c.area === activeInspectedArea;
                    return (
                      <li key={c.area}>
                        <button
                          type="button"
                          className={`geo-member-btn${active ? " is-active" : ""}`}
                          onClick={() => handleSelectCountry(c.area)}
                          aria-pressed={active}
                        >
                          <span className="geo-member-left">
                            <EntityIcon type="country" name={c.area} iso3={c.iso3_code} size="sm" />
                            <span className="geo-member-rank num">#{c.rank}</span>
                            <span className="geo-member-name">{c.area}</span>
                          </span>
                          <span className="geo-member-val num">
                            {formatNumber(c.value, 1)} {unit}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {/* Card 3: Electricity Mix Donut Chart */}
            <div className="card geo-donut-card">
              <div className="ov-rail-head">
                <h3 className="card-title" style={{ margin: 0 }}>
                  Electricity mix
                </h3>
                <span className="badge badge-muted num">{detailYear}</span>
              </div>

              {donutData.length > 0 ? (
                <>
                  <div className="geo-donut-wrap">
                    <ResponsiveContainer width="100%" height={190}>
                      <PieChart>
                        <Pie
                          data={donutData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={54}
                          outerRadius={80}
                          paddingAngle={2}
                          stroke="#ffffff"
                          strokeWidth={2}
                          isAnimationActive={false}
                        >
                          {donutData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={LIGHT_TOOLTIP_STYLE}
                          formatter={(val, name) => [`${formatNumber(val, 1)}%`, name]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="geo-donut-center" aria-hidden="true">
                      <strong className="num">
                        {formatNumber(areaDetail?.kpis?.clean_share_pct, 0)}%
                      </strong>
                      <span>Clean</span>
                    </div>
                  </div>

                  <ul className="geo-donut-legend">
                    {donutData.map((entry) => (
                      <li key={entry.name}>
                        <span className="geo-donut-leg-left">
                          <span className="swatch" style={{ background: entry.color }} />
                          <span>{entry.name}</span>
                        </span>
                        <strong className="num">{formatNumber(entry.value, 1)}%</strong>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="ov-kpi-subcaption" style={{ marginTop: "8px" }}>
                  Share breakdown unavailable for this selection.
                </p>
              )}
            </div>

            {/* Card 4: Source Bars & Full Analysis Explanation */}
            <div className="card ov-notes-card">
              <div className="ov-rail-head" style={{ marginBottom: "8px" }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  Full analysis
                </h3>
                <span className="badge badge-muted">Ember API</span>
              </div>

              {shareBars.length > 0 ? (
                <div className="geo-share-bars" aria-label="Generation share breakdown bars">
                  {shareBars.map((bar) => (
                    <div key={bar.label} className="geo-share-bar-row">
                      <div className="geo-share-bar-meta">
                        <span>{bar.label}</span>
                        <strong className="num">{formatNumber(bar.val, 1)}%</strong>
                      </div>
                      <div className="geo-share-bar-track">
                        <div
                          className="geo-share-bar-fill"
                          style={{
                            width: `${Math.max(0, Math.min(100, Number(bar.val)))}%`,
                            background: bar.color,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {narrative ? <p className="geo-narrative">{narrative}</p> : null}

              {areaDetail?.annotations && areaDetail.annotations.length > 0 ? (
                <div className="ov-note-list" style={{ marginTop: "10px" }}>
                  {areaDetail.annotations.slice(0, 3).map((note, idx) => (
                    <div key={`${note.title || idx}`} className="ov-note-item">
                      {note.title ? <h4>{note.title}</h4> : null}
                      <p>{note.detail || note.text || String(note)}</p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
