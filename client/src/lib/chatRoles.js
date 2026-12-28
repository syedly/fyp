// What Feham AI does for each role: the chat's badge, greeting, scope and starter prompts.
// Display only: the server decides which tools a user gets and checks permissions on every call.
import {
  BookOpen,
  CalendarPlus,
  ClipboardList,
  FileSearch,
  GraduationCap,
  Megaphone,
  NotebookPen,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';

export const CHAT_ROLES = {
  Admin: {
    badge: 'Admin assistant',
    icon: ShieldCheck,
    greeting: 'Main aap ka admin assistant hoon. Kisi bhi student ya teacher ka naam, roll number ya ID likhein.',
    can: [
      { icon: FileSearch, text: 'Student / teacher ka complete record aur PDF report' },
      { icon: UserCheck, text: 'Unassigned courses par teacher allocation (confirm ke baad)' },
      { icon: CalendarPlus, text: 'University calendar mein events add karna' },
    ],
    limit: 'Koi bhi change aap ke confirm kiye baghair nahi hota, aur sirf wohi kaam jo aap ke role mein allowed hain.',
    starters: [
      { icon: Users, text: 'Syed Hassan ki complete report do' },
      { icon: UserCheck, text: 'Show unassigned courses and suggest teachers' },
      { icon: CalendarPlus, text: 'Add Pakistan Day holiday on 23 March to the calendar' },
      { icon: FileSearch, text: 'Find teacher with faculty id FAC-2026-052' },
    ],
  },
  Teacher: {
    badge: 'Teaching assistant',
    icon: GraduationCap,
    greeting: 'Main aap ka teaching assistant hoon. Aap ke courses ke liye material aur planning mein madad karunga.',
    can: [
      { icon: NotebookPen, text: 'Lesson plans, quizzes, assignments aur papers' },
      { icon: Megaphone, text: 'Class announcements aur messages ka draft' },
      { icon: BookOpen, text: 'Topics ko asaan alfaaz mein samjhana' },
    ],
    limit: 'Student records, fees, allocation aur calendar admin office ke paas hain; marks aur attendance aap Feham mein khud lagate hain.',
    starters: [
      { icon: ClipboardList, text: 'Make a 10-question MCQ quiz for my course' },
      { icon: NotebookPen, text: 'Draft a lesson plan for my next lecture' },
      { icon: Megaphone, text: 'Write an announcement about the mid-term for my class' },
      { icon: BookOpen, text: 'Explain this topic in simple words' },
    ],
  },
  Student: {
    badge: 'Study companion',
    icon: Sparkles,
    greeting: 'Main Feham AI hoon. Aap ki parhai mein kaise madad karun?',
    can: [
      { icon: BookOpen, text: 'Topics step-by-step samjhana' },
      { icon: ClipboardList, text: 'Practice quizzes aur study plan' },
      { icon: GraduationCap, text: 'Aap ki apni attendance aur results ka jaiza' },
    ],
    limit: 'Graded kaam (assignment, quiz, exam) main aap ke liye nahi likhta, aur sirf aap ka apna data dekh sakta hoon.',
    starters: [
      { icon: BookOpen, text: 'Explain this topic in simple words' },
      { icon: GraduationCap, text: 'Show my attendance and results' },
      { icon: ClipboardList, text: 'Quiz me on what I just learned' },
      { icon: NotebookPen, text: 'Make me a 5-day study plan' },
    ],
  },
};

export function chatRoleFor(role) {
  return CHAT_ROLES[role] || CHAT_ROLES.Student;
}
