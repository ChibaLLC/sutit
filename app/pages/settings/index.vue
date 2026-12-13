<script setup lang="ts">
  import {
    BadgeCheck,
    Github,
    KeyRound,
    Laptop,
    Link2,
    Loader2,
    LogOut,
    Mail,
    MonitorSmartphone,
    Smartphone,
    User,
    Wallet,
  } from "lucide-vue-next";
  import { computed, onMounted, reactive, ref } from "vue";
  import { toast } from "vue-sonner";

  import { authClient } from "~/lib/auth-client";
  import { useAuthStore } from "~/stores/auth";

  definePageMeta({ middleware: ["auth"] });
  useHead({ title: "Settings" });

  const authStore = useAuthStore();

  // ---------- Profile ----------
  const profile = reactive({ name: authStore.user?.name ?? "" });
  const savingProfile = ref(false);
  const profileDirty = computed(
    () => profile.name.trim() !== (authStore.user?.name ?? "") && profile.name.trim().length > 0,
  );

  const saveProfile = async () => {
    const name = profile.name.trim();
    if (name.length < 2) return toast.error("Name must be at least 2 characters");
    savingProfile.value = true;
    const { error } = await authClient.updateUser({ name });
    savingProfile.value = false;
    if (error) return toast.error(error.message || "Could not update your profile");
    if (authStore.user) authStore.user = { ...authStore.user, name };
    toast.success("Profile updated");
  };

  const sendingVerification = ref(false);
  const resendVerification = async () => {
    if (!authStore.user?.email) return;
    sendingVerification.value = true;
    const { error } = await authClient.sendVerificationEmail({
      email: authStore.user.email,
      callbackURL: "/settings",
    });
    sendingVerification.value = false;
    if (error) return toast.error(error.message || "Could not send the email");
    toast.success("Verification email sent. Check your inbox.");
  };

  // ---------- Accounts (password + social) ----------
  const accounts = ref<{ providerId: string; accountId: string }[]>([]);
  const accountsLoading = ref(true);
  const hasPassword = computed(() => accounts.value.some((a) => a.providerId === "credential"));
  const providers = [
    { id: "google", name: "Google", icon: Mail, description: "Sign in with your Google account" },
    { id: "github", name: "GitHub", icon: Github, description: "Sign in with your GitHub account" },
  ] as const;
  const isLinked = (id: string) => accounts.value.some((a) => a.providerId === id);
  const linkingProvider = ref<string | null>(null);

  const loadAccounts = async () => {
    accountsLoading.value = true;
    const { data, error } = await authClient.listAccounts();
    accountsLoading.value = false;
    if (error) return toast.error("Could not load connected accounts");
    accounts.value = (data ?? []) as any;
  };

  const connect = async (provider: "google" | "github") => {
    linkingProvider.value = provider;
    const { error } = await authClient.linkSocial({ provider, callbackURL: "/settings" });
    if (error) {
      linkingProvider.value = null;
      toast.error(error.message || `Could not connect ${provider}`);
    }
    // On success the browser is redirected to the provider.
  };

  const disconnect = async (provider: string) => {
    // Never let someone remove their last way to sign in.
    if (accounts.value.length <= 1) {
      return toast.error(
        "This is your only sign-in method. Set a password or connect another account first.",
      );
    }
    linkingProvider.value = provider;
    const { error } = await authClient.unlinkAccount({ providerId: provider });
    linkingProvider.value = null;
    if (error) return toast.error(error.message || "Could not disconnect");
    toast.success("Account disconnected");
    await loadAccounts();
  };

  // ---------- Password ----------
  const password = reactive({ current: "", next: "", confirm: "", signOutOthers: true });
  const savingPassword = ref(false);
  const passwordError = computed(() => {
    if (!password.next && !password.confirm) return null;
    if (password.next.length < 8) return "Use at least 8 characters";
    if (password.next === password.current)
      return "Choose a password different from the current one";
    if (password.confirm && password.next !== password.confirm) return "Passwords don't match";
    return null;
  });
  const canSavePassword = computed(
    () => password.current && password.next && password.confirm && !passwordError.value,
  );

  const changePassword = async () => {
    if (!canSavePassword.value) return;
    savingPassword.value = true;
    const { error } = await authClient.changePassword({
      currentPassword: password.current,
      newPassword: password.next,
      revokeOtherSessions: password.signOutOthers,
    });
    savingPassword.value = false;
    if (error) return toast.error(error.message || "Could not change your password");
    Object.assign(password, { current: "", next: "", confirm: "" });
    toast.success(
      password.signOutOthers
        ? "Password changed. Other devices were signed out."
        : "Password changed",
    );
    if (password.signOutOthers) await loadSessions();
  };

  // ---------- Sessions ----------
  type SessionRow = {
    id: string;
    token: string;
    userAgent?: string | null;
    ipAddress?: string | null;
    createdAt: string | Date;
    updatedAt: string | Date;
  };
  const sessions = ref<SessionRow[]>([]);
  const currentToken = ref<string | null>(null);
  const sessionsLoading = ref(true);
  const revoking = ref<string | null>(null);

  const loadSessions = async () => {
    sessionsLoading.value = true;
    const [list, current] = await Promise.all([authClient.listSessions(), authClient.getSession()]);
    sessionsLoading.value = false;
    if (list.error) return toast.error("Could not load your devices");
    currentToken.value = current.data?.session?.token ?? null;
    sessions.value = ((list.data ?? []) as SessionRow[]).sort(
      (a, b) =>
        Number(b.token === currentToken.value) - Number(a.token === currentToken.value) ||
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  };

  const describeDevice = (ua?: string | null) => {
    if (!ua) return { name: "Unknown device", icon: MonitorSmartphone };
    const browser = /Edg\//.test(ua)
      ? "Edge"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
    const os = /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X/.test(ua)
            ? "macOS"
            : /Linux/.test(ua)
              ? "Linux"
              : "";
    const mobile = /Android|iPhone|iPad|Mobile/.test(ua);
    return { name: os ? `${browser} on ${os}` : browser, icon: mobile ? Smartphone : Laptop };
  };

  const when = (d: string | Date) =>
    new Date(d).toLocaleString(undefined, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

  const revokeSession = async (token: string) => {
    revoking.value = token;
    const { error } = await authClient.revokeSession({ token });
    revoking.value = null;
    if (error) return toast.error("Could not sign out that device");
    toast.success("Device signed out");
    await loadSessions();
  };

  const revokeOthers = async () => {
    revoking.value = "others";
    const { error } = await authClient.revokeOtherSessions();
    revoking.value = null;
    if (error) return toast.error("Could not sign out other devices");
    toast.success("Signed out of all other devices");
    await loadSessions();
  };

  onMounted(() => {
    loadAccounts();
    loadSessions();
  });
</script>

<template>
  <main class="container mx-auto max-w-3xl space-y-6 px-4 py-8">
    <div>
      <h1 class="text-3xl font-bold tracking-tight">Settings</h1>
      <p class="text-muted-foreground mt-1">Your profile, sign-in methods and devices</p>
    </div>

    <!-- Profile -->
    <Card>
      <CardHeader>
        <CardTitle class="flex items-center gap-2"><User class="h-5 w-5" /> Profile</CardTitle>
        <CardDescription>How you appear to people who join your groups and forms</CardDescription>
      </CardHeader>
      <CardContent class="space-y-4">
        <div class="space-y-2">
          <Label for="name">Full name</Label>
          <Input
            id="name"
            v-model="profile.name"
            autocomplete="name"
            placeholder="Your name"
            @keydown.enter="profileDirty && saveProfile()"
          />
        </div>
        <div class="space-y-2">
          <Label for="email">Email</Label>
          <div class="flex flex-wrap items-center gap-2">
            <Input id="email" :model-value="authStore.user?.email ?? ''" disabled class="flex-1" />
            <Badge
              v-if="authStore.user?.emailVerified"
              variant="outline"
              class="gap-1 border-emerald-300 text-emerald-700 dark:text-emerald-400"
            >
              <BadgeCheck class="h-3.5 w-3.5" /> Verified
            </Badge>
            <Button
              v-else
              variant="outline"
              size="sm"
              :disabled="sendingVerification"
              @click="resendVerification"
            >
              <Loader2 v-if="sendingVerification" class="mr-1 h-3.5 w-3.5 animate-spin" />
              Verify email
            </Button>
          </div>
          <p class="text-muted-foreground text-xs">
            Contact support to change the email you sign in with.
          </p>
        </div>
      </CardContent>
      <CardFooter class="justify-end">
        <Button :disabled="!profileDirty || savingProfile" @click="saveProfile">
          <Loader2 v-if="savingProfile" class="mr-2 h-4 w-4 animate-spin" />
          Save changes
        </Button>
      </CardFooter>
    </Card>

    <!-- Password -->
    <Card v-if="accountsLoading || hasPassword">
      <CardHeader>
        <CardTitle class="flex items-center gap-2"><KeyRound class="h-5 w-5" /> Password</CardTitle>
        <CardDescription>Use at least 8 characters</CardDescription>
      </CardHeader>
      <CardContent>
        <form class="space-y-4" @submit.prevent="changePassword">
          <!-- Helps password managers associate the change with the right account -->
          <input
            type="email"
            :value="authStore.user?.email"
            autocomplete="username"
            class="hidden"
            readonly
          />
          <div class="space-y-2">
            <Label for="current-password">Current password</Label>
            <Input
              id="current-password"
              v-model="password.current"
              type="password"
              autocomplete="current-password"
            />
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2">
              <Label for="new-password">New password</Label>
              <Input
                id="new-password"
                v-model="password.next"
                type="password"
                autocomplete="new-password"
                :aria-invalid="passwordError && password.next ? true : undefined"
              />
            </div>
            <div class="space-y-2">
              <Label for="confirm-password">Confirm new password</Label>
              <Input
                id="confirm-password"
                v-model="password.confirm"
                type="password"
                autocomplete="new-password"
                :aria-invalid="
                  password.confirm && password.next !== password.confirm ? true : undefined
                "
              />
            </div>
          </div>
          <p v-if="passwordError" class="text-destructive text-xs font-medium" role="alert">
            {{ passwordError }}
          </p>
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox v-model="password.signOutOthers" />
            Sign out of all other devices
          </label>
          <div class="flex justify-end">
            <Button type="submit" :disabled="!canSavePassword || savingPassword">
              <Loader2 v-if="savingPassword" class="mr-2 h-4 w-4 animate-spin" />
              Change password
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>

    <!-- Connected accounts -->
    <Card>
      <CardHeader>
        <CardTitle class="flex items-center gap-2"
          ><Link2 class="h-5 w-5" /> Sign-in methods</CardTitle
        >
        <CardDescription>Connect accounts to sign in faster</CardDescription>
      </CardHeader>
      <CardContent class="space-y-3">
        <div v-if="accountsLoading" class="space-y-3">
          <div v-for="i in 2" :key="i" class="bg-muted h-16 animate-pulse rounded-lg" />
        </div>
        <template v-else>
          <div
            v-for="p in providers"
            :key="p.id"
            class="flex items-center justify-between gap-3 rounded-lg border p-4"
          >
            <div class="flex items-center gap-3">
              <div class="bg-muted flex h-10 w-10 items-center justify-center rounded-full">
                <component :is="p.icon" class="h-5 w-5" />
              </div>
              <div>
                <p class="font-medium">{{ p.name }}</p>
                <p class="text-muted-foreground text-sm">
                  {{ isLinked(p.id) ? "Connected" : p.description }}
                </p>
              </div>
            </div>
            <Button
              :variant="isLinked(p.id) ? 'outline' : 'default'"
              size="sm"
              :disabled="linkingProvider === p.id"
              @click="isLinked(p.id) ? disconnect(p.id) : connect(p.id)"
            >
              <Loader2 v-if="linkingProvider === p.id" class="mr-1 h-3.5 w-3.5 animate-spin" />
              {{ isLinked(p.id) ? "Disconnect" : "Connect" }}
            </Button>
          </div>
          <p v-if="!hasPassword" class="text-muted-foreground text-xs">
            You sign in with a connected account only. To add a password, use “Forgot password” on
            the sign-in page.
          </p>
        </template>
      </CardContent>
    </Card>

    <!-- Devices -->
    <Card>
      <CardHeader class="flex flex-row items-start justify-between gap-4 space-y-0">
        <div class="space-y-1.5">
          <CardTitle class="flex items-center gap-2">
            <MonitorSmartphone class="h-5 w-5" /> Devices
          </CardTitle>
          <CardDescription>Where you're signed in right now</CardDescription>
        </div>
        <Button
          v-if="sessions.length > 1"
          variant="outline"
          size="sm"
          :disabled="revoking === 'others'"
          @click="revokeOthers"
        >
          <Loader2 v-if="revoking === 'others'" class="mr-1 h-3.5 w-3.5 animate-spin" />
          <LogOut v-else class="mr-1 h-3.5 w-3.5" />
          Sign out others
        </Button>
      </CardHeader>
      <CardContent>
        <div v-if="sessionsLoading" class="space-y-3">
          <div v-for="i in 2" :key="i" class="bg-muted h-14 animate-pulse rounded-lg" />
        </div>
        <ul v-else class="divide-y rounded-lg border">
          <li v-for="s in sessions" :key="s.id" class="flex items-center gap-3 p-3">
            <component
              :is="describeDevice(s.userAgent).icon"
              class="text-muted-foreground h-5 w-5 shrink-0"
            />
            <div class="min-w-0 flex-1">
              <p class="flex items-center gap-2 text-sm font-medium">
                {{ describeDevice(s.userAgent).name }}
                <Badge v-if="s.token === currentToken" variant="secondary" class="text-[10px]"
                  >This device</Badge
                >
              </p>
              <p class="text-muted-foreground truncate text-xs">
                {{ s.ipAddress || "Unknown location" }} · Signed in {{ when(s.createdAt) }}
              </p>
            </div>
            <Button
              v-if="s.token !== currentToken"
              variant="ghost"
              size="sm"
              :disabled="revoking === s.token"
              @click="revokeSession(s.token)"
            >
              <Loader2 v-if="revoking === s.token" class="mr-1 h-3.5 w-3.5 animate-spin" />
              Sign out
            </Button>
          </li>
        </ul>
      </CardContent>
    </Card>

    <!-- Payouts live on each form -->
    <Card>
      <CardHeader>
        <CardTitle class="flex items-center gap-2"><Wallet class="h-5 w-5" /> Payouts</CardTitle>
        <CardDescription>
          Each paid form sends its money to its own M-Pesa phone, till or paybill. Set this in the
          form's settings.
        </CardDescription>
      </CardHeader>
      <CardFooter>
        <Button as-child variant="outline">
          <NuxtLink to="/forms">Manage forms</NuxtLink>
        </Button>
      </CardFooter>
    </Card>
  </main>
</template>
