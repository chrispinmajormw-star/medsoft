// "Consult": talk to a verified health professional.
//   Patients:      their consultations + a directory of verified professionals.
//   Professionals: their verification status, waiting requests to accept, and their chats.
import { store, isProfessional, isApprovedProfessional, accountType } from '../store.js';
import { ICON } from '../icons.js';
import * as api from '../api.js';
import { esc, timeAgo, PROFESSIONS, professionInfo } from '../utils.js';
import { emptyState, loadingList } from '../components/cards.js';
import { toast } from '../components/toast.js';
import { go } from '../router.js';

// Shared with the chat and new-consultation screens.
export const consultCache = { pros: [], items: [], loaded: false, error: null };
let proFilter = 'all';
let loadToken = 0;

export async function loadConsultData() {
  const token = ++loadToken;
  const signedIn = store.mode === 'live' && store.user;
  const [pros, items] = await Promise.all([
    api.listProfessionals().catch(err => { consultCache.error = err.message; return consultCache.pros; }),
    signedIn ? api.myConsultations().catch(err => { consultCache.error = err.message; return consultCache.items; }) : [],
  ]);
  if (token !== loadToken) return false;
  consultCache.pros = pros;
  consultCache.items = items;
  consultCache.loaded = true;
  return true;
}

export function unreadTotal(items = consultCache.items) {
  return items.reduce((n, c) => n + (c.role === 'queue' ? 1 : (c.unread || 0)), 0);
}

const STATUS_PILL = {
  open: '<span class="pill pending">Waiting</span>',
  active: '<span class="pill open">Active</span>',
  closed: '<span class="pill hidden-pill">Ended</span>',
};

function chatRow(c) {
  const who = c.role === 'patient'
    ? (c.other_name || `Any ${professionInfo(c.profession).short.toLowerCase()}`)
    : c.other_name;
  const sub = c.role === 'patient'
    ? (c.other_profession ? professionInfo(c.other_profession).short : `Waiting for a ${professionInfo(c.profession).short.toLowerCase()} to accept`)
    : 'Patient';
  return `
    <button class="card chat-row" data-action="go-param" data-screen="chat" data-id="${c.id}">
      <div class="chat-avatar ${c.role === 'patient' ? 'pro' : ''}">${esc((who || '?').replace(/^Dr\.?\s+/i, '').charAt(0).toUpperCase())}</div>
      <div class="chat-row-body">
        <div class="chat-row-top"><b>${esc(who)}</b><small>${timeAgo(c.last_message_at)}</small></div>
        <p>${esc(c.topic)}</p>
        <small class="chat-row-sub">${esc(sub)}</small>
      </div>
      ${c.unread ? `<span class="unread-badge" aria-label="${c.unread} unread">${c.unread}</span>` : STATUS_PILL[c.status]}
    </button>`;
}

function queueRow(c) {
  return `
    <div class="card queue-row">
      <div class="chat-row-top"><b>${esc(c.topic)}</b><small>${timeAgo(c.created_at)}</small></div>
      <p class="queue-meta">From ${esc(c.other_name)}${c.addressed_to_me ? ' · <b>asked for you</b>' : ''}</p>
      <button class="btn btn-sm" data-action="consult-accept" data-id="${c.id}">${ICON.check} Accept and reply</button>
    </div>`;
}

function proCard(p, signedIn) {
  const info = professionInfo(p.profession);
  return `
    <div class="card pro-card">
      <div class="rc-top">
        <div class="chat-avatar pro">${esc(p.display_name.replace(/^Dr\.?\s+/i, '').charAt(0).toUpperCase())}</div>
        <div class="rc-title">
          <h4>${esc(p.display_name)} <span class="verified" title="Verified by Medsoft">${ICON.check}</span></h4>
          <p>${esc(info.short)}${p.specialty ? `, ${esc(p.specialty)}` : ''}</p>
          ${p.workplace ? `<p class="pro-meta">${esc(p.workplace)}</p>` : ''}
        </div>
        <span class="pill ${p.available ? 'open' : 'hidden-pill'}">${p.available ? 'Available' : 'Away'}</span>
      </div>
      ${p.bio ? `<p class="pro-bio">${esc(p.bio)}</p>` : ''}
      ${p.languages?.length ? `<p class="pro-meta">Speaks ${esc(p.languages.join(', '))}</p>` : ''}
      ${p.user_id === store.user?.id ? '<p class="pro-meta">This is you.</p>' : `
      <button class="btn btn-sm ${p.available ? '' : 'btn-outline'}" data-action="${signedIn ? 'go-param' : 'go'}" data-screen="${signedIn ? 'consult-new' : 'profile'}" data-id="${p.user_id}">
        ${signedIn ? `${ICON.chat} Send a message` : 'Sign in to send a message'}</button>`}
    </div>`;
}

function directory(signedIn) {
  const pros = consultCache.pros;
  if (!pros.length) {
    return `<div class="card panel"><p class="panel-text">No verified professionals yet. Doctors, psychologists and other professionals appear here once Medsoft has checked their registration.</p></div>`;
  }
  const present = PROFESSIONS.filter(p => pros.some(x => x.profession === p.id));
  const shown = proFilter === 'all' ? pros : pros.filter(p => p.profession === proFilter);
  return `
    <div class="chips">
      <button class="chip ${proFilter === 'all' ? 'active' : ''}" data-action="consult-filter" data-filter="all">All</button>
      ${present.map(p => `<button class="chip ${proFilter === p.id ? 'active' : ''}" data-action="consult-filter" data-filter="${p.id}">${esc(p.short)}</button>`).join('')}
    </div>
    <div class="list-wrap">${shown.map(p => proCard(p, signedIn)).join('')}</div>`;
}

function professionalStatus() {
  const me = store.myProfessional;
  if (!me) {
    return `
      <div class="card panel">
        <h3>Set up your professional profile</h3>
        <p class="panel-text">Add your profession and registration details. Medsoft checks them before you can take consultations.</p>
        <button class="btn btn-block" data-action="go" data-screen="pro-profile">Set up my profile</button>
      </div>`;
  }
  if (me.status === 'pending') {
    return `
      <div class="card panel">
        <h3>Waiting for verification <span class="pill pending">Pending</span></h3>
        <p class="panel-text">Medsoft is checking your registration with ${esc(me.license_body)}. You can take consultations once you're approved.</p>
        <button class="btn btn-sm btn-outline" data-action="go" data-screen="pro-profile">${ICON.edit} Edit profile</button>
      </div>`;
  }
  if (me.status === 'rejected') {
    return `
      <div class="card panel">
        <h3>Not approved yet <span class="pill closed">Needs changes</span></h3>
        <p class="review-note"><b>Reason:</b> ${esc(me.review_note || 'No reason given')}</p>
        <p class="panel-text">Update your profile and it will be checked again.</p>
        <button class="btn btn-sm" data-action="go" data-screen="pro-profile">${ICON.edit} Fix my profile</button>
      </div>`;
  }
  return `
    <div class="card panel avail-panel">
      <div>
        <h3>${esc(me.display_name)} <span class="verified">${ICON.check}</span></h3>
        <p class="panel-text">${me.available ? 'Patients see you as available.' : 'You appear as away. Patients can still message you.'}</p>
      </div>
      <label class="switch"><input type="checkbox" data-change="pro-available" ${me.available ? 'checked' : ''}><span>Available</span></label>
    </div>`;
}

function safetyStrip() {
  return `
    <div class="note safety-note">${ICON.info}<span><b>Not for emergencies.</b> For severe symptoms, go to the nearest hospital now.
      <button class="link-btn" data-action="emergency">Find the nearest hospital</button></span></div>`;
}

export async function renderConsult() {
  const body = document.getElementById('consultBody');
  if (store.mode === 'demo') {
    body.innerHTML = emptyState('chat', 'Talking to health professionals needs Supabase.<br>Add your keys to js/config.js.');
    return;
  }
  if (!consultCache.loaded) body.innerHTML = `<div class="list-wrap" style="padding-top:8px">${loadingList(3)}</div>`;
  else paint();
  if (await loadConsultData()) paint();
}

function paint() {
  const body = document.getElementById('consultBody');
  const signedIn = Boolean(store.user);
  const items = consultCache.items;

  if (!signedIn) {
    body.innerHTML = `
      <p class="admin-intro">Chat privately with doctors, psychologists, nurses and other health professionals. Medsoft checks every professional's registration before they can reply.</p>
      <div class="list-wrap"><button class="btn btn-block" data-action="go" data-screen="profile">Sign in or create an account to start</button></div>
      ${safetyStrip()}
      <div class="sec-head"><h3>Verified professionals</h3></div>
      ${directory(false)}`;
    return;
  }

  if (isProfessional()) {
    const queue = items.filter(c => c.role === 'queue');
    const mine = items.filter(c => c.role === 'professional');
    const asPatient = items.filter(c => c.role === 'patient');
    body.innerHTML = `
      ${professionalStatus()}
      ${isApprovedProfessional() ? `
        <div class="sec-head"><h3>Waiting for a reply (${queue.length})</h3></div>
        <div class="list-wrap">${queue.length ? queue.map(queueRow).join('') : emptyState('chat', 'No one is waiting right now.')}</div>
        <div class="sec-head"><h3>Your consultations</h3></div>
        <div class="list-wrap">${mine.length ? mine.map(chatRow).join('') : emptyState('chat', 'Consultations you accept appear here.')}</div>` : ''}
      ${asPatient.length ? `<div class="sec-head"><h3>Your own consultations</h3></div><div class="list-wrap">${asPatient.map(chatRow).join('')}</div>` : ''}`;
    return;
  }

  const mine = items.filter(c => c.role === 'patient');
  const ongoing = mine.filter(c => c.status !== 'closed');
  const ended = mine.filter(c => c.status === 'closed');
  body.innerHTML = `
    <p class="admin-intro">Chat privately with a verified doctor, psychologist, nurse or other professional.${accountType() === 'system_admin' ? ' As a system admin you can verify professionals but not read their chats.' : ''}</p>
    <div class="list-wrap"><button class="btn btn-block" data-action="go-param" data-screen="consult-new" data-id="any" ${consultCache.pros.length ? '' : 'disabled'}>${ICON.chat} Start a consultation</button></div>
    ${safetyStrip()}
    ${ongoing.length ? `<div class="sec-head"><h3>Your consultations</h3></div><div class="list-wrap">${ongoing.map(chatRow).join('')}</div>` : ''}
    <div class="sec-head"><h3>Verified professionals</h3></div>
    ${directory(true)}
    ${ended.length ? `<div class="sec-head"><h3>Past consultations</h3></div><div class="list-wrap">${ended.map(chatRow).join('')}</div>` : ''}`;
}

export const consultActions = {
  'consult-filter': el => { proFilter = el.dataset.filter; paint(); },
  'consult-accept': async el => {
    el.disabled = true;
    try {
      await api.acceptConsultation(Number(el.dataset.id));
      toast('Accepted. The patient can now see your replies.');
      go('chat', el.dataset.id);
    } catch (err) {
      toast(err.message || 'Could not accept.', 4000);
      el.disabled = false;
      if (await loadConsultData()) paint();
    }
  },
};

export const consultChanges = {
  'pro-available': async el => {
    try {
      store.myProfessional = await api.saveMyProfessional(store.user, { available: el.checked }, true);
      toast(el.checked ? 'You appear as available.' : 'You appear as away.');
      paint();
    } catch (err) {
      el.checked = !el.checked;
      toast(err.message || 'Could not change availability.');
    }
  },
};
