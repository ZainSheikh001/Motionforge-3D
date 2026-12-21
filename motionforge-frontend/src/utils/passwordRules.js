import { PASSWORD_RULES } from './constants'

/** True when the password is over the backend's 72-byte limit (UTF-8: emoji / accents count as 2–4). */
export const passwordTooLong = (pw) => typeof pw === 'string' && new TextEncoder().encode(pw).length > PASSWORD_RULES.MAX_BYTES
