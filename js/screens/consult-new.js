// Start a consultation: with a chosen professional (param = their id) or any verified
// professional of a chosen type (param = 'any').
import { store } from '../store.js';
import { ICON } from '../icons.js';
import * as api from '../api.js';
import { esc, PROFESSIONS, professionInfo, isMentalHealth } from '../utils.js';
import { emptyState, loadingList } from '../components/cards.js';
import { toast } from '../components/toast.js';
import { go } from '../router.js';
import { consultCache, loadConsultData } from './consult.js';

let target = null; // chosen professional, or null for "any"

function safetyBox(profession) {
  return `
    <div class="note safety-note">${ICON.info}<span>
      <b>This is not for emergencies.</b> If you have chest pain, difficulty breathing, heavy bleeding, a seizure,
      or someone has collapsed, go to the nearest hospital now.
      <button type="button" class="link-btn" data-action="emergency">Find the nearest hospital</button>
      ${isMentalHealth(profession) ? '<br><br>If you are thinking about harming yourself, please go to the nearest hospital now or reach out to someone you trust. You don\'t have to wait for a reply here.' : ''}
    </span></div>`;
}

function form() {
  const available = PROFESSIONS.filter(p => consultCache.pros.some(x => x.profession === p.id));
  const profession = target ? target.profession : available[0]?.id;
  const info = professionInfo(profession);
  return `
    ${target ? `
      <div class="card panel">
        <h3>${esc(target.display_name)} <span class="verified">${ICON.check}</span></h3>
        <p class="panel-text">${esc(professionInfo(target.profession).short)}${target.specialty ? `, ${esc(target.specialty)}` : ''}${target.workplace ? ` · ${esc(target.workplace)}` : ''}</p>
        ${target.available ? '' : '<p class="panel-text">Away right now. They\'ll see your message when they\'re back.</p>'}
      </div>` : ''}
    <form class="form admin-form" id="consultForm" novalidate>
      <div class="card panel">
        <div class="form">
          ${target ? '' : `
          <label class="field">Who do you want to talk to?
            <select name="profession" data-change="consult-profession">
              ${available.map(p => {
                const n = consultCache.pros.filter(x => x.profession === p.id && x.available).length;
                return `<option value="${p.id}">${esc(p.label)}${n ? ` (${n} available)` : ''}</option>`;
              }).join('')}
            </select>
          </label>`}
          <label class="field">Subject
            <input name="topic" maxlength="120" required placeholder="e.g. Headache for three days">
          </label>
          <label class="field">Describe what you need help with
            <textarea name="message" maxlength="4000" rows="6" required placeholder="Your symptoms, how long you've had them, any medicine you're taking, and your age if relevant."></textarea>
          </label>
        </div>
      </div>
      <div id="consultSafety">${safetyBox(profession)}</div>
      <div class="card panel">
        <p class="panel-text">${target
          ? `Only you and ${esc(target.display_name)} can read this chat.`
          : `Your subject and first name are shown to verified ${esc(info.plural)} so one of them can accept. After that, only you and that professional can read the chat.`}
          Advice here does not replace an examination in person.</p>
        <label class="check-row"><input type="checkbox" name="understood" required> I understand this is not an emergency service</label>
      </div>
      <p class="form-error" id="consultError"></p>
      <div class="btnrow form-buttons"><button class="btn" type="submit">${ICON.chat} Send</button></div>
    </form>`;
}

export async function renderConsultNew(param) {
  const body = document.getElementById('consultNewBody');
  const title = document.getElementById('consultNewTitle');
  title.textContent = 'New consultation';
  if (store.mode !== 'live' || !store.user) {
    body.innerHTML = emptyState('chat', 'Sign in to talk to a health professional.',
      '<button class="btn btn-sm" data-action="go" data-screen="profile">Sign in</button>');
    return;
  }
  if (!consultCache.loaded) {
    body.innerHTML = `<div class="list-wrap" style="padding-top:8px">${loadingList(2)}</div>`;
    await loadConsultData();
  }
  target = param && param !== 'any' ? consultCache.pros.find(p => p.user_id === param) || null : null;
  if (param && param !== 'any' && !target) {
    body.innerHTML = emptyState('chat', 'This professional is no longer available on Medsoft.',
      '<button class="btn btn-sm" data-action="go" data-screen="consult">Choose another</button>');
    return;
  }
  if (target?.user_id === store.user.id) {
    body.innerHTML = emptyState('chat', 'You can\'t start a consultation with yourself.');
    return;
  }
  if (!consultCache.pros.length) {
    body.innerHTML = emptyState('chat', 'No verified professionals yet. Check back soon.');
    return;
  }
  title.textContent = target ? `Message ${target.display_name}` : 'New consultation';
  body.innerHTML = form();
}

export const consultNewChanges = {
  'consult-profession': el => { document.getElementById('consultSafety').innerHTML = safetyBox(el.value); },
};

export const consultNewSubmits = {
  consultForm: async formEl => {
    const errorEl = document.getElementById('consultError');
    const button = formEl.querySelector('button[type="submit"]');
    const get = n => formEl.elements.namedItem(n);
    const topic = get('topic').value.trim();
    const message = get('message').value.trim();
    errorEl.textContent = '';
    if (topic.length < 3) { errorEl.textContent = 'Write a short subject (at least 3 characters).'; return; }
    if (!message) { errorEl.textContent = 'Describe what you need help with.'; return; }
    if (!get('understood').checked) { errorEl.textContent = 'Tick the box to confirm this is not an emergency.'; return; }
    button.disabled = true;
    try {
      const id = await api.startConsultation({
        professionalId: target ? target.user_id : null,
        profession: target ? null : get('profession').value,
        topic,
        message,
      });
      toast('Sent. You\'ll see the reply in this chat.');
      await loadConsultData();
      go('chat', id);
    } catch (err) {
      errorEl.textContent = err.message || 'Your message could not be sent.';
      button.disabled = false;
    }
  },
};
