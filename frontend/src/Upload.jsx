import { useState } from 'react'
import { putFile, sendJson } from './api.js'
import CopyButton from './CopyButton.jsx'
import { formatSize, shareLink } from './format.js'

export default function Upload() {
  const [file, setFile] = useState(null)
  const [progress, setProgress] = useState(null)
  const [link, setLink] = useState(null)
  const [error, setError] = useState(null)
  const [isDragging, setIsDragging] = useState(false)

  function choose(chosen) {
    if (!chosen) return
    setFile(chosen)
    setLink(null)
    setError(null)
  }

  function drop(event) {
    event.preventDefault()
    setIsDragging(false)
    choose(event.dataTransfer.files[0])
  }

  async function upload() {
    setError(null)
    setProgress(0)
    try {
      const { code, uploadUrl } = await sendJson('POST', '/api/files', {
        filename: file.name,
        contentType: file.type,
        size: file.size,
      })
      await putFile(uploadUrl, file, setProgress)
      await sendJson('POST', `/api/files/${code}/complete`)
      setLink(shareLink(code))
      setFile(null)
    } catch (err) {
      setError(err.message)
    }
    setProgress(null)
  }

  const isPending = progress !== null

  return (
    <section className="card narrow">
      <h1>Wyślij plik</h1>
      <label
        className={isDragging ? 'dropzone dragging' : 'dropzone'}
        onDragOver={event => {
          event.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={drop}
      >
        <input type="file" disabled={isPending} onChange={event => choose(event.target.files[0])} />
        {file ? (
          <>
            <strong>{file.name}</strong>
            <span className="muted">{formatSize(file.size)}</span>
          </>
        ) : (
          <>
            <strong>Wybierz plik lub upuść go tutaj</strong>
            <span className="muted">do 100 MB, link ważny 7 dni</span>
          </>
        )}
      </label>

      {isPending && <progress value={progress} aria-label="Postęp wysyłania" />}
      {error && <p role="alert">{error}</p>}
      {file && (
        <button disabled={isPending} onClick={upload}>
          {isPending ? `Wysyłanie… ${Math.round(progress * 100)}%` : 'Wyślij'}
        </button>
      )}

      {link && (
        <div className="result">
          <p>Plik wysłany. Przekaż odbiorcy ten link:</p>
          <a href={link}>{link}</a>
          <CopyButton text={link} />
        </div>
      )}
    </section>
  )
}
