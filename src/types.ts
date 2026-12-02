export type Member = { id: string; name: string; initials: string; color: string; email?: string }
export type Trip = { id: string; name: string; destination: string; start: string; end: string; cover: string; members: Member[]; description: string; localOnly?: boolean }
export type Memory = { id: string; tripId: string; title: string; note: string; image: string; author: Member; location: string; date: string; category: string; lat: number | null; lng: number | null; localOnly?: boolean; localImageId?: string; cloudStatus?: 'local' | 'pending' | 'uploaded' }
export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; time: string }
