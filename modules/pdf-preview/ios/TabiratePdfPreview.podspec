Pod::Spec.new do |s|
  s.name           = 'TabiratePdfPreview'
  s.version        = '1.0.0'
  s.summary        = '添付の PDF をアプリの中で見るローカル Expo Module'
  s.description    = 'iOS の Quick Look（QLPreviewController）を全画面で出すだけ。編集・通信・保存の道を持たない'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'QuickLook', 'UIKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
