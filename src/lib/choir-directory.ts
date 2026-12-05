import { createContext, useContext } from 'react'
import { groups, type ChoirDirectory } from './study'

export const demoDirectory: ChoirDirectory = {
  groups: [...groups],
  roles: [
    { id: 'member', name: 'Member', access_level: 'member' },
    { id: 'organizer', name: 'Organizer', access_level: 'organizer' },
  ],
}
export const ChoirDirectoryContext = createContext<ChoirDirectory>(demoDirectory)
export const useChoirDirectory = () => useContext(ChoirDirectoryContext)
