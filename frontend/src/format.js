export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function formatDate(isoDate) {
  return new Date(isoDate).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' })
}

export function shareLink(code) {
  return `${window.location.origin}/d/${code}`
}
