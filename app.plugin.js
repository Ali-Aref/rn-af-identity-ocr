/**
 * Registers the checksum-pinned ONNX Runtime 1.20.0 podspecs shipped in this
 * package. CocoaPods' public trunk still points onnxruntime-c/objc at
 * download.onnxruntime.ai, which no longer serves 1.20.0, so the Podfile must
 * use the local specs instead. Using :podspec also makes CocoaPods verify the
 * SHA-256 of each release archive.
 *
 * Merge is idempotent: re-running prebuild replaces the generated block, it
 * does not append another one.
 */
const { createRunOncePlugin, withPodfile, CodeGenerator, WarningAggregator } = require('expo/config-plugins');

const pkg = require('./package.json');

const TAG = 'rn-af-identity-ocr-onnxruntime';
const ANCHORS = [/use_expo_modules!/, /use_native_modules!/, /target ['"].*['"] do/];

// Fallback for monorepos/autolinked modules where the package is not in
// node_modules (the example app uses autolinking.nativeModulesDir).
const packageDir = __dirname.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

function snippet() {
  return [
    '# Pinned ONNX Runtime 1.20.0 podspecs shipped with rn-af-identity-ocr.',
    '# :podspec makes CocoaPods use our SHA-256-pinned release archives instead',
    '# of the broken download.onnxruntime.ai sources.',
    'rn_af_identity_ocr_dir = `node --print "require.resolve(\'rn-af-identity-ocr/package.json\')" 2>/dev/null`.strip',
    'rn_af_identity_ocr_dir = File.dirname(rn_af_identity_ocr_dir) unless rn_af_identity_ocr_dir.empty?',
    `unless File.exist?(File.join(rn_af_identity_ocr_dir, 'expo-module.config.json'))`,
    `  rn_af_identity_ocr_dir = '${packageDir}'`,
    'end',
    "pod 'onnxruntime-c', :podspec => File.join(rn_af_identity_ocr_dir, 'ios', 'onnxruntime-c.podspec')",
    "pod 'onnxruntime-objc', :podspec => File.join(rn_af_identity_ocr_dir, 'ios', 'onnxruntime-objc.podspec')",
  ].join('\n');
}

function withOnnxRuntimePods(config) {
  return withPodfile(config, (config) => {
    const podfile = config.modResults;
    const body = snippet();

    for (const anchor of ANCHORS) {
      try {
        podfile.contents = CodeGenerator.mergeContents({
          src: podfile.contents,
          newSrc: body,
          tag: TAG,
          anchor,
          offset: 1,
          comment: '#',
        }).contents;
        return config;
      } catch (error) {
        if (error.code !== 'ERR_NO_MATCH') throw error;
      }
    }

    WarningAggregator.addWarningIOS(
      'rn-af-identity-ocr',
      'Could not find use_expo_modules!, use_native_modules! or a target block in the Podfile. Add the two :podspec lines from app.plugin.js manually.'
    );
    return config;
  });
}

module.exports = createRunOncePlugin(withOnnxRuntimePods, pkg.name, pkg.version);
