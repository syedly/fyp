import { useEffect, useRef, useState } from 'react';

const WARNING_THRESHOLD = 1;
const AUTO_SUBMIT_THRESHOLD = 3;

export function useBlurDetection({ onWarning, onAutoSubmitTrigger, active }) {
  const [blurCount, setBlurCount] = useState(0);
  const countRef = useRef(0);
  // The listener lives as long as the quiz is open, so it reads the latest callbacks (they hold the current answers).
  const callbacks = useRef({});
  useEffect(() => { callbacks.current = { onWarning, onAutoSubmitTrigger }; });

  useEffect(() => {
    if (!active) return;

    function handleVisibilityChange() {
      if (document.hidden) {
        countRef.current += 1;
        setBlurCount(countRef.current);
        if (countRef.current >= AUTO_SUBMIT_THRESHOLD) {
          callbacks.current.onAutoSubmitTrigger(countRef.current);
        } else if (countRef.current >= WARNING_THRESHOLD) {
          callbacks.current.onWarning(countRef.current);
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
