import { NativeModule, registerWebModule } from 'expo';

import type { NativeSpeechEvents } from './TabirateOnDeviceSpeech.types';

// 端末の中の音声認識は web に無い。入口（src/lib/ai/ai-voice-recognition.ts）は iOS でだけ呼ぶ。
class TabirateOnDeviceSpeechModule extends NativeModule<NativeSpeechEvents> {
  async canRecognizeOnDevice(_locale: string): Promise<boolean> {
    return false;
  }

  start(_session: number, _locale: string): void {
    throw new Error('TabirateOnDeviceSpeech is not supported on web.');
  }

  stop(_session: number): void {}

  abort(_session: number): void {}

  releaseAudioSession(): void {}
}

export default registerWebModule(TabirateOnDeviceSpeechModule, 'TabirateOnDeviceSpeechModule');
