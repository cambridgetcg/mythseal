// Web default account transport seam (PLATFORM-AUTH-DESIGN-2026-12.md §7.1).
// --target web ships this file unchanged (cookie auth, 0 B native transport in web bundle).
// --target native excludes it and swaps imports to account-offline.mjs (offline guest).
// --target ios replaces it at build time with build-config.mjs + account-native-transport.mjs.

export const ACCOUNTS_CONFIG = Object.freeze({
  target: 'web',
  accounts: 'cookie',
  apiOrigin: null,
  clientVersion: null,
});

export function createAccountTransport() {
  return null;
}
