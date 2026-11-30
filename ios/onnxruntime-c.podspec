# ONNX Runtime 1.20.0 C/C++ pod.
#
# Upstream's CocoaPods trunk spec points at download.onnxruntime.ai, whose TLS
# certificate no longer matches the hostname and whose 1.20.0 archives now
# return HTTP 404. This spec keeps the same pod name, version, headers and
# xcframework, but fetches a byte-pinned archive hosted by rn-af-identity-ocr.
#
# Provenance, build settings and checksums: docs/ONNX_RUNTIME.md.
# Archive contents are assembled by internal/onnxruntime/assemble.js from the
# Microsoft-signed Microsoft.ML.OnnxRuntime 1.20.0 NuGet package; the
# onnxruntime.xcframework and Headers directories are unchanged.
Pod::Spec.new do |s|
  s.name         = 'onnxruntime-c'
  s.version      = '1.20.0'
  s.authors      = { 'ONNX Runtime' => 'onnxruntime@microsoft.com' }
  s.license      = { :type => 'MIT', :file => 'LICENSE' }
  s.homepage     = 'https://github.com/microsoft/onnxruntime'
  s.summary      = 'ONNX Runtime C/C++ Pod'
  s.description  = 'A pod for the ONNX Runtime C/C++ library (1.20.0, repackaged under rn-af-identity-ocr for a stable CocoaPods source).'
  s.source       = {
    :http => 'https://github.com/Ali-Aref/rn-af-identity-ocr/releases/download/ort-1.20.0/pod-archive-onnxruntime-c-1.20.0.zip',
    :sha256 => 'e32bcdd6d357be3553890112cd05cc21e9d48daa82101750092e9343b5a9893c',
  }

  # The repackaged xcframework contains iOS device and simulator slices
  # (arm64; arm64 + x86_64). It intentionally omits a macOS slice.
  s.platforms     = { :ios => '13.0' }
  s.static_framework = true
  s.vendored_frameworks = 'onnxruntime.xcframework'
  s.weak_framework = ['CoreML']
  s.source_files  = 'Headers/*.h'
  s.preserve_paths = ['LICENSE', 'ThirdPartyNotices.txt']
  s.library       = 'c++'
  s.pod_target_xcconfig = {
    'OTHER_CPLUSPLUSFLAGS' => '-fvisibility=hidden -fvisibility-inlines-hidden',
  }
end
