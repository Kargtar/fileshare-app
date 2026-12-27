import express from 'express'
import { randomBytes } from 'node:crypto'
import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { auth, loadUser, requireAdmin, requireUser } from './auth.js'
import { sendError, sendNotFound } from './errors.js'
import { getJson, listJson, valkey } from './valkey.js'

const { PORT = 3000, S3_BUCKET } = process.env
const MAX_FILE_SIZE = Number(process.env.MAX_FILE_SIZE ?? 100 * 1024 * 1024)
const PENDING_TTL = 60 * 60 // seconds
const READY_TTL = 7 * 24 * 60 * 60
const DOWNLOAD_URL_TTL = 60 * 60

// by default the SDK adds an empty body checksum to the URL and uploads from the browser fail
const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' })

function isFilename(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 255
}

function secondsFromNow(seconds) {
  return new Date(Date.now() + seconds * 1000).toISOString()
}

function saveFile(code, file) {
  return valkey.set(`file:${code}`, JSON.stringify(file), 'PXAT', Date.parse(file.expiresAt))
}

async function uploadedSize(s3Key) {
  try {
    const object = await s3.send(new HeadObjectCommand({ Bucket: S3_BUCKET, Key: s3Key }))
    return object.ContentLength
  } catch {
    // no file; without s3:ListBucket, S3 returns 403 instead of 404 here
    return null
  }
}

const app = express()
app.set('trust proxy', 1) // client IP from the ALB
app.use(express.json())

app.get('/healthz', (req, res) => res.send('ok'))

app.get('/ready', async (req, res) => {
  try {
    await valkey.ping()
    res.send('ok')
  } catch {
    sendError(res, 503, 'VALKEY_UNAVAILABLE', 'Brak połączenia z Valkey')
  }
})

app.use('/api', loadUser, auth)

app.get('/api/files', requireUser, async (req, res) => {
  const files = (await listJson('file:'))
    .map(([key, { s3Key, ...file }]) => ({ code: key.slice('file:'.length), ...file }))
    .filter(file => file.status === 'ready')
    .filter(file => req.user.role === 'admin' || file.owner === req.user.login)
  res.json({ files: files.sort((a, b) => b.expiresAt.localeCompare(a.expiresAt)) })
})

app.post('/api/files', requireUser, async (req, res) => {
  const { filename, contentType, size } = req.body ?? {}

  const validSize = Number.isInteger(size) && size > 0
  if (!isFilename(filename) || !validSize) {
    return sendError(res, 400, 'INVALID_REQUEST', 'Plik musi mieć nazwę i nie może być pusty')
  }
  if (size > MAX_FILE_SIZE) {
    return sendError(res, 413, 'FILE_TOO_LARGE', `Plik może mieć najwyżej ${MAX_FILE_SIZE / 1024 / 1024} MB`)
  }

  const code = randomBytes(6).toString('base64url') // 8 characters
  const file = {
    filename,
    contentType: contentType || 'application/octet-stream',
    size,
    owner: req.user.login,
    s3Key: `files/${code}`,
    status: 'pending',
    expiresAt: secondsFromNow(PENDING_TTL),
  }
  await saveFile(code, file)

  const upload = new PutObjectCommand({ Bucket: S3_BUCKET, Key: file.s3Key })
  const uploadUrl = await getSignedUrl(s3, upload, { expiresIn: PENDING_TTL })

  res.status(201).json({ code, uploadUrl })
})

app.post('/api/files/:code/complete', requireUser, async (req, res) => {
  const { code } = req.params
  const file = await getJson(`file:${code}`)
  if (file?.owner !== req.user.login) return sendNotFound(res)

  if (file.status === 'pending') {
    if (await uploadedSize(file.s3Key) !== file.size) {
      return sendError(res, 400, 'UPLOAD_INCOMPLETE', 'Plik nie dotarł w całości, wyślij go ponownie')
    }
    file.status = 'ready'
    file.expiresAt = file.maxExpiresAt = secondsFromNow(READY_TTL)
    await saveFile(code, file)
  }

  res.json({ code, expiresAt: file.expiresAt })
})

app.get('/api/files/:code', async (req, res) => {
  const file = await getJson(`file:${req.params.code}`)
  if (file?.status !== 'ready') return sendNotFound(res)

  const download = new GetObjectCommand({
    Bucket: S3_BUCKET,
    Key: file.s3Key,
    ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
  })
  const downloadUrl = await getSignedUrl(s3, download, { expiresIn: DOWNLOAD_URL_TTL })

  const { filename, contentType, size, expiresAt } = file
  res.json({ filename, contentType, size, expiresAt, downloadUrl })
})

app.patch('/api/files/:code', requireAdmin, async (req, res) => {
  const { code } = req.params
  const file = await getJson(`file:${code}`)
  if (file?.status !== 'ready') return sendNotFound(res)

  const { filename = file.filename, expiresAt = file.expiresAt } = req.body ?? {}
  const expires = Date.parse(expiresAt)
  // S3 deletes the file a day after maxExpiresAt, so the link can't live longer than that
  if (!isFilename(filename) || !(expires > Date.now() && expires <= Date.parse(file.maxExpiresAt))) {
    return sendError(res, 400, 'INVALID_REQUEST', 'Podaj nazwę i datę wygaśnięcia, najpóźniej 7 dni od wysłania pliku')
  }

  file.filename = filename
  file.expiresAt = new Date(expires).toISOString()
  await saveFile(code, file)
  res.json({ code, filename, expiresAt: file.expiresAt })
})

// only the link stops working, the S3 lifecycle rule deletes the file itself
app.delete('/api/files/:code', requireAdmin, async (req, res) => {
  if (!(await valkey.del(`file:${req.params.code}`))) return sendNotFound(res)
  res.status(204).end()
})

// errors thrown in async handlers end up here on their own (Express 5)
app.use((err, req, res, next) => {
  if (err.status < 500) {
    // e.g. invalid JSON from express.json()
    return sendError(res, err.status, 'INVALID_REQUEST', 'Niepoprawne zapytanie')
  }
  console.error(err)
  sendError(res, 500, 'INTERNAL_ERROR', 'Błąd serwera')
})

app.listen(PORT, () => console.log(`backend na porcie ${PORT}`))
