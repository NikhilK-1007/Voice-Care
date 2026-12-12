/**
 * VoiceCare Supabase Integration
 *
 * Handles Authentication (Email/Password Sign-In & Sign-Up)
 * and Cloud Sync for Doctor Consultation Summaries using Supabase.
 */

window.VOICECARE_SUPABASE = (() => {
  let client = null;
  let initialized = false;

  // Deep link the Android app listens for after Google sign-in (see AndroidManifest.xml).
  const NATIVE_AUTH_REDIRECT = 'in.voicecare.app://auth-callback';
  let pendingNativeAuth = null;
  let recoveryCallback = null;
  let nativeListenerBound = false;

  function isConfigured() {
    const cfg = window.VOICECARE_CONFIG?.SUPABASE_CONFIG;
    return Boolean(cfg && cfg.url && cfg.anonKey);
  }

  async function getClient() {
    if (client) return client;
    if (!isConfigured()) return null;

    try {
      if (!window.supabase) {
        // Load Supabase JS client dynamically if not already loaded
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
          script.onload = resolve;
          script.onerror = () => reject(new Error('Failed to load Supabase SDK from CDN'));
          document.head.appendChild(script);
        });
      }

      const cfg = window.VOICECARE_CONFIG.SUPABASE_CONFIG;
      client = window.supabase.createClient(cfg.url, cfg.anonKey);
      initialized = true;
      return client;
    } catch (err) {
      console.warn('[VoiceCare Supabase] Init error:', err);
      return null;
    }
  }

  async function signInWithEmail(email, password) {
    if (!isConfigured()) {
      throw new Error('Supabase is not configured yet. Please use Continue as Guest.');
    }

    const sb = await getClient();
    if (!sb) {
      throw new Error('Could not connect to Supabase service. Check internet connection.');
    }

    const { data, error } = await sb.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      if (error.message.includes('Invalid login credentials')) {
        throw new Error('Wrong email or password. Please try again or tap Forgot password.');
      }
      throw new Error(error.message);
    }

    if (data?.user) {
      return toUser(data.user);
    }

    throw new Error('Sign in failed. Please try again.');
  }

  async function resetPassword(email) {
    if (!isConfigured()) {
      throw new Error('Account service is not configured yet.');
    }

    const sb = await getClient();
    if (!sb) {
      throw new Error('Could not connect to account service. Check internet connection.');
    }

    const isNative = Boolean(window.Capacitor?.isNativePlatform?.());
    const redirectTo = isNative
      ? NATIVE_AUTH_REDIRECT
      : `${window.location.origin}${window.location.pathname}`;

    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      throw new Error(error.message);
    }
    return true;
  }

  async function updatePassword(newPassword) {
    if (!isConfigured()) {
      throw new Error('Account service is not configured yet.');
    }

    const sb = await getClient();
    if (!sb) {
      throw new Error('Could not connect to account service. Check internet connection.');
    }

    const { data, error } = await sb.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message);
    }

    if (data?.user) {
      return toUser(data.user);
    }
    return null;
  }

  function onPasswordRecovery(callback) {
    recoveryCallback = callback;
    const params = parseAuthParams(window.location.href);
    if (params.type === 'recovery' && typeof callback === 'function') {
      callback();
    }
    getClient().then((sb) => {
      if (!sb) return;
      sb.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY' && typeof recoveryCallback === 'function') {
          recoveryCallback();
        }
      });
    });
  }

  async function signUpWithEmail(email, password, fullName = '') {
    if (!isConfigured()) {
      throw new Error('Supabase is not configured yet. Please use Continue as Guest.');
    }

    const sb = await getClient();
    if (!sb) {
      throw new Error('Could not connect to Supabase service. Check internet connection.');
    }

    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName.trim() || email.split('@')[0]
        }
      }
    });

    if (error) {
      if (error.message.includes('already registered')) {
        throw new Error('An account already exists with this email. Please switch to Sign in.');
      }
      throw new Error(error.message);
    }

    if (data?.user) {
      const user = toUser(data.user);
      if (fullName.trim()) user.name = fullName.trim();
      return {
        ...user,
        needsConfirmation: !data.session
      };
    }

    throw new Error('Sign up failed. Please try again.');
  }

  async function hasValidSession(sb) {
    try {
      const { data } = await sb.auth.getSession();
      if (data?.session?.access_token) return data.session;
    } catch {
      // Ignore read errors
    }
    return null;
  }

  // Pure rules live in js/syncLogic.js so they can be tested outside a browser.
  const SYNC = window.VOICECARE_SYNC;

  function readPending() {
    try {
      const list = JSON.parse(localStorage.getItem(SYNC.PENDING_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function writePending(list) {
    try {
      localStorage.setItem(SYNC.PENDING_KEY, JSON.stringify(list));
    } catch {
      // Storage full: the visit is still on the device, so nothing is lost.
    }
  }

  function queuePending(entry) {
    if (!entry || !entry.id) return;
    writePending(SYNC.addPending(readPending(), entry));
  }

  function clearPending(ids) {
    writePending(SYNC.removePending(readPending(), ids));
  }

  /** Creates the patient row before a visit points at it. */
  async function ensureCloudPatient(sb, uid, entry) {
    try {
      const row = SYNC.buildPatientRow({
        patientId: entry?.patientId,
        uid,
        name: entry?.patientName
      });
      if (!row) return;
      const { error } = await sb.from('patients').upsert(row, { onConflict: 'id' });
      if (error && !/column|schema cache|PGRST204|does not exist|42P01/i.test(error.message || '')) {
        console.warn('[VoiceCare Supabase] Patient sync error:', error.message);
      }
    } catch {
      // An older database has no patients table; the visit still saves.
    }
  }

  async function ensureCloudPatients(sb, uid, entries) {
    const rows = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
      try {
        const row = SYNC.buildPatientRow({
          patientId: entry?.patientId,
          uid,
          name: entry?.patientName
        });
        if (row && !rows.some((existing) => existing.id === row.id)) rows.push(row);
      } catch {
        // Ignore a malformed entry; the visit sync reports it on its own.
      }
    }
    if (!rows.length) return;
    try {
      await sb.from('patients').upsert(rows, { onConflict: 'id' });
    } catch {
      // Older schema: the visit falls back to the columns it has.
    }
  }

  /**
   * Writes one visit with a version check, so a phone that still holds an old
   * copy cannot silently overwrite a newer visit from another device.
   */
  async function writeVisitRow(sb, uid, row, knownVersion) {
    const known = Number(knownVersion) || 0;
    try {
      if (!known) {
        const ins = await sb.from('summaries').insert({ ...row, version: 1 });
        if (!ins.error) return { ok: true };
        if (!/23505|duplicate/i.test(ins.error.message || '')) return { ok: false, error: ins.error };
      }

      const expected = known || 1;
      const update = await sb
        .from('summaries')
        .update({ ...row, version: SYNC.nextVersion(expected) })
        .eq('id', row.id)
        .eq('user_id', uid)
        .eq('version', expected)
        .select('id');
      if (update.error) return { ok: false, error: update.error };
      if (Array.isArray(update.data) && update.data.length) return { ok: true };

      // The row moved on. Read the current version, then write once more.
      const current = await sb
        .from('summaries')
        .select('version')
        .eq('id', row.id)
        .eq('user_id', uid)
        .maybeSingle();
      if (current.error) return { ok: false, error: current.error };
      if (!current.data) {
        const ins = await sb.from('summaries').insert({ ...row, version: 1 });
        return ins.error ? { ok: false, error: ins.error } : { ok: true };
      }
      const retry = await sb
        .from('summaries')
        .update({ ...row, version: SYNC.nextVersion(current.data.version) })
        .eq('id', row.id)
        .eq('user_id', uid)
        .eq('version', current.data.version)
        .select('id');
      if (retry.error) return { ok: false, error: retry.error };
      if (Array.isArray(retry.data) && retry.data.length) return { ok: true };
      return { ok: false, error: { message: 'Visit changed on another device. Reload and try again.' } };
    } catch (err) {
      return { ok: false, error: { message: err.message } };
    }
  }

  let flushing = false;

  /** Retries visits whose earlier upload failed. Best effort, never throws. */
  async function flushPending(user, sb, session) {
    if (flushing || !sb || !session) return { ok: true, count: 0 };
    let queued = [];
    try {
      queued = SYNC.pendingToRetry(readPending(), 3);
    } catch {
      return { ok: true, count: 0 };
    }
    if (!queued.length) return { ok: true, count: 0 };
    flushing = true;
    try {
      for (const entry of queued) {
        const res = await syncSummaryToCloud(user, entry);
        if (res.ok) clearPending([entry.id]);
      }
      return { ok: true, count: queued.length };
    } finally {
      flushing = false;
    }
  }

  async function syncSummaryToCloud(user, entry) {
    if (!user || user.mode !== 'supabase' || !isConfigured()) {
      return { ok: false, skipped: true };
    }

    const sb = await getClient();
    if (!sb) return { ok: false, error: 'Offline or Supabase unavailable.' };

    const session = await hasValidSession(sb);
    if (!session) {
      return { ok: false, authExpired: true, error: 'Sign-in session expired. Please sign in again.' };
    }

    const uid = session.user?.id || user.uid;
    await ensureCloudPatient(sb, uid, entry);

    try {
      // Columns that exist in the current schema (see supabase/schema.sql).
      const record = {
        id: entry.id,
        user_id: session.user?.id || user.uid,
        patient_name: entry.patientName || user.name || '',
        patient_text: entry.patientText || '',
        language: entry.language || 'en',
        language_label: entry.languageLabel || 'English',
        summary: entry.summary || {},
        metadata: entry.metadata || {},
        confirmed: Boolean(entry.confirmed),
        updated_at: entry.updatedAt || new Date().toISOString()
      };

      // Everything the app shows for a visit. These live in their own columns so
      // the doctor view, timeline and notes survive a reinstall or a new phone.
      const extended = {
        ...record,
        english_summary: entry.englishSummary || null,
        urgent_flags: Array.isArray(entry.urgentFlags) ? entry.urgentFlags : [],
        symptom_tags: Array.isArray(entry.symptoms) ? entry.symptoms : [],
        missing_info: Array.isArray(entry.missingInfo) ? entry.missingInfo : [],
        follow_up_answers: Array.isArray(entry.followUpAnswers) ? entry.followUpAnswers : [],
        quick_info: entry.quickInfo || {},
        patient_id: entry.patientId || null,
        version: Number(entry.version) || 1,
        reviewed_at: entry.reviewedAt || null,
        doctor_note: entry.doctorNote || '',
        prescribed_medicines: entry.prescribedMeds || '',
        next_visit_at: entry.nextVisitAt || null
      };

      let payload = extended;
      const written = await writeVisitRow(sb, uid, extended, entry.version);
      let error = written.ok ? null : written.error;

      // Older projects may not have run the newest migration yet. A missing
      // column must not stop the visit from being backed up, so drop the
      // optional columns and save the core record instead.
      if (error && /column|schema cache|PGRST204/i.test(error.message || '')) {
        console.warn('[VoiceCare Supabase] Extended columns missing, saving core fields.');
        payload = record;
        ({ error } = await sb.from('summaries').upsert(payload, { onConflict: 'id' }));
      }

      if (error) {
        // If RLS denies UPDATE during upsert on a fresh row, try plain INSERT
        if (/42501|row-level security|policy/i.test(error.message || '')) {
          const ins = await sb.from('summaries').insert(payload);
          if (!ins.error) {
            clearPending([entry.id]);
            return { ok: true };
          }
        }
        console.warn('[VoiceCare Supabase] Cloud sync error:', error.message);
        queuePending(entry);
        return { ok: false, error: error.message };
      }
      clearPending([entry.id]);
      return { ok: true };
    } catch (err) {
      console.warn('[VoiceCare Supabase] Cloud sync skipped:', err.message);
      queuePending(entry);
      return { ok: false, error: err.message };
    }
  }

  /**
   * Batch upsert to eliminate N+1 network requests during sync or patient edits.
   */
  async function syncSummariesBatchToCloud(user, entries = []) {
    if (!user || user.mode !== 'supabase' || !isConfigured()) {
      return { ok: false, skipped: true };
    }
    const list = (Array.isArray(entries) ? entries : []).filter((e) => e && e.id && !e.isDemo);
    if (!list.length) return { ok: true, count: 0 };

    const sb = await getClient();
    if (!sb) return { ok: false, error: 'Offline or Supabase unavailable.' };

    const session = await hasValidSession(sb);
    if (!session) {
      return { ok: false, authExpired: true, error: 'Sign-in session expired. Please sign in again.' };
    }

    const uid = session.user?.id || user.uid;
    // Opportunistic retry of earlier failures; never blocks this request.
    flushPending(user, sb, session).catch(() => {});
    const toExtended = (entry) => ({
      id: entry.id,
      user_id: uid,
      patient_name: entry.patientName || user.name || '',
      patient_text: entry.patientText || '',
      language: entry.language || 'en',
      language_label: entry.languageLabel || 'English',
      summary: entry.summary || {},
      metadata: entry.metadata || {},
      confirmed: Boolean(entry.confirmed),
      updated_at: entry.updatedAt || new Date().toISOString(),
      english_summary: entry.englishSummary || null,
      urgent_flags: Array.isArray(entry.urgentFlags) ? entry.urgentFlags : [],
      symptom_tags: Array.isArray(entry.symptoms) ? entry.symptoms : [],
      missing_info: Array.isArray(entry.missingInfo) ? entry.missingInfo : [],
      follow_up_answers: Array.isArray(entry.followUpAnswers) ? entry.followUpAnswers : [],
      quick_info: entry.quickInfo || {},
      reviewed_at: entry.reviewedAt || null,
      doctor_note: entry.doctorNote || '',
      prescribed_medicines: entry.prescribedMeds || '',
      next_visit_at: entry.nextVisitAt || null
    });

    try {
      await ensureCloudPatients(sb, uid, list);
      const { error } = await sb.from('summaries').upsert(list.map(toExtended), { onConflict: 'id' });
      if (!error) return { ok: true, count: list.length };

      // Fallback to single upserts only if schema mismatch / RLS edge case occurs
      let okCount = 0;
      let lastErr = error.message;
      for (const entry of list) {
        const res = await syncSummaryToCloud(user, entry);
        if (res.ok) okCount += 1;
        else if (res.error) lastErr = res.error;
      }
      return okCount === list.length ? { ok: true, count: okCount } : { ok: false, error: lastErr };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /**
   * Backup read path: GET /api/visits on the VoiceCare server, with the user's
   * own token. Used only when the direct browser read fails, so a blocked CDN or
   * a broken client session does not leave the doctor with an empty list.
   */
  async function loadVisitsFromServer(token) {
    if (!token) return { ok: false, error: 'No session token.' };
    try {
      const baseUrl = window.VOICECARE_CONFIG.getApiBaseUrl();
      const res = await window.VOICECARE_API.fetchWithTimeout(
        `${baseUrl}/api/visits?limit=100`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
        },
        12000
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        return { ok: false, error: json.error || `Visits API answered ${res.status}.` };
      }
      const rows = Array.isArray(json.data?.visits) ? json.data.visits : [];
      return {
        ok: true,
        items: rows.map((row) => ({
          ...row,
          symptoms: Array.isArray(row.symptomTags) ? row.symptomTags : [],
          version: Number(row.version) || 1,
          synced: true
        }))
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Visits API unreachable.' };
    }
  }

  async function loadCloudSummaries(user) {
    if (!user || user.mode !== 'supabase' || !isConfigured()) {
      return { ok: false, skipped: true };
    }

    const sb = await getClient();
    if (!sb) return { ok: false, error: 'Offline or Supabase unavailable.' };

    const session = await hasValidSession(sb);
    if (!session) {
      return { ok: false, authExpired: true, error: 'Sign-in session expired. Please sign in again.' };
    }

    try {
      const uid = session.user?.id || user.uid;
      const { data, error } = await sb
        .from('summaries')
        .select('*')
        .eq('user_id', uid)
        .order('updated_at', { ascending: false });

      if (error || !data) {
        const proxied = await loadVisitsFromServer(session.access_token);
        if (proxied.ok) return proxied;
        return {
          ok: false,
          error: error?.message || proxied.error || 'Could not load cloud summaries.'
        };
      }

      const items = data.map((row) => ({
        id: row.id,
        patientId: row.patient_id || null,
        version: Number(row.version) || 1,
        patientName: row.patient_name,
        patientText: row.patient_text,
        language: row.language,
        languageLabel: row.language_label,
        summary: row.summary,
        englishSummary: row.english_summary || null,
        urgentFlags: Array.isArray(row.urgent_flags) ? row.urgent_flags : [],
        symptoms: Array.isArray(row.symptom_tags) ? row.symptom_tags : [],
        missingInfo: Array.isArray(row.missing_info) ? row.missing_info : [],
        followUpAnswers: Array.isArray(row.follow_up_answers) ? row.follow_up_answers : [],
        quickInfo: row.quick_info || {},
        reviewedAt: row.reviewed_at || null,
        doctorNote: row.doctor_note || '',
        prescribedMeds: row.prescribed_medicines || '',
        nextVisitAt: row.next_visit_at || null,
        metadata: row.metadata,
        confirmed: row.confirmed,
        synced: true,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      }));
      return { ok: true, items };
    } catch (err) {
      console.warn('[VoiceCare Supabase] Fetch summaries error:', err);
      return { ok: false, error: err.message };
    }
  }

  async function deleteCloudSummary(user, entryId) {
    if (!user || user.mode !== 'supabase' || !entryId || !isConfigured()) {
      return false;
    }

    const sb = await getClient();
    if (!sb) return false;

    try {
      const { error } = await sb
        .from('summaries')
        .delete()
        .eq('id', entryId)
        .eq('user_id', user.uid);
      if (error) {
        console.warn('[VoiceCare Supabase] Cloud delete error:', error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('[VoiceCare Supabase] Cloud delete skipped:', err.message);
      return false;
    }
  }

  /** Batch delete to avoid N+1 DELETE queries on offline-delete sync. */
  async function deleteCloudSummariesBatch(user, entryIds = []) {
    if (!user || user.mode !== 'supabase' || !isConfigured()) return false;
    const ids = (Array.isArray(entryIds) ? entryIds : []).filter(Boolean);
    if (!ids.length) return true;

    const sb = await getClient();
    if (!sb) return false;

    try {
      const { error } = await sb
        .from('summaries')
        .delete()
        .in('id', ids)
        .eq('user_id', user.uid);
      if (error) {
        console.warn('[VoiceCare Supabase] Batch cloud delete error:', error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('[VoiceCare Supabase] Batch cloud delete skipped:', err.message);
      return false;
    }
  }

  /**
   * The quick-info card is account data, not visit data, so it is stored in the
   * user's Supabase profile metadata instead of a summaries row.
   */
  async function syncProfileToCloud(user, profile) {
    if (!user || user.mode !== 'supabase' || !isConfigured()) return { ok: false, skipped: true };
    const sb = await getClient();
    if (!sb) return { ok: false, error: 'Offline or Supabase unavailable.' };
    try {
      const hasProfileData =
        profile &&
        typeof profile === 'object' &&
        Boolean(profile.name || profile.age || profile.bloodGroup || profile.allergies || profile.emergencyContact);
      const { error } = await sb.auth.updateUser({
        data: {
          voicecare_profile: hasProfileData
            ? { ...profile, updatedAt: new Date().toISOString() }
            : null
        }
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /** Reads the quick-info card saved on another phone, so it follows the account. */
  async function loadCloudProfile(user) {
    if (!user || user.mode !== 'supabase' || !isConfigured()) return { ok: false, skipped: true };
    const sb = await getClient();
    if (!sb) return { ok: false, error: 'Offline or Supabase unavailable.' };
    try {
      const { data, error } = await sb.auth.getUser();
      if (error || !data?.user) return { ok: false, error: error?.message || 'Not signed in.' };
      const profile = data.user.user_metadata?.voicecare_profile;
      return { ok: true, profile: profile && typeof profile === 'object' ? profile : null };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function signOut() {
    if (!isConfigured()) return;
    const sb = await getClient();
    if (!sb) return;
    try {
      await sb.auth.signOut();
    } catch (err) {
      console.warn('[VoiceCare Supabase] Sign out warning:', err.message);
    }
  }

  function toUser(sbUser) {
    return {
      uid: sbUser.id,
      name:
        sbUser.user_metadata?.full_name ||
        sbUser.user_metadata?.name ||
        (sbUser.email ? sbUser.email.split('@')[0] : 'Patient'),
      email: sbUser.email || '',
      mode: 'supabase'
    };
  }

  function parseAuthParams(url) {
    const hashIndex = url.indexOf('#');
    const queryIndex = url.indexOf('?');
    const raw =
      hashIndex >= 0
        ? url.slice(hashIndex + 1)
        : queryIndex >= 0
          ? url.slice(queryIndex + 1)
          : '';

    const params = {};
    raw
      .split('&')
      .filter(Boolean)
      .forEach((pair) => {
        const [key, value] = pair.split('=');
        params[decodeURIComponent(key)] = decodeURIComponent(value || '');
      });
    return params;
  }

  async function completeNativeSignIn(url) {
    const params = parseAuthParams(url);

    if (params.error_description || params.error) {
      const message = decodeURIComponent(
        (params.error_description || params.error || '').replace(/\+/g, ' ')
      );
      if (pendingNativeAuth) {
        pendingNativeAuth.reject(new Error(message));
        pendingNativeAuth = null;
      }
      return;
    }

    if (!params.access_token && !params.refresh_token && !params.code) return;

    const sb = await getClient();
    if (!sb) return;

    const { data, error } = params.code
      ? await sb.auth.exchangeCodeForSession(params.code)
      : await sb.auth.setSession({
          access_token: params.access_token,
          refresh_token: params.refresh_token
        });

    if (error || !data?.user) {
      if (pendingNativeAuth) {
        pendingNativeAuth.reject(new Error(error?.message || 'Google sign-in could not be completed.'));
        pendingNativeAuth = null;
      }
      return;
    }

    const user = toUser(data.user);

    if (params.type === 'recovery') {
      try {
        await window.Capacitor?.Plugins?.Browser?.close?.();
      } catch {
        // Ignore if browser already closed
      }
      if (typeof recoveryCallback === 'function') {
        recoveryCallback();
      }
      return;
    }

    window.VOICECARE_STORAGE?.setUser?.(user);

    if (pendingNativeAuth) {
      pendingNativeAuth.resolve(user);
      pendingNativeAuth = null;
    }
  }

  function listenForNativeAuth() {
    if (nativeListenerBound) return;
    const App = window.Capacitor?.Plugins?.App;
    if (!App?.addListener) return;
    nativeListenerBound = true;
    App.addListener('appUrlOpen', (event) => {
      const url = event?.url || '';
      if (url.startsWith('in.voicecare.app://')) {
        completeNativeSignIn(url).catch((err) => console.warn('[VoiceCare Supabase] Deep link:', err.message));
      }
    });

    const Browser = window.Capacitor?.Plugins?.Browser;
    if (Browser?.addListener) {
      Browser.addListener('browserFinished', () => {
        if (!pendingNativeAuth) return;
        setTimeout(() => {
          if (pendingNativeAuth) {
            pendingNativeAuth.reject(new Error('Google sign-in was cancelled.'));
            pendingNativeAuth = null;
          }
        }, 1500);
      });
    }
  }

  /**
   * Google sign-in through Supabase's OAuth provider.
   * Native: opens the system browser and returns when the app is re-opened by
   * the `in.voicecare.app://auth-callback` deep link.
   * Web: redirects the page; Supabase restores the session on return.
   * Resolves to a VoiceCare user object, or null when the browser is navigating away.
   */
  async function signInWithGoogle() {
    if (!isConfigured()) {
      throw new Error('Sign-in is not configured yet. Please use Continue as Guest.');
    }

    const sb = await getClient();
    if (!sb) {
      throw new Error('Could not connect to the sign-in service. Check the internet connection.');
    }

    const isNative = Boolean(window.Capacitor?.isNativePlatform?.());

    if (isNative) {
      listenForNativeAuth();

      const { data, error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: NATIVE_AUTH_REDIRECT,
          skipBrowserRedirect: true,
          queryParams: { prompt: 'select_account' }
        }
      });

      if (error) throw new Error(error.message);
      if (!data?.url) throw new Error('Could not start Google sign-in.');

      const Browser = window.Capacitor?.Plugins?.Browser;
      if (!Browser?.open) {
        throw new Error('The in-app browser is unavailable. Reinstall the app and try again.');
      }

      await Browser.open({ url: data.url });

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pendingNativeAuth) {
            pendingNativeAuth = null;
            reject(new Error('Google sign-in timed out. Please try again.'));
          }
        }, 180000);

        pendingNativeAuth = {
          resolve: (user) => {
            clearTimeout(timer);
            resolve(user);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          }
        };
      });
    }

    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${window.location.pathname}`,
        queryParams: { prompt: 'select_account' }
      }
    });

    if (error) throw new Error(error.message);

    // The browser is leaving for Google; the session is restored on return.
    return null;
  }

  /** Returns the signed-in user after a page reload / OAuth redirect, or null. */
  async function restoreSession() {
    if (!isConfigured()) return null;
    const sb = await getClient();
    if (!sb) return null;

    try {
      const { data } = await sb.auth.getSession();
      if (data?.session?.user) return toUser(data.session.user);
    } catch (err) {
      console.warn('[VoiceCare Supabase] Session restore failed:', err.message);
    }
    return null;
  }

  function listenForDeepLinks() {
    if (window.Capacitor?.isNativePlatform?.()) listenForNativeAuth();
  }

  listenForDeepLinks();

  return {
    isConfigured,
    getClient,
    signInWithEmail,
    signUpWithEmail,
    resetPassword,
    updatePassword,
    onPasswordRecovery,
    signInWithGoogle,
    restoreSession,
    signOut,
    syncSummaryToCloud,
    syncSummariesBatchToCloud,
    flushPending,
    deleteCloudSummary,
    deleteCloudSummariesBatch,
    loadCloudSummaries,
    syncProfileToCloud,
    loadCloudProfile
  };
})();
