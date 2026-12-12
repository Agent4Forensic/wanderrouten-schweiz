/** Reference points for the "distance from city" filter (as-the-crow-flies).
 * Source: swisstopo SearchServer (swissNAMES3D settlement area of the city), retrieved 2026-12-12. */
export interface City {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export const START_CITIES: City[] = [
  { id: "bern", name: "Bern", lat: 46.94900, lon: 7.43713 },
  { id: "zuerich", name: "Zürich", lat: 47.38395, lon: 8.53015 },
  { id: "basel", name: "Basel", lat: 47.55760, lon: 7.59239 },
  { id: "luzern", name: "Luzern", lat: 47.05112, lon: 8.30503 },
  { id: "genf", name: "Genf", lat: 46.20587, lon: 6.14211 },
  { id: "lausanne", name: "Lausanne", lat: 46.52482, lon: 6.62617 },
  { id: "stgallen", name: "St. Gallen", lat: 47.42339, lon: 9.36655 },
  { id: "lugano", name: "Lugano", lat: 46.00806, lon: 8.95229 },
  { id: "chur", name: "Chur", lat: 46.85579, lon: 9.52479 },
];
