/** The inert account seam of the store builds, which are offline guest builds: account-client.mjs's
 * methods, with no request, storage, timer or callback, and state that reads as "no cloud". The
 * native build (tools/build.mjs --target native) swaps it in for account-client.mjs and
 * account-ui.mjs; the last three exports are their names. Why: docs/IOS-FIRST-FLIGHT.md rows 3-4. */

export const OFFLINE_ACCOUNT_STATE = Object.freeze({
  account: null, initialized: true, backendAvailable: false, emailEnabled: false,
  platform: 'native', clientVersion: null,
  busy: null, error: '', status: '', emailDraft: '', tokenDraft: '', codeSent: false,
  backup: null, revision: 0, cloudLoaded: false, conflict: false,
  confirmation: null, localChanged: false,
  journeyVersion: 1, journeyVersions: [1], backupVersion: 1, writeRevision: 0,
  formatsWithData: [], newerFormat: false, upgradeRequired: false, minClient: null,
  recommendedClient: null, clientUpdate: Object.freeze({ level: 'none', targetVersion: null }), updateDismissedVersion: null,
  sessions: null, shelf: null, shelfUsed: 0, shelfMax: 8388608,
  stepUpRequired: false, stepUpCodeSent: false, stepUpDraft: '',
  pendingDeletionId: null, deletedReceipt: null, eraseLocalOnDelete: false,
  accountFeatures: null, olderBackups: Object.freeze([]), chooser: null, deletionInDoubt: false,
});

/** account-client.mjs's controller surface, inert. Actions resolve false: nothing happened. */
export function createOfflineAccount() {
  const nothing = async () => false;
  return {
    getState: () => ({ ...OFFLINE_ACCOUNT_STATE, journeyVersions: [...OFFLINE_ACCOUNT_STATE.journeyVersions], formatsWithData: [], olderBackups: [], clientUpdate: { ...OFFLINE_ACCOUNT_STATE.clientUpdate } }),
    init: nothing,
    requestCode: nothing,
    verifyCode: nothing,
    refreshCloud: nothing,
    upload: nothing,
    restore: nothing,
    deleteBackup: nothing,
    logout: nothing,
    requestStepUpCode: nothing,
    verifyStepUpCode: nothing,
    deleteAccount: nothing,
    pollDeletionStatus: nothing,
    loadSessions: nothing,
    revokeSession: nothing,
    loadShelf: nothing,
    putShelf: nothing,
    restoreFromShelf: nothing,
    deleteShelfItem: nothing,
    exportAccount: async () => null,
    setEraseLocalOnDelete() {},
    setConfirmation() {},
    cancelConfirmation() {},
    changeEmail() {},
    setDraft() {},
    markLocalChanged() {},
    dismissUpdateNotice() { return false; },
    invalidateSession() {},
    getTransport: () => null,
  };
}

// The names app.mjs imports from account-client.mjs and account-ui.mjs, for the store build.
export const createAccountController = () => createOfflineAccount();
export const accountMarkup = () => '';
export const accountButtonMarkup = () => '';
