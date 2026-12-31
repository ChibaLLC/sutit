<script setup lang="ts">
  import { ref } from "vue";
  import { toast } from "vue-sonner";
  import type { FormSchema } from "~~/shared/types";

  import { authHeaders } from "~/lib/auth-client";
  import { formSaveErrorMessage } from "~/utils/form-save-error";

  definePageMeta({
    middleware: ["auth"],
  });

  const isSubmitting = ref(false);

  const handleCreate = async (form: FormSchema) => {
    if (isSubmitting.value) return;
    isSubmitting.value = true;

    try {
      await $fetch("/api/forms", {
        method: "POST",
        body: form,
        headers: { ...(await authHeaders()) },
      });

      toast.success("Form created successfully");
      await navigateTo("/forms");
    } catch (error: any) {
      const status = error?.statusCode ?? error?.status;

      if (status === 422 && error?.data?.data?.errors) {
        const errors = error.data.data.errors.slice(0, 3);
        toast.error("Please fix these before creating your form", {
          duration: 10000,
          description: errors.map((e: any) => `${e.field}: ${e.message}`).join("\n"),
        });
      } else if (status === 409) {
        toast.error("That form link is already taken", {
          description: "Go back to Basics and choose a different link.",
        });
      } else if (status === 401) {
        toast.error("Session expired");
        await navigateTo("/auth/login");
      } else {
        toast.error("Your form wasn't created", {
          description: formSaveErrorMessage(error),
          duration: 10000,
        });
      }
    } finally {
      isSubmitting.value = false;
    }
  };
</script>

<template>
  <CreateFormWizard :is-submitting="isSubmitting" @submit="handleCreate" />
</template>
