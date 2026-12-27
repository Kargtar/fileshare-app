import { useEffect, useRef, useState } from 'react'
import { getJson, sendJson } from './api.js'
import CopyButton from './CopyButton.jsx'
import { formatDate, formatSize, shareLink } from './format.js'

// value for <input type="datetime-local">, which has no time zone
function toLocalInput(date) {
  const local = new Date(date)
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset())
  return local.toISOString().slice(0, 16)
}

function EditDialog({ file, onSaved, onClose }) {
  const dialogRef = useRef(null)
  const [error, setError] = useState(null)

  useEffect(() => dialogRef.current.showModal(), [])

  async function save(event) {
    event.preventDefault()
    const form = new FormData(event.target)
    try {
      await sendJson('PATCH', `/api/files/${file.code}`, {
        filename: form.get('filename'),
        expiresAt: new Date(form.get('expiresAt')).toISOString(),
      })
      onSaved()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <dialog ref={dialogRef} onClose={onClose}>
      <h2>Edytuj dane pliku</h2>
      <form onSubmit={save}>
        <label>
          Nazwa pliku
          <input name="filename" defaultValue={file.filename} maxLength={255} required />
        </label>
        <label>
          Link ważny do
          <input
            type="datetime-local"
            name="expiresAt"
            defaultValue={toLocalInput(file.expiresAt)}
            min={toLocalInput(Date.now())}
            max={toLocalInput(file.maxExpiresAt)}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="quiet" onClick={onClose}>
            Anuluj
          </button>
          <button>Zapisz</button>
        </div>
      </form>
    </dialog>
  )
}

export default function Files({ isAdmin }) {
  const [files, setFiles] = useState(null)
  const [edited, setEdited] = useState(null)
  const [error, setError] = useState(null)

  function load() {
    getJson('/api/files')
      .then(data => setFiles(data.files))
      .catch(err => setError(err.message))
  }

  useEffect(load, [])

  async function remove(file) {
    if (!window.confirm(`Usunąć „${file.filename}”? Link od razu przestanie działać.`)) return
    try {
      await sendJson('DELETE', `/api/files/${file.code}`)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="card">
      <h1>{isAdmin ? 'Wszystkie pliki' : 'Moje pliki'}</h1>
      {error && <p role="alert">{error}</p>}
      {files?.length === 0 && (
        <p className="muted">
          Nie ma jeszcze żadnych plików. <a href="/">Wyślij pierwszy</a>
        </p>
      )}
      {files?.length > 0 && (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Nazwa</th>
                <th>Rozmiar</th>
                {isAdmin && <th>Właściciel</th>}
                <th>Link ważny do</th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {files.map(file => (
                <tr key={file.code}>
                  <td className="filename">
                    <a href={`/d/${file.code}`}>{file.filename}</a>
                  </td>
                  <td>{formatSize(file.size)}</td>
                  {isAdmin && <td>{file.owner}</td>}
                  <td>{formatDate(file.expiresAt)}</td>
                  <td className="actions">
                    <CopyButton className="quiet" text={shareLink(file.code)} />
                    {isAdmin && (
                      <>
                        <button className="quiet" onClick={() => setEdited(file)}>
                          Edytuj
                        </button>
                        <button className="quiet danger" onClick={() => remove(file)}>
                          Usuń
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edited && (
        <EditDialog
          file={edited}
          onClose={() => setEdited(null)}
          onSaved={() => {
            setEdited(null)
            load()
          }}
        />
      )}
    </section>
  )
}
