/**
 * A student site preview. The document comes from the server's renderer (the same one the live page uses) and runs
 * in a sandboxed srcdoc iframe with ONLY allow-scripts: never together with allow-same-origin, so the site's
 * JavaScript gets an opaque origin and cannot read this app's cookies, storage or sign-in token, or reach the parent
 * page. The preview sends no messages to this page and none are listened for.
 */
export default function SitePreviewFrame({ html, title, device = 'desktop', reloadKey = 0, className = '' }) {
  const mobile = device === 'mobile';
  return (
    <div className={`flex h-full w-full justify-center overflow-auto bg-[#e7eeec] ${mobile ? 'p-4' : ''} ${className}`}>
      <iframe
        key={reloadKey}
        title={title}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={html || ''}
        className={`h-full border-0 bg-white ${mobile ? 'w-[390px] max-w-full rounded-[28px] shadow-xl ring-8 ring-slate-800' : 'w-full'}`}
      />
    </div>
  );
}
