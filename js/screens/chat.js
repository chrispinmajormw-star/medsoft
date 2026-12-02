// One consultation: messages between a patient and a verified professional.
// New messages arrive live (Supabase Realtime), with a quiet poll as a backup.
import { store } from '../store.js';
import { ICON } from '../icons.js';
import * as api from '../api.js';
import { esc, chatTime, professionInfo, isMentalHealth } from '../utils.js';
import { emptyState, loadingList } from '../components/cards.js';
import { toast } from '../components/toast.js';
import { go } from '../router.js';
import { consultCache, loadConsultData } from './consult.js';

let current = null;        // the consultation row from my_consultations()
let messages = [];
let stopLive = null;
let pollTimer = null;
let token = 0;
export let onChatRead = () => {};  // app.js sets this to refresh the tab badge
export const setOnChatRead = fn => { onChatRead = fn; };

function teardown() {
  if (stopLive) { stopLive(); stopLive = null; }
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}
export const leaveChat = () => { teardown(); current = null; };

function headerInfo(c) {
  if (c.role === 'patient') {
    return c.other_name
      ? { name: c.other_name, sub: `${professionInfo(c.other_profession).short} · Verified by Medsoft` }
      : { name: `Any ${professionInfo(c.profession).short.toLowerCase()}`, sub: 'Waiting for one to accept' };
  }
  return { name: c.other_name, sub: 'Patient' };
}

function bubble(m) {
  const mine = m.sender_id === store.user.id;
  return `
    <div class="bubble-row ${mine ? 'mine' : ''}" data-mid="${m.id}">
      <div class="bubble"><p>${esc(m.body).replace(/\n/g, '<br>')}</p><small>${chatTime(m.created_at)}</small></div>
    </div>`;
}

function statusLine(c) {
  if (c.status === 'closed') return '<p class="chat-status">This consultation has ended. Start a new one if you need more help.</p>';
  if (c.status === 'open' && c.role === 'patient') {
    return `<p class="chat-status">Waiting for ${c.other_name ? esc(c.other_name) : `a verified ${esc(professionInfo(c.profession).short.toLowerCase())}`} to accept. You can add more details below.</p>`;
  }
  return '';
}

function canSend(c) {
  return c.status === 'active' || (c.status === 'open' && c.role === 'patient');
}

function paintMessages(scroll = true) {
  const list = document.getElementById('chatMessages');
  if (!list) return;
  list.innerHTML = messages.length ? messages.map(bubble).join('') : '<p class="chat-status">No messages yet.</p>';
  if (scroll) list.scrollTop = list.scrollHeight;
}

function addMessages(newOnes) {
  const known = new Set(messages.map(m => m.id));
  const fresh = newOnes.filter(m => m && !known.has(m.id));
  if (!fresh.length) return false;
  messages = [...messages, ...fresh].sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id);
  paintMessages();
  return true;
}

function paint() {
  const c = current;
  const body = document.getElementById('chatBody');
  const h = headerInfo(c);
  document.getElementById('chatTitle').textContent = h.name;
  const endBtn = document.getElementById('chatEnd');
  endBtn.classList.toggle('hidden', c.status === 'closed' || (c.role === 'professional' && c.status !== 'active'));
  endBtn.textContent = c.status === 'open' ? 'Cancel' : 'End';
  body.innerHTML = `
    <div class="chat-head">
      <b>${esc(c.topic)}</b>
      <small>${esc(h.sub)}</small>
    </div>
    <div class="note safety-note chat-safety">${ICON.info}<span>Not for emergencies. <button class="link-btn" data-action="emergency">Find the nearest hospital</button>
      ${isMentalHealth(c.profession) && c.role === 'patient' ? '<br>If you might harm yourself, go to the nearest hospital now or contact someone you trust.' : ''}</span></div>
    <div class="chat-messages" id="chatMessages" aria-live="polite"></div>
    ${statusLine(c)}
    ${canSend(c) ? `
    <form class="chat-composer" id="chatForm" novalidate>
      <textarea name="body" rows="1" maxlength="4000" placeholder="Write a message" aria-label="Message"></textarea>
      <button class="btn" type="submit" aria-label="Send">${ICON.send}</button>
    </form>` : ''}`;
  paintMessages();
  const ta = body.querySelector('#chatForm textarea');
  if (ta) {
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`; });
    ta.addEventListener('keydown', e => {
      // Enter sends on a computer; on phones the keyboard's Enter makes a new line.
      if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
        e.preventDefault();
        document.getElementById('chatForm').requestSubmit();
      }
    });
  }
}

function paintQueueItem(c) {
  document.getElementById('chatTitle').textContent = 'Waiting request';
  document.getElementById('chatEnd').classList.add('hidden');
  document.getElementById('chatBody').innerHTML = `
    <div class="card panel" style="margin-top:8px">
      <h3>${esc(c.topic)}</h3>
      <p class="panel-text">From ${esc(c.other_name)}${c.addressed_to_me ? ', who asked for you' : ''}. You'll see their message once you accept.</p>
      <button class="btn btn-block" data-action="consult-accept" data-id="${c.id}">${ICON.check} Accept and reply</button>
    </div>`;
}

async function refreshConsultation(id) {
  await loadConsultData();
  return consultCache.items.find(x => x.id === Number(id) && x.role !== 'queue')
    || consultCache.items.find(x => x.id === Number(id)) || null;
}

async function markRead() {
  if (!current) return;
  await api.markConsultationRead(current.id).catch(() => {});
  current.unread = 0;
  onChatRead();
}

export async function renderChat(param) {
  teardown();
  const myToken = ++token;
  const body = document.getElementById('chatBody');
  document.getElementById('chatEnd').classList.add('hidden');
  if (store.mode !== 'live' || !store.user) {
    document.getElementById('chatTitle').textContent = 'Consultation';
    body.innerHTML = emptyState('chat', 'Sign in to see your consultations.',
      '<button class="btn btn-sm" data-action="go" data-screen="profile">Sign in</button>');
    return;
  }
  body.innerHTML = `<div class="list-wrap" style="padding-top:8px">${loadingList(3)}</div>`;
  const c = await refreshConsultation(param);
  if (myToken !== token) return;
  if (!c) {
    document.getElementById('chatTitle').textContent = 'Consultation';
    body.innerHTML = emptyState('chat', 'This consultation isn\'t available to you. It may have ended or been taken by another professional.',
      '<button class="btn btn-sm" data-action="go" data-screen="consult">Back to consultations</button>');
    return;
  }
  current = c;
  if (c.role === 'queue') { paintQueueItem(c); return; }

  try {
    messages = await api.fetchMessages(c.id);
  } catch (err) {
    body.innerHTML = emptyState('info', `Messages could not be loaded.<br>${esc(err.message || '')}`,
      `<button class="btn btn-sm" data-action="go-param" data-screen="chat" data-id="${c.id}">Try again</button>`);
    return;
  }
  if (myToken !== token) return;
  paint();
  markRead();

  // Live updates, plus a quiet check every 15 s in case the live connection drops.
  stopLive = await api.subscribeToChat(c.id,
    m => { if (current?.id === c.id && addMessages([m])) markRead(); },
    async row => {
      if (current?.id !== c.id || row.status === current.status) return;
      const fresh = await refreshConsultation(c.id);
      if (fresh && current?.id === c.id) { current = fresh; paint(); }
    });
  pollTimer = setInterval(async () => {
    if (!current || current.id !== c.id || document.hidden) return;
    try {
      if (addMessages(await api.fetchMessages(c.id))) markRead();
      if (current.status !== 'closed') {
        const fresh = await refreshConsultation(c.id);
        if (fresh && current?.id === c.id && fresh.status !== current.status) { current = fresh; paint(); }
      }
    } catch { /* offline: try again next time */ }
  }, 15000);
}

export const chatSubmits = {
  chatForm: async formEl => {
    if (!current) return;
    const ta = formEl.elements.namedItem('body');
    const text = ta.value.trim();
    if (!text) { ta.focus(); return; }
    const button = formEl.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const sent = await api.sendMessage(current.id, text);
      ta.value = '';
      ta.style.height = 'auto';
      addMessages([sent]);
    } catch (err) {
      toast(err.message || 'Your message could not be sent.', 4000);
      const fresh = await refreshConsultation(current.id);
      if (fresh) { current = fresh; paint(); }
    } finally {
      button.disabled = false;
      document.querySelector('#chatForm textarea')?.focus();
    }
  },
};

export const chatActions = {
  'chat-end': async () => {
    if (!current) return;
    const waiting = current.status === 'open';
    if (!confirm(waiting
      ? 'Cancel this request? No one will be able to reply to it.'
      : 'End this consultation? Neither of you will be able to send more messages.')) return;
    try {
      await api.closeConsultation(current.id);
      toast(waiting ? 'Request cancelled.' : 'Consultation ended.');
      const fresh = await refreshConsultation(current.id);
      if (fresh) { current = fresh; paint(); } else go('consult');
    } catch (err) {
      toast(err.message || 'Could not end the consultation.');
    }
  },
};
