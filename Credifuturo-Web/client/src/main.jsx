import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { MotionConfig } from 'framer-motion'

import GlobalErrorBoundary from './components/GlobalErrorBoundary'
import { UiProvider } from './context/UiContext'

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <GlobalErrorBoundary>
            {/* «user»: framer-motion no mueve nada si el equipo pide reducir movimiento */}
            <MotionConfig reducedMotion="user">
                <UiProvider>
                    <App />
                </UiProvider>
            </MotionConfig>
        </GlobalErrorBoundary>
    </React.StrictMode>,
)
