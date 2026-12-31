/**
 * Web fonts, added by script on purpose: as an @import in the CSS they held back the whole page, which stayed empty on a
 * slow connection until Google answered. Now the page shows at once in the system font and changes when they arrive.
 */
const FAMILIES = ['Manrope:wght@500;600;700;800', 'Source+Sans+3:wght@400;500;600;700', 'Inter:wght@400;500;600;700', 'Noto+Nastaliq+Urdu:wght@500;600;700'];

const link = document.createElement('link');
link.rel = 'stylesheet';
link.href = `https://fonts.googleapis.com/css2?${FAMILIES.map((f) => `family=${f}`).join('&')}&display=swap`;
document.head.append(link);
