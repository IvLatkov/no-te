import { TwoFactorChallenge } from './auth/TwoFactor'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/useAuth'
import HomePage from './components/HomePage'
import AuthenticatedWorkspace from './auth/AuthenticatedWorkspace'
import PasswordRecovery from './auth/PasswordRecovery'
import ThemeProvider from './theme/ThemeProvider'
import './App.css'
import './projects.css'
import './settings.css'
import './auth.css'
import './home.css'

function AuthGate() {
  const { user, loading, configError, recovering, challenge } = useAuth()
  if (challenge) return <TwoFactorChallenge key={challenge.user.id} factors={challenge.factors} />
  if (recovering) return <PasswordRecovery />
  if (loading)
    return (
      <main className="auth-screen">
        <p role="status">Checking your session…</p>
      </main>
    )
  if (configError || !user) return <HomePage />
  // Reset all navigation and pending request state when accounts change.
  return <AuthenticatedWorkspace key={user.id} />
}

export default function App({ client, configError, passwordCheck }) {
  return (
    <ThemeProvider>
      <AuthProvider passwordCheck={passwordCheck} client={client} configError={configError}>
        <AuthGate />
      </AuthProvider>
    </ThemeProvider>
  )
}
