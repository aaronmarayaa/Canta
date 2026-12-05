export const loginDomain = 'login.canta.invalid'
export const validUsername = /^[a-z0-9][a-z0-9._-]{2,31}$/
export const normalizeUsername = (input: unknown) => typeof input === 'string' ? input.trim().toLowerCase() : ''
