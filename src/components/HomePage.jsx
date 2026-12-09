import { useState } from 'react'
import { ArrowRight, Check, ChevronRight, FileText, FolderOpen, Layers, MoreHorizontal, Plus, SquareCheck } from 'lucide-react'
import Wordmark from './Wordmark'
import Modal from './Modal'
import LoginPage from '../auth/LoginPage'
import { useAuth } from '../auth/useAuth'

function WorkspacePreview() {
  return <div className="home-preview" aria-label="Example workspace preview">
    <div className="home-preview-top"><span><span className="home-project-dot" />My next project</span><span className="home-preview-example">A little look inside</span></div>
    <div className="home-preview-path"><FolderOpen size={14} aria-hidden="true" /> Projects <ChevronRight size={12} aria-hidden="true" /><strong>A fresh start</strong></div>
    <div className="home-preview-grid">
      <section className="home-preview-tasks">
        <div className="home-preview-label"><span><SquareCheck size={14} aria-hidden="true" /> To do</span><Plus size={14} aria-hidden="true" /></div>
        {['Put the idea into words', 'Make a little plan', 'Bring it to life'].map((title, i) => <div className="home-example-task" key={title}><span className="home-example-check" /><span>{title}</span>{i === 0 && <span className="home-example-tag">Start here</span>}</div>)}
        <div className="home-example-finished"><Check size={13} aria-hidden="true" /> Find a place for everything</div>
      </section>
      <section className="home-preview-note">
        <div className="home-preview-label"><span><FileText size={14} aria-hidden="true" /> Notes</span><MoreHorizontal size={16} aria-hidden="true" /></div>
        <div className="home-example-paper"><span className="home-note-eyebrow">A NOTE TO MYSELF</span><h3>Every good thing<br />starts somewhere.</h3><p>A few thoughts, a small plan,<br />and space to see what happens.</p><span className="home-paper-line" /><span className="home-paper-line short" /></div>
      </section>
    </div>
    <div className="home-preview-bottom"><span className="home-saved-dot" /> Everything in its place.</div>
  </div>
}

export default function HomePage() {
  const { configError, error } = useAuth()
  const [authView, setAuthView] = useState(() => configError || error ? 'login' : null)
  return <div className="home-page">
    <header className="home-header">
      <a className="home-brand" href={import.meta.env.BASE_URL || '/'} aria-label="No-Te home"><Wordmark /></a>
      <nav className="home-account-nav" aria-label="Account">
        <button type="button" className="home-login" onClick={() => setAuthView('login')}>Log in</button>
        <button type="button" className="button primary" onClick={() => setAuthView('signup')}>Sign up <ArrowRight size={15} aria-hidden="true" /></button>
      </nav>
    </header>
    {error && !authView && <p className="home-session-notice storage-error" role="alert">{error}</p>}
    <main className="home-main">
      <section className="home-hero" aria-labelledby="home-heading">
        <div className="home-hero-copy">
          <p className="home-eyebrow"><span /> A LITTLE LESS SCATTERED.</p>
          <h1 id="home-heading">Your ideas.<br />Your next steps.<br /><em>One quiet space.</em></h1>
          <p className="home-intro">Keep your projects, tasks and notes together.<br className="home-desktop-break" /> Less searching for things. More getting into them.</p>
          <button type="button" className="button primary home-cta" onClick={() => setAuthView('signup')}>Make yourself a space <ArrowRight size={17} aria-hidden="true" /></button>
          <p className="home-small-note">A little structure. Room to think.</p>
        </div>
        <WorkspacePreview />
      </section>
      <section className="home-features" aria-label="What you can do with No-Te">
        {[{ Icon: Layers, title: 'See the bigger picture', text: 'Give each project a home, from the first thought to the finishing touches.' }, { Icon: SquareCheck, title: 'Find your next step', text: 'Turn a busy head into a clear list. Keep track of what’s next and what’s done.' }, { Icon: FileText, title: 'Keep the good thoughts', text: 'Write things down, link them to your work, and find them when you need them.' }].map(({ Icon, title, text }) => <article key={title}><span className="home-feature-icon"><Icon size={20} strokeWidth={1.6} aria-hidden="true" /></span><h2>{title}</h2><p>{text}</p></article>)}
      </section>
    </main>
    <footer className="home-footer"><Wordmark /><span>A place for the work, and the thinking behind it.</span></footer>
    {authView && <Modal title={authView === 'signup' ? 'Create your account' : 'Log in to No-Te'} onClose={() => setAuthView(null)} className="home-auth-modal"><LoginPage key={authView} mode={authView} embedded onSwitch={setAuthView} /></Modal>}
  </div>
}
