// Player settings, saved in the browser.
const KEY = 'island-settings-v1';
const DEFAULTS = { quality: 'high', sensitivity: 1, volume: 0.8, music: 0.5, invertY: false, fov: 75, name: '' };

export const QUALITY = {
  low: { pixelRatio: 0.75, shadows: 0, post: false, bloom: false, viewDist: 80, grass: 0, grassDist: 0, trees: 0.6, treeDist: 160 },
  medium: { pixelRatio: 1, shadows: 1024, post: true, bloom: true, viewDist: 112, grass: 0.6, grassDist: 40, trees: 0.85, treeDist: 220 },
  high: { pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5), shadows: 2048, post: true, bloom: true, viewDist: 144, grass: 1, grassDist: 55, trees: 1, treeDist: 300 },
};

export const settings = (() => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
})();
if (!QUALITY[settings.quality]) settings.quality = 'high';

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
}
export const quality = () => QUALITY[settings.quality];
