/**
 * VoiceCare Chat Feature — Persistent Local State & Offline Draft Queue
 */

window.VOICECARE_CHAT_STATE = (() => {
  const STORAGE_KEY = 'voicecare_chat_state_v1';
  const PENDING_REPORTS_KEY = 'voicecare_chat_pending_reports_v1';
  const MODELS = () => window.VOICECARE_CHAT_MODELS;

  let state = {
    conversations: [],
    activeId: null,
    streaming: false,
    sending: false,
    error: null,
    historyOpen: false,
    editingDraft: false
  };

  const listeners = new Set();

  function load() {
    // Clear any stale bug report drafts left from earlier builds
    try {
      localStorage.removeItem(PENDING_REPORTS_KEY);
    } catch {
      // Ignore storage errors
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.conversations)) {
          state.conversations = parsed.conversations.map((c) => ({
            ...c,
            bugDraft: null
          }));
          state.activeId = parsed.activeId || parsed.conversations[0]?.id || null;
        }
      }
    } catch {
      state.conversations = [];
      state.activeId = null;
    }
    if (!state.conversations.length) {
      const fresh = MODELS().createConversation('New chat');
      state.conversations = [fresh];
      state.activeId = fresh.id;
    }
  }

  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          conversations: state.conversations.slice(0, 30),
          activeId: state.activeId
        })
      );
    } catch {
      // Ignore quota errors
    }
  }

  function notify() {
    persist();
    listeners.forEach((fn) => {
      try {
        fn(getSnapshot());
      } catch {
        // Keep other listeners running
      }
    });
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function getSnapshot() {
    return {
      ...state,
      active: getActiveConversation()
    };
  }

  function getActiveConversation() {
    return state.conversations.find((c) => c.id === state.activeId) || state.conversations[0] || null;
  }

  function createNewConversation() {
    const conv = MODELS().createConversation('New chat');
    state.conversations.unshift(conv);
    state.activeId = conv.id;
    state.error = null;
    state.editingDraft = false;
    state.historyOpen = false;
    notify();
    return conv;
  }

  function selectConversation(id) {
    if (state.conversations.some((c) => c.id === id)) {
      state.activeId = id;
      state.error = null;
      state.editingDraft = false;
      state.historyOpen = false;
      notify();
    }
  }

  function deleteConversation(id) {
    state.conversations = state.conversations.filter((c) => c.id !== id);
    if (!state.conversations.length) {
      const fresh = MODELS().createConversation('New chat');
      state.conversations = [fresh];
      state.activeId = fresh.id;
    } else if (state.activeId === id) {
      state.activeId = state.conversations[0].id;
    }
    notify();
  }

  function addMessage(msg) {
    const conv = getActiveConversation();
    if (!conv) return null;
    conv.messages.push(msg);
    if (msg.role === 'user' && conv.title === 'New chat') {
      conv.title = msg.content.slice(0, 42) + (msg.content.length > 42 ? '…' : '');
    }
    conv.updatedAt = new Date().toISOString();
    notify();
    return msg;
  }

  function updateMessage(id, patch) {
    const conv = getActiveConversation();
    if (!conv) return;
    const msg = conv.messages.find((m) => m.id === id);
    if (!msg) return;
    Object.assign(msg, patch);
    conv.updatedAt = new Date().toISOString();
    notify();
  }

  function setBugDraft(draft) {
    const conv = getActiveConversation();
    if (!conv) return;
    conv.bugDraft = draft ? MODELS().createBugDraft(draft) : null;
    conv.updatedAt = new Date().toISOString();
    notify();
  }

  function setFlags(patch) {
    Object.assign(state, patch);
    notify();
  }

  function getPendingReports() {
    try {
      const raw = localStorage.getItem(PENDING_REPORTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function savePendingReport(report) {
    const list = getPendingReports().filter((r) => r.idempotencyKey !== report.idempotencyKey);
    list.push({ ...report, savedAt: new Date().toISOString() });
    try {
      localStorage.setItem(PENDING_REPORTS_KEY, JSON.stringify(list));
    } catch {
      // Ignore quota errors
    }
  }

  function removePendingReport(idempotencyKey) {
    const list = getPendingReports().filter((r) => r.idempotencyKey !== idempotencyKey);
    try {
      localStorage.setItem(PENDING_REPORTS_KEY, JSON.stringify(list));
    } catch {
      // Ignore quota errors
    }
  }

  load();

  return {
    subscribe,
    getSnapshot,
    getActiveConversation,
    createNewConversation,
    selectConversation,
    deleteConversation,
    addMessage,
    updateMessage,
    setBugDraft,
    setFlags,
    getPendingReports,
    savePendingReport,
    removePendingReport
  };
})();
