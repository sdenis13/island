// Menus and start-up: create / join / continue a world, settings, pause screen.
import { Input } from './input.js';
import { Net } from './net.js';
import { Audio3D } from './audio.js';
import { Game } from './game.js';
import { settings, saveSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const debug = params.has('debug');
const canvas = $('game');
const input = new Input(canvas);
const audio = new Audio3D();
let game = null, net = null, worldCode = null;

const LAST_KEY = 'island-last-world';
const show = (id, v) => $(id).classList.toggle('hidden', !v);
const cleanCode = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

if (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches) show('mobile-note', true);
$('name').value = settings.name || '';
const fromUrl = cleanCode(params.get('w'));
if (fromUrl) $('code').value = fromUrl;
const last = (() => { try { return localStorage.getItem(LAST_KEY); } catch { return null; } })();
if (last && last !== fromUrl) { show('continue-row', true); $('btn-continue').textContent = last; }

function playerName() {
  const n = $('name').value.trim().slice(0, 16) || 'Castaway';
  settings.name = $('name').value.trim(); saveSettings();
  return n;
}

async function enter(code, offline) {
  $('menu-error').textContent = '';
  if (!offline && code.length < 4) { $('menu-error').textContent = 'World codes are 4 to 8 letters or numbers.'; return; }
  audio.init(); audio.setVolume(settings.volume);
  const name = playerName();
  show('menu', false); show('loading', true);
  $('loading-text').textContent = offline ? 'Washing ashore…' : 'Finding your island…';
  $('loading-fill').style.width = '0%';
  await new Promise((r) => setTimeout(r, 30));
  net = new Net();
  worldCode = code;
  try {
    game = new Game({ canvas, input, audio, net, code, debug });
    game.music.setVolume(settings.music);
    game.init();
    if (offline) net.startOffline(name);
    else await net.connect(code, name);
  } catch (e) {
    game?.dispose(); game = null; net?.close();
    show('loading', false); show('menu', true);
    $('menu-error').textContent = /WebGL/i.test(e.message) ? 'This browser can\'t show 3D graphics (WebGL). Turn on hardware acceleration in its settings, or try another browser.' : e.message || String(e);
    return;
  }
  game.onDisconnect = () => { input.enabled = false; document.exitPointerLock?.(); show('disconnected', true); };
  if (!offline) {
    game.applySaved(net.saved);
    for (const [id, at] of net.cut) game.veg.setCut(id, at);
    game.afterSync();
    // save position and inventory when leaving the page
    const bye = () => game?.saveNow(true);
    addEventListener('pagehide', bye);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') bye(); });
  }
  $('loading-text').textContent = 'Washing ashore…';
  await game.waitForWorld((f) => { $('loading-fill').style.width = `${Math.round(f * 100)}%`; });
  show('loading', false);
  if (!offline) {
    try { localStorage.setItem(LAST_KEY, code); } catch { /* ignore */ }
    history.replaceState(null, '', `${location.pathname}?w=${code}${debug ? '&debug' : ''}`);
  }
  $('world-code').textContent = offline ? 'offline' : code;
  show('invite-row', !offline);
  game.onCraftToggle = () => updatePause();
  if (offline) game.afterSync();
  game.start();
  $('pause-title').textContent = 'Welcome to the island';
  updatePause();
}

$('btn-create').onclick = () => enter(newCode(), false);
$('btn-join').onclick = () => enter(cleanCode($('code').value), false);
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(cleanCode($('code').value), false); });
$('btn-continue').onclick = () => enter(last, false);
$('btn-offline').onclick = () => enter('OFFLINE' + Math.floor(Math.random() * 9), true);

// Pause screen: shown whenever the mouse is released during play.
function updatePause() {
  const inGame = !!(game && game.running);
  show('pause', inGame && !input.locked && !game.craftMenu.open && !game.guide.open && !game.inventory.open && !game.endingOpen && !game.camp?.chestId && $('settings').classList.contains('hidden') && $('disconnected').classList.contains('hidden') && !debug);
}
input.onLockChange = (locked) => { if (!locked && game) $('pause-title').textContent = 'Paused'; updatePause(); };
$('pause').addEventListener('click', (e) => { if (e.target.closest('button')) return; audio.init(); input.requestLock(); });
$('btn-copy').onclick = async () => {
  const url = `${location.origin}${location.pathname}?w=${worldCode}`;
  try { await navigator.clipboard.writeText(url); $('copy-note').textContent = 'Copied!'; } catch { $('copy-note').textContent = url; }
};
$('btn-leave').onclick = () => { location.href = location.pathname; };
$('btn-reload').onclick = () => { location.href = `${location.pathname}?w=${worldCode}`; };

// Settings
for (const b of document.querySelectorAll('.btn-settings')) b.onclick = () => {
  $('set-quality').value = settings.quality; $('set-sens').value = settings.sensitivity;
  $('set-fov').value = settings.fov; $('set-vol').value = settings.volume; $('set-music').value = settings.music; $('set-invert').checked = settings.invertY;
  show('settings', true); show('pause', false);
};
$('btn-settings-close').onclick = () => {
  settings.quality = $('set-quality').value; settings.sensitivity = +$('set-sens').value;
  settings.fov = +$('set-fov').value; settings.volume = +$('set-vol').value; settings.music = +$('set-music').value; settings.invertY = $('set-invert').checked;
  saveSettings();
  input.invertY = settings.invertY; audio.setVolume(settings.volume);
  game?.music.setVolume(settings.music);
  if (game) { game.camera.fov = settings.fov; game.camera.updateProjectionMatrix(); }
  show('settings', false); updatePause();
};
input.invertY = settings.invertY;

// Test hook: ?debug&autostart=offline or ?debug&autostart=CODE
const auto = debug && params.get('autostart');
if (auto) { if (!$('name').value) $('name').value = params.get('name') || 'Tester'; enter(auto === 'offline' ? 'OFFLINE1' : cleanCode(auto), auto === 'offline'); }
