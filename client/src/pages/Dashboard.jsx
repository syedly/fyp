import React from 'react';
import { useAuth } from '../context/AuthContext';
import TeacherDashboard from '../components/TeacherDashboard';
import StudentDashboard from '../components/StudentDashboard';

export default function Dashboard() {
  const { user } = useAuth();
  return user?.role === 'Teacher' ? <TeacherDashboard /> : <StudentDashboard />;
}
