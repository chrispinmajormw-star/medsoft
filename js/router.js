// Hash-based router: #/home, #/find, #/detail/3, #/saved, #/profile, #/settings,
// #/admin, #/admin-edit/new, #/admin-edit/3, #/admin-stock/3.
// Works on GitHub Pages (no server rewrites needed) and keeps the back button working.
import { setActiveNav } from './components/navbar.js';

const SCREENS = ['home', 'find', 'detail', 'saved', 'profile', 'settings', 'admin', 'admin-edit', 'admin-stock', 'sysadmin', 'location',
  'consult', 'consult-new', 'chat', 'pro-profile'];

// Screens with forms: background refreshes must not re-render these and wipe what's being typed.
// The chat updates itself live, so it is here too.
export const FORM_SCREENS = new Set(['profile', 'settings', 'admin-edit', 'admin-stock', 'location', 'consult-new', 'chat', 'pro-profile']);

const renderers = {};
const leaveHandlers = {};
let lastScreen = null;
let internalNavigations = 0;

// onLeave runs when the user navigates away (e.g. the chat stops listening for messages).
export function registerScreen(name, render, onLeave) {
  renderers[name] = render;
  if (onLeave) leaveHandlers[name] = onLeave;
}

export function currentRoute() {
  const [, screen = 'home', param = null] = window.location.hash.replace(/^#/, '').split('/');
  return { screen: SCREENS.includes(screen) ? screen : 'home', param: param ? decodeURIComponent(param) : null };
}

export function go(screen, param = null) {
  const hash = param != null ? `#/${screen}/${encodeURIComponent(param)}` : `#/${screen}`;
  if (window.location.hash === hash) { render(); return; }
  internalNavigations++;
  window.location.hash = hash;
}

export function back(fallback = 'find') {
  if (internalNavigations > 0) { internalNavigations--; window.history.back(); }
  else go(fallback);
}

export function render() {
  const { screen, param } = currentRoute();
  if (lastScreen && lastScreen !== screen) leaveHandlers[lastScreen]?.();
  lastScreen = screen;
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === `scr-${screen}`));
  setActiveNav(screen);
  renderers[screen]?.(param);
}

export function startRouter() {
  window.addEventListener('hashchange', render);
  render();
}
