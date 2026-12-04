package in.voicecare.app;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private TextToSpeech tts;
    private boolean ttsReady = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        tts = new TextToSpeech(this, status -> {
            ttsReady = (status == TextToSpeech.SUCCESS);
        });

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebSettings settings = getBridge().getWebView().getSettings();
            settings.setSupportZoom(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            getBridge().getWebView().addJavascriptInterface(new NativeTtsBridge(), "VoiceCareNativeTTS");
        }
    }

    @Override
    public void onDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
        }
        super.onDestroy();
    }

    public class NativeTtsBridge {
        @JavascriptInterface
        public boolean speak(String text, String langTag) {
            if (text == null || text.trim().isEmpty() || tts == null || !ttsReady) {
                return false;
            }
            runOnUiThread(() -> {
                try {
                    Locale locale = (langTag != null && !langTag.isEmpty())
                        ? Locale.forLanguageTag(langTag)
                        : Locale.forLanguageTag("en-IN");
                    int res = tts.setLanguage(locale);
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts.setLanguage(Locale.forLanguageTag("en-IN"));
                    }
                    tts.setSpeechRate(0.92f);
                    tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "vc_tts");
                } catch (Exception ignored) {
                    // Fallback handled in JS if needed
                }
            });
            return true;
        }
    }
}
