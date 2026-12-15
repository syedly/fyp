import React from 'react';
import { useAuth } from '../context/AuthContext';
import TeacherDashboard from '../components/TeacherDashboard';
import StudentDashboard from '../components/StudentDashboard';
import AdminDashboard from '../components/AdminDashboard';

export default function Dashboard() {
  const { user } = useAuth();
  if (user?.role === 'Admin') return <AdminDashboard />;
  if (user?.role === 'Teacher') return <TeacherDashboard />;
  return <StudentDashboard />;
}
