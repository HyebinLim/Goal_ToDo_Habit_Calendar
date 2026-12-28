// Renders the app icon SVG into the PNG sizes the PWA manifest needs.
// Usage: node scripts/generate-icons.mjs   (requires `playwright` + Chromium)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = new URL("../public/icons/", import.meta.url);
mkdirSync(OUT, { recursive: true });

// Rounded-square indigo tile with a check inside a ring + small goal dot.
// `light`: the maskable icon Android uses for the home screen and the launch screen. Its background
// is the manifest's background_color, so on the launch screen the circle melts into the page and
// only the small indigo symbol shows.
const icon = (maskable, light = false) => {
  const pad = maskable ? 0 : 0;
  const r = maskable ? 0 : 112;
  const scale = light ? 0.5 : maskable ? 0.72 : 1; // keep glyph inside the maskable safe zone
  const ink = light ? "#4f46e5" : "#ffffff";
  const bg = light ? `<rect width="512" height="512" fill="#f7f7f8"/>` : `<rect x="${pad}" y="${pad}" width="${512 - pad * 2}" height="${512 - pad * 2}" rx="${r}" fill="url(#g)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#4338ca"/></linearGradient></defs>
  ${bg}
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <circle cx="256" cy="256" r="150" fill="none" stroke="${ink}" stroke-width="34" stroke-opacity="0.95"/>
    <path d="M186 262 l48 48 l96 -104" fill="none" stroke="${ink}" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="384" cy="132" r="34" fill="#34d399" stroke="${light ? "#f7f7f8" : "#4f46e5"}" stroke-width="14"/>
  </g>
</svg>`;
};

const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <circle cx="48" cy="48" r="34" fill="none" stroke="#fff" stroke-width="9"/>
  <path d="M32 49 l11 11 l22 -24" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const targets = [
  ["icon-192.png", icon(false), 192],
  ["icon-512.png", icon(false), 512],
  ["maskable-192.png", icon(true, true), 192],
  ["maskable-512.png", icon(true, true), 512],
  ["apple-touch-icon.png", icon(true), 180],
  ["favicon-32.png", icon(false), 32],
  ["badge-96.png", badge, 96],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, svg, size] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  writeFileSync(new URL(name, OUT), buf);
  console.log("wrote", name);
}
writeFileSync(new URL("icon.svg", OUT), icon(false));
await browser.close();
