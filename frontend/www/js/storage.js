/**
 * VoiceCare Local Storage Manager
 *
 * Persists user session, language preference, accessibility settings, the
 * quick-info card, and past health summaries cleanly on device.
 */

const KEYS = {
  USER: 'voicecare_user',
  LANGUAGE: 'voicecare_language',
  ACCESSIBILITY: 'voicecare_accessibility',
  HISTORY: 'voicecare_history',
  PROFILE: 'voicecare_quick_info',
  DELETED: 'voicecare_deleted_ids',
  PHOTOS: 'voicecare_photos',
  PATIENTS: 'voicecare_patients',
  ACTIVE_PATIENT: 'voicecare_active_patient',
  PRESCRIPTIONS: 'voicecare_prescriptions',
  PROFILE_CLEARED: 'voicecare_profile_cleared',
  DRAFT_TEXT: 'voicecare_draft_text',
  ONBOARDED: 'voicecare_onboarded',
  TICKETS: 'voicecare_tickets'
};

function safeRead(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

let lastWriteError = '';

function isQuotaError(err) {
  return Boolean(
    err &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22 ||
        err.code === 1014 ||
        /quota/i.test(String(err.message || '')))
  );
}

function safeSetRaw(key, rawValue) {
  try {
    localStorage.setItem(key, rawValue);
    return true;
  } catch (err) {
    console.warn('[VoiceCare Storage] Write failed:', err);
    const message = isQuotaError(err)
      ? 'Phone storage is full. Delete old prescriptions, photos or visits so new data can save.'
      : 'Could not save data on this device.';
    lastWriteError = message;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('voicecare:storage-error', { detail: { message, key, error: err } }));
    }
    return false;
  }
}

function safeWrite(key, value) {
  return safeSetRaw(key, JSON.stringify(value));
}

function getActiveUid() {
  const user = safeRead(KEYS.USER, null);
  if (!user || !user.uid) return 'guest-demo';
  if (user.expiresAt && Date.now() > user.expiresAt) return 'guest-demo';
  return String(user.uid);
}

function scopedKey(baseKey, uid = getActiveUid()) {
  if (!uid || uid === 'guest-demo') return baseKey;
  return `${baseKey}_${uid}`;
}

/* ------------------------------------------------------------------ *
 * IndexedDB Media Store (prescriptions & visit photos)
 *
 * Keeps large base64 attachments out of localStorage (~5 MB quota) while
 * maintaining a synchronous in-memory cache for existing UI renderers.
 * ------------------------------------------------------------------ */
const MEDIA_DB_NAME = 'voicecare_media';
const MEDIA_DB_VERSION = 1;
const STORE_PHOTOS = 'photos';
const STORE_RX = 'prescriptions';

const mediaCache = {
  photos: {}, // { [entryId]: Array }
  prescriptions: {} // { [scopedPatientKey]: Array }
};

let mediaDbPromise = null;
let mediaInitPromise = null;

function notifyStorageError(err, key) {
  const message = isQuotaError(err)
    ? 'Phone storage is full. Delete old prescriptions, photos or visits so new data can save.'
    : 'Could not save data on this device.';
  lastWriteError = message;
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent === 'function'
  ) {
    window.dispatchEvent(
      new CustomEvent('voicecare:storage-error', { detail: { message, key, error: err } })
    );
  }
}

function openMediaDb() {
  if (mediaDbPromise) return mediaDbPromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  mediaDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(MEDIA_DB_NAME, MEDIA_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PHOTOS)) {
          db.createObjectStore(STORE_PHOTOS);
        }
        if (!db.objectStoreNames.contains(STORE_RX)) {
          db.createObjectStore(STORE_RX);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return mediaDbPromise;
}

function idbPut(storeName, key, value) {
  openMediaDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) {
        store.delete(key);
      } else {
        store.put(value, key);
      }
      tx.onerror = () => notifyStorageError(tx.error, key);
    } catch (err) {
      notifyStorageError(err, key);
    }
  });
}

function idbReadAll(db, storeName) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const out = {};
      const req = store.openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          out[cursor.key] = cursor.value;
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

function rxScopedId(patientId, uid = getActiveUid()) {
  return `${uid || 'guest-demo'}::${patientId}`;
}

function initMediaStore() {
  if (mediaInitPromise) return mediaInitPromise;
  mediaInitPromise = (async () => {
    // Seed memory cache from any legacy localStorage data first
    const legacyPhotos = safeRead(KEYS.PHOTOS, null);
    if (legacyPhotos && typeof legacyPhotos === 'object') {
      Object.assign(mediaCache.photos, legacyPhotos);
    }
    const legacyRxKeys = [];
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(KEYS.PRESCRIPTIONS)) {
          legacyRxKeys.push(k);
        }
      }
    } catch {
      // ignore
    }
    for (const k of legacyRxKeys) {
      const uid = k === KEYS.PRESCRIPTIONS ? 'guest-demo' : k.slice(KEYS.PRESCRIPTIONS.length + 1);
      const map = safeRead(k, null);
      if (map && typeof map === 'object') {
        for (const [pid, files] of Object.entries(map)) {
          if (Array.isArray(files) && files.length) {
            mediaCache.prescriptions[rxScopedId(pid, uid)] = files;
          }
        }
      }
    }

    const db = await openMediaDb();
    if (!db) return false;

    const [dbPhotos, dbRx] = await Promise.all([
      idbReadAll(db, STORE_PHOTOS),
      idbReadAll(db, STORE_RX)
    ]);

    Object.assign(mediaCache.photos, dbPhotos);
    Object.assign(mediaCache.prescriptions, dbRx);

    // One-time migration from localStorage -> IndexedDB, then free localStorage quota
    if (legacyPhotos && typeof legacyPhotos === 'object') {
      for (const [entryId, list] of Object.entries(legacyPhotos)) {
        if (Array.isArray(list) && list.length && !dbPhotos[entryId]) {
          idbPut(STORE_PHOTOS, entryId, list);
        }
      }
      try {
        localStorage.removeItem(KEYS.PHOTOS);
      } catch {
        // ignore
      }
    }

    for (const k of legacyRxKeys) {
      const uid = k === KEYS.PRESCRIPTIONS ? 'guest-demo' : k.slice(KEYS.PRESCRIPTIONS.length + 1);
      const map = safeRead(k, null);
      if (map && typeof map === 'object') {
        for (const [pid, files] of Object.entries(map)) {
          const sk = rxScopedId(pid, uid);
          if (Array.isArray(files) && files.length && !dbRx[sk]) {
            idbPut(STORE_RX, sk, files);
          }
        }
      }
      try {
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    }

    return true;
  })();
  return mediaInitPromise;
}

if (typeof window !== 'undefined') {
  initMediaStore().catch(() => {});
}

window.VOICECARE_STORAGE = {
  consumeLastWriteError() {
    const err = lastWriteError;
    lastWriteError = '';
    return err;
  },
  hasOnboarded() {
    if (localStorage.getItem(KEYS.ONBOARDED) === '1') return true;
    // Existing installs upgrading to this version shouldn't re-see first-install prompt
    const hasExistingData =
      Boolean(safeRead(KEYS.USER, null)) || safeRead(KEYS.HISTORY, []).length > 0;
    if (hasExistingData) {
      safeSetRaw(KEYS.ONBOARDED, '1');
      return true;
    }
    return false;
  },
  setOnboarded(value = true) {
    if (value) safeSetRaw(KEYS.ONBOARDED, '1');
    else localStorage.removeItem(KEYS.ONBOARDED);
  },

  getUser() {
    const data = safeRead(KEYS.USER, null);
    if (!data) return null;
    if (data.expiresAt && Date.now() > data.expiresAt) {
      localStorage.removeItem(KEYS.USER);
      return null;
    }
    return data;
  },
  setUser(user, { rememberDays = 30 } = {}) {
    if (!user) return;
    safeSetRaw(KEYS.ONBOARDED, '1');
    const expiresAt = Date.now() + rememberDays * 24 * 60 * 60 * 1000;
    safeWrite(KEYS.USER, { ...user, expiresAt });
  },
  clearUser() {
    localStorage.removeItem(KEYS.USER);
  },

  getLanguage() {
    return localStorage.getItem(KEYS.LANGUAGE) || 'en';
  },
  setLanguage(lang) {
    safeSetRaw(KEYS.LANGUAGE, lang);
  },

  getAccessibility() {
    return safeRead(KEYS.ACCESSIBILITY, {
      textSize: 'large', // Elderly-friendly default: large readable text
      highContrast: false,
      reducedMotion: false
    });
  },
  setAccessibility(settings) {
    safeWrite(KEYS.ACCESSIBILITY, settings);
  },

  /**
   * Support tickets raised in Settings. They never contain patient data and are
   * kept on this phone so the last ticket ID can be shown again.
   */
  getTickets() {
    const list = safeRead(KEYS.TICKETS, []);
    return Array.isArray(list) ? list.filter((item) => item && item.id) : [];
  },
  saveTicket(ticket) {
    if (!ticket || !ticket.id) return window.VOICECARE_STORAGE.getTickets();
    const list = window.VOICECARE_STORAGE.getTickets().filter((item) => item.id !== ticket.id);
    list.unshift(ticket);
    const trimmed = list.slice(0, 50);
    safeWrite(KEYS.TICKETS, trimmed);
    return trimmed;
  },

  getDraftText() {
    return localStorage.getItem(scopedKey(KEYS.DRAFT_TEXT)) || '';
  },
  setDraftText(text) {
    safeSetRaw(scopedKey(KEYS.DRAFT_TEXT), text);
  },

  getHistory(uid) {
    return safeRead(scopedKey(KEYS.HISTORY, uid), []);
  },
  replaceHistory(list, uid) {
    safeWrite(scopedKey(KEYS.HISTORY, uid), (Array.isArray(list) ? list : []).slice(0, 50));
  },
  saveHistoryEntry(entry, uid) {
    const key = scopedKey(KEYS.HISTORY, uid);
    const list = safeRead(key, []);
    const index = list.findIndex((item) => item.id === entry.id);
    if (index >= 0) {
      list[index] = entry;
    } else {
      list.unshift(entry);
    }
    const trimmed = list.slice(0, 50);
    safeWrite(key, trimmed);
    return trimmed;
  },
  deleteHistoryEntry(id, uid) {
    const key = scopedKey(KEYS.HISTORY, uid);
    const list = safeRead(key, []).filter((item) => item.id !== id);
    safeWrite(key, list);
    // Remember the deletion so the next cloud sync does not bring the visit back.
    const deleted = safeRead(KEYS.DELETED, []).filter((x) => x !== id);
    deleted.push(id);
    safeWrite(KEYS.DELETED, deleted.slice(-100));
    window.VOICECARE_STORAGE.deletePhotos(id);
    return list;
  },

  /** Ids the patient deleted while offline; the next sync removes them from the cloud. */
  getDeletedIds() {
    return safeRead(KEYS.DELETED, []).filter((x) => typeof x === 'string');
  },
  clearDeletedIds() {
    safeWrite(KEYS.DELETED, []);
  },

  /**
   * Report photos (lab slips, prescriptions, rash photos) live beside the
   * entry, not inside it, so saving/editing a summary never rewrites images.
   * @param {string} entryId
   * @returns {Array<{ id: string, dataUrl: string, addedAt: string }>}
   */
  initMediaStore,
  openMediaDb,
  getPhotos(entryId) {
    if (!entryId) return [];
    const list = mediaCache.photos[entryId] ?? (safeRead(KEYS.PHOTOS, {}) || {})[entryId];
    return Array.isArray(list) ? list.filter((p) => p && p.dataUrl) : [];
  },
  savePhotos(entryId, photos) {
    if (!entryId) return [];
    const list = (Array.isArray(photos) ? photos : [])
      .filter((p) => p && typeof p.dataUrl === 'string')
      .slice(0, 4);
    if (list.length) mediaCache.photos[entryId] = list;
    else delete mediaCache.photos[entryId];
    idbPut(STORE_PHOTOS, entryId, list);
    return list;
  },
  deletePhotos(entryId) {
    if (!entryId) return;
    if (mediaCache.photos[entryId]) {
      delete mediaCache.photos[entryId];
    }
    idbPut(STORE_PHOTOS, entryId, null);
    const map = safeRead(KEYS.PHOTOS, null);
    if (map && map[entryId]) {
      delete map[entryId];
      safeWrite(KEYS.PHOTOS, map);
    }
  },
  countPhotos(entryId) {
    return window.VOICECARE_STORAGE.getPhotos(entryId).length;
  },

  /**
   * Patient records, added one by one by the doctor. The first patient is
   * migrated from the old single quick-info card so no data is lost.
   * @returns {Array<{id: string, name: string, age: string, gender: string, bloodGroup: string, allergies: string, emergencyContact: string}>}
   */
  getPatients() {
    const list = safeRead(scopedKey(KEYS.PATIENTS), []);
    if (Array.isArray(list) && list.length) {
      return list.filter((item) => item && item.id);
    }

    const legacy = safeRead(scopedKey(KEYS.PROFILE), null);
    if (
      legacy &&
      (legacy.name || legacy.age || legacy.bloodGroup || legacy.allergies || legacy.emergencyContact)
    ) {
      const now = new Date().toISOString();
      const migrated = {
        id: `pat_${Date.now()}`,
        name: String(legacy.name || '').trim().slice(0, 80),
        age: String(legacy.age || '').trim().slice(0, 3),
        gender: String(legacy.gender || '').trim().slice(0, 20),
        bloodGroup: String(legacy.bloodGroup || '').trim().slice(0, 8),
        allergies: String(legacy.allergies || '').trim().slice(0, 200),
        emergencyContact: String(legacy.emergencyContact || '').trim().slice(0, 20),
        createdAt: legacy.createdAt || now,
        updatedAt: legacy.updatedAt || now
      };
      safeWrite(scopedKey(KEYS.PATIENTS), [migrated]);
      safeSetRaw(scopedKey(KEYS.ACTIVE_PATIENT), migrated.id);
      return [migrated];
    }
    return [];
  },

  getActivePatient() {
    const list = window.VOICECARE_STORAGE.getPatients();
    const id = localStorage.getItem(scopedKey(KEYS.ACTIVE_PATIENT));
    return list.find((item) => item.id === id) || list[0] || null;
  },

  getActivePatientId() {
    return window.VOICECARE_STORAGE.getActivePatient()?.id || null;
  },

  /** One saved patient by id, or null when it was deleted. */
  getPatientById(id) {
    if (!id) return null;
    return window.VOICECARE_STORAGE.getPatients().find((item) => item.id === id) || null;
  },

  setActivePatient(id) {
    if (!id) return;
    safeSetRaw(scopedKey(KEYS.ACTIVE_PATIENT), id);
  },

  /**
   * Creates or updates one patient record. Passing no id creates a new record.
   * The active patient doubles as the legacy profile so PDFs and cloud sync keep
   * working without changes.
   */
  savePatient(patient = {}) {
    const list = window.VOICECARE_STORAGE.getPatients();
    const existing = patient.id ? list.find((item) => item.id === patient.id) : null;
    const now = new Date().toISOString();
    const clean = {
      id: existing?.id || String(patient.id || '').trim() || `pat_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: String(patient.name || '').trim().slice(0, 80),
      age: String(patient.age || '').trim().slice(0, 3),
      gender: String(patient.gender || '').trim().slice(0, 20),
      bloodGroup: String(patient.bloodGroup || '').trim().slice(0, 8),
      allergies: String(patient.allergies || '').trim().slice(0, 200),
      emergencyContact: String(patient.emergencyContact || '').trim().slice(0, 20),
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };

    const next = existing
      ? list.map((item) => (item.id === clean.id ? clean : item))
      : [...list, clean];
    safeWrite(scopedKey(KEYS.PATIENTS), next);
    localStorage.removeItem(scopedKey(KEYS.PROFILE_CLEARED));

    if (!window.VOICECARE_STORAGE.getActivePatientId()) {
      safeSetRaw(scopedKey(KEYS.ACTIVE_PATIENT), clean.id);
    }
    // Keep the plain profile key in step for older code and cloud metadata.
    const activeId = localStorage.getItem(scopedKey(KEYS.ACTIVE_PATIENT));
    if (!activeId || activeId === clean.id) {
      safeWrite(scopedKey(KEYS.PROFILE), clean);
    }
    return clean;
  },

  deletePatient(id) {
    const list = window.VOICECARE_STORAGE.getPatients().filter((item) => item.id !== id);
    safeWrite(scopedKey(KEYS.PATIENTS), list);

    const rxKey = rxScopedId(id);
    if (mediaCache.prescriptions[rxKey]) {
      delete mediaCache.prescriptions[rxKey];
    }
    idbPut(STORE_RX, rxKey, null);
    const rxMap = safeRead(scopedKey(KEYS.PRESCRIPTIONS), {}) || {};
    if (rxMap[id]) {
      delete rxMap[id];
      safeWrite(scopedKey(KEYS.PRESCRIPTIONS), rxMap);
    }

    if (list.length === 0) {
      localStorage.removeItem(scopedKey(KEYS.ACTIVE_PATIENT));
      localStorage.removeItem(scopedKey(KEYS.PROFILE));
      safeSetRaw(scopedKey(KEYS.PROFILE_CLEARED), String(Date.now()));
    } else {
      const currentActiveId = localStorage.getItem(scopedKey(KEYS.ACTIVE_PATIENT));
      const activeStillExists = list.some((item) => item.id === currentActiveId);
      const nextActive = activeStillExists ? list.find((item) => item.id === currentActiveId) : list[0];
      safeSetRaw(scopedKey(KEYS.ACTIVE_PATIENT), nextActive.id);
      safeWrite(scopedKey(KEYS.PROFILE), nextActive);
    }
    return list;
  },

  isProfileCleared(uid) {
    return Boolean(localStorage.getItem(scopedKey(KEYS.PROFILE_CLEARED, uid)));
  },

  /**
   * Prescription files (photos or a PDF) attached to one patient.
   * @returns {Array<{id: string, kind: 'image'|'document', name: string, dataUrl: string, addedAt: string}>}
   */
  getPrescriptions(patientId) {
    if (!patientId) return [];
    const sk = rxScopedId(patientId);
    const list =
      mediaCache.prescriptions[sk] ?? (safeRead(scopedKey(KEYS.PRESCRIPTIONS), {}) || {})[patientId];
    return Array.isArray(list) ? list.filter((item) => item && item.dataUrl) : [];
  },

  savePrescriptions(patientId, files) {
    if (!patientId) return [];
    const sk = rxScopedId(patientId);
    const list = (Array.isArray(files) ? files : [])
      .filter((item) => item && typeof item.dataUrl === 'string')
      .slice(0, 6);
    if (list.length) mediaCache.prescriptions[sk] = list;
    else delete mediaCache.prescriptions[sk];
    idbPut(STORE_RX, sk, list);
    return list;
  },

  /**
   * The active patient's details, in the shape PDFs, summaries and cloud sync
   * already expect.
   * @returns {{ name: string, age: string, gender: string, bloodGroup: string, allergies: string, emergencyContact: string }}
   */
  getProfile() {
    const raw = window.VOICECARE_STORAGE.getActivePatient() || safeRead(scopedKey(KEYS.PROFILE), null) || {};
    return {
      name: typeof raw.name === 'string' ? raw.name : '',
      age: typeof raw.age === 'string' ? raw.age : '',
      gender: typeof raw.gender === 'string' ? raw.gender : '',
      bloodGroup: typeof raw.bloodGroup === 'string' ? raw.bloodGroup : '',
      allergies: typeof raw.allergies === 'string' ? raw.allergies : '',
      emergencyContact:
        typeof raw.emergencyContact === 'string' ? raw.emergencyContact : ''
    };
  },
  hasProfile() {
    const profile = window.VOICECARE_STORAGE.getProfile();
    return Boolean(profile.name || profile.age || profile.bloodGroup || profile.allergies);
  },
  saveProfile(profile) {
    const active = window.VOICECARE_STORAGE.getActivePatient();
    return window.VOICECARE_STORAGE.savePatient({ ...profile, id: active?.id });
  },

  /**
   * Moves local guest/pre-login history into a signed-in user's storage bucket
   * so nothing recorded before signing in is lost on upgrade.
   */
  adoptGuestDataForUser(uid) {
    if (!uid || uid === 'guest-demo') return { adoptedHistory: 0 };

    const guestHistory = safeRead(KEYS.HISTORY, []);
    let adoptedHistory = 0;
    if (guestHistory.length > 0) {
      const userHistory = safeRead(scopedKey(KEYS.HISTORY, uid), []);
      const seen = new Set(userHistory.map((item) => item.id));
      const merged = [...userHistory];
      for (const item of guestHistory) {
        if (item?.id && !seen.has(item.id)) {
          merged.push({ ...item, synced: false });
          seen.add(item.id);
          adoptedHistory += 1;
        }
      }
      merged.sort((a, b) =>
        String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
      );
      safeWrite(scopedKey(KEYS.HISTORY, uid), merged.slice(0, 50));
      safeWrite(KEYS.HISTORY, []);
    }

    // Move guest patients & prescriptions to the signed-in account when empty,
    // clearing guest copies so deleted records never migrate back later.
    const guestPatients = safeRead(KEYS.PATIENTS, []);
    const userPatients = safeRead(scopedKey(KEYS.PATIENTS, uid), []);
    if (Array.isArray(guestPatients) && guestPatients.length && (!Array.isArray(userPatients) || !userPatients.length)) {
      safeWrite(scopedKey(KEYS.PATIENTS, uid), guestPatients);
      const guestActive = localStorage.getItem(KEYS.ACTIVE_PATIENT);
      const nextActive = guestPatients.find((p) => p.id === guestActive) || guestPatients[0];
      if (nextActive) {
        safeSetRaw(scopedKey(KEYS.ACTIVE_PATIENT, uid), nextActive.id);
        safeWrite(scopedKey(KEYS.PROFILE, uid), nextActive);
      }
      const guestRx = safeRead(KEYS.PRESCRIPTIONS, {});
      if (guestRx && typeof guestRx === 'object' && Object.keys(guestRx).length) {
        for (const [pid, files] of Object.entries(guestRx)) {
          if (Array.isArray(files) && files.length) {
            const targetSk = rxScopedId(pid, uid);
            if (!mediaCache.prescriptions[targetSk]) {
              mediaCache.prescriptions[targetSk] = files;
              idbPut(STORE_RX, targetSk, files);
            }
          }
        }
      }
      for (const p of guestPatients) {
        if (!p?.id) continue;
        const gSk = rxScopedId(p.id, 'guest-demo');
        const uSk = rxScopedId(p.id, uid);
        if (mediaCache.prescriptions[gSk]?.length && !mediaCache.prescriptions[uSk]) {
          mediaCache.prescriptions[uSk] = mediaCache.prescriptions[gSk];
          idbPut(STORE_RX, uSk, mediaCache.prescriptions[gSk]);
          delete mediaCache.prescriptions[gSk];
          idbPut(STORE_RX, gSk, null);
        }
      }
      localStorage.removeItem(scopedKey(KEYS.PROFILE_CLEARED, uid));
    } else {
      const guestProfile = safeRead(KEYS.PROFILE, null);
      if (
        guestProfile &&
        !safeRead(scopedKey(KEYS.PROFILE, uid), null) &&
        !localStorage.getItem(scopedKey(KEYS.PROFILE_CLEARED, uid))
      ) {
        safeWrite(scopedKey(KEYS.PROFILE, uid), guestProfile);
      }
    }
    localStorage.removeItem(KEYS.PATIENTS);
    localStorage.removeItem(KEYS.ACTIVE_PATIENT);
    localStorage.removeItem(KEYS.PROFILE);
    localStorage.removeItem(KEYS.PRESCRIPTIONS);

    return { adoptedHistory };
  }
};
