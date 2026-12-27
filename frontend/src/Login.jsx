import { useState } from 'react'
import { sendJson } from './api.js'

export default function Login({ onLogin }) {
  const [isNew, setIsNew] = useState(false)
  const [error, setError] = useState(null)
  const [isPending, setIsPending] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError(null)
    setIsPending(true)
    try {
      const credentials = Object.fromEntries(new FormData(event.target))
      const { user } = await sendJson('POST', isNew ? '/api/register' : '/api/login', credentials)
      onLogin(user)
    } catch (err) {
      setError(err.message)
      setIsPending(false)
    }
  }

  function switchMode() {
    setIsNew(!isNew)
    setError(null)
  }

  return (
    <section className="card narrow">
      <h1>{isNew ? 'Załóż konto' : 'Zaloguj się'}</h1>
      <p className="muted">Konto jest potrzebne tylko do wysyłania. Pobrać plik z linku może każdy.</p>
      <form onSubmit={submit}>
        <label>
          Login
          <input name="login" autoComplete="username" autoCapitalize="none" required />
        </label>
        <label>
          Hasło
          <input
            type="password"
            name="password"
            autoComplete={isNew ? 'new-password' : 'current-password'}
            minLength={isNew ? 8 : undefined}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={isPending}>{isNew ? 'Załóż konto' : 'Zaloguj się'}</button>
      </form>
      <button className="link" onClick={switchMode}>
        {isNew ? 'Mam już konto' : 'Nie mam konta'}
      </button>
    </section>
  )
}
