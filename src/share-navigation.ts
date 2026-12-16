// Use in the existing SPA. Standalone pages keep native document navigation.
import { useEffect, useSyncExternalStore } from "react"
import { normalizePath, routeFor, SHARE_ROUTES } from "./share-routes"

const changed = "tiltshield:location"
function subscribe(update: () => void) {
  const events = [changed, "popstate", "hashchange"]
  events.forEach(event => window.addEventListener(event, update))
  return () => events.forEach(event => window.removeEventListener(event, update))
}

function activePath() {
  const path = normalizePath(location.pathname)
  if (path === "/" && location.hash) {
    return SHARE_ROUTES.find(r => r.sectionId === location.hash.slice(1))?.path ?? path
  }
  return path
}

// Use instead of reading location.pathname once in Header and Footer.
export function useCurrentSharePath() {
  return useSyncExternalStore(subscribe, activePath, () => "/")
}

export function useSectionNavigation() {
  useEffect(() => {
    const initial = routeFor(location.pathname)
    if (!initial || (initial.path !== "/" && !initial.sectionId)) return

    let frame = 0
    let disposed = false
    // A cold load lands before the web fonts finish, and their swap can move the target.
    // Align once more after fonts and the page load, unless the reader has scrolled, typed or navigated.
    function realignAfterLoad(target: HTMLElement) {
      const href = location.href
      let moved = false
      const inputs = ["wheel", "touchstart", "keydown", "pointerdown"]
      const stop = () => { moved = true }
      inputs.forEach(type => window.addEventListener(type, stop, { passive: true, once: true }))
      const loaded = document.readyState === "complete" ? Promise.resolve() : new Promise(done => window.addEventListener("load", done, { once: true }))
      Promise.all([document.fonts.ready, loaded]).then(() => requestAnimationFrame(() => {
        inputs.forEach(type => window.removeEventListener(type, stop))
        if (!disposed && !moved && location.href === href && target.isConnected) target.scrollIntoView({ block: "start", behavior: "instant" })
      }))
    }
    function land(mode: "initial" | "history" | "click") {
      cancelAnimationFrame(frame)
      const route = routeFor(location.pathname)
      if (!route) return
      document.title = route.title
      document.querySelector('meta[name="description"]')?.setAttribute("content", route.description)
      const hash = location.hash.slice(1)
      // Leave ordinary fragments and the native skip link alone.
      if (hash && hash !== "top" && !SHARE_ROUTES.some(r => r.sectionId === hash)) return
      const id = hash || route.sectionId || (mode === "initial" ? "" : "top")
      if (!id) return
      frame = requestAnimationFrame(() => {
        const target = document.getElementById(id)
        if (!target) return
        if (mode === "history" && !hash && !route?.sectionId && typeof history.state?.tsHomeY === "number") {
          window.scrollTo({ top: history.state.tsHomeY, behavior: "instant" })
          return
        }
        if (mode === "click") {
          const focus = target.querySelector<HTMLElement>("h1,h2") ?? target
          if (!focus.hasAttribute("tabindex")) focus.tabIndex = -1
          focus.focus({ preventScroll: true })
        }
        const smooth = mode === "click" && !matchMedia("(prefers-reduced-motion: reduce)").matches
        target.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "instant" })
        if (mode === "initial") realignAfterLoad(target)
      })
    }

    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return
      const href = a.getAttribute("href")
      if (!href?.startsWith("/") || href.startsWith("//")) return
      const to = new URL(a.href)
      const next = routeFor(to.pathname)
      const top = href === "/#top"
      if (to.origin !== location.origin || (!top && (to.hash || !next?.sectionId))) return
      if (!document.getElementById(top ? "top" : next?.sectionId ?? "")) return
      if (!to.search) to.search = location.search
      to.pathname = normalizePath(to.pathname)
      e.preventDefault()
      if (to.href !== location.href) {
        if (location.pathname === "/" && !location.hash) {
          history.replaceState({ ...history.state, tsHomeY: window.scrollY }, "", location.href)
        }
        history.pushState(null, "", to.href)
        window.dispatchEvent(new Event(changed))
      }
      land("click")
    }

    const onHistory = () => land("history")
    window.addEventListener("popstate", onHistory)
    window.addEventListener("hashchange", onHistory)
    document.addEventListener("click", onClick)
    land("initial")
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      document.removeEventListener("click", onClick)
      window.removeEventListener("hashchange", onHistory)
      window.removeEventListener("popstate", onHistory)
    }
  }, [])
}
