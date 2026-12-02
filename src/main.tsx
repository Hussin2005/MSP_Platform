import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ThemeProvider } from '@/features/theme/ThemeProvider'
import { ToastProvider } from '@/features/toast/ToastProvider'
import './index.css'
import { installTranslationGuard } from '@/lib/translationGuard'

installTranslationGuard()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ThemeProvider>
  </StrictMode>,
)
