import { TrackContentManager } from '@/features/content/TrackContentManager'
import { TrackDetailsEditor } from '@/features/tracks/TrackDetailsEditor'

/** The track page instructors work in: details, sessions and materials. Shared with the admin view of any track. */
export function TrackWorkspace({ trackId, trackTitle }: { trackId: string; trackTitle: string }) {
  return (
    <div className="space-y-4">
      <TrackDetailsEditor trackId={trackId} />
      <TrackContentManager trackId={trackId} trackTitle={trackTitle} />
    </div>
  )
}
