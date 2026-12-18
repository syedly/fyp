import { Check } from 'lucide-react';
import BrandMark from './BrandMark';

const POINTS = [
  'Teachers run classes, attendance, and live quizzes',
  'Students join by code and track grades easily',
  'AI turns a topic or PDF into a ready quiz',
];

/**
 * Fixed split auth: brand left (md+), form right. Small screens = form only.
 * Optional: `wide` for long forms (admission), and `brandCopy` / `points` to change the brand panel text.
 */
export default function AuthShell({ title, subtitle, footer, children, wide = false, brandCopy, points = POINTS, mobileBrand = null }) {
  return (
    <div className="feham-auth-split">
      <aside className="feham-auth-brand" aria-label="Feham">
        <div className="feham-auth-brand-inner" data-enter>
          <BrandMark size="hero" variant="light" className="rounded-2xl" />
          <p className="feham-auth-urdu" lang="ur" dir="rtl">
            سمجھ کے ساتھ سیکھو
          </p>
          <p className="feham-auth-brand-copy">
            {brandCopy || 'Courses, live quizzes, attendance, and clear progress for teachers and students.'}
          </p>
          <ul className="feham-auth-points">
            {points.map((text) => (
              <li key={text}>
                <span className="feham-auth-check" aria-hidden="true">
                  <Check className="w-3.5 h-3.5" strokeWidth={3} />
                </span>
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="feham-auth-form-pane">
        <div className={`feham-auth-form-card ${wide ? 'is-wide' : ''}`} data-enter>
          {mobileBrand}
          <h1 className="feham-auth-form-title">{title}</h1>
          {subtitle && <p className="feham-auth-form-subtitle">{subtitle}</p>}
          <div className="feham-auth-form-body">{children}</div>
          {footer && <div className="feham-auth-form-footer">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
