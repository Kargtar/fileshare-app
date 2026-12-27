export function sendError(res, status, code, message) {
  res.status(status).json({ error: { code, message } })
}

export function sendNotFound(res) {
  sendError(res, 404, 'NOT_FOUND', 'Plik nie istnieje albo już wygasł')
}
