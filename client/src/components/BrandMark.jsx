import { Link } from 'react-router-dom';

const SIZES = {
  sm: 'h-9',
  md: 'h-11',
  lg: 'h-20',
  hero: 'h-28 sm:h-32',
  panel: 'h-36 sm:h-44 lg:h-52 max-w-[min(100%,22rem)]',
};

/**
 * FEHAM logo (transparent / light-friendly). Use `to` for a home link.
 * `variant`: "light" uses the soft light plate asset; default is transparent PNG.
 */
export default function BrandMark({
  size = 'md',
  to,
  className = '',
  alt = 'Feham',
  variant = 'default',
}) {
  const src = variant === 'light' ? '/feham-logo-light.png' : '/feham-logo.png';
  const img = (
    <img
      src={src}
      alt={alt}
      className={`feham-logo ${SIZES[size] || SIZES.md} w-auto object-contain ${className}`}
      decoding="async"
    />
  );
  if (to) {
    return (
      <Link
        to={to}
        className="inline-flex items-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded-lg"
      >
        {img}
      </Link>
    );
  }
  return img;
}
