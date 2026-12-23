import type { ApiUser, UserPermissions, UserRole } from '../api/types'

export const NO_PERMISSIONS: UserPermissions = { support: false, support_customers: false, notes: false }

/** Rechten van de gebruiker; zonder (oudere server of nog niet ingelogd) geen extra schermen. */
export function permissionsOf(user: Pick<ApiUser, 'permissions'> | null | undefined): UserPermissions {
  const p = user?.permissions
  if (!p) return NO_PERMISSIONS
  return { support: p.support === true, support_customers: p.support_customers === true, notes: p.notes === true }
}

export function roleOf(user: Pick<ApiUser, 'role'> | null | undefined): UserRole {
  return user?.role === 'admin' || user?.role === 'staff' ? user.role : 'customer'
}
