import data from "./share-routes.json"

export type ShareRoute = Readonly<{
  path: string
  html: string
  sectionId?: string
  title: string
  description: string
  image: string
  imageAlt: string
  indexable: boolean
}>

export const SHARE_ROUTES: readonly ShareRoute[] = data
export const normalizePath = (path: string) => path.replace(/\/+$/, "") || "/"
export function routeFor(pathname: string) {
  return SHARE_ROUTES.find(route => route.path === normalizePath(pathname))
}
export function sectionHref(id: string) {
  const route = SHARE_ROUTES.find(entry => entry.sectionId === id)
  if (!route) throw new Error("Unknown share section " + id)
  return route.path
}
