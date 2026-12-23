Pod::Spec.new do |s|
  s.name = 'GenticVoiceTranscription'
  s.version = '1.0.0'
  s.summary = 'Local recording conversion for Gentic dictation.'
  s.author = 'Gentic Tools'
  s.homepage = 'https://gentic.com'
  s.platform = :ios, '18.0'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.frameworks = 'AudioToolbox'
end
