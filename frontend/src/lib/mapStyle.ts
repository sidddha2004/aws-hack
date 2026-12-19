/**
 * Base map style. With VITE_AMAZON_LOCATION_API_KEY set, tiles come from Amazon Location
 * Service (Standard style, dark colour scheme). Without it, a free CARTO dark vector style
 * is used so local development works before the AWS stack exists.
 */
const KEY = (import.meta.env.VITE_AMAZON_LOCATION_API_KEY ?? "").trim();
const REGION = (import.meta.env.VITE_AWS_REGION ?? "ap-south-1").trim();

export const MAP_PROVIDER = KEY ? "Amazon Location Service" : "CARTO (fallback)";
export const USING_AMAZON_MAPS = Boolean(KEY);

export const MAP_STYLE_URL = KEY
  ? `https://maps.geo.${REGION}.amazonaws.com/v2/styles/Standard/descriptor?key=${encodeURIComponent(KEY)}&color-scheme=Dark`
  : "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
