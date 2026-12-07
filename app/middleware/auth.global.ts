// Every page needs a signed-in user with the right role; the server checks again on every request.
export default defineNuxtRouteMiddleware(async (to) => {
  const me = useMe()
  if (!me.value.loaded) await refreshMe()
  const { user, setupNeeded } = me.value
  if (setupNeeded) return to.path === '/setup' ? undefined : navigateTo('/setup')
  if (!user) return to.path === '/login' ? undefined : navigateTo('/login')
  if (user.mustChangePassword && to.path !== '/password') return navigateTo('/password')
  if (to.path === '/' || to.path === '/login' || to.path === '/setup') return navigateTo(HOME[user.role])
  const roles = to.meta.roles as Role[] | undefined
  if (roles && !roles.includes(user.role)) return navigateTo(HOME[user.role])
})
