/** native の通知（Swift の `send`）。`session` は `start` に渡した番号 */
export type NativeSpeechEvent =
  | { session: number; type: 'result'; transcript: string; isFinal: boolean }
  | { session: number; type: 'error'; error: string; detail?: string }
  | { session: number; type: 'end' };

export type NativeSpeechEvents = {
  onTabirateOnDeviceSpeech: (event: NativeSpeechEvent) => void;
};

/** 入口（`src/lib/ai/ai-voice-recognition.ts`）が受ける形。翻訳タブの `expo-speech-recognition` の通知のうち、入口が読む欄だけ */
export type SpeechEventMap = {
  result: { isFinal: boolean; results: { transcript: string }[] };
  error: { error: string };
  end: null;
};
