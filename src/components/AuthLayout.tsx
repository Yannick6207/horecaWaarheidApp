import type { ReactNode } from 'react'
import logo from '../assets/logo.png'

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <img className="brand-logo" src={logo} alt="Horecawaarheid" width={333} height={258} />
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
        {children}
      </div>
    </main>
  )
}
