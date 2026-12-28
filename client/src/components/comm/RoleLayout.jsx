/**
 * Renders a page inside the signed-in user's own layout: AppShell for students, the teacher dashboard
 * layout for teachers, the admin layout for admins. Used by pages every role can open (Messages, Announcements).
 */
import { Inbox, Megaphone, MessageSquare } from 'lucide-react';
import AppShell from '../AppShell';
import TeacherDashLayout, { useTeacherCourses } from '../TeacherDashLayout';
import { AcademicShell, PageHead } from '../admin/AcademicUI';
import { useAuth } from '../../context/AuthContext';
import { useEmbedded } from '../admin/embed';
import EmbeddedBody from '../portal/EmbeddedBody';

const STUDENT_LINKS = [
  { to: '/announcements', label: 'Announcements', icon: <Megaphone className="w-4 h-4" /> },
  { to: '/messages', label: 'Messages', icon: <MessageSquare className="w-4 h-4" /> },
  { to: '/student/applications', label: 'Applications', icon: <Inbox className="w-4 h-4" /> },
];

function TeacherFrame({ title, subtitle, actions, children }) {
  const { courses, loading } = useTeacherCourses();
  return (
    <TeacherDashLayout courses={courses} coursesLoading={loading}>
      <div className="tdash-page-head">
        <div>
          <h1 className="tdash-page-title">{title}</h1>
          {subtitle && <p className="tdash-lead">{subtitle}</p>}
        </div>
        {actions && <div className="tdash-page-actions">{actions}</div>}
      </div>
      {children}
    </TeacherDashLayout>
  );
}

export default function RoleLayout({ title, subtitle, actions, children }) {
  const { user } = useAuth();
  const embedded = useEmbedded();
  // Inside a student or teacher hub tab the hub draws the portal; the page keeps its heading as a section heading.
  if (embedded && user?.role !== 'Admin') return <EmbeddedBody title={title} subtitle={subtitle} actions={actions}>{children}</EmbeddedBody>;
  if (user?.role === 'Teacher') return <TeacherFrame title={title} subtitle={subtitle} actions={actions}>{children}</TeacherFrame>;
  if (user?.role === 'Admin') {
    return (
      <AcademicShell>
        <PageHead title={title} subtitle={subtitle} actions={actions} />
        {children}
      </AcademicShell>
    );
  }
  return <AppShell kicker="Student" title={title} subtitle={subtitle} actions={actions} links={STUDENT_LINKS}>{children}</AppShell>;
}

