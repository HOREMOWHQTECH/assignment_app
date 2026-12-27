import { NavLink } from 'react-router-dom'
import Icon from './Icon.jsx'

// Floating bottom navigation (mobile): Home / Books / mic / Messages / Settings.
export default function BottomNav() {
  const item = (to, icon, label, end = false) => (
    <NavLink key={to} to={to} end={end} className="bottom-nav-item">
      <Icon name={icon} />
      <span>{label}</span>
    </NavLink>
  )
  return (
    <nav className="bottom-nav" aria-label="Primary">
      {item('/', 'home', 'Home', true)}
      {item('/books', 'book', 'Books')}
      <button
        type="button"
        className="bottom-nav-mic"
        aria-label="Voice assistant (coming soon)"
        aria-disabled="true"
        title="Voice assistant coming soon"
        disabled
      >
        <Icon name="mic" />
      </button>
      {item('/messages', 'phones', 'Messages')}
      {item('/settings', 'settings', 'Settings')}
    </nav>
  )
}
