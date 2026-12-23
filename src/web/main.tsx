import '@fontsource-variable/inter/index.css'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './styles.css'

// WebKit's own menu offers Back and Reload, which mean nothing in an app. Text fields keep theirs.
addEventListener('contextmenu', (e) => {
  if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) e.preventDefault()
})
createRoot(document.getElementById('root')!).render(<App />)
