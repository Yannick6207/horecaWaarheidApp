import { Navigate, Route, Routes } from 'react-router'
import { AppLayout } from './components/AppLayout'
import { ProtectedRoute } from './components/ProtectedRoute'
import { PublicOnlyRoute } from './components/PublicOnlyRoute'
import { AccountDeletedPage } from './pages/AccountDeletedPage'
import { AdvicePage } from './pages/AdvicePage'
import { CancelSubscriptionPage } from './pages/CancelSubscriptionPage'
import { ChatPage } from './pages/ChatPage'
import { ContractDetailPage } from './pages/ContractDetailPage'
import { ContractUploadPage } from './pages/ContractUploadPage'
import { ContractDocumentPage } from './pages/ContractDocumentPage'
import { ExampleContractPage } from './pages/ExampleContractPage'
import { ContractsPage } from './pages/ContractsPage'
import { DashboardPage } from './pages/DashboardPage'
import { DeleteAccountPage } from './pages/DeleteAccountPage'
import { ExportPage } from './pages/ExportPage'
import { FinancialPage } from './pages/FinancialPage'
import { LoginPage } from './pages/LoginPage'
import { MorePage } from './pages/MorePage'
import { PlansPage } from './pages/PlansPage'
import { ProfilePage } from './pages/ProfilePage'
import { RegisterPage } from './pages/RegisterPage'
import { ReportsPage } from './pages/ReportsPage'
import { SettingsPage } from './pages/SettingsPage'
import { SubscriptionPage } from './pages/SubscriptionPage'
import { TwoFactorPage } from './pages/TwoFactorPage'

export default function App() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/2fa" element={<TwoFactorPage />} />
        <Route path="/registreren" element={<RegisterPage />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/invoer" element={<FinancialPage />} />
          <Route path="/contracten" element={<ContractsPage />} />
          <Route path="/contracten/nieuw" element={<ContractUploadPage />} />
          <Route path="/contracten/voorbeelden/:key" element={<ExampleContractPage />} />
          <Route path="/contracten/voorbeelden/:key/document" element={<ContractDocumentPage />} />
          <Route path="/contracten/:id" element={<ContractDetailPage />} />
          <Route path="/contracten/:id/document" element={<ContractDocumentPage />} />
          <Route path="/adviezen" element={<AdvicePage />} />
          <Route path="/rapporten" element={<ReportsPage />} />
          <Route path="/rapporten/export" element={<ExportPage />} />
          <Route path="/profiel" element={<ProfilePage />} />
          <Route path="/instellingen" element={<SettingsPage />} />
          <Route path="/abonnement" element={<SubscriptionPage />} />
          <Route path="/abonnement/opzeggen" element={<CancelSubscriptionPage />} />
          <Route path="/abonnement/pakketten" element={<PlansPage />} />
          <Route path="/meer" element={<MorePage />} />
          <Route path="/chat" element={<ChatPage />} />
        </Route>
        <Route path="/account-verwijderen" element={<DeleteAccountPage />} />
      </Route>
      <Route path="/account-verwijderd" element={<AccountDeletedPage />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}
