import type { Member } from '../types'
export function AvatarStack({ members, limit = 4 }: { members: Member[]; limit?: number }) {
  const visible = members.slice(0, limit)
  return <div className="avatar-stack">{visible.map((member) => <span className="avatar" key={member.id} style={{ background: member.color }} title={member.name}>{member.initials}</span>)}{members.length > limit && <span className="avatar avatar-more">+{members.length - limit}</span>}</div>
}
