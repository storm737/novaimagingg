import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import HologramApp from './hologram/HologramApp'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HologramApp />
  </StrictMode>,
)
