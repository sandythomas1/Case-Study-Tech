import js from '@eslint/js';
import ts from 'typescript-eslint';

// expo-network's getIpAddressAsync asks a third-party service (ipify) for the address on the web,
// which would send every student's IP address to it. The app only needs whether it is online.
const noIpLookup =
  "Don't read the device's IP address: on the web expo-network asks a third-party service for it. Use getNetworkStateAsync.";
const ipLookup = 'getIpAddressAsync';

export default ts.config(
  { ignores: ['node_modules/**', 'dist/**', '.expo/**', 'coverage/**', 'android/**', 'ios/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    languageOptions: {
      globals: {
        // Jest and CommonJS configuration files
        describe: 'readonly',
        it: 'readonly',
        expect: 'readonly',
        jest: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        __dirname: 'readonly',
        module: 'readonly',
        require: 'readonly',
        // React Native and web runtime
        __DEV__: 'readonly',
        process: 'readonly',
        window: 'readonly',
        document: 'readonly',
        fetch: 'readonly',
        atob: 'readonly',
        performance: 'readonly',
        setImmediate: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
        URL: 'readonly',
        AbortSignal: 'readonly',
        HTMLElement: 'readonly',
        HTMLDivElement: 'readonly',
        HTMLScriptElement: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-restricted-imports': ['error', { paths: [{ name: 'expo-network', importNames: [ipLookup], message: noIpLookup }] }],
      // The same call reached another way: Network.getIpAddressAsync, Network['getIpAddressAsync'],
      // or destructured from the module.
      'no-restricted-syntax': [
        'error',
        { selector: `MemberExpression[property.name='${ipLookup}']`, message: noIpLookup },
        { selector: `MemberExpression[property.value='${ipLookup}']`, message: noIpLookup },
        { selector: `ObjectPattern > Property[key.name='${ipLookup}']`, message: noIpLookup },
      ],
    },
  },
  // The speech bench (#20) must never log what it measures (L3).
  { files: ['src/bench/**'], rules: { 'no-console': 'error' } },
);
