/**
 * VoiceCare Chat Feature — Data Models & Device Metadata
 */

window.VOICECARE_CHAT_MODELS = (() => {
  const APP_VERSION = '1.0.7';
  const MAX_MESSAGE_LENGTH = 2000;
  const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
  const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  function makeId(prefix = 'id') {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return `${prefix}_${window.crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function createConversation(title = 'New chat') {
    const now = new Date().toISOString();
    return {
      id: makeId('conv'),
      title,
      messages: [],
      bugDraft: null,
      createdAt: now,
      updatedAt: now
    };
  }

  function createMessage(role, content, extra = {}) {
    return {
      id: makeId('msg'),
      role,
      content: String(content || ''),
      status: extra.status || 'sent',
      ticket: extra.ticket || null,
      quickReplies: Array.isArray(extra.quickReplies) ? extra.quickReplies : [],
      createdAt: extra.createdAt || new Date().toISOString(),
      toolExecuted: Boolean(extra.toolExecuted)
    };
  }

  function createBugDraft(partial = {}) {
    return {
      active: true,
      idempotencyKey: partial.idempotencyKey || makeId('bug'),
      suggestedFixShown: Boolean(partial.suggestedFixShown),
      whatHappened: String(partial.whatHappened || ''),
      expectedResult: String(partial.expectedResult || ''),
      steps: String(partial.steps || ''),
      frequency: String(partial.frequency || ''),
      screenshot: partial.screenshot || null,
      readyToConfirm: Boolean(partial.readyToConfirm),
      awaitingField: partial.awaitingField || null
    };
  }

  function collectDeviceInfo() {
    const ua = String(navigator.userAgent || '');
    const isAndroid = /Android/i.test(ua);
    const androidMatch = ua.match(/Android\s+([\d.]+)/i);
    const modelMatch = ua.match(/;\s*([^;)]+?)\s+Build\//i);
    const isNative = Boolean(
      window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === 'function' &&
        window.Capacitor.isNativePlatform()
    );

    return {
      appVersion: APP_VERSION,
      platform: isNative ? 'android-capacitor' : isAndroid ? 'android-web' : 'web',
      deviceModel: modelMatch ? modelMatch[1].trim() : navigator.platform || 'Unknown device',
      osVersion: androidMatch ? `Android ${androidMatch[1]}` : navigator.platform || 'Unknown OS'
    };
  }

  return {
    APP_VERSION,
    MAX_MESSAGE_LENGTH,
    MAX_SCREENSHOT_BYTES,
    ALLOWED_IMAGE_TYPES,
    makeId,
    createConversation,
    createMessage,
    createBugDraft,
    collectDeviceInfo
  };
})();
