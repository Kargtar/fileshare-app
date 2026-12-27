import { useEffect, useState } from 'react'
import { getJson, sendJson } from './api.js'
import Download from './Download.jsx'
import Files from './Files.jsx'
import Login from './Login.jsx'
import Upload from './Upload.jsx'
import Users from './Users.jsx'

const path = window.location.pathname

// commit SHA set by CI when building the image, 'dev' locally
const version = import.meta.env.VITE_VERSION ?? 'dev'

function NavLink({ href, children }) {
  return (
    <a href={href} aria-current={path === href ? 'page' : undefined}>
      {children}
    </a>
  )
}

function Header({ user }) {
  async function logout() {
    await sendJson('POST', '/api/logout')
    window.location.assign('/')
  }

  return (
    <header>
      <a className="logo" href="/">
        fileshare
      </a>
      {user && (
        <>
          <nav>
            <NavLink href="/">Wyślij</NavLink>
            <NavLink href="/files">{user.role === 'admin' ? 'Wszystkie pliki' : 'Moje pliki'}</NavLink>
            {user.role === 'admin' && <NavLink href="/users">Użytkownicy</NavLink>}
          </nav>
          <div className="account">
            <span>
              {user.login}
              {user.role === 'admin' && <span className="badge">admin</span>}
            </span>
            <button className="quiet" onClick={logout}>
              Wyloguj
            </button>
          </div>
        </>
      )}
    </header>
  )
}

function Page({ user, onLogin }) {
  if (path.startsWith('/d/')) return <Download code={path.slice('/d/'.length)} />
  if (!user) return <Login onLogin={onLogin} />
  if (path === '/files') return <Files isAdmin={user.role === 'admin'} />
  if (path === '/users' && user.role === 'admin') return <Users me={user} />
  return <Upload />
}

export default function App() {
  const [user, setUser] = useState(undefined)
  const [error, setError] = useState(null)

  useEffect(() => {
    getJson('/api/me')
      .then(data => setUser(data.user))
      .catch(err => setError(err.message))
  }, [])

  return (
    <>
      <Header user={user} />
      <main>
        {error && <p role="alert">{error}</p>}
        {user !== undefined && <Page user={user} onLogin={setUser} />}
      </main>
      <footer>
        wersja{' '}
        <a href={`https://github.com/Kargtar/fileshare-app/commit/${version}`}>{version.slice(0, 7)}</a>
      </footer>
    </>
  )
}
