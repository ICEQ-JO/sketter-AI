import { createRoot } from 'react-dom/client'
import '@fontsource/jersey-10/400.css'
import '@fontsource/departure-mono/400.css'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './style.css'
import { App } from './App.tsx'

createRoot(document.getElementById('root')!).render(<App />)
