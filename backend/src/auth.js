import { Router } from 'express'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { getJson, listJson, valkey } from './valkey.js'
import { sendError } from './errors.js'

const SESSION_TTL = 24 * 60 * 60 // seconds
const MAX_ATTEMPTS = 10
const ATTEMPTS_TTL = 15 * 60
const COOKIE = { httpOnly: true, sameSite: 'strict', path: '/' }

const hash = promisify(scrypt)

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${(await hash(password, salt, 64)).toString('hex')}`
}

async function checkPassword(password, stored) {
  const computed = await hashPassword(password, stored.split(':')[0])
  return timingSafeEqual(Buffer.from(computed), Buffer.from(stored))
}

async function newUser(login, password, role) {
  return { login, role, passwordHash: await hashPassword(password), createdAt: new Date().toISOString() }
}

function saveUser(user, ...options) {
  return valkey.set(`user:${user.login}`, JSON.stringify(user), ...options)
}

// the admin account always comes from the environment, so changing the password there is enough
if (process.env.ADMIN_PASSWORD) {
  valkey.on('ready', () => {
    Promise.all([newUser('admin', process.env.ADMIN_PASSWORD, 'admin'), getJson('user:admin')])
      .then(([admin, old]) => saveUser({ ...admin, createdAt: old?.createdAt ?? admin.createdAt }))
      .catch(err => console.error('admin:', err.message))
  })
}

function sessionToken(req) {
  return req.headers.cookie?.match(/(?:^|; )session=([\w-]+)/)?.[1]
}

async function startSession(res, user) {
  const token = randomBytes(32).toString('base64url')
  await valkey.set(`session:${token}`, JSON.stringify(user.login), 'EX', SESSION_TTL)
  res.cookie('session', token, { ...COOKIE, maxAge: SESSION_TTL * 1000 })
  res.json({ user: publicUser(user) })
}

function publicUser({ login, role, createdAt }) {
  return { login, role, createdAt }
}

export async function loadUser(req, res, next) {
  const token = sessionToken(req)
  const login = token && (await getJson(`session:${token}`))
  req.user = login ? await getJson(`user:${login}`) : null
  next()
}

export function requireUser(req, res, next) {
  if (!req.user) return sendError(res, 401, 'UNAUTHORIZED', 'Zaloguj się, żeby kontynuować')
  next()
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return sendError(res, 403, 'FORBIDDEN', 'Ta operacja wymaga uprawnień administratora')
  next()
}

function readCredentials(req) {
  const { login, password } = req.body ?? {}
  if (typeof login !== 'string' || typeof password !== 'string' || login.length > 64 || password.length > 128) return null
  return { login: login.trim().toLowerCase(), password }
}

export const auth = Router()

auth.post('/register', async (req, res) => {
  const credentials = readCredentials(req)
  if (!credentials || !/^[a-z0-9._-]{3,32}$/.test(credentials.login) || credentials.password.length < 8) {
    return sendError(res, 400, 'INVALID_REQUEST', 'Login: 3–32 znaki (litery bez polskich znaków, cyfry, . _ -), hasło: co najmniej 8 znaków')
  }

  const user = await newUser(credentials.login, credentials.password, 'user')
  if (!(await saveUser(user, 'NX'))) {
    return sendError(res, 409, 'LOGIN_TAKEN', 'Ten login jest już zajęty')
  }
  await startSession(res.status(201), user)
})

auth.post('/login', async (req, res) => {
  const { login, password } = readCredentials(req) ?? {}

  const attemptsKey = `attempts:${req.ip}:${login}`
  const attempts = await valkey.incr(attemptsKey)
  if (attempts === 1) await valkey.expire(attemptsKey, ATTEMPTS_TTL)
  if (attempts > MAX_ATTEMPTS) {
    return sendError(res, 429, 'TOO_MANY_ATTEMPTS', 'Za dużo prób logowania, spróbuj ponownie za 15 minut')
  }

  const user = login ? await getJson(`user:${login}`) : null
  if (!user || !(await checkPassword(password, user.passwordHash))) {
    return sendError(res, 401, 'INVALID_CREDENTIALS', 'Nieprawidłowy login lub hasło')
  }
  await valkey.del(attemptsKey)
  await startSession(res, user)
})

auth.post('/logout', async (req, res) => {
  const token = sessionToken(req)
  if (token) await valkey.del(`session:${token}`)
  res.clearCookie('session', COOKIE)
  res.status(204).end()
})

auth.get('/me', (req, res) => res.json({ user: req.user && publicUser(req.user) }))

auth.get('/users', requireAdmin, async (req, res) => {
  const users = (await listJson('user:')).map(([, user]) => publicUser(user))
  res.json({ users: users.sort((a, b) => a.login.localeCompare(b.login)) })
})

auth.patch('/users/:login', requireAdmin, async (req, res) => {
  const role = req.body?.role
  if (!['user', 'admin'].includes(role)) return sendError(res, 400, 'INVALID_REQUEST', 'Rola to user albo admin')
  // an admin can't lock themselves out, and the role of the built-in account never changes
  if ([req.user.login, 'admin'].includes(req.params.login)) {
    return sendError(res, 400, 'INVALID_REQUEST', 'Nie można zmienić roli tego konta')
  }

  const user = await getJson(`user:${req.params.login}`)
  if (!user) return sendError(res, 404, 'NOT_FOUND', 'Nie ma takiego użytkownika')
  user.role = role
  await saveUser(user)
  res.json(publicUser(user))
})
