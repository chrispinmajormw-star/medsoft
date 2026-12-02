// A health professional's own profile: what patients see, and the registration
// details a system admin checks before approving them.
import { store, isProfessional, displayName } from '../store.js';
import * as api from '../api.js';
import { esc, PROFESSIONS } from '../utils.js';
import { emptyState } from '../components/cards.js';
import { toast } from '../components/toast.js';
import { go } from '../router.js';

const STATUS = {
  pending: '<span class="pill pending">Waiting for verification</span>',
  approved: '<span class="pill open">Verified</span>',
  rejected: '<span class="pill closed">Needs changes</span>',
};

export function renderProProfile() {
  const body = document.getElementById('proProfileBody');
  if (store.mode !== 'live' || !store.user || !isProfessional()) {
    body.innerHTML = emptyState('chat', 'This page is for health professional accounts.',
      '<button class="btn btn-sm" data-action="go" data-screen="settings">Open settings</button>');
    return;
  }
  const p = store.myProfessional || {};
  const exists = Boolean(store.myProfessional);
  body.innerHTML = `
    ${exists ? `<div class="card panel"><h3>Status ${STATUS[p.status] || ''}</h3>
      ${p.status === 'rejected' ? `<p class="review-note"><b>Reason:</b> ${esc(p.review_note || '')}</p>` : ''}
      <p class="panel-text">${p.status === 'approved'
        ? 'Changing your name, profession or registration details sends your profile back for verification.'
        : 'Medsoft checks your registration before you can take consultations. Saving changes sends it for review again.'}</p></div>`
    : '<p class="admin-intro">Patients see your name, profession, specialty, workplace, bio and languages. Your registration body and number are only shown to Medsoft for verification.</p>'}
    <form class="form admin-form" id="proForm" novalidate>
      <div class="card panel">
        <h3>What patients see</h3>
        <div class="form">
          <label class="field">Name as patients should see it<input name="display_name" maxlength="100" required value="${esc(p.display_name || displayName())}" placeholder="e.g. Dr Chifundo Banda"></label>
          <label class="field">Profession
            <select name="profession">${PROFESSIONS.map(x => `<option value="${x.id}" ${p.profession === x.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
          </label>
          <label class="field">Specialty (optional)<input name="specialty" maxlength="100" value="${esc(p.specialty || '')}" placeholder="e.g. Paediatrics, Child psychology"></label>
          <label class="field">Where you work (optional)<input name="workplace" maxlength="120" value="${esc(p.workplace || '')}" placeholder="e.g. Queen Elizabeth Central Hospital"></label>
          <label class="field">Short bio (optional)<textarea name="bio" maxlength="600" rows="3" placeholder="Your experience and what you can help with.">${esc(p.bio || '')}</textarea></label>
          <label class="field">Languages you can chat in<input name="languages" maxlength="120" value="${esc((p.languages || ['English']).join(', '))}" placeholder="e.g. English, Chichewa"></label>
        </div>
      </div>
      <div class="card panel">
        <h3>Registration (for verification only)</h3>
        <div class="form">
          <label class="field">Registration body<input name="license_body" maxlength="120" required value="${esc(p.license_body || '')}" placeholder="e.g. Medical Council of Malawi"></label>
          <label class="field">Registration number<input name="license_number" maxlength="60" required value="${esc(p.license_number || '')}"></label>
        </div>
      </div>
      <p class="form-error" id="proError"></p>
      <div class="btnrow form-buttons"><button class="btn" type="submit">${exists ? 'Save changes' : 'Submit for verification'}</button></div>
    </form>`;
}

export const proProfileSubmits = {
  proForm: async formEl => {
    const errorEl = document.getElementById('proError');
    const button = formEl.querySelector('button[type="submit"]');
    const v = n => (formEl.elements.namedItem(n).value || '').trim();
    const fields = {
      display_name: v('display_name'),
      profession: v('profession'),
      specialty: v('specialty') || null,
      workplace: v('workplace') || null,
      bio: v('bio') || null,
      languages: v('languages').split(',').map(s => s.trim()).filter(Boolean).slice(0, 8),
      license_body: v('license_body'),
      license_number: v('license_number'),
    };
    errorEl.textContent = '';
    if (fields.display_name.length < 2) { errorEl.textContent = 'Enter your name.'; return; }
    if (fields.license_body.length < 2) { errorEl.textContent = 'Enter the body you are registered with.'; return; }
    if (fields.license_number.length < 2) { errorEl.textContent = 'Enter your registration number.'; return; }
    if (!fields.languages.length) fields.languages = ['English'];
    const before = store.myProfessional;
    button.disabled = true;
    try {
      store.myProfessional = await api.saveMyProfessional(store.user, fields, Boolean(before));
      const backToReview = before?.status === 'approved' && store.myProfessional.status === 'pending';
      toast(!before ? 'Submitted. Medsoft will check your registration.'
        : backToReview ? 'Saved. Your profile will be verified again.' : 'Changes saved.', 4000);
      go('consult');
    } catch (err) {
      errorEl.textContent = err.message || 'Your profile could not be saved.';
      button.disabled = false;
    }
  },
};
