import { useState } from 'react'
import { Workspace } from '@/App'
import { demoRepository } from '@/lib/demo'
import { groupName, type GroupId, type Profile } from '@/lib/study'

export default function DemoWorkspace({ onExit }: { onExit: () => void }) {
  const [group, setGroup] = useState<GroupId | null>(null)
  const profile: Profile = group
    ? { name: groupName(group), role: 'member', groupId: group }
    : { name: 'Organizer', role: 'organizer', groupId: null }
  return <Workspace key={group ?? 'organizer'} profile={profile} repository={demoRepository} demo onRole={setGroup} onExit={onExit} />
}
