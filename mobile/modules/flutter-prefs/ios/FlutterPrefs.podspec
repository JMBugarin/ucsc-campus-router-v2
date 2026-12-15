Pod::Spec.new do |s|
  s.name           = 'FlutterPrefs'
  s.version        = '1.0.0'
  s.summary        = 'Reads the values the Flutter build of Classmap saved in UserDefaults.'
  s.description    = 'Reads the values the Flutter build of Classmap saved in UserDefaults, for a one-time copy.'
  s.license        = 'MIT'
  s.author         = 'JMBugarin'
  s.homepage       = 'https://github.com/JMBugarin/ucsc-campus-router-v2'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/JMBugarin/ucsc-campus-router-v2.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
