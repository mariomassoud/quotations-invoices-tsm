import { useEffect } from 'react';
import { unsaved } from './api';

/** Warns before closing or reloading the tab while a form has unsaved changes. */
export function useUnsavedWarning() {
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved.now) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      unsaved.now = false;
    };
  }, []);
}
