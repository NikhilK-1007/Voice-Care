/**
 * VoiceCare Frontend Configuration
 *
 * Notice: NEVER put GEMINI_API_KEY in this file!
 * Gemini API calls happen only on the Node.js backend.
 */

window.VOICECARE_CONFIG = {
  /**
   * Backend base URL baked into the app build.
   * Leave empty for emulator/local testing (falls back to the automatic rules
   * below). For an APK on a real phone, set this to a reachable address, e.g.
   * 'http://192.168.1.9:3000' on the same Wi-Fi, or your deployed HTTPS URL.
   */
  API_BASE_URL: 'https://voice-care-v2-backend.onrender.com',

  /**
   * Support number, with country code and no spaces or plus sign. The server
   * sends tickets to this number by itself; the app only uses it for the manual
   * WhatsApp fallback when the server has no delivery channel.
   */
  SUPPORT_WHATSAPP: '918431324704',

  /**
   * Resolves the backend API base URL automatically:
   * 1. Same origin when served in a browser by the VoiceCare Express/Docker backend
   * 2. Explicit API_BASE_URL (e.g. Render URL for the packaged Android APK, or custom override)
   * 3. Emulator / localhost defaults as final fallback
   */
  getApiBaseUrl() {
    const isNative = Boolean(
      window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === 'function' &&
        window.Capacitor.isNativePlatform()
    );
    const configured = String(window.VOICECARE_CONFIG.API_BASE_URL || '')
      .trim()
      .replace(/\/+$/, '');
    const defaultRemote = 'https://voice-care-v2-backend.onrender.com';

    const { protocol, hostname, port } = window.location;
    if (
      !isNative &&
      (protocol === 'http:' || protocol === 'https:') &&
      port !== '5500' &&
      port !== '5173' &&
      (!configured || configured === defaultRemote)
    ) {
      return window.location.origin;
    }

    if (configured) return configured;

    if ((protocol === 'http:' || protocol === 'https:') && hostname !== 'localhost') {
      return window.location.origin;
    }
    if (protocol === 'http:' && hostname === 'localhost' && port === '3000') {
      return 'http://localhost:3000';
    }

    // Inside Capacitor native Android WebView
    if (isNative) {
      return 'http://10.0.2.2:3000';
    }

    return 'http://localhost:3000';
  },

  /**
   * Supabase configuration for Authentication & Cloud Sync.
   */
  SUPABASE_CONFIG: {
    url: 'https://jrszguszetsejyxpcncw.supabase.co',
    anonKey: 'sb_publishable_LeAHHwN5ED5dVQVPI307ZQ_G1dP-9AT'
  }
};
