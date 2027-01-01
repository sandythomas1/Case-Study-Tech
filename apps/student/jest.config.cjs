// Two projects share one `npm test` run:
// - native: the route and logic tests, rendered with React Native Testing Library (iOS preset).
// - web: the shared components rendered by react-native-web into jsdom, checked with axe-core
//   and keyboard tests. Only files under tests/web/ run here.
// The globs are relative (no <rootDir>) because Jest keeps a backslash before a dot-folder on
// Windows, so a <rootDir> glob matches nothing when the checkout sits under a folder like `.claude`.
module.exports = {
  // The first test to render the app's routes also compiles all of them. With a cold cache, as after
  // `npm ci`, that took 8 to 9 seconds, over the default limit of 5 (#269).
  testTimeout: 20000,
  projects: [
    {
      displayName: 'native',
      preset: 'jest-expo',
      testMatch: ['**/tests/**/*.test.[jt]s?(x)'],
      testPathIgnorePatterns: ['/node_modules/', '/tests/web/'],
    },
    {
      displayName: 'web',
      preset: 'jest-expo/web',
      testMatch: ['**/tests/web/**/*.test.[jt]s?(x)'],
      testPathIgnorePatterns: ['/node_modules/'],
      // react-native-svg's web build asks for an asset registry that React Native 0.88 no longer
      // ships. Expo's Metro resolver sends it to react-native-web's registry (until SDK 59); this
      // does the same for Jest. jest-expo's own mappings still apply.
      moduleNameMapper: {
        '^@react-native/assets-registry/registry(\\.js)?$': 'react-native-web/asset-registry',
      },
    },
  ],
};
