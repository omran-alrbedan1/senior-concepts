export const AUTH_SERVICE = 'AUTH_SERVICE';
export const USERS_SERVICE = 'USERS_SERVICE';

export const AUTH_PATTERNS = {
  HELLO: 'auth.hello',
  REGISTER: 'auth.register',
  LOGIN: 'auth.login',
  VALIDATE: 'auth.validate',
  LOGOUT: 'auth.logout',
} as const;

export const USERS_PATTERNS = {
  HELLO: 'users.hello',
  FIND_ALL: 'users.find_all',
  FIND_ONE: 'users.find_one',
  CREATE: 'users.create',
  UPDATE: 'users.update',
  REMOVE: 'users.remove',
} as const;
