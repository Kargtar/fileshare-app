async function request(url, options) {
  const response = await fetch(url, options)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error?.message ?? 'Błąd serwera')
  return data
}

export function getJson(url) {
  return request(url)
}

export function sendJson(method, url, body) {
  return request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// fetch doesn't report upload progress, so XMLHttpRequest
export function putFile(url, file, onProgress) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Nie udało się wysłać pliku'))
    const xhr = new XMLHttpRequest()
    xhr.upload.onprogress = event => onProgress(event.loaded / event.total)
    xhr.onload = () => (xhr.status === 200 ? resolve() : fail())
    xhr.onerror = fail
    xhr.open('PUT', url)
    xhr.send(file)
  })
}
