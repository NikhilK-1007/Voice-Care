/**
 * VoiceCare Help & Support — Prebuilt FAQ Chat Screen
 *
 * Shows common first-time-user FAQ buttons. Tapping any question immediately
 * displays its verified answer in the chat thread (instant, offline-safe).
 * Bug reporting is disabled for now.
 */

window.VOICECARE_CHAT_SCREEN = (() => {
  const M = () => window.VOICECARE_CHAT_MODELS;
  const S = () => window.VOICECARE_CHAT_STATE;
  const W = () => window.VOICECARE_CHAT_WIDGETS;
  const FB = () => window.VOICECARE_CHAT_FALLBACK;

  let root = null;
  let listEl = null;
  let inputEl = null;
  let sendBtn = null;
  let offlineEl = null;
  let historyDrawerEl = null;

  function getFaqItems() {
    return FB()?.FAQ_ITEMS || [];
  }

  function renderFaqGrid(compact = false) {
    const wrap = document.createElement('div');
    wrap.className = compact ? 'vc-faq-chips-compact' : 'vc-faq-grid';

    getFaqItems().forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = compact ? 'vc-chat-chip' : 'vc-faq-btn';
      btn.textContent = item.question;
      btn.setAttribute('aria-label', item.question);
      btn.addEventListener('click', () => handleFaqClick(item));
      wrap.appendChild(btn);
    });
    return wrap;
  }

  function renderWelcome() {
    const welcome = document.createElement('div');
    welcome.className = 'vc-chat-welcome';
    welcome.innerHTML = `
      <h3>How can we help?</h3>
      <p>Tap a common question below to see the answer right away.</p>
    `;
    welcome.appendChild(renderFaqGrid(false));
    return welcome;
  }

  function renderHistoryDrawer(snap) {
    if (!historyDrawerEl) return;
    historyDrawerEl.classList.toggle('hidden', !snap.historyOpen);
    if (!snap.historyOpen) return;

    historyDrawerEl.innerHTML = '';
    snap.conversations.forEach((conv) => {
      const item = document.createElement('div');
      item.className = 'vc-chat-history-item';

      const sel = document.createElement('button');
      sel.type = 'button';
      sel.className = `vc-chat-history-select${conv.id === snap.activeId ? ' is-active' : ''}`;
      sel.textContent = conv.title || 'New chat';
      sel.setAttribute('aria-label', `Open chat ${conv.title || 'New chat'}`);
      sel.addEventListener('click', () => S().selectConversation(conv.id));

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'vc-chat-history-delete';
      del.textContent = 'Delete';
      del.setAttribute('aria-label', `Delete chat ${conv.title || 'New chat'}`);
      del.addEventListener('click', () => {
        if (!conv.messages?.length || window.confirm('Delete this chat?')) {
          S().deleteConversation(conv.id);
        }
      });

      item.appendChild(sel);
      item.appendChild(del);
      historyDrawerEl.appendChild(item);
    });
  }

  function render(snap) {
    if (!listEl || !sendBtn) return;

    // Never show bug-report draft banners while bug reporting is disabled
    if (offlineEl) {
      offlineEl.classList.add('hidden');
      offlineEl.textContent = '';
    }

    renderHistoryDrawer(snap);

    listEl.innerHTML = '';
    const conv = snap.active;
    if (!conv || !conv.messages.length) {
      listEl.appendChild(renderWelcome());
    } else {
      conv.messages.forEach((msg) => {
        const el = W().buildMessageElement(msg, {
          isLastAssistant: false,
          streaming: false
        });
        listEl.appendChild(el);
      });

      const moreLabel = document.createElement('p');
      moreLabel.className = 'vc-faq-more-label';
      moreLabel.textContent = 'More common questions:';
      listEl.appendChild(moreLabel);
      listEl.appendChild(renderFaqGrid(true));
    }

    sendBtn.textContent = 'Send';
    sendBtn.setAttribute('aria-label', 'Send message');
    sendBtn.disabled = false;

    listEl.scrollTop = listEl.scrollHeight;
  }

  function handleFaqClick(item) {
    S().addMessage(M().createMessage('user', item.question));
    S().addMessage(M().createMessage('assistant', item.answer, { status: 'sent' }));
  }

  function sendUserMessage(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return;
    if (inputEl) {
      inputEl.value = '';
      inputEl.style.height = 'auto';
    }
    S().addMessage(M().createMessage('user', text));
    const reply = FB().respond(text);
    S().addMessage(M().createMessage('assistant', reply.text, { status: 'sent' }));
  }

  function switchToScreen(screenId, navScreenName) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
    document.getElementById(screenId)?.classList.add('active');
    if (navScreenName) {
      document.querySelectorAll('#bottom-nav .tab').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-screen') === navScreenName);
      });
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function open() {
    switchToScreen('screen-chat', 'about');
    document.getElementById('bottom-nav')?.classList.add('hidden');
    render(S().getSnapshot());
  }

  function closeToSettings() {
    document.getElementById('bottom-nav')?.classList.remove('hidden');
    switchToScreen('screen-about', 'about');
  }

  function init() {
    root = document.getElementById('screen-chat');
    if (!root) return;

    listEl = root.querySelector('#chat-messages');
    inputEl = root.querySelector('#chat-input');
    sendBtn = root.querySelector('#chat-send-btn');
    offlineEl = root.querySelector('#chat-offline-banner');
    historyDrawerEl = root.querySelector('#chat-history-drawer');

    root.querySelector('#chat-new-btn')?.addEventListener('click', () => S().createNewConversation());
    root.querySelector('#chat-history-btn')?.addEventListener('click', () => {
      S().setFlags({ historyOpen: !S().getSnapshot().historyOpen });
    });
    root.querySelector('#chat-back-btn')?.addEventListener('click', closeToSettings);
    document.getElementById('btn-open-chat-assistant')?.addEventListener('click', open);

    sendBtn?.addEventListener('click', () => sendUserMessage(inputEl?.value || ''));

    inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendUserMessage(inputEl.value);
      }
    });

    inputEl?.addEventListener('input', () => {
      inputEl.style.height = 'auto';
      inputEl.style.height = `${Math.min(inputEl.scrollHeight, 120)}px`;
    });

    document.addEventListener('backbutton', (e) => {
      if (document.getElementById('screen-chat')?.classList.contains('active')) {
        e.preventDefault();
        closeToSettings();
      }
    });
    window.Capacitor?.Plugins?.App?.addListener?.('backButton', () => {
      if (document.getElementById('screen-chat')?.classList.contains('active')) {
        closeToSettings();
      }
    });

    S().subscribe(render);
    render(S().getSnapshot());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init, open, sendUserMessage };
})();
