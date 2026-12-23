import '@fontsource-variable/inter/index.css'
import { listen } from '@tauri-apps/api/event'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { leave } from './design.ts'
import './styles.css'

// WebKit's own menu offers Back and Reload, which mean nothing in an app. Text fields keep theirs.
addEventListener('contextmenu', (e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault() })
// Leaving a field saves what was typed in it, so that also has to happen when the window closes.
void listen('closing', () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  void leave()
})
createRoot(document.getElementById('root')!).render(<App />)
