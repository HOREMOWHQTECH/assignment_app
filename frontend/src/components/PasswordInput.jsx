import { useState } from 'react'
import Icon from './Icon.jsx'

export default function PasswordInput({ id, className = 'input', ...inputProps }) {
  const [visible, setVisible] = useState(false)
  const label = visible ? 'Hide password' : 'Show password'

  return (
    <div className="password-input-wrap">
      <input {...inputProps} id={id} className={className} type={visible ? 'text' : 'password'} />
      <button
        className="password-toggle"
        type="button"
        onClick={() => setVisible((shown) => !shown)}
        aria-label={label}
        aria-controls={id}
        aria-pressed={visible}
        title={label}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} />
      </button>
    </div>
  )
}
