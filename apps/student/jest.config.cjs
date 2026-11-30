// Two projects share one `npm test` run:
// - native: the route and logic tests, rendered with React Native Testing Library (iOS preset).
// - web: the shared components rendered by react-native-web into jsdom, checked with axe-core
//   and keyboard tests. Only files under tests/web/ run here.
// The globs are relative (no <rootDir>) because Jest keeps a backslash before a dot-folder on
// Windows, so a <rootDir> glob matches nothing when the checkout sits under a folder like `.claude`.
module.exports = {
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
    },
  ],
};
