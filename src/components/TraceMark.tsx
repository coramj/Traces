import { useState } from 'react'

type Props = { state?: 'idle' | 'thinking' | 'success' | 'error' | 'notification'; size?: 'sm' | 'md' | 'lg'; className?: string; animated?: boolean }
export function TraceMark({ state = 'idle', size = 'md', className = '', animated = false }: Props) {
  const [videoFailed, setVideoFailed] = useState(false)
  return <span className={`trace-mark trace-${size} trace-${state} ${className}`} aria-label={`Trace ${state}`}>
    {animated && !videoFailed ? <video className="trace-video" src="/assets/trace.mp4" muted playsInline autoPlay loop onError={() => setVideoFailed(true)} /> : <img src="/assets/trace.png" alt="" onError={(event) => { event.currentTarget.style.display = 'none' }} />}
  </span>
}
