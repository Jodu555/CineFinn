export const useDeveloperMode = () => {
    const globalStore = useGlobalStore();

    if (globalStore.developerMode == true) {
        return true;
    }

    const authStore = useAuthStore();
    if (authStore.loggedIn && authStore.user.settings.developerMode.value == true) {
        return true;
    }

    return false;
}
