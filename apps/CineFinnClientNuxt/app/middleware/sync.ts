import { useAuthGuard } from '~/composables/useAuthGuard';

/**
 * Sync is login-only and still behind the opt-in beta flag. The server keeps
 * its own authorization; this middleware only mirrors the legacy UI gate.
 */
export default defineNuxtRouteMiddleware(async (to) => {
    const { run } = useAuthGuard();
    const result = await run(to);

    if (result === 'anonymous') {
        return navigateTo('/login');
    }
    if (result === 'redirect-onboarding') {
        return navigateTo('/onboarding');
    }

    const authStore = useAuthStore();
    if (!authStore.user?.settings?.enableBetaFeatures?.value) {
        return navigateTo('/');
    }
});
