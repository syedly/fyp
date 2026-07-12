import { useEffect, useRef, useState } from 'react';

const WARNING_THRESHOLD = 1;
const AUTO_SUBMIT_THRESHOLD = 3;

export function useBlurDetection({ onWarning, onAutoSubmitTrigger, active }) {
  const [blurCount, setBlurCount] = useState(0);
  const countRef = useRef(0);

  useEffect(() => {
    if (!active) return;

    function handleVisibilityChange() {
      if (document.hidden) {
        countRef.current += 1;
        setBlurCount(countRef.current);
        if (countRef.current >= AUTO_SUBMIT_THRESHOLD) {
          onAutoSubmitTrigger();
        } else if (countRef.current >= WARNING_THRESHOLD) {
          onWarning(countRef.current);
        }
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleVisibilityChange);
    };
  }, [active]);

  return blurCount;
}
