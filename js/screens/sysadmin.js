// System admin dashboard: review facility listings (approve / reject / suspend) and see totals.
// Only accounts listed in public.system_admins can load this data; the database enforces it.
import { store } from '../store.js';
import { ICON } from '../icons.js';
import * as api from '../api.js';
import { esc, typeLabel, timeAgo, hoursLabel, telUrl, KINDS, professionInfo } from '../utils.js';
import { badge, emptyState, loadingList } from '../components/cards.js';
import { toast } from '../components/toast.js';
import { refreshAfterAdminChange } from '../data.js';

const FILTERS = [
  { id: 'pending', label: 'Pending' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'live', label: 'Live' },
  { id: 'hidden', label: 'Hidden' },
  { id: 'all', label: 'All' },
];

let filter = 'pending';
let view = 'facilities';   // 'facilities' | 'professionals'
let proFilter = 'pending';
let pros = [];             // from admin_list_professionals() (null if 009 not run)
let list = [];
let stats = null;
let loadToken = 0;

export function reviewState(f) {
  if (f.verified) return f.isActive ? 'live' : 'hidden';
  return f.reviewNote ? 'rejected' : 'pending';
}

const STATE_PILL = {
  pending: '<span class="pill pending">Pending review</span>',
  rejected: '<span class="pill closed">Rejected</span>',
  live: '<span class="pill open">Live</span>',
  hidden: '<span class="pill hidden-pill">Hidden by owner</span>',
};

function statsBar() {
  if (!stats) return '';
  const tile = (n, label, f) =>
    `<button class="stat-tile ${filter === f ? 'active' : ''}" data-action="sysadmin-filter" data-filter="${f}">
      <b>${n}</b><span>${label}</span></button>`;
  return `
    <div class="stat-grid">
      ${tile(stats.pending, 'Pending', 'pending')}
      ${tile(stats.live, 'Live', 'live')}
      ${tile(stats.rejected, 'Rejected', 'rejected')}
    </div>
    <p class="admin-intro">${stats.users} account${stats.users === 1 ? '' : 's'}, of which ${stats.facility_accounts} ${stats.facility_accounts === 1 ? 'is a facility' : 'are facilities'}.${stats.hidden ? ` ${stats.hidden} verified listing${stats.hidden === 1 ? ' is' : 's are'} hidden by the owner.` : ''}</p>`;
}

function chips() {
  const count = id => (id === 'all' ? list.length : list.filter(f => reviewState(f) === id).length);
  return `<div class="chips">${FILTERS.map(f =>
    `<button class="chip ${filter === f.id ? 'active' : ''}" data-action="sysadmin-filter" data-filter="${f.id}">${f.label} (${count(f.id)})</button>`).join('')}</div>`;
}

function reviewCard(f) {
  const state = reviewState(f);
  const counts = KINDS.map(k => `${f.counts[k.id]} ${f.counts[k.id] === 1 ? k.singular : k.plural}`).join(', ');
  const mapUrl = `https://www.openstreetmap.org/?mlat=${f.lat}&mlon=${f.lng}#map=17/${f.lat}/${f.lng}`;
  const approve = `<button class="btn btn-sm" data-action="sysadmin-approve" data-id="${f.id}">${ICON.check} Approve</button>`;
  const reject = `<button class="btn btn-sm btn-outline btn-danger-outline" data-action="sysadmin-reject" data-id="${f.id}">Reject…</button>`;
  const suspend = `<button class="btn btn-sm btn-outline btn-danger-outline" data-action="sysadmin-reject" data-id="${f.id}" data-suspend="1">Suspend…</button>`;
  const actions = state === 'pending' ? approve + reject
    : state === 'rejected' ? approve + reject.replace('Reject…', 'Change reason…')
    : suspend;
  return `
    <div class="card admin-card review-card">
      <div class="rc-top">
        ${badge(f)}
        <div class="rc-title">
          <h4>${esc(f.name)}</h4>
          <p>${typeLabel(f.type)}${f.city ? `, ${esc(f.city)}` : ''}</p>
        </div>
        ${STATE_PILL[state]}
      </div>
      <div class="review-facts">
        <div><span>Submitted by</span><span>${esc(f.ownerName || 'No owner')}${f.ownerEmail ? `<br><small>${esc(f.ownerEmail)}</small>` : ''}</span></div>
        <div><span>Phone</span><span>${f.phone ? `<a href="${telUrl(f.phone)}">${esc(f.phone)}</a>` : 'Not given'}</span></div>
        <div><span>Address</span><span>${esc(f.address || 'Not given')}</span></div>
        <div><span>Hours</span><span>${hoursLabel(f)}</span></div>
        <div><span>Listed</span><span>${esc(counts)}</span></div>
        <div><span>Added</span><span>${timeAgo(f.createdAt)}${f.reviewedAt ? `, reviewed ${timeAgo(f.reviewedAt)}` : ''}</span></div>
      </div>
      ${f.reviewNote ? `<p class="review-note"><b>Reason given:</b> ${esc(f.reviewNote)}</p>` : ''}
      <div class="admin-actions">
        ${actions}
        <a class="btn btn-sm btn-outline" href="${mapUrl}" target="_blank" rel="noopener">${ICON.mapPin} Location</a>
      </div>
    </div>`;
}

function viewSwitch() {
  const n = pros ? pros.filter(p => p.status === 'pending').length : 0;
  return `
    <div class="segmented admin-switch">
      <button type="button" data-action="sysadmin-view" data-view="facilities" class="${view === 'facilities' ? 'active' : ''}">Facilities${stats?.pending ? ` (${stats.pending})` : ''}</button>
      <button type="button" data-action="sysadmin-view" data-view="professionals" class="${view === 'professionals' ? 'active' : ''}">Professionals${n ? ` (${n})` : ''}</button>
    </div>`;
}

const PRO_PILL = {
  pending: '<span class="pill pending">Pending review</span>',
  approved: '<span class="pill open">Verified</span>',
  rejected: '<span class="pill closed">Rejected</span>',
};

function proReviewCard(p) {
  const actions = p.status === 'pending'
    ? `<button class="btn btn-sm" data-action="sysadmin-pro-approve" data-id="${p.user_id}">${ICON.check} Approve</button>
       <button class="btn btn-sm btn-outline btn-danger-outline" data-action="sysadmin-pro-reject" data-id="${p.user_id}">Reject…</button>`
    : p.status === 'rejected'
      ? `<button class="btn btn-sm" data-action="sysadmin-pro-approve" data-id="${p.user_id}">${ICON.check} Approve</button>
         <button class="btn btn-sm btn-outline btn-danger-outline" data-action="sysadmin-pro-reject" data-id="${p.user_id}">Change reason…</button>`
      : `<button class="btn btn-sm btn-outline btn-danger-outline" data-action="sysadmin-pro-reject" data-id="${p.user_id}" data-suspend="1">Suspend…</button>`;
  return `
    <div class="card admin-card review-card">
      <div class="rc-top">
        <div class="chat-avatar pro">${esc(p.display_name.replace(/^Dr\.?\s+/i, '').charAt(0).toUpperCase())}</div>
        <div class="rc-title">
          <h4>${esc(p.display_name)}</h4>
          <p>${esc(professionInfo(p.profession).label)}${p.specialty ? `, ${esc(p.specialty)}` : ''}</p>
        </div>
        ${PRO_PILL[p.status]}
      </div>
      <div class="review-facts">
        <div><span>Registered with</span><span>${esc(p.license_body)}</span></div>
        <div><span>Registration no.</span><span>${esc(p.license_number)}</span></div>
        <div><span>Works at</span><span>${esc(p.workplace || 'Not given')}</span></div>
        <div><span>Account</span><span>${esc(p.email || '')}${p.phone ? `<br><a href="${telUrl(p.phone)}">${esc(p.phone)}</a>` : ''}</span></div>
        <div><span>Languages</span><span>${esc((p.languages || []).join(', '))}</span></div>
        <div><span>Submitted</span><span>${timeAgo(p.updated_at)}${p.reviewed_at ? `, reviewed ${timeAgo(p.reviewed_at)}` : ''}</span></div>
        ${p.status === 'approved' ? `<div><span>Consultations</span><span>${p.consultations}</span></div>` : ''}
      </div>
      ${p.bio ? `<p class="pro-bio">${esc(p.bio)}</p>` : ''}
      ${p.review_note ? `<p class="review-note"><b>Reason given:</b> ${esc(p.review_note)}</p>` : ''}
      <p class="pro-meta">Check the registration number with ${esc(p.license_body)} before approving.</p>
      <div class="admin-actions">${actions}</div>
    </div>`;
}

function paintProfessionals() {
  const body = document.getElementById('sysadminBody');
  if (pros === null) {
    body.innerHTML = `${viewSwitch()}${emptyState('info', 'Run supabase/009_consultations.sql in Supabase to turn on health professionals.')}`;
    return;
  }
  const count = s => (s === 'all' ? pros.length : pros.filter(p => p.status === s).length);
  const shown = proFilter === 'all' ? pros : pros.filter(p => p.status === proFilter);
  body.innerHTML = `
    ${viewSwitch()}
    <div class="stat-grid">
      ${[['pending', 'Pending'], ['approved', 'Verified'], ['rejected', 'Rejected']].map(([s, label]) =>
        `<button class="stat-tile ${proFilter === s ? 'active' : ''}" data-action="sysadmin-pro-filter" data-filter="${s}"><b>${count(s)}</b><span>${label}</span></button>`).join('')}
    </div>
    <p class="admin-intro">Professionals can take consultations only after you approve them. You can't read their chats.${stats?.consultations_active != null ? ` ${stats.consultations_active} consultation${stats.consultations_active === 1 ? ' is' : 's are'} open now.` : ''}</p>
    <div class="chips">${[['pending', 'Pending'], ['approved', 'Verified'], ['rejected', 'Rejected'], ['all', 'All']].map(([s, label]) =>
      `<button class="chip ${proFilter === s ? 'active' : ''}" data-action="sysadmin-pro-filter" data-filter="${s}">${label} (${count(s)})</button>`).join('')}</div>
    <div class="list-wrap">${shown.length ? shown.map(proReviewCard).join('') : emptyState('shield', proFilter === 'pending' ? 'No professionals waiting for review.' : 'None here.')}</div>`;
}

function paint() {
  if (view === 'professionals') { paintProfessionals(); return; }
  const body = document.getElementById('sysadminBody');
  const shown = filter === 'all' ? list : list.filter(f => reviewState(f) === filter);
  const emptyText = {
    pending: 'Nothing waiting for review.',
    rejected: 'No rejected listings.',
    live: 'No live listings yet.',
    hidden: 'No hidden listings.',
    all: 'No facilities yet.',
  }[filter];
  body.innerHTML = `
    ${viewSwitch()}
    ${statsBar()}
    ${chips()}
    <div class="list-wrap">${shown.length ? shown.map(reviewCard).join('') : emptyState('shield', emptyText)}</div>`;
}

export async function renderSysadmin() {
  const body = document.getElementById('sysadminBody');
  if (store.mode !== 'live' || !store.user || !store.isSystemAdmin) {
    body.innerHTML = emptyState('shield', 'This area is for system admins only.',
      '<button class="btn btn-sm" data-action="go" data-screen="home">Go home</button>');
    return;
  }
  if (!stats) body.innerHTML = `<div class="list-wrap" style="padding-top:8px">${loadingList(3)}</div>`;
  const token = ++loadToken;
  try {
    const [nextList, nextStats, nextPros] = await Promise.all([
      api.adminListFacilities(),
      api.adminStats(),
      api.adminListProfessionals().catch(() => null), // null until 009 is run
    ]);
    if (token !== loadToken) return; // a newer load started
    list = nextList;
    stats = nextStats;
    pros = nextPros;
    paint();
  } catch (err) {
    if (token !== loadToken) return;
    body.innerHTML = emptyState('info', `The admin data could not be loaded.<br>${esc(err.message || '')}`,
      '<button class="btn btn-sm" data-action="sysadmin-reload">Try again</button>');
  }
}

async function afterReview(message) {
  toast(message);
  await Promise.all([renderSysadmin(), refreshAfterAdminChange()]);
}

export const sysadminActions = {
  'sysadmin-view': el => { view = el.dataset.view; paint(); },
  'sysadmin-pro-filter': el => { proFilter = el.dataset.filter; paint(); },
  'sysadmin-pro-approve': async el => {
    const p = pros?.find(x => x.user_id === el.dataset.id);
    if (!p) return;
    if (!confirm(`Approve ${p.display_name} as a verified ${professionInfo(p.profession).short.toLowerCase()}?\n\nOnly approve after checking registration ${p.license_number} with ${p.license_body}.`)) return;
    el.disabled = true;
    try {
      await api.adminReviewProfessional(p.user_id, true);
      toast(`${p.display_name} can now take consultations.`);
      await renderSysadmin();
    } catch (err) {
      el.disabled = false;
      toast(err.message || 'Could not approve.');
    }
  },
  'sysadmin-pro-reject': async el => {
    const p = pros?.find(x => x.user_id === el.dataset.id);
    if (!p) return;
    const suspend = Boolean(el.dataset.suspend);
    const reason = prompt(`${suspend ? 'Suspend' : 'Reject'} ${p.display_name}?\n\nWrite the reason. They will see it on their profile.`, p.review_note || '');
    if (reason === null) return;
    if (!reason.trim()) { toast('Add a reason so they know what to fix.'); return; }
    try {
      await api.adminReviewProfessional(p.user_id, false, reason.trim());
      toast(`${p.display_name} ${suspend ? 'suspended' : 'rejected'}.`);
      await renderSysadmin();
    } catch (err) {
      toast(err.message || 'Could not save.');
    }
  },
  'sysadmin-filter': el => { filter = el.dataset.filter; paint(); },
  'sysadmin-reload': () => renderSysadmin(),
  'sysadmin-approve': async el => {
    const f = list.find(x => x.id === Number(el.dataset.id));
    if (!f) return;
    el.disabled = true;
    try {
      await api.adminReview(f.id, true);
      await afterReview(`${f.name} is now live on the map.`);
    } catch (err) {
      el.disabled = false;
      toast(err.message || 'Could not approve.');
    }
  },
  'sysadmin-reject': async el => {
    const f = list.find(x => x.id === Number(el.dataset.id));
    if (!f) return;
    const suspend = Boolean(el.dataset.suspend);
    const reason = prompt(
      `${suspend ? 'Suspend' : 'Reject'} "${f.name}"?\n\nWrite the reason. The facility will see it in their dashboard.`,
      f.reviewNote || '');
    if (reason === null) return;
    if (!reason.trim()) { toast('Add a reason so the facility knows what to fix.'); return; }
    try {
      await api.adminReview(f.id, false, reason.trim());
      await afterReview(`${f.name} ${suspend ? 'suspended' : 'rejected'}.`);
    } catch (err) {
      toast(err.message || 'Could not save.');
    }
  },
};
