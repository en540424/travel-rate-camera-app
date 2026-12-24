Pod::Spec.new do |s|
  s.name           = 'TabirateOnDeviceSpeech'
  s.version        = '1.0.0'
  s.summary        = '会話の翻訳の「端末の中だけの音声認識」のローカル Expo Module'
  s.description    = 'SFSpeechRecognizer を requiresOnDeviceRecognition = true だけで動かす。サーバーの認識・音声の保存・通信の道を持たない'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Speech', 'AVFoundation'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
