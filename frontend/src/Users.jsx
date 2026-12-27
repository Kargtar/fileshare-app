import { useEffect, useState } from 'react'
import { getJson, sendJson } from './api.js'
import { formatDate } from './format.js'

export default function Users({ me }) {
  const [users, setUsers] = useState([])
  const [error, setError] = useState(null)

  function load() {
    getJson('/api/users')
      .then(data => setUsers(data.users))
      .catch(err => setError(err.message))
  }

  useEffect(load, [])

  async function changeRole(login, role) {
    setError(null)
    try {
      await sendJson('PATCH', `/api/users/${login}`, { role })
    } catch (err) {
      setError(err.message)
    }
    load()
  }

  return (
    <section className="card">
      <h1>Użytkownicy</h1>
      {error && <p role="alert">{error}</p>}
      <div className="table">
        <table>
          <thead>
            <tr>
              <th>Login</th>
              <th>Data założenia</th>
              <th>Rola</th>
            </tr>
          </thead>
          <tbody>
            {users.map(user => (
              <tr key={user.login}>
                <td>{user.login}</td>
                <td>{formatDate(user.createdAt)}</td>
                <td>
                  <select
                    aria-label={`Rola użytkownika ${user.login}`}
                    value={user.role}
                    disabled={[me.login, 'admin'].includes(user.login)}
                    onChange={event => changeRole(user.login, event.target.value)}
                  >
                    <option value="user">użytkownik</option>
                    <option value="admin">administrator</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
