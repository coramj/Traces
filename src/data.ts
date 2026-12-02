import type { Memory, Member, Trip } from './types'

export const members: Member[] = [
  { id: 'm1', name: 'Sofia Chen', initials: 'SC', color: '#cfb59e' },
  { id: 'm2', name: 'Alex Morgan', initials: 'AM', color: '#c7a8aa' },
  { id: 'm3', name: 'You', initials: 'YO', color: '#a6bba5' },
]
export const trips: Trip[] = [
  { id: 't1', name: 'A slower kind of summer', destination: 'Lisbon, Portugal', start: '2025-06-12', end: '2025-06-19', cover: 'https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=1200&q=85', members, description: 'Seven days, no rush. Little streets, long lunches, and the light we kept chasing.' },
  { id: 't2', name: 'Between the pines', destination: 'Dolomites, Italy', start: '2025-09-04', end: '2025-09-10', cover: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=900&q=85', members: [members[0], members[2]], description: 'Early walks and mountain air.' },
  { id: 't3', name: 'The long way home', destination: 'Kyoto, Japan', start: '2025-11-18', end: '2025-11-23', cover: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=900&q=85', members: [members[1], members[2]], description: 'A few quiet days on the way back.' },
]
const photos = [
  'https://images.unsplash.com/photo-1511739001486-6bfe10ce785f?auto=format&fit=crop&w=1000&q=85',
  'https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=1000&q=85',
  'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=1000&q=85',
  'https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=1000&q=85',
  'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=1000&q=85',
  'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1000&q=85',
]
export const memories: Memory[] = [
  { id: 'a1', tripId: 't1', title: 'The blue hour', note: 'We missed the tram and somehow found the best view.', image: photos[0], author: members[0], location: 'Miradouro da Graça', date: '2025-06-17', category: 'Viewpoint', lat: 38.7167, lng: -9.1314 },
  { id: 'a2', tripId: 't1', title: 'One more pastel', note: 'Warm from the oven. Obviously we got two.', image: photos[1], author: members[1], location: 'Alfama', date: '2025-06-16', category: 'Food', lat: 38.7111, lng: -9.1297 },
  { id: 'a3', tripId: 't1', title: 'Window seat', note: 'The whole city in one little yellow tram.', image: photos[2], author: members[2], location: 'Rua da Bica', date: '2025-06-15', category: 'Everyday', lat: 38.7101, lng: -9.1475 },
  { id: 'a4', tripId: 't1', title: 'An almost empty square', note: 'Morning light before the city woke up.', image: photos[3], author: members[0], location: 'Praça do Comércio', date: '2025-06-14', category: 'Place', lat: 38.7075, lng: -9.1364 },
  { id: 'a5', tripId: 't1', title: 'Past the last house', note: 'We kept walking. It was worth it.', image: photos[4], author: members[1], location: 'Belém waterfront', date: '2025-06-13', category: 'Walk', lat: 38.6978, lng: -9.2066 },
  { id: 'a6', tripId: 't1', title: '', note: 'No words needed for this one.', image: photos[5], author: members[2], location: 'Miradouro das Portas do Sol', date: '2025-06-12', category: 'Viewpoint', lat: 38.7115, lng: -9.1303 },
]
