import { useAuth } from '../../context/AuthContext';
import StudentDashLayout from '../StudentDashLayout';
import TeacherDashLayout, { useTeacherCourses } from '../TeacherDashLayout';
import AdminDashLayout from '../AdminDashLayout';
import { useEmbedded } from '../admin/embed';
import { FrameContext } from './frame';

function TeacherFrame({ children }) {
  const { courses, loading } = useTeacherCourses();
  return <TeacherDashLayout courses={courses} coursesLoading={loading}>{children}</TeacherDashLayout>;
}

/**
 * Shows a page inside the signed-in user's portal (sidebar + top bar), at full width: the student or teacher
 * portal, or the admin layout. Used for screens every role opens (quizzes, workspace, a course page…) that used to
 * draw their own top navigation. Inside a hub tab only the content is rendered.
 */
export default function PortalFrame({ children }) {
  const { user } = useAuth();
  const embedded = useEmbedded();
  const body = <FrameContext.Provider value><div className="portal-page">{children}</div></FrameContext.Provider>;
  if (embedded || !user) return body;
  if (user.role === 'Student') return <StudentDashLayout>{body}</StudentDashLayout>;
  if (user.role === 'Teacher') return <TeacherFrame>{body}</TeacherFrame>;
  return <AdminDashLayout rightPanel={false} bodyClassName="afac-body">{body}</AdminDashLayout>;
}
