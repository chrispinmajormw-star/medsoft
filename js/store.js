// Single shared app state. Screens read from it; app.js and data.js update it.
import { CONFIG, isSupabaseConfigured } from './config.js';
import { savedRadius, savedTheme } from './utils.js';

export const store = {
  mode: isSupabaseConfigured() ? 'live' : 'demo',
  loading: true,
  loadError: null,
  facilities: [],      // what the public map/list shows (plus the owner's own pending listings)
  myFacilities: [],    // listings owned by the signed-in facility admin
  saved: new Set(),
  user: null,
  profile: null,
  myProfessional: null,  // the signed-in professional's own profile (public.professionals)
  consultUnread: 0,      // unread chat messages + waiting requests, for the Consult tab badge
  isSystemAdmin: false, // from public.system_admins; only settable in the Supabase SQL editor
  theme: savedTheme(),
  // The user's location, as they chose it (see location.js). null until they choose.
  position: null,
  positionSource: null, // 'device' (GPS) | 'chosen' (picked on map/search) | null
  positionLabel: '',
  filters: { type: 'all', query: '', radius: savedRadius() || CONFIG.DEFAULT_RADIUS_KM, openOnly: false },
  mapMode: false,
};

export function facilityById(id) {
  return store.facilities.find(f => f.id === Number(id))
    || store.myFacilities.find(f => f.id === Number(id))
    || null;
}

export function myFacilityById(id) {
  return store.myFacilities.find(f => f.id === Number(id)) || null;
}

export function displayName() {
  return store.profile?.full_name || store.user?.user_metadata?.full_name || store.user?.email?.split('@')[0] || '';
}

// Exactly one account type per account. System admin wins: it can never be a facility account.
export function accountType() {
  if (!store.user) return 'guest';
  if (store.isSystemAdmin) return 'system_admin';
  if (store.profile?.role === 'facility_admin') return 'facility_admin';
  if (store.profile?.role === 'professional') return 'professional';
  return 'user';
}

export const ACCOUNT_LABELS = {
  guest: 'Guest',
  user: 'User account',
  facility_admin: 'Facility account',
  professional: 'Health professional',
  system_admin: 'System admin',
};

export function isFacilityAdmin() {
  return accountType() === 'facility_admin';
}

export function isProfessional() {
  return accountType() === 'professional';
}

// Verified by a system admin, so allowed to take consultations.
export function isApprovedProfessional() {
  return isProfessional() && store.myProfessional?.status === 'approved';
}
