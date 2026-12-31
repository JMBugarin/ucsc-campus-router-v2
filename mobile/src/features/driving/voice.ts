import * as Speech from 'expo-speech';

import type { Voice } from './driving';

/** Speaks over music, which gets quiet for a moment. A new sentence ends the one before. */
export const phoneVoice: Voice = {
  say: (text) => {
    void Speech.stop();
    Speech.speak(text, { language: 'en-US', useApplicationAudioSession: false });
  },
  hush: () => void Speech.stop(),
};
