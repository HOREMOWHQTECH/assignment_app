export const AUDIENCES = [
  { key: 'general', label: 'General' },
  { key: 'women', label: 'Women' },
  { key: 'ministries', label: 'Ministers' },
  { key: 'youth', label: 'Youth' },
]

// Mirrors backend visibleConferenceKeys: Women only for female users
// (admins see all); Ministers for leaders/overseers/admins; Youth for
// youth-primary users/admins; General for everyone.
export function visibleAudiences(user) {
  if (!user) return AUDIENCES.filter((a) => a.key === 'general')
  const admin = user.role === 'admin' || user.roleKey === 'admin'
  const leader = admin || user.role === 'leader' || user.role === 'overseer'
  return AUDIENCES.filter((a) => {
    if (a.key === 'women') return admin || user.gender === 'female'
    if (a.key === 'ministries') return leader
    if (a.key === 'youth') return admin || user.event === 'youth'
    return true
  })
}
