require 'json'
package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))
Pod::Spec.new do |s|
  s.name = 'OpenLocation'
  s.version = package['version']
  s.summary = package['description']
  s.license = { :type => 'MIT', :file => '../LICENSE' }
  s.author = 'HasanGokce'
  s.homepage = 'https://github.com/HasanGokce/react-native-locoray'
  s.source = { :git => 'https://github.com/HasanGokce/react-native-locoray.git', :tag => "v#{s.version}" }
  s.platforms = { :ios => '16.0' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.{swift,h,m,mm}'
  s.frameworks = 'CoreLocation', 'UserNotifications'
  s.libraries = 'sqlite3'
end
