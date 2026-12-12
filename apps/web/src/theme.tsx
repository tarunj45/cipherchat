import { createSignal } from 'solid-js';

type Theme = 'system' | 'dark' | 'light';

function savedTheme(): Theme {
  const theme = localStorage.getItem('cipherchat-theme');
  return theme === 'light' || theme === 'dark' ? theme : 'system';
}

function apply(theme: Theme) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function applySavedTheme() { apply(savedTheme()); }

export function ThemeSettings() {
  const [theme, setTheme] = createSignal(savedTheme());
  return <label class="theme-setting" for="appearance">Appearance
    <select id="appearance" value={theme()} onChange={(event) => {
      const next = event.currentTarget.value as Theme;
      setTheme(next); localStorage.setItem('cipherchat-theme', next); apply(next);
    }}>
      <option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option>
    </select>
  </label>;
}
