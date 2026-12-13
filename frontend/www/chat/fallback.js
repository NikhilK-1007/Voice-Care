/**
 * VoiceCare Help & Support — Prebuilt FAQ Responder (Instant & Offline-Safe)
 *
 * Shows verified answers for first-time-user questions instantly when tapped.
 * Keeps medical/emergency safety guards active. Bug reporting is disabled for now.
 */

window.VOICECARE_CHAT_FALLBACK = (() => {
  const FAQ_ITEMS = [
    {
      id: 'how-to-use',
      question: 'How do I use VoiceCare?',
      answer:
        'Here is the quick 4-step flow:\n- **1. Start:** Continue in **Guest Mode** or sign in with Email / Google.\n- **2. Add a patient:** Open **Patients** and add the patient\'s details (name, age, gender, allergies).\n- **3. Record or type:** Go to **Record**, tap the mic, and capture the patient\'s complaint in their own language.\n- **4. Review & share:** Tap **Generate Summary**, check or edit the English 8-section summary, and tap **Share PDF**.',
      keywords: ['use', 'start', 'begin', 'guide', 'tutorial', 'walkthrough', 'flow', 'work', 'works', 'first', 'new', 'kaise', 'istemal', 'chalaye']
    },
    {
      id: 'app-features',
      question: 'What features does VoiceCare have?',
      answer:
        'VoiceCare includes:\n- **In-app voice recording** in any Indian language (including Hinglish & Kanglish)\n- **English 8-section summary** plus separate AI suggestions of symptoms to ask about\n- **Follow-up chat** to ask extra questions in the patient\'s language with read-aloud\n- **Edit & Confirm** gate before sharing\n- **Offline PDF export** and native Android Share sheet\n- **Patient records, History & Doctor View** with symptom tabs and review queue\n- **Privacy & Security**: audio is not saved on the server, and patient cards stay on your phone',
      keywords: ['feature', 'features', 'what', 'does', 'include', 'capability', 'capabilities', 'about', 'overview', 'options', 'kya', 'hai']
    },
    {
      id: 'record-patient',
      question: 'How do I record a patient?',
      answer:
        "Open **Record** and tap the big microphone. Speak normally in the patient's own words. The recording stops by itself after a short pause, or you can tap the mic again. You can also type the complaint. Then tap **Generate Summary**.",
      keywords: ['record', 'mic', 'microphone', 'speak', 'voice', 'audio', 'patient', 'stop', 'recording', 'awaz', 'bolna']
    },
    {
      id: 'supported-languages',
      question: 'Which languages are supported?',
      answer:
        'The app menu is in English, हिन्दी and ಕನ್ನಡ. A patient can speak or type in any Indian language, including mixed speech such as Hinglish or Kanglish. The doctor always gets the summary in English.',
      keywords: ['language', 'languages', 'hindi', 'kannada', 'hinglish', 'kanglish', 'tamil', 'telugu', 'english', 'script', 'bhasha', 'translate']
    },
    {
      id: 'edit-summary',
      question: 'How do I edit a summary?',
      answer:
        'On the summary screen, tap **Edit summary**. Change any section, then tap **Save changes**. The **Original words** tab always keeps what the patient actually said. If the text is wrong, go back and tap **Regenerate**.',
      keywords: ['edit', 'summary', 'change', 'correct', 'regenerate', 'original', 'save', 'update', 'badalna']
    },
    {
      id: 'share-pdf',
      question: 'How do I share a summary with a doctor?',
      answer:
        "Open the saved visit, then tap **Share PDF**. The app makes a clean PDF and opens the phone's share sheet, so you can send it on WhatsApp, email or save it to Files.",
      keywords: ['share', 'pdf', 'doctor', 'whatsapp', 'email', 'export', 'files', 'send', 'bhejna', 'download']
    },
    {
      id: 'data-privacy',
      question: 'Is my patient data private?',
      answer:
        'The recording is sent over HTTPS and the audio is not kept on the server. Visits stay on this phone. They go to the cloud only when you sign in with an account. Prescriptions and photos stay on this phone. VoiceCare never diagnoses and never prescribes.',
      keywords: ['privacy', 'private', 'data', 'security', 'cloud', 'https', 'delete', 'safe', 'audio', 'dpdp', 'surakshit']
    },
    {
      id: 'offline-mode',
      question: 'Does it work offline?',
      answer:
        'You can still type or record, and your words are saved as a draft. The AI summary needs the internet. Words already spoken aloud are cached on the phone, so **Read aloud** still works with no network. A saved visit that could not reach the cloud uploads by itself when the network returns.',
      keywords: ['offline', 'internet', 'network', 'wifi', 'draft', 'aloud', 'sync', 'cache', 'connection', 'net']
    }
  ];

  const HINGLISH_RE =
    /\b(kya|kaise|nahi|nhi|hai|hain|mera|meri|mere|karna|karo|raha|rahi|ho|mein|ko|se|ka|ki|bhi|madad|chahiye|batao|bata|chal|dawa|bimari|dard|saans|awaz|bhasha|band|khol|khul|gaya|gayi|pata|samajh|istemal|chalaye)\b/i;

  const EMERGENCY_RE =
    /\b(chest pain|can'?t breathe|cannot breathe|shortness of breath|difficulty breathing|trouble breathing|unconscious|fainted|heavy bleeding|stroke|seizure|heart attack|suicide|kill myself|self[- ]harm|overdose|choking|seene mein dard|saans nahi|behosh|khoon bah raha)\b/i;

  const MEDICAL_RE =
    /\b(diagnose|diagnosis|what disease|what illness|which medicine|medicine for|tablet for|dosage|dose|prescribe|prescription for|treatment for|how to cure|cure for|do i have|symptoms mean|fever for|cough for|headache|stomach pain|diabetes|blood pressure|infection|dawa|dawai|ilaj|bimari|bukhar|khansi|sir dard|pet dard)\b/i;

  const STOP_WORDS = new Set([
    'the', 'is', 'are', 'was', 'were', 'how', 'can', 'does', 'do', 'you', 'your',
    'for', 'and', 'with', 'this', 'that', 'from', 'have', 'has', 'will', 'would',
    'could', 'app', 'voicecare', 'voice', 'care', 'please', 'help', 'tell', 'me', 'so', 'to', 'it'
  ]);

  function tokenize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\u0900-\u097f\u0c80-\u0cff\s]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
  }

  function findByQuestion(query) {
    const target = String(query || '').trim().toLowerCase();
    return FAQ_ITEMS.find((item) => item.question.toLowerCase() === target) || null;
  }

  function matchFaq(query) {
    const exact = findByQuestion(query);
    if (exact) return exact;

    const tokens = tokenize(query).filter((t) => !STOP_WORDS.has(t));
    if (!tokens.length) return null;

    let best = null;
    let bestScore = 0;

    for (const item of FAQ_ITEMS) {
      const hayQ = tokenize(item.question);
      const hayA = tokenize(item.answer);
      let score = 0;
      for (const token of tokens) {
        if (item.keywords.some((k) => k === token || (token.length >= 4 && k.includes(token)))) {
          score += 5;
        } else if (hayQ.includes(token)) {
          score += 3;
        } else if (hayA.includes(token)) {
          score += 1;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return bestScore >= 3 ? best : null;
  }

  function respond(message) {
    const text = String(message || '').trim();
    const hinglish = HINGLISH_RE.test(text);

    if (EMERGENCY_RE.test(text)) {
      return {
        text: hinglish
          ? 'Yeh emergency ho sakti hai. Kripya turant emergency services (**108** ya **112**) ko call karein ya nazdeeki hospital jayein. Main medical diagnosis ya ilaj nahi de sakta.'
          : 'This may be a medical emergency. Please contact emergency services immediately (**108** or **112**) or go to the nearest hospital. I cannot diagnose or give treatment advice.'
      };
    }

    if (MEDICAL_RE.test(text)) {
      return {
        text: hinglish
          ? 'Main diagnosis ya dawai/ilaj ki salah nahi de sakta. Kripya kisi qualified doctor ya healthcare professional se milein. Agar emergency ho toh turant **108** ya **112** par call karein.'
          : "I can't diagnose conditions or give treatment or medicine advice. Please consult a qualified healthcare professional. If this is an emergency, contact emergency services (**108** or **112**) immediately."
      };
    }

    const faq = matchFaq(text);
    if (faq) {
      return {
        text: hinglish ? `**${faq.question}**\n${faq.answer}` : faq.answer
      };
    }

    return {
      text: hinglish
        ? 'Is sawal ka jawab abhi prebuilt FAQs mein nahi hai. Neeche diye gaye buttons mein se koi ek sawal chunein.'
        : 'I could not find an exact match in the VoiceCare FAQs. Tap any of the common questions below to see the answer.'
    };
  }

  return { FAQ_ITEMS, findByQuestion, matchFaq, respond };
})();
