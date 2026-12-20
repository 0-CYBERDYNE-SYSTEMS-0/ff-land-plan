export interface ClimatePreset {
  id: string;
  label: string;
  region: string;
  summary: string;
  tags: string[];
  lat: number;
  lng: number;
  suggestedWidthM: number;
  suggestedHeightM: number;
  climateHighlights: string[];
}

// Suggested map windows, not cadastral boundaries.
export const CLIMATE_PRESETS: ClimatePreset[] = [
  {
    id: 'willamette', label: 'Pacific NW Valley', region: 'Willamette Valley, OR',
    summary: 'Plan drainage for winter rain and irrigation for a dry summer.',
    tags: ['mild', 'wet', 'rainy', 'valley', 'temperate', 'pacific northwest', 'oregon'],
    lat: 45.25, lng: -122.94, suggestedWidthM: 240, suggestedHeightM: 180,
    climateHighlights: ['Wet winters', 'Dry summers'],
  },
  {
    id: 'boulder', label: 'Rocky Mountain Foothills', region: 'Boulder, CO',
    summary: 'Compare sunny slopes with sheltered sites below the ridge.',
    tags: ['snowy', 'mountain', 'slope', 'rocky', 'windy', 'alpine', 'colorado'],
    lat: 40.005, lng: -105.292, suggestedWidthM: 320, suggestedHeightM: 240,
    climateHighlights: ['Spring snow', 'Strong sun', 'Late frost'],
  },
  {
    id: 'appalachia', label: 'Appalachian Wooded Hollow', region: 'Blue Ridge, NC',
    summary: 'Follow runoff through a wooded mountain hollow.',
    tags: ['wooded', 'forest', 'hollow', 'humid', 'mountain', 'shade', 'north carolina'],
    lat: 35.62, lng: -82.39, suggestedWidthM: 300, suggestedHeightM: 240,
    climateHighlights: ['Frequent rain', 'Cool nights'],
  },
  {
    id: 'wisconsin', label: 'Midwest Rolling Cropland', region: 'Sauk County, WI',
    summary: 'Lay out contour strips across rolling fields.',
    tags: ['midwest', 'rolling', 'cropland', 'corn', 'continental', 'prairie', 'wisconsin'],
    lat: 43.32, lng: -89.79, suggestedWidthM: 400, suggestedHeightM: 320,
    climateHighlights: ['Cold winters', 'Summer thunderstorms'],
  },
  {
    id: 'sonoma', label: 'Mediterranean Coastal Hills', region: 'Sonoma County, CA',
    summary: 'Explore water storage and exposure in the coastal hills.',
    tags: ['mediterranean', 'coastal', 'fog', 'vineyard', 'mild', 'california'],
    lat: 38.38, lng: -122.91, suggestedWidthM: 260, suggestedHeightM: 200,
    climateHighlights: ['Coastal fog', 'Dry summers'],
  },
  {
    id: 'mesa', label: 'High Desert Mesa', region: 'Santa Fe County, NM',
    summary: 'Test how earthworks capture short bursts of desert rain.',
    tags: ['hot', 'dry', 'desert', 'arid', 'mesa', 'drought', 'southwest', 'new mexico'],
    lat: 35.56, lng: -106.03, suggestedWidthM: 360, suggestedHeightM: 300,
    climateHighlights: ['Intense sun', 'Monsoon storms', 'Cold nights'],
  },
  {
    id: 'piedmont', label: 'Southeast Humid Homestead', region: 'Virginia Piedmont, VA',
    summary: 'Find a well-drained pad on a warm, humid site.',
    tags: ['southeast', 'humid', 'warm', 'homestead', 'virginia', 'long season'],
    lat: 37.91, lng: -78.52, suggestedWidthM: 180, suggestedHeightM: 140,
    climateHighlights: ['Humid summers', 'Long growing season'],
  },
  {
    id: 'vermont', label: 'New England Hill Farm', region: 'Green Mountains, VT',
    summary: 'Check where spring snowmelt collects below the hills.',
    tags: ['snowy', 'cold', 'hill', 'farm', 'snowmelt', 'vermont', 'short season', 'new england'],
    lat: 44.36, lng: -72.72, suggestedWidthM: 280, suggestedHeightM: 220,
    climateHighlights: ['Snow cover', 'Short growing season'],
  },
];

export function matchClimatePrompt(query: string): ClimatePreset[] {
  const tokens = new Set(query.toLowerCase().match(/[a-z]+/g));
  return CLIMATE_PRESETS.map(preset => {
    const keywords = new Set([preset.label, preset.region, ...preset.tags, ...preset.climateHighlights]
      .join(' ').toLowerCase().match(/[a-z]+/g));
    const score = [...tokens].reduce((sum, term) => sum + (keywords.has(term) ? 1 : 0), 0);
    return { preset, score };
  }).filter(hit => hit.score > 0).sort((a, b) => b.score - a.score).map(hit => hit.preset);
}
