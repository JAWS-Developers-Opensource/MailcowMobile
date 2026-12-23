/* global jest */
// Native modules without a Jest implementation of their own.
jest.mock('react-native-tcp-socket', () => ({ __esModule: true, default: { connectTLS: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
