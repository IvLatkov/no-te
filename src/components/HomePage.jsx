import { useState } from 'react'
import Modal from './Modal'
import LoginPage from '../auth/LoginPage'
import { useAuth } from '../auth/useAuth'

export default function HomePage() {
  const { error } = useAuth()
  const [authView, setAuthView] = useState(() => error ? 'login' : null)

  return (
    <div className="home-page">
      <header className="home-header">
        <nav className="home-account-nav" aria-label="Account">
          <button type="button" className="home-login" onClick={() => setAuthView('login')}>Log in</button>
          <button type="button" className="button primary" onClick={() => setAuthView('signup')}>Sign up</button>
        </nav>
      </header>
      {error && !authView && <p className="home-session-notice storage-error" role="alert">{error}</p>}
      <main className="home-main">
        <section className="home-hero" aria-labelledby="home-heading">
          <h1 id="home-heading" aria-label="No-te">
            <span className="home-title-motion">
              {[...'No-te'].map((letter, index) => (
                <span key={index} className="home-letter" aria-hidden="true" style={{ '--letter-index': index }}>{letter}</span>
              ))}
            </span>
          </h1>
          <p className="home-intro">Keep your projects, notes and tasks together.</p>
        </section>
      </main>
      {authView && (
        <Modal title={authView === 'signup' ? 'Create your account' : 'Log in to No-Te'} onClose={() => setAuthView(null)} className="home-auth-modal">
          <LoginPage key={authView} mode={authView} embedded onSwitch={setAuthView} />
        </Modal>
      )}
    </div>
  )
}
