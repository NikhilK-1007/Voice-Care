/**
 * VoiceCare Multilingual Dictionary (English, Hindi, Kannada)
 *
 * Supports UI labels, elderly-friendly instructions, and built-in voice input copy.
 */

window.VOICECARE_I18N = {
  en: {
    langName: 'English',
    nativeName: 'English',
    tagline: 'Record the complaint. Get an English summary and symptoms to ask about.',
    greeting: 'Namaste',
    homeSubtitle: "Record the patient's complaint in any language and get a doctor-ready English summary.",
    startDescribeTitle: 'Describe Your Health Concern',
    startDescribeDesc: 'Speak in your own language, or type',
    voiceTitle: 'Tap to record',
    voiceSub: 'Record the patient in any language. We write it down; you can edit every word.',
    voiceStart: 'Tap to speak',
    voiceStop: 'Tap to stop',
    voiceListening: 'Listening… tap to stop',
    voiceWriting: 'Writing down what you said…',
    voiceDone: 'Added to the complaint. Check the words, then create the summary.',
    voiceEmpty: 'We could not hear any words. Please try again, a little closer to the mic.',
    voiceTooShort: 'That was too short. Please speak for a few seconds.',
    voiceDenied:
      'Microphone permission is off. Allow the microphone for BharatCare in your phone settings.',
    voiceUnsupported: 'This device cannot record audio here. Please type instead.',
    voiceUploadFailed: 'Could not write down the recording. Check your connection and try again.',
    voiceDeviceReady:
      'Voice transcription timed out. Tap the mic again to use your phone’s voice typing.',
    voiceDeviceTimeout:
      'Voice transcription took too long. Tap the mic again to use your phone’s voice typing.',
    voiceDeviceListening: 'Listening on your phone…',
    voiceDeviceFailed: 'Your phone could not write that down. Please type it instead.',
    voiceAutoStop: 'Got it. Writing down your words…',
    voiceReplaceConfirm: 'Text already exists. Do you want to continue and replace it?',
    inputPageSub:
      'Tap the mic and record the patient, or type. Short, everyday words are enough — we organise the rest.',
    inputPlaceholder:
      'Example: Patient has had fever and body pain for 3 days. Takes blood pressure tablets every morning...',
    generateBtn: 'Generate Summary',
    clearBtn: 'Clear',
    langContinueBtn: 'Continue to health description',
    inputLangNote: 'Multilingual input — speak or type in any language.',
    sampleHeading: 'Try a sample description (for demo testing):',
    sampleText:
      'I have had a dull headache and mild fever for 3 days, mostly in the evening. I also have diabetes and take Metformin 500mg after breakfast. I feel very tired when walking.',
    processingTitle: 'Preparing the clinical summary...',
    processingSubtitle:
      'BharatCare AI is structuring the complaint in English without changing its meaning.',
    disclaimerShort:
      'A communication aid for clinicians — not a diagnosis or prescription.',
    navHome: 'Home',
    navDescribe: 'Record',
    navProfile: 'Patients',
    navHistory: 'History',
    navAbout: 'Settings',
  },
  hi: {
    langName: 'Hindi',
    nativeName: 'हिन्दी',
    tagline: 'स्वाभाविक रूप से बोलें। AI को व्यवस्थित करने दें। डॉक्टर को आसानी से समझाएँ।',
    greeting: 'नमस्ते',
    homeSubtitle: 'डॉक्टर से मिलने से पहले अपनी स्वास्थ्य समस्या का स्पष्ट सारांश तैयार करें।',
    startDescribeTitle: 'अपनी स्वास्थ्य समस्या बताएं',
    startDescribeDesc: 'अपनी भाषा में बोलें या लिखें',
    voiceTitle: 'बोलने के लिए टैप करें',
    voiceSub: 'किसी भी भाषा में बोलें। हम उसे लिख देंगे; आप हर शब्द बदल सकते हैं।',
    voiceStart: 'बोलने के लिए टैप करें',
    voiceStop: 'रोकने के लिए टैप करें',
    voiceListening: 'सुन रहे हैं… रोकने के लिए टैप करें',
    voiceWriting: 'आपकी बात लिखी जा रही है…',
    voiceDone: 'आपके विवरण में जोड़ दिया गया। शब्द जाँचें, फिर सारांश बनाएं।',
    voiceEmpty: 'कोई शब्द सुनाई नहीं दिया। कृपया माइक के पास बोलकर फिर कोशिश करें।',
    voiceTooShort: 'यह बहुत छोटा था। कृपया कुछ सेकंड बोलें।',
    voiceDenied: 'माइक्रोफ़ोन की अनुमति बंद है। फ़ोन सेटिंग्स में BharatCare को माइक्रोफ़ोन की अनुमति दें।',
    voiceUnsupported: 'यह डिवाइस यहाँ आवाज़ रिकॉर्ड नहीं कर सकता। कृपया टाइप करें।',
    voiceUploadFailed: 'रिकॉर्डिंग लिखी नहीं जा सकी। कनेक्शन जाँचें और फिर कोशिश करें।',
    voiceDeviceReady:
      'AI सेवा अभी उपलब्ध नहीं है। फिर से माइक पर टैप करें, आपका फ़ोन आपकी बात लिख देगा।',
    voiceDeviceTimeout:
      'आवाज़ लिखने में ज़्यादा समय लगा। फिर से माइक पर टैप करें, आपका फ़ोन आपकी बात लिख देगा।',
    voiceDeviceListening: 'आपके फ़ोन पर सुन रहे हैं…',
    voiceDeviceFailed: 'आपका फ़ोन इसे लिख नहीं सका। कृपया टाइप करें।',
    voiceAutoStop: 'समझ गया। आपकी बात लिखी जा रही है…',
    voiceReplaceConfirm: 'पहले से टेक्स्ट मौजूद है। क्या आप इसे बदलकर आगे बढ़ना चाहते हैं?',
    inputPageSub: 'माइक पर टैप करके बोलें, या टाइप करें। छोटे रोज़मर्रा के शब्द काफ़ी हैं।',
    inputPlaceholder:
      'उदाहरण: मुझे 3 दिनों से बुखार और शरीर में दर्द है। मैं रोज सुबह बीपी की गोली लेता हूँ...',
    generateBtn: 'हेल्थ समरी बनाएं',
    clearBtn: 'साफ़ करें',
    langContinueBtn: 'आगे बढ़ें और समस्या बताएं',
    inputLangNote: 'बहुभाषी इनपुट — आप किसी भी भाषा में बोल या टाइप कर सकते हैं।',
    sampleHeading: 'डेमो टेस्ट के लिए उदाहरण वाक्य चुनें:',
    sampleText:
      'मुझे तीन दिन से हल्का बुखार और सिर में दर्द है, खासकर शाम के समय। मुझे शुगर की बीमारी है और मैं नाश्ते के बाद मेटफॉर्मिन की गोली लेता हूँ। चलने पर जल्दी थकान होती है।',
    processingTitle: 'आपका स्वास्थ्य सारांश तैयार हो रहा है...',
    processingSubtitle:
      'BharatCare AI आपकी बात को डॉक्टर के लिए आसान और व्यवस्थित रूप में लिख रहा है।',
    disclaimerShort:
      'केवल डॉक्टर से बातचीत में मदद के लिए — यह कोई मेडिकल निदान या प्रिस्क्रिप्शन नहीं है।',
    navHome: 'होम',
    navDescribe: 'बोलें',
    navProfile: 'मरीज़',
    navHistory: 'इतिहास',
    navAbout: 'सेटिंग्स',
  },
  kn: {
    langName: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    tagline: 'ಸಹಜವಾಗಿ ಮಾತನಾಡಿ. AI ವ್ಯವಸ್ಥಿತಗೊಳಿಸಲಿ. ವೈದ್ಯರಿಗೆ ಸುಲಭವಾಗಿ ತಿಳಿಸಿ.',
    greeting: 'ನಮಸ್ಕಾರ',
    homeSubtitle: 'ವೈದ್ಯರನ್ನು ಭೇಟಿಯಾಗುವ ಮೊದಲು ನಿಮ್ಮ ಆರೋಗ್ಯ ವಿವರಗಳನ್ನು ಸ್ಪಷ್ಟವಾಗಿ ಸಿದ್ಧಪಡಿಸಿ.',
    startDescribeTitle: 'ನಿಮ್ಮ ಆರೋಗ್ಯ ಸಮಸ್ಯೆಯನ್ನು ತಿಳಿಸಿ',
    startDescribeDesc: 'ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ ಮಾತನಾಡಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ',
    voiceTitle: 'ಮಾತನಾಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
    voiceSub: 'ಯಾವುದೇ ಭಾಷೆಯಲ್ಲಿ ಮಾತನಾಡಿ. ನಾವು ಬರೆದುಕೊಳ್ಳುತ್ತೇವೆ; ನೀವು ಪ್ರತಿ ಪದ ಬದಲಿಸಬಹುದು.',
    voiceStart: 'ಮಾತನಾಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
    voiceStop: 'ನಿಲ್ಲಿಸಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
    voiceListening: 'ಕೇಳುತ್ತಿದ್ದೇವೆ… ನಿಲ್ಲಿಸಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
    voiceWriting: 'ನೀವು ಹೇಳಿದ್ದನ್ನು ಬರೆಯಲಾಗುತ್ತಿದೆ…',
    voiceDone: 'ನಿಮ್ಮ ವಿವರಣೆಗೆ ಸೇರಿಸಲಾಗಿದೆ. ಪದಗಳನ್ನು ಪರಿಶೀಲಿಸಿ, ನಂತರ ಸಾರಾಂಶ ರಚಿಸಿ.',
    voiceEmpty: 'ಯಾವುದೇ ಪದ ಕೇಳಿಸಲಿಲ್ಲ. ಮೈಕ್‌ಗೆ ಹತ್ತಿರವಾಗಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    voiceTooShort: 'ಅದು ತುಂಬಾ ಚಿಕ್ಕದಾಗಿತ್ತು. ಕೆಲವು ಸೆಕೆಂಡುಗಳು ಮಾತನಾಡಿ.',
    voiceDenied: 'ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಆಫ್ ಇದೆ. ಫೋನ್ ಸೆಟ್ಟಿಂಗ್ಸ್‌ನಲ್ಲಿ BharatCare ಗೆ ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನೀಡಿ.',
    voiceUnsupported: 'ಈ ಸಾಧನದಲ್ಲಿ ಧ್ವನಿ ರೆಕಾರ್ಡ್ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಟೈಪ್ ಮಾಡಿ.',
    voiceUploadFailed: 'ರೆಕಾರ್ಡಿಂಗ್ ಬರೆಯಲಾಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    voiceDeviceReady:
      'AI ಸೇವೆ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ಮೈಕ್ ಅನ್ನು ಮತ್ತೆ ಟ್ಯಾಪ್ ಮಾಡಿ, ನಿಮ್ಮ ಫೋನ್ ನಿಮ್ಮ ಮಾತನ್ನು ಬರೆಯುತ್ತದೆ.',
    voiceDeviceTimeout:
      'ಧ್ವನಿಯನ್ನು ಬರೆಯಲು ಹೆಚ್ಚು ಸಮಯ ತೆಗೆದುಕೊಂಡಿತು. ಮೈಕ್ ಅನ್ನು ಮತ್ತೆ ಟ್ಯಾಪ್ ಮಾಡಿ, ನಿಮ್ಮ ಫೋನ್ ನಿಮ್ಮ ಮಾತನ್ನು ಬರೆಯುತ್ತದೆ.',
    voiceDeviceListening: 'ನಿಮ್ಮ ಫೋನ್‌ನಲ್ಲಿ ಕೇಳುತ್ತಿದ್ದೇವೆ…',
    voiceDeviceFailed: 'ನಿಮ್ಮ ಫೋನ್ ಅದನ್ನು ಬರೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಟೈಪ್ ಮಾಡಿ.',
    voiceAutoStop: 'ಅರ್ಥವಾಯಿತು. ನಿಮ್ಮ ಪದಗಳನ್ನು ಬರೆಯಲಾಗುತ್ತಿದೆ…',
    voiceReplaceConfirm: 'ಪಠ್ಯ ಈಗಾಗಲೇ ಇದೆ. ನೀವು ಇದನ್ನು ಬದಲಿಸಿ ಮುಂದುವರಿಯಲು ಬಯಸುತ್ತೀರಾ?',
    inputPageSub: 'ಮೈಕ್ ಟ್ಯಾಪ್ ಮಾಡಿ ಮಾತನಾಡಿ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ. ಸಣ್ಣ ದಿನನಿತ್ಯದ ಪದಗಳು ಸಾಕು.',
    inputPlaceholder:
      'ಉದಾಹರಣೆ: ನನಗೆ 3 ದಿನಗಳಿಂದ ಜ್ವರ ಮತ್ತು ಮೈಕೈ ನೋವು ಇದೆ. ನಾನು ಪ್ರತಿದಿನ ಬೆಳಿಗ್ಗೆ ಬಿಪಿ ಮಾತ್ರೆ ತೆಗೆದುಕೊಳ್ಳುತ್ತೇನೆ...',
    generateBtn: 'ಆರೋಗ್ಯ ಸಾರಾಂಶ ರಚಿಸಿ',
    clearBtn: 'ಅಳಿಸಿ',
    langContinueBtn: 'ಮುಂದುವರಿಸಿ ಮತ್ತು ಸಮಸ್ಯೆ ತಿಳಿಸಿ',
    inputLangNote: 'ಬಹುಭಾಷಾ ಇನ್‌ಪುಟ್ — ನೀವು ಯಾವುದೇ ಭಾಷೆಯಲ್ಲಿ ಮಾತನಾಡಬಹುದು ಅಥವಾ ಟೈಪ್ ಮಾಡಬಹುದು.',
    sampleHeading: 'ಪರೀಕ್ಷೆಗಾಗಿ ಮಾದರಿ ವಿವರಣೆ ಪ್ರಯತ್ನಿಸಿ:',
    sampleText:
      'ನನಗೆ ಕಳೆದ ಮೂರು ದಿನಗಳಿಂದ ಸಂಜೆ ವೇಳೆ ಸಣ್ಣ ಜ್ವರ ಮತ್ತು ತಲೆನೋವು ಬರುತ್ತಿದೆ. ನನಗೆ ಸಕ್ಕರೆ ಕಾಯಿಲೆ ಇದ್ದು ಬೆಳಗಿನ ತಿಂಡಿಯ ನಂತರ ಮಾತ್ರೆ ತೆಗೆದುಕೊಳ್ಳುತ್ತೇನೆ. ನಡೆಯುವಾಗ ತುಂಬಾ ಸುಸ್ತಾಗುತ್ತದೆ.',
    processingTitle: 'ನಿಮ್ಮ ಆರೋಗ್ಯ ಸಾರಾಂಶ ಸಿದ್ಧವಾಗುತ್ತಿದೆ...',
    processingSubtitle:
      'BharatCare AI ನಿಮ್ಮ ವಿವರಗಳನ್ನು ವೈದ್ಯರಿಗೆ ಸ್ಪಷ್ಟವಾಗಿ ಅರ್ಥವಾಗುವಂತೆ ಜೋಡಿಸುತ್ತಿದೆ.',
    disclaimerShort:
      'ವೈದ್ಯರೊಂದಿಗೆ ಸಂವಹನಕ್ಕಾಗಿ ಮಾತ್ರ — ಇದು ವೈದ್ಯಕೀಯ ರೋಗನಿರ್ಣಯವಲ್ಲ.',
    navHome: 'ಮುಖಪುಟ',
    navDescribe: 'ಮಾತನಾಡಿ',
    navProfile: 'ರೋಗಿಗಳು',
    navHistory: 'ಇತಿಹಾಸ',
    navAbout: 'ಸೆಟ್ಟಿಂಗ್ಸ್',
  }
};

/**
 * "Any language" mode: the UI stays in English, but the patient may speak or
 * type in any language, and the AI summary is written in English.
 */
window.VOICECARE_I18N.auto = {
  ...window.VOICECARE_I18N.en,
  langName: 'Multilingual',
  nativeName: 'Multilingual',
  startDescribeTitle: 'Describe Your Health Concern',
  voiceTitle: 'Tap to speak in your own language',
  voiceSub:
    'Multilingual mode — speak or type in any language. The doctor summary is written in English.',
  inputPlaceholder:
    'Speak or type in your own language, for example: fever and body pain for 3 days, taking BP tablets...'
};
