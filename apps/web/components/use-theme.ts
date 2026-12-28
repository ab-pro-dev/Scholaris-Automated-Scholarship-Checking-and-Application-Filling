'use client';

import { useEffect, useState } from 'react';

export function useTheme() {
  const [isDark, setIsDark] = useState(true);
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains('dark'));
  }, []);

  function toggleTheme() {
    const dark = document.documentElement.classList.toggle('dark');
    setIsDark(dark);
    try {
      localStorage.setItem('scholaris-theme', dark ? 'dark' : 'light');
    } catch {
      // The current page can still change theme when storage is disabled.
    }
  }
  return { isDark, toggleTheme };
}
