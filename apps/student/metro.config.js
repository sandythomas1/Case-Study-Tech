/* eslint-disable @typescript-eslint/no-require-imports */
// Expo's default Metro configuration, plus two read-only folders outside the app: report contract v1's
// and v2's synthetic fixtures (report/fixtures/v1 and v2). Only the report screen's fixture preview
// (src/report/preview.ts) imports them, and only a development or EXPO_PUBLIC_REPORT_PREVIEW=1 build
// includes that file (src/report/build.ts). A deploy build bundles none of them.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [
  ...(config.watchFolders ?? []),
  path.resolve(__dirname, '../../report/fixtures/v1'),
  path.resolve(__dirname, '../../report/fixtures/v2'),
];

module.exports = config;
