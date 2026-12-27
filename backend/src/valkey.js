import { Valkey } from 'iovalkey'

const { VALKEY_URL = 'redis://localhost:6379', VALKEY_PASSWORD } = process.env

// without the offline queue, requests fail right away when Valkey is down instead of hanging
export const valkey = new Valkey(VALKEY_URL, { password: VALKEY_PASSWORD, enableOfflineQueue: false })
valkey.on('error', err => console.error('valkey:', err.message))

export async function getJson(key) {
  const json = await valkey.get(key)
  return json ? JSON.parse(json) : null
}

// returns [key, value] pairs
export async function listJson(prefix) {
  const keys = new Set()
  for await (const batch of valkey.scanStream({ match: `${prefix}*`, count: 100 })) {
    batch.forEach(key => keys.add(key))
  }
  if (keys.size === 0) return []

  const values = await valkey.mget(...keys)
  // a key can expire between SCAN and MGET
  return [...keys].map((key, i) => [key, JSON.parse(values[i])]).filter(([, value]) => value)
}
