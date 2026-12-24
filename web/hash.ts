export function parseHash(hash: string) {
  try {
    const [project, canvas, item] = decodeURIComponent(hash.slice(1)).split('/')
    return project && canvas ? { project, canvas, item } : null
  } catch {
    return null
  }
}
