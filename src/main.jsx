import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './auth.css'

// Keep workspace initialization and stored web sessions out of connector verification.
const { default: App } = await (window.location.pathname === '/connector-login'
  ? import('./auth/ConnectorLogin.jsx')
  : import('./App.jsx'))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
