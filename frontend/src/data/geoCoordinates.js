/**
 * Deterministic centroid coordinates ([lat, lng]) for all 209 Ember countries/economies
 * (keyed by ISO-3 code) and all 15 Ember regions/groups (keyed by exact Area name).
 *
 * Used by InteractiveWorldMap to place clickable pin icons for every Ember geography
 * without relying on external geocoding APIs or rate limits.
 */

export const COUNTRY_COORDS = {
  AFG: [33.94, 67.71],
  ALB: [41.15, 20.17],
  DZA: [28.03, 1.66],
  ASM: [-14.27, -170.13],
  AGO: [-11.2, 17.87],
  ATG: [17.06, -61.8],
  ARG: [-38.42, -63.62],
  ARM: [40.07, 45.04],
  ABW: [12.52, -69.97],
  AUS: [-25.27, 133.78],
  AUT: [47.52, 14.55],
  AZE: [40.14, 47.58],
  BHS: [25.03, -77.4],
  BHR: [26.07, 50.56],
  BGD: [23.68, 90.36],
  BRB: [13.19, -59.54],
  BLR: [53.71, 27.95],
  BEL: [50.5, 4.47],
  BLZ: [17.19, -88.5],
  BEN: [9.31, 2.32],
  BTN: [27.51, 90.43],
  BOL: [-16.29, -63.59],
  BIH: [43.92, 17.68],
  BWA: [-22.33, 24.68],
  BRA: [-14.24, -51.93],
  BRN: [4.54, 114.73],
  BGR: [42.73, 25.49],
  BFA: [12.24, -1.56],
  BDI: [-3.37, 29.92],
  CPV: [16.0, -24.01],
  KHM: [12.57, 104.99],
  CMR: [7.37, 12.35],
  CAN: [56.13, -106.35],
  CYM: [19.31, -81.25],
  CAF: [6.61, 20.94],
  TCD: [15.45, 18.73],
  CHL: [-35.68, -71.54],
  CHN: [35.86, 104.2],
  COL: [4.57, -74.3],
  COM: [-11.88, 43.87],
  COG: [-0.23, 15.83],
  COD: [-4.04, 21.76],
  COK: [-21.24, -159.78],
  CRI: [9.75, -83.75],
  CIV: [7.54, -5.55],
  HRV: [45.1, 15.2],
  CUB: [21.52, -77.78],
  CYP: [35.13, 33.43],
  CZE: [49.82, 15.47],
  DNK: [56.26, 9.5],
  DJI: [11.83, 42.59],
  DMA: [15.41, -61.37],
  DOM: [18.74, -70.16],
  ECU: [-1.83, -78.18],
  EGY: [26.82, 30.8],
  SLV: [13.79, -88.9],
  GNQ: [1.65, 10.27],
  ERI: [15.18, 39.78],
  EST: [58.6, 25.01],
  SWZ: [-26.52, 31.47],
  ETH: [9.15, 40.49],
  FLK: [-51.8, -59.52],
  FRO: [61.89, -6.91],
  FJI: [-17.71, 178.07],
  FIN: [61.92, 25.75],
  FRA: [46.23, 2.21],
  GUF: [3.93, -53.13],
  PYF: [-17.68, -149.41],
  GAB: [-0.8, 11.61],
  GMB: [13.44, -15.31],
  GEO: [42.32, 43.36],
  DEU: [51.17, 10.45],
  GHA: [7.95, -1.02],
  GRC: [39.07, 21.82],
  GRL: [71.71, -42.6],
  GRD: [12.12, -61.68],
  GLP: [16.27, -61.55],
  GUM: [13.44, 144.79],
  GTM: [15.78, -90.23],
  GIN: [9.95, -9.7],
  GNB: [11.8, -15.18],
  GUY: [4.86, -58.93],
  HTI: [18.97, -72.29],
  HND: [15.2, -86.24],
  HKG: [22.32, 114.17],
  HUN: [47.16, 19.5],
  ISL: [64.96, -19.02],
  IND: [20.59, 78.96],
  IDN: [-0.79, 113.92],
  IRN: [32.43, 53.69],
  IRQ: [33.22, 43.68],
  IRL: [53.14, -7.69],
  ISR: [31.05, 34.85],
  ITA: [41.87, 12.57],
  JAM: [18.11, -77.3],
  JPN: [36.2, 138.25],
  JOR: [30.59, 36.24],
  KAZ: [48.02, 66.92],
  KEN: [-0.02, 37.91],
  KIR: [-3.37, -168.73],
  XKX: [42.6, 20.9],
  KWT: [29.31, 47.48],
  KGZ: [41.2, 74.77],
  LAO: [19.86, 102.5],
  LVA: [56.88, 24.6],
  LBN: [33.85, 35.86],
  LSO: [-29.61, 28.23],
  LBR: [6.43, -9.43],
  LBY: [26.34, 17.23],
  LTU: [55.17, 23.88],
  LUX: [49.82, 6.13],
  MAC: [22.2, 113.54],
  MDG: [-18.77, 46.87],
  MWI: [-13.25, 34.3],
  MYS: [4.21, 101.98],
  MDV: [3.2, 73.22],
  MLI: [17.57, -4.0],
  MLT: [35.94, 14.38],
  MTQ: [14.64, -61.02],
  MRT: [21.01, -10.94],
  MUS: [-20.35, 57.55],
  MEX: [23.63, -102.55],
  MDA: [47.41, 28.37],
  MNG: [46.86, 103.85],
  MNE: [42.71, 19.37],
  MSR: [16.74, -62.19],
  MAR: [31.79, -7.09],
  MOZ: [-18.67, 35.53],
  MMR: [21.91, 95.96],
  NAM: [-22.96, 18.49],
  NRU: [-0.52, 166.93],
  NPL: [28.39, 84.12],
  NLD: [52.13, 5.29],
  NCL: [-20.9, 165.62],
  NZL: [-40.9, 174.89],
  NIC: [12.87, -85.21],
  NER: [17.61, 8.08],
  NGA: [9.08, 8.68],
  PRK: [40.34, 127.51],
  MKD: [41.61, 21.75],
  NOR: [60.47, 8.47],
  OMN: [21.47, 55.98],
  PAK: [30.38, 69.35],
  PSE: [31.95, 35.23],
  PAN: [8.54, -80.78],
  PNG: [-6.31, 143.96],
  PRY: [-23.44, -58.44],
  PER: [-9.19, -75.02],
  POL: [51.92, 19.15],
  PRT: [39.4, -8.22],
  PRI: [18.22, -66.59],
  QAT: [25.35, 51.18],
  REU: [-21.12, 55.54],
  ROU: [45.94, 24.97],
  RUS: [61.52, 105.32],
  RWA: [-1.94, 29.87],
  KNA: [17.36, -62.78],
  LCA: [13.91, -60.98],
  SPM: [46.89, -56.32],
  VCT: [12.98, -61.29],
  WSM: [-13.76, -172.1],
  STP: [0.19, 6.61],
  SAU: [23.89, 45.08],
  SEN: [14.5, -14.45],
  SRB: [44.02, 21.01],
  SYC: [-4.68, 55.49],
  SLE: [8.46, -11.78],
  SGP: [1.35, 103.82],
  SVK: [48.67, 19.7],
  SVN: [46.15, 15.0],
  SLB: [-9.65, 160.16],
  SOM: [5.15, 46.2],
  ZAF: [-30.56, 22.94],
  KOR: [35.91, 127.77],
  SSD: [6.88, 31.31],
  ESP: [40.46, -3.75],
  LKA: [7.87, 80.77],
  SDN: [12.86, 30.22],
  SUR: [3.92, -56.03],
  SWE: [60.13, 18.64],
  CHE: [46.82, 8.23],
  SYR: [34.8, 39.0],
  TWN: [23.7, 120.96],
  TJK: [38.86, 71.28],
  TZA: [-6.37, 34.89],
  THA: [15.87, 100.99],
  PHL: [12.88, 121.77],
  TGO: [8.62, 0.82],
  TON: [-21.18, -175.2],
  TTO: [10.69, -61.22],
  TUN: [33.89, 9.54],
  TKM: [38.97, 59.56],
  TCA: [21.69, -71.8],
  TUR: [38.96, 35.24],
  UGA: [1.37, 32.29],
  UKR: [48.38, 31.17],
  ARE: [23.42, 53.85],
  GBR: [55.38, -3.44],
  USA: [37.09, -95.71],
  URY: [-32.52, -55.77],
  UZB: [41.38, 64.59],
  VUT: [-15.38, 166.96],
  VEN: [6.42, -66.59],
  VNM: [14.06, 108.28],
  VGB: [18.42, -64.64],
  VIR: [18.34, -64.9],
  YEM: [15.55, 48.52],
  ZMB: [-13.13, 27.85],
  ZWE: [-19.02, 29.15],
};

export const REGION_COORDS = {
  ASEAN: { lat: 6.5, lng: 112.0, zoom: 4 },
  AU: { lat: 2.0, lng: 20.0, zoom: 3 },
  Africa: { lat: 1.5, lng: 18.0, zoom: 3 },
  Asia: { lat: 34.0, lng: 98.0, zoom: 3 },
  EU: { lat: 50.5, lng: 12.5, zoom: 4 },
  Europe: { lat: 54.0, lng: 16.0, zoom: 3.5 },
  G20: { lat: 28.0, lng: -10.0, zoom: 2 },
  G7: { lat: 47.0, lng: -32.0, zoom: 2.5 },
  "Latin America and Caribbean": { lat: -10.0, lng: -62.0, zoom: 3 },
  MENA: { lat: 26.5, lng: 24.0, zoom: 3.5 },
  "Middle East": { lat: 26.0, lng: 45.0, zoom: 4 },
  "North America": { lat: 45.0, lng: -100.0, zoom: 3 },
  OECD: { lat: 42.0, lng: -40.0, zoom: 2 },
  Oceania: { lat: -22.0, lng: 145.0, zoom: 3 },
  World: { lat: 18.0, lng: 10.0, zoom: 2 },
};

const MENA_NORTH_AFRICA_ISO3 = new Set(["DZA", "EGY", "LBY", "MAR", "TUN", "SDN", "MRT"]);

export const REGION_FILTER_MAP = {
  Africa: { type: "ember_region", value: "Africa" },
  Asia: { type: "ember_region", value: "Asia" },
  Europe: { type: "ember_region", value: "Europe" },
  "Latin America and Caribbean": { type: "ember_region", value: "Latin America and Caribbean" },
  "Middle East": { type: "ember_region", value: "Middle East" },
  "North America": { type: "ember_region", value: "North America" },
  Oceania: { type: "ember_region", value: "Oceania" },
  EU: { type: "membership", value: "eu_member" },
  OECD: { type: "membership", value: "oecd_member" },
  G20: { type: "membership", value: "g20_member" },
  G7: { type: "membership", value: "g7_member" },
  ASEAN: { type: "membership", value: "asean_member" },
  AU: { type: "ember_region", value: "Africa", note: "African Union (Africa countries)" },
  MENA: { type: "mena", northAfricaIso3: [...MENA_NORTH_AFRICA_ISO3] },
  World: { type: "all" },
};

export const REGION_QUICK_PILLS = [
  "All",
  "Africa",
  "Asia",
  "Europe",
  "EU",
  "North America",
  "Latin America and Caribbean",
  "Middle East",
  "Oceania",
  "G20",
  "G7",
  "OECD",
  "ASEAN",
];

/**
 * Returns backend `/api/rankings` query params that select the member countries of a region.
 */
export function getRegionFilterQuery(regionName) {
  const cfg = REGION_FILTER_MAP[regionName];
  if (!cfg || cfg.type === "all" || cfg.type === "mena") {
    return {};
  }
  if (cfg.type === "ember_region") {
    return { ember_region: cfg.value };
  }
  if (cfg.type === "membership") {
    return { membership: cfg.value };
  }
  return {};
}

/**
 * Filters a country list to the members of `regionName` (handles client-side MENA union).
 */
export function filterRegionCountries(items, regionName, filtersCountries = []) {
  if (!Array.isArray(items) || !regionName || regionName === "All" || regionName === "World") {
    return items || [];
  }
  const cfg = REGION_FILTER_MAP[regionName];
  if (!cfg) return items;
  if (cfg.type === "mena") {
    const middleEastAreas = new Set(
      (filtersCountries || [])
        .filter((c) => c.ember_region === "Middle East")
        .map((c) => c.area)
    );
    return items.filter(
      (item) =>
        (item.iso3_code && MENA_NORTH_AFRICA_ISO3.has(item.iso3_code)) ||
        middleEastAreas.has(item.area)
    );
  }
  return items;
}

/**
 * Resolves a map pin coordinate object ({ lat, lng, zoom }) for an Ember country or region row.
 */
export function getAreaCoordinates(item) {
  if (!item) return null;
  if (item.iso3_code && COUNTRY_COORDS[item.iso3_code]) {
    const [lat, lng] = COUNTRY_COORDS[item.iso3_code];
    return { lat, lng, zoom: 4.5 };
  }
  if (item.area && REGION_COORDS[item.area]) {
    return REGION_COORDS[item.area];
  }
  return null;
}
