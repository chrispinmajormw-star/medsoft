import { ICON } from '../icons.js';

const USER_NAV = [
  { id: 'home', label: 'Home', icon: ICON.home },
  { id: 'find', label: 'Find', icon: ICON.find },
  { id: 'saved', label: 'Saved', icon: ICON.saved },
  { id: 'profile', label: 'Profile', icon: ICON.profile },
];
const CONSULT = { id: 'consult', label: 'Consult', icon: ICON.chat };
const MANAGE = { id: 'admin', label: 'Manage', icon: ICON.building };
const SYSADMIN = { id: 'sysadmin', label: 'Admin', icon: ICON.shield };

// Sub-pages highlight their parent tab.
const PARENT = { detail: 'find', settings: 'profile', location: 'profile', 'admin-edit': 'admin', 'admin-stock': 'admin',
  'consult-new': 'consult', chat: 'consult', 'pro-profile': 'consult' };

// At most 5 tabs: an account's own tab (Manage / Admin) takes Saved's place; Saved stays in Profile.
export function renderNavbars(isFacilityAdmin = false, isSystemAdmin = false) {
  const roleTab = isFacilityAdmin ? MANAGE : isSystemAdmin ? SYSADMIN : USER_NAV[2];
  const items = [USER_NAV[0], USER_NAV[1], CONSULT, roleTab, USER_NAV[3]];
  const html = items.map(n =>
    `<button data-action="go" data-screen="${n.id}" data-nav-item="${n.id}">${n.icon}${n.label}${n.id === 'consult' ? '<i class="nav-badge hidden" data-consult-badge></i>' : ''}</button>`).join('');
  document.querySelectorAll('[data-nav]').forEach(nav => { nav.innerHTML = html; });
}

export function setConsultBadge(n) {
  document.querySelectorAll('[data-consult-badge]').forEach(b => {
    b.textContent = n > 9 ? '9+' : String(n);
    b.classList.toggle('hidden', !n);
  });
}

export function setActiveNav(screen) {
  const active = PARENT[screen] || screen;
  document.querySelectorAll('[data-nav-item]').forEach(b => {
    const on = b.dataset.navItem === active;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
