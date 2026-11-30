# ONNX Runtime 1.20.0 Objective-C pod.
#
# Same pod name/version/API as upstream, but the source archive is hosted and
# checksum-pinned by rn-af-identity-ocr because download.onnxruntime.ai no
# longer serves the 1.20.0 archives.
#
# The archive contains the unmodified Objective-C sources from the signed
# onnxruntime 1.20.0 release commit. Provenance and checksums:
# docs/ONNX_RUNTIME.md. Assembled by internal/onnxruntime/assemble.js.
Pod::Spec.new do |s|
  s.name         = 'onnxruntime-objc'
  s.version      = '1.20.0'
  s.summary      = 'ONNX Runtime Objective-C Pod'
  s.description  = 'A pod for the ONNX Runtime Objective-C API (1.20.0, repackaged under rn-af-identity-ocr for a stable CocoaPods source).'
  s.homepage     = 'https://github.com/microsoft/onnxruntime'
  s.license      = { :type => 'MIT', :file => 'LICENSE' }
  s.author       = { 'ONNX Runtime' => 'onnxruntime@microsoft.com' }
  s.source       = {
    :http => 'https://github.com/Ali-Aref/rn-af-identity-ocr/releases/download/ort-1.20.0/pod-archive-onnxruntime-objc-1.20.0.zip',
    :sha256 => '80c8f067c8de31c3b59693fe1d73f8f11f423043d58b10aeca4ebf5b8ac08622',
  }

  s.platforms    = { :ios => '13.0' }
  s.preserve_paths = ['LICENSE', 'ThirdPartyNotices.txt']
  s.default_subspec = 'Core'
  s.static_framework = true

  s.subspec 'Core' do |core|
    core.dependency 'onnxruntime-c', '1.20.0'
    core.requires_arc = true
    core.compiler_flags = ['-std=c++17', '-fobjc-arc-exceptions', '-Wall', '-Wextra', '-Werror']
    core.pod_target_xcconfig = {
      'HEADER_SEARCH_PATHS' => '"${PODS_TARGET_SRCROOT}/objectivec"',
      'OTHER_CPLUSPLUSFLAGS' => '-fvisibility=hidden -fvisibility-inlines-hidden',
    }
    core.public_header_files = [
      'objectivec/include/ort_coreml_execution_provider.h',
      'objectivec/include/ort_custom_op_registration.h',
      'objectivec/include/ort_session.h',
      'objectivec/include/ort_env.h',
      'objectivec/include/onnxruntime.h',
      'objectivec/include/ort_enums.h',
      'objectivec/include/ort_value.h',
      'objectivec/include/ort_xnnpack_execution_provider.h',
    ]
    core.source_files = [
      'objectivec/include/ort_env.h',
      'objectivec/error_utils.mm',
      'objectivec/ort_session.mm',
      'objectivec/include/ort_custom_op_registration.h',
      'objectivec/include/ort_session.h',
      'objectivec/ort_coreml_execution_provider.mm',
      'objectivec/ort_env.mm',
      'objectivec/cxx_utils.mm',
      'objectivec/ort_env_internal.h',
      'objectivec/include/ort_xnnpack_execution_provider.h',
      'objectivec/include/ort_coreml_execution_provider.h',
      'objectivec/ort_enums_internal.h',
      'objectivec/ort_value_internal.h',
      'objectivec/include/onnxruntime.h',
      'objectivec/cxx_utils.h',
      'objectivec/include/ort_enums.h',
      'objectivec/ort_session_internal.h',
      'objectivec/assert_arc_enabled.mm',
      'objectivec/cxx_api.h',
      'objectivec/ort_xnnpack_execution_provider.mm',
      'objectivec/ort_value.mm',
      'objectivec/error_utils.h',
      'objectivec/ort_enums.mm',
      'objectivec/include/ort_value.h',
    ]
  end
end
