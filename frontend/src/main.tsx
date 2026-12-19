import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { DurumSaglayici } from './durum'
import './stil.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <DurumSaglayici><App /></DurumSaglayici>
    </BrowserRouter>
  </StrictMode>,
)
