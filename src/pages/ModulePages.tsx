import { FeaturePlaceholder } from '@/components/FeaturePlaceholder'
import { BookIcon, CalendarCheckIcon, ClipboardIcon, LayersIcon, TrophyIcon } from '@/components/icons'

export const TracksPage = () => <FeaturePlaceholder title="Tracks" description="Learning tracks and the courses inside them." icon={<LayersIcon width={24} height={24} />} />
export const CoursesPage = () => <FeaturePlaceholder title="Courses" description="Course materials, sessions and enrollment." icon={<BookIcon width={24} height={24} />} />
export const AssignmentsPage = () => <FeaturePlaceholder title="Assignments" description="Assignments, submissions and feedback." icon={<ClipboardIcon width={24} height={24} />} />
export const AttendancePage = () => <FeaturePlaceholder title="Attendance" description="Session attendance records." icon={<CalendarCheckIcon width={24} height={24} />} />
export const LeaderboardPage = () => <FeaturePlaceholder title="Leaderboard" description="Points, badges and rankings." icon={<TrophyIcon width={24} height={24} />} />
