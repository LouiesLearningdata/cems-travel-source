import { isLoopbackHost, permitsTravelIdentity, parseLocalTestAccounts, type TravelIdentity } from '../../../server/shared/localTest'

const legacyUid = import.meta.env.VITE_LOCAL_TEST_UID || ''
const legacyUsername = import.meta.env.VITE_LOCAL_TEST_USERNAME || ''
const configuredAccounts = import.meta.env.VITE_LOCAL_TEST_ACCOUNTS
const accounts = parseLocalTestAccounts(configuredAccounts === undefined
  ? [{ uid: legacyUid, username: legacyUsername }] : configuredAccounts)

export const localTest = {
  enabled: import.meta.env.DEV && import.meta.env.VITE_LOCAL_TEST_MODE === 'true'
    && isLoopbackHost(window.location.hostname),
  uid: legacyUid,
  username: legacyUsername,
  accounts,
  uids: configuredAccounts === undefined ? undefined : accounts.map(account => account.uid),
  expiresAt: import.meta.env.VITE_LOCAL_TEST_EXPIRES_AT || '',
}
export function acceptsTravelIdentity(identity: TravelIdentity) {
  return permitsTravelIdentity(identity, localTest)
}
