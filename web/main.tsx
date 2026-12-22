import { createRoot } from 'react-dom/client'
import '@fontsource-variable/onest'
import '@fontsource-variable/shantell-sans'
import '@fontsource-variable/geist-mono'
import '@fontsource/jersey-10'
import './style.css'
import { App } from './App.tsx'

createRoot(document.getElementById('root')!).render(<App />)
