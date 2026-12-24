import { Link } from 'react-router-dom';
import AuthShell from '../components/AuthShell';

/** Feham passwords are reset by the university office (no self-service email reset). */
export default function ForgotPassword() {
  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Your password is reset by the university office."
      footer={<p>Remembered it? <Link to="/login" className="feham-auth-link">Log in</Link></p>}
    >
      <div className="feham-alert text-sm space-y-2" role="status">
        <p><strong>Students:</strong> contact the Admission office with your roll number.</p>
        <p><strong>Teachers and staff:</strong> contact the administration.</p>
        <p>You will get a one-time password; log in with it and Feham asks you to choose a new one.</p>
      </div>
    </AuthShell>
  );
}
