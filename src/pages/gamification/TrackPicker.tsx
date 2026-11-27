import { Select } from '@/components/ui'

/** Track selector shared by the admin attendance, points and badge pages. */
export function TrackPicker({ tracks, value, onChange }: { tracks: { id: string; title: string }[]; value: string; onChange: (id: string) => void }) {
  if (tracks.length === 0) return null
  return (
    <Select aria-label="Track" className="mb-4 w-72" value={value} options={tracks.map((t) => ({ value: t.id, label: t.title }))} onChange={(e) => onChange(e.target.value)} />
  )
}
