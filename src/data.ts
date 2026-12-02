import type { Member } from './types'

/** Local-only identity used before a cloud profile is available. */
export const localMember: Member = { id: 'local-user', name: 'You', initials: 'YO', color: '#a6bba5' }
