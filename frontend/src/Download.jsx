import { useEffect, useState } from 'react'
import { getJson } from './api.js'
import { formatDate, formatSize } from './format.js'

export default function Download({ code }) {
  const [file, setFile] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    getJson(`/api/files/${code}`)
      .then(setFile)
      .catch(err => setError(err.message))
  }, [code])

  if (error) {
    return (
      <section className="card narrow">
        <h1>Nie ma takiego pliku</h1>
        <p role="alert">{error}</p>
      </section>
    )
  }
  if (!file) return <p>Wczytywanie…</p>

  return (
    <section className="card narrow">
      <h1 className="filename">{file.filename}</h1>
      <p className="muted">
        {formatSize(file.size)}, dostępny do {formatDate(file.expiresAt)}
      </p>
      <a className="button" href={file.downloadUrl}>
        Pobierz
      </a>
    </section>
  )
}
