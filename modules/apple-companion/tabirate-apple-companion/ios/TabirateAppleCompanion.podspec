Pod::Spec.new do |s|
  s.name           = 'TabirateAppleCompanion'
  s.version        = '1.0.0'
  s.summary        = 'ウィジェットと Apple Watch への橋渡し（ローカル Expo Module）'
  s.description    = 'ウィジェットの読み直しと、WatchConnectivity（控えを送る・操作を App Group の ops/ に置く）だけを行う。通信しない'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WatchConnectivity', 'WidgetKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
