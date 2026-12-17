import { useState } from 'react'
import { ArrowRight, FileText, Folder, SquarePen } from 'lucide-react'
import Modal from './Modal'
import Wordmark from './Wordmark'
import LoginPage from '../auth/LoginPage'
import PasswordRecovery from '../auth/PasswordRecovery'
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
          <p className="home-eyebrow">Your personal workspace</p>
          <h1 id="home-heading" aria-label="No-te">
            <span className="home-title-motion">
              <Wordmark className="home-wordmark" />
            </span>
          </h1>
          <p className="home-intro">Keep your projects, notes and tasks together.</p>
          <button type="button" className="home-get-started" onClick={() => setAuthView('signup')}>
            Get started <ArrowRight size={16} aria-hidden="true" />
          </button>
        </section>
        <section className="home-features" aria-label="Your workspace at a glance">
          <article className="home-feature">
            <span className="home-feature-icon"><Folder size={19} aria-hidden="true" /></span>
            <div><h2>Projects</h2><p>Give each project a home for its notes and tasks.</p></div>
          </article>
          <article className="home-feature">
            <span className="home-feature-icon"><FileText size={19} aria-hidden="true" /></span>
            <div><h2>Notes</h2><p>Capture ideas and keep useful details close.</p></div>
          </article>
          <article className="home-feature">
            <span className="home-feature-icon"><SquarePen size={19} aria-hidden="true" /></span>
            <div><h2>Tasks</h2><p>Turn ideas into next steps you can check off.</p></div>
          </article>
        </section>
      </main>
      {authView && (
        <Modal title={authView === 'signup' ? 'Create your account' : authView === 'recovery' ? 'Reset your password' : 'Log in to No-Te'} onClose={() => setAuthView(null)} className="home-auth-modal">
          {authView === 'recovery' ? <PasswordRecovery onBack={() => setAuthView('login')} />
            : <LoginPage key={authView} mode={authView} embedded onSwitch={setAuthView} />}
        </Modal>
      )}
    </div>
  )
}
