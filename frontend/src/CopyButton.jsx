import { useState } from 'react'

export default function CopyButton({ text, className }) {
  const [copied, setCopied] = useState(false)

  function copy(event) {
    // navigator.clipboard only works over HTTPS, and the app is served over HTTP
    const input = document.createElement('input')
    input.value = text
    event.target.after(input)
    input.select()
    document.execCommand('copy')
    input.remove()

    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <button type="button" className={className} onClick={copy}>
      {copied ? 'Skopiowano' : 'Kopiuj link'}
    </button>
  )
}
