import { db, dbError } from './db'

export interface Profile {
  id: string
  fullName: string
  phone: string
  university: string
  department: string
  completed: boolean
}

export async function getMyProfile(userId: string): Promise<Profile> {
  const { data, error } = await db().from('profiles').select('id, full_name, phone, university, department, profile_completed_at').eq('id', userId).single()
  if (error) throw dbError(error)
  return {
    id: data.id,
    fullName: data.full_name ?? '',
    phone: data.phone ?? '',
    university: data.university ?? '',
    department: data.department ?? '',
    completed: Boolean(data.profile_completed_at),
  }
}

export async function saveProfile(input: { fullName: string; phone: string; university: string; department: string }): Promise<void> {
  const { error } = await db().rpc('complete_profile', {
    _full_name: input.fullName,
    _phone: input.phone,
    _university: input.university,
    _department: input.department || null,
  })
  if (error) throw dbError(error)
}
