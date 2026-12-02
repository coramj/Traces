import type { CapacitorConfig } from '@capacitor/cli'
const config: CapacitorConfig = { appId: 'com.traces.travel', appName: 'TRACES', webDir: 'dist', bundledWebRuntime: false, android: { useLegacyBridge: true }, plugins: { CapacitorHttp: { enabled: true } } }
export default config
