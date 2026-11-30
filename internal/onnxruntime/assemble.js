#!/usr/bin/env node
'use strict';

/**
 * Assemble the two CocoaPods archives that replace the dead
 * download.onnxruntime.ai URLs for ONNX Runtime 1.20.0.
 *
 * Sources are pinned in ort-1.20.0.json:
 *  - the iOS xcframework comes unchanged from the Microsoft-signed NuGet package
 *  - the Objective-C sources come unchanged from the signed 1.20.0 release commit
 *
 * Output zips are deterministic (sorted entries, fixed timestamps, no extra
 * fields) so re-running this script with the same Node/zlib reproduces the
 * SHA-256 values written into the podspecs.
 *
 * Usage:
 *   node internal/onnxruntime/assemble.js [--nuget <nupkg>] [--ort-src <dir>] [--update]
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const zlib = require('zlib');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..');
const MANIFEST_PATH = path.join(HERE, 'ort-1.20.0.json');
const CACHE_DIR = path.join(HERE, '.cache');
const BUILD_DIR = path.join(HERE, '.build');
const DIST_DIR = path.join(HERE, 'dist');
const RELEASE_TAG = 'ort-1.20.0';
const RELEASE_BASE = `https://github.com/Ali-Aref/rn-af-identity-ocr/releases/download/${RELEASE_TAG}`;
const SOURCE_MIRRORS = ['rclenzi/onnxruntime', 'klin-amd/onnxruntime'];

const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
const UPDATE = args.includes('--update');
const NUGET_OVERRIDE = argValue('--nuget');
const ORT_SRC_OVERRIDE = argValue('--ort-src');

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const upstream = manifest.upstream;

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function sha256File(file) {
  return sha256(fs.readFileSync(file));
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function assertHash(label, buffer, expected) {
  const actual = sha256(buffer);
  if (actual !== expected) {
    fail(`${label} checksum mismatch\n  expected ${expected}\n  actual   ${actual}`);
  }
  return actual;
}

async function download(url, destination, expectedSha256, label) {
  if (fs.existsSync(destination) && sha256File(destination) === expectedSha256) {
    console.log(`cached   ${label}`);
    return;
  }
  console.log(`download ${label}\n         ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) fail(`${label}: HTTP ${response.status} for ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  assertHash(label, buffer, expectedSha256);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, buffer);
}

async function sourceFile(relativePath, expectedSha256) {
  if (ORT_SRC_OVERRIDE) {
    const file = path.join(ORT_SRC_OVERRIDE, relativePath);
    if (!fs.existsSync(file)) fail(`missing ${relativePath} under ${ORT_SRC_OVERRIDE}`);
    assertHash(relativePath, fs.readFileSync(file), expectedSha256);
    return fs.readFileSync(file);
  }

  let lastError;
  for (const repo of SOURCE_MIRRORS) {
    const url = `https://raw.githubusercontent.com/${repo}/${upstream.sourceRevision}/${relativePath}`;
    try {
      const response = await fetch(url, { redirect: 'follow' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      assertHash(relativePath, buffer, expectedSha256);
      return buffer;
    } catch (error) {
      lastError = `${repo}: ${error.message}`;
    }
  }
  fail(`${relativePath}: ${lastError}`);
}

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 });
  if (result.status !== 0) {
    fail(`${command} ${commandArgs.join(' ')} failed:\n${result.stderr?.toString() || ''}`);
  }
  return result.stdout;
}

function copyTree(source, destination) {
  fs.cpSync(source, destination, {
    recursive: true,
    dereference: false,
    verbatimSymlinks: true,
    force: true,
  });
}

function walk(root, relative = '') {
  const entries = [];
  const current = path.join(root, relative);
  for (const name of fs.readdirSync(current).sort()) {
    const relPath = relative ? `${relative}/${name}` : name;
    const absolute = path.join(root, relPath);
    const stat = fs.lstatSync(absolute);
    if (stat.isSymbolicLink()) {
      entries.push({ path: relPath, symlink: fs.readlinkSync(absolute) });
    } else if (stat.isDirectory()) {
      entries.push(...walk(root, relPath));
    } else if (stat.isFile()) {
      entries.push({ path: relPath, data: fs.readFileSync(absolute) });
    }
  }
  return entries;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

// Deterministic ZIP: sorted entries, fixed 1980-01-01 timestamp, no extra
// fields, Unix modes. Symlinks are stored as S_IFLNK entries.
function writeZip(root, destination) {
  const entries = walk(root);
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    const payload = entry.symlink === undefined ? entry.data : Buffer.from(entry.symlink);
    const deflated = zlib.deflateRawSync(payload, { level: 9, memLevel: 9 });
    const stored = deflated.length >= payload.length;
    const body = stored ? payload : deflated;
    const method = stored ? 0 : 8;
    const crc = crc32(payload);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0x0021, 12); // date: 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(payload.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // Unix, zip 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(payload.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(((entry.symlink === undefined ? 0o100644 : 0o120777) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += local.length + name.length + body.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, Buffer.concat([...localParts, centralDirectory, end]));
  return { sha256: sha256File(destination), size: fs.statSync(destination).size };
}

async function getNugetPackage() {
  const destination = NUGET_OVERRIDE
    ? path.resolve(NUGET_OVERRIDE)
    : path.join(CACHE_DIR, 'microsoft.ml.onnxruntime.1.20.0.nupkg');
  if (NUGET_OVERRIDE) {
    const buffer = fs.readFileSync(destination);
    assertHash('NuGet package', buffer, upstream.nugetPackage.sha256);
  } else {
    await download(upstream.nugetPackage.url, destination, upstream.nugetPackage.sha256, 'NuGet package');
  }
  return destination;
}

async function main() {
  console.log(`ONNX Runtime ${upstream.version} pod archive assembly`);
  console.log(`source revision ${upstream.sourceRevision}\n`);

  fs.rmSync(BUILD_DIR, { recursive: true, force: true });
  fs.mkdirSync(BUILD_DIR, { recursive: true });

  const nupkg = await getNugetPackage();
  const innerZip = path.join(BUILD_DIR, 'onnxruntime.xcframework.zip');
  fs.writeFileSync(innerZip, run('unzip', ['-p', nupkg, upstream.iosXcframeworkZip.pathInNugetPackage]));
  assertHash('iOS xcframework zip', fs.readFileSync(innerZip), upstream.iosXcframeworkZip.sha256);

  const xcframeworkDir = path.join(BUILD_DIR, 'xcframework');
  run('unzip', ['-q', innerZip, '-d', xcframeworkDir]);

  const licenseBuffer = await sourceFile('LICENSE', upstream.license.sha256);
  const thirdPartyNotices = run('unzip', ['-p', nupkg, upstream.thirdPartyNotices.pathInNugetPackage]);
  assertHash('ThirdPartyNotices.txt', thirdPartyNotices, upstream.thirdPartyNotices.sha256);

  // --- onnxruntime-c -------------------------------------------------------
  const cRoot = path.join(BUILD_DIR, 'c');
  fs.mkdirSync(cRoot, { recursive: true });
  copyTree(
    path.join(xcframeworkDir, 'onnxruntime.xcframework'),
    path.join(cRoot, 'onnxruntime.xcframework')
  );
  copyTree(
    path.join(xcframeworkDir, 'onnxruntime.xcframework', 'ios-arm64', 'onnxruntime.framework', 'Headers'),
    path.join(cRoot, 'Headers')
  );
  fs.writeFileSync(path.join(cRoot, 'LICENSE'), licenseBuffer);
  fs.writeFileSync(path.join(cRoot, 'ThirdPartyNotices.txt'), thirdPartyNotices);

  // --- onnxruntime-objc ----------------------------------------------------
  const objcRoot = path.join(BUILD_DIR, 'objc');
  for (const [relativePath, expected] of Object.entries(manifest.objcSourceFiles)) {
    const destination = path.join(objcRoot, relativePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, await sourceFile(relativePath, expected));
  }
  fs.writeFileSync(path.join(objcRoot, 'LICENSE'), licenseBuffer);
  fs.writeFileSync(path.join(objcRoot, 'ThirdPartyNotices.txt'), thirdPartyNotices);

  // --- archives ------------------------------------------------------------
  const outputs = {
    'pod-archive-onnxruntime-c-1.20.0.zip': writeZip(
      cRoot,
      path.join(DIST_DIR, 'pod-archive-onnxruntime-c-1.20.0.zip')
    ),
    'pod-archive-onnxruntime-objc-1.20.0.zip': writeZip(
      objcRoot,
      path.join(DIST_DIR, 'pod-archive-onnxruntime-objc-1.20.0.zip')
    ),
  };

  const specs = [
    ['ios/onnxruntime-c.podspec', 'pod-archive-onnxruntime-c-1.20.0.zip'],
    ['ios/onnxruntime-objc.podspec', 'pod-archive-onnxruntime-objc-1.20.0.zip'],
  ];

  let changed = false;
  for (const [name, result] of Object.entries(outputs)) {
    const pinned = manifest.outputs[name];
    if (pinned) {
      if (pinned.sha256 !== result.sha256 || pinned.size !== result.size) {
        if (!UPDATE) {
          fail(
            `${name} is not reproducible\n  pinned ${pinned.sha256} (${pinned.size} bytes)\n` +
              `  built  ${result.sha256} (${result.size} bytes)\n` +
              'Re-run with --update only if the inputs or the zip writer intentionally changed.'
          );
        }
        manifest.outputs[name] = result;
        changed = true;
      }
    } else {
      manifest.outputs[name] = result;
      changed = true;
    }
    console.log(`\n${name}`);
    console.log(`  sha256 ${result.sha256}`);
    console.log(`  size   ${result.size}`);
    console.log(`  url    ${RELEASE_BASE}/${name}`);
  }

  if (changed) {
    fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`\nupdated ${path.relative(ROOT, MANIFEST_PATH)}`);
  } else {
    console.log('\nall archive checksums match the pinned manifest');
  }

  if (UPDATE) {
    for (const [specPath, archive] of specs) {
      const file = path.join(ROOT, specPath);
      const text = fs.readFileSync(file, 'utf8');
      fs.writeFileSync(
        file,
        text.replace(/(:sha256\s*=>\s*')[0-9a-f]{64}(')/, `$1${manifest.outputs[archive].sha256}$2`)
      );
    }
    console.log('synced podspec checksums with the manifest');
  }

  // Keep the shipped podspecs in lockstep with the manifest.
  for (const [specPath, archive] of specs) {
    const text = fs.readFileSync(path.join(ROOT, specPath), 'utf8');
    if (!text.includes(`${RELEASE_BASE}/${archive}`)) fail(`${specPath} does not use ${archive}`);
    if (!text.includes(manifest.outputs[archive].sha256)) fail(`${specPath} does not pin the ${archive} checksum`);
  }
  const objcSpec = fs.readFileSync(path.join(ROOT, 'ios/onnxruntime-objc.podspec'), 'utf8');
  for (const file of Object.keys(manifest.objcSourceFiles)) {
    if (!objcSpec.includes(`'${file}'`)) fail(`ios/onnxruntime-objc.podspec is missing ${file}`);
  }
  console.log('podspec URLs and checksums match the manifest');
}

main().catch((error) => fail(error.stack || error.message));
