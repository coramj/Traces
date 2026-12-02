type LocalPhoto = { id: string; tripId: string; blob: Blob; fileName: string; savedAt: string; cloudStatus: 'local' | 'pending' }
const databaseName = 'traces-local-media'
const storeName = 'photos'
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export async function savePhotoLocally(file: File, tripId: string) {
  const id = crypto.randomUUID()
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).put({ id, tripId, blob: file, fileName: file.name, savedAt: new Date().toISOString(), cloudStatus: 'local' } satisfies LocalPhoto)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })
  database.close()
  return id
}
export async function readLocalPhoto(id: string) {
  const database = await openDatabase()
  const photo = await new Promise<LocalPhoto | undefined>((resolve, reject) => {
    const request = database.transaction(storeName, 'readonly').objectStore(storeName).get(id)
    request.onsuccess = () => resolve(request.result as LocalPhoto | undefined)
    request.onerror = () => reject(request.error)
  })
  database.close()
  return photo?.blob
}
