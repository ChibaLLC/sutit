<script setup lang="ts">
  import { X, Upload, Loader2, AlertCircle, FileCheck, ExternalLink } from "lucide-vue-next";
  import { ref, computed } from "vue";
  import { toast } from "vue-sonner";
  import type { FormField } from "~~/shared/types";
  import { MAX_UPLOAD_BYTES } from "~~/shared/utils/form-validation";

  const props = defineProps<{
    field: FormField;
    modelValue: any;
    error?: string | null;
  }>();

  const emit = defineEmits<{
    "update:modelValue": [value: any];
    uploading: [value: boolean];
  }>();

  const uploading = ref(false);
  const errorId = computed(() => `${props.field.id}-error`);
  const invalid = computed(() => (props.error ? true : undefined));
  // Stored files get a generated name, so remember what the user picked for display.
  const originalName = ref<string | null>(null);
  const dragging = ref(false);
  const maxUploadMb = MAX_UPLOAD_BYTES / 1024 / 1024;

  const fileUrl = computed(() => (typeof props.modelValue === "string" ? props.modelValue : ""));
  const fileName = computed(() => originalName.value ?? fileUrl.value.split("/").pop() ?? "");
  const isImage = computed(() => /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(fileUrl.value));

  const formatSize = (bytes: number) =>
    bytes < 1024 * 1024
      ? `${Math.ceil(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

  const uploadFile = async (file: File) => {
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error(`"${file.name}" is ${formatSize(file.size)}. The limit is ${maxUploadMb} MB.`);
      return;
    }
    uploading.value = true;
    emit("uploading", true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const { data } = await $fetch("/api/uploads", { method: "POST", body: fd });
      originalName.value = file.name;
      emit("update:modelValue", (data as any)?.path ?? file.name);
    } catch (e: any) {
      toast.error(e?.data?.message || "Upload failed. Please try again.");
    } finally {
      uploading.value = false;
      emit("uploading", false);
    }
  };

  const handleFileUpload = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) await uploadFile(file);
  };

  const handleDrop = async (event: DragEvent) => {
    dragging.value = false;
    const file = event.dataTransfer?.files?.[0];
    if (file && !uploading.value) await uploadFile(file);
  };

  const removeFile = () => {
    originalName.value = null;
    emit("update:modelValue", null);
  };

  const toggleMultiselect = (option: string) => {
    const current: string[] = Array.isArray(props.modelValue) ? [...props.modelValue] : [];
    const idx = current.indexOf(option);
    if (idx > -1) current.splice(idx, 1);
    else current.push(option);
    emit("update:modelValue", current);
  };

  const hasOption = (option: string) =>
    Array.isArray(props.modelValue) && props.modelValue.includes(option);

  const optionClass = (selected: boolean) => [
    "flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm transition-colors hover:bg-muted/50",
    selected ? "border-primary bg-primary/5" : "",
    props.error && !selected ? "border-destructive/50" : "",
  ];
</script>

<template>
  <div :id="`field-${field.id}`" class="scroll-mt-28 space-y-2" :data-invalid="invalid">
    <!-- Label -->
    <Label :for="field.id" class="text-sm font-medium" :class="error ? 'text-destructive' : ''">
      {{ field.label }}
      <span v-if="field.required" class="text-destructive" aria-hidden="true">*</span>
      <span v-else class="text-muted-foreground text-xs font-normal">(optional)</span>
    </Label>
    <FormsDescription
      v-if="field.description"
      :content="field.description"
      class="[&_div]:text-muted-foreground [&_div]:text-xs"
    />

    <!-- Text / Email / Phone / URL / Number -->
    <Input
      v-if="['text', 'email', 'phone', 'url', 'number'].includes(field.type)"
      :id="field.id"
      :type="field.type === 'phone' ? 'tel' : field.type"
      :inputmode="
        field.type === 'phone'
          ? 'tel'
          : field.type === 'number'
            ? 'decimal'
            : field.type === 'email'
              ? 'email'
              : field.type === 'url'
                ? 'url'
                : undefined
      "
      :autocomplete="field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : undefined"
      :model-value="modelValue ?? ''"
      @update:model-value="emit('update:modelValue', $event)"
      :placeholder="field.placeholder"
      :aria-required="field.required || undefined"
      :aria-invalid="invalid"
      :aria-describedby="error ? errorId : undefined"
      class="h-11"
    />

    <!-- Textarea -->
    <Textarea
      v-else-if="field.type === 'textarea'"
      :id="field.id"
      :model-value="modelValue ?? ''"
      @update:model-value="emit('update:modelValue', $event)"
      :placeholder="field.placeholder"
      :aria-required="field.required || undefined"
      :aria-invalid="invalid"
      :aria-describedby="error ? errorId : undefined"
      rows="4"
      class="resize-none"
    />

    <!-- Date -->
    <Input
      v-else-if="field.type === 'date'"
      :id="field.id"
      type="date"
      :model-value="modelValue ?? ''"
      @update:model-value="emit('update:modelValue', $event)"
      :aria-required="field.required || undefined"
      :aria-invalid="invalid"
      :aria-describedby="error ? errorId : undefined"
      class="h-11"
    />

    <!-- Select -->
    <Select
      v-else-if="field.type === 'select'"
      :model-value="modelValue"
      @update:model-value="emit('update:modelValue', $event)"
    >
      <SelectTrigger
        :id="field.id"
        class="h-11 w-full"
        :aria-invalid="invalid"
        :aria-describedby="error ? errorId : undefined"
      >
        <SelectValue :placeholder="field.placeholder || 'Select an option'" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem v-for="opt in field.options" :key="opt" :value="opt">{{ opt }}</SelectItem>
      </SelectContent>
    </Select>

    <!-- Radio -->
    <RadioGroup
      v-else-if="field.type === 'radio'"
      :id="field.id"
      :model-value="modelValue"
      @update:model-value="emit('update:modelValue', $event)"
      :aria-invalid="invalid"
      :aria-describedby="error ? errorId : undefined"
      class="space-y-2"
    >
      <label
        v-for="(opt, i) in field.options"
        :key="opt"
        :for="`${field.id}-${i}`"
        :class="optionClass(modelValue === opt)"
      >
        <RadioGroupItem :id="`${field.id}-${i}`" :value="opt" />
        <span class="flex-1">{{ opt }}</span>
      </label>
    </RadioGroup>

    <!-- Multiselect -->
    <div
      v-else-if="field.type === 'multiselect'"
      :id="field.id"
      role="group"
      :aria-describedby="error ? errorId : undefined"
      class="space-y-2"
    >
      <label
        v-for="(opt, i) in field.options"
        :key="opt"
        :for="`${field.id}-${i}`"
        :class="optionClass(hasOption(opt))"
      >
        <Checkbox
          :id="`${field.id}-${i}`"
          :model-value="hasOption(opt)"
          @update:model-value="toggleMultiselect(opt)"
        />
        <span class="flex-1">{{ opt }}</span>
      </label>
      <p v-if="(modelValue ?? []).length" class="text-primary text-xs font-medium">
        {{ (modelValue ?? []).length }} selected
      </p>
    </div>

    <!-- Checkbox -->
    <label
      v-else-if="field.type === 'checkbox'"
      :for="`${field.id}-check`"
      :class="optionClass(!!modelValue)"
    >
      <Checkbox
        :id="`${field.id}-check`"
        :model-value="!!modelValue"
        @update:model-value="emit('update:modelValue', !!$event)"
        :aria-invalid="invalid"
        :aria-describedby="error ? errorId : undefined"
      />
      <span class="flex-1">{{ field.placeholder || "I agree" }}</span>
    </label>

    <!-- Toggle -->
    <label
      v-else-if="field.type === 'toggle'"
      :for="`${field.id}-switch`"
      class="flex cursor-pointer items-center justify-between rounded-lg border p-3 text-sm"
      :class="error ? 'border-destructive/50' : ''"
    >
      <span>{{ field.placeholder || field.label }}</span>
      <Switch
        :id="`${field.id}-switch`"
        :model-value="!!modelValue"
        @update:model-value="emit('update:modelValue', $event)"
        :aria-invalid="invalid"
        :aria-describedby="error ? errorId : undefined"
      />
    </label>

    <!-- File -->
    <div v-else-if="field.type === 'file'" class="space-y-2">
      <div
        v-if="modelValue && !uploading"
        class="bg-muted/50 flex items-center gap-3 rounded-lg border p-3 text-sm"
      >
        <img
          v-if="isImage"
          :src="fileUrl"
          :alt="fileName"
          class="h-14 w-14 shrink-0 rounded-md border object-cover"
        />
        <FileCheck v-else class="text-primary h-5 w-5 shrink-0" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium">{{ fileName }}</p>
          <a
            :href="fileUrl"
            target="_blank"
            rel="noopener"
            class="text-primary inline-flex items-center gap-1 text-xs hover:underline"
          >
            View file <ExternalLink class="h-3 w-3" />
          </a>
        </div>
        <label
          :for="field.id"
          class="hover:bg-accent cursor-pointer rounded-md px-2 py-1.5 text-xs font-medium"
        >
          Replace
        </label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="h-8 w-8 p-0"
          aria-label="Remove file"
          @click="removeFile"
        >
          <X class="h-4 w-4" />
        </Button>
      </div>
      <label
        v-else
        :for="field.id"
        class="hover:border-primary/50 hover:bg-primary/5 focus-within:ring-ring/50 flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-4 text-center transition-colors focus-within:ring-[3px]"
        :class="[
          error ? 'border-destructive/60' : '',
          dragging ? 'border-primary bg-primary/5' : '',
          uploading ? 'pointer-events-none' : '',
        ]"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="handleDrop"
      >
        <Loader2 v-if="uploading" class="text-muted-foreground h-5 w-5 animate-spin" />
        <Upload v-else class="text-muted-foreground h-5 w-5" />
        <span class="text-sm font-medium">
          {{ uploading ? "Uploading..." : "Click to upload or drag a file here" }}
        </span>
        <span v-if="!uploading" class="text-muted-foreground text-xs">
          Any file type, up to {{ maxUploadMb }} MB
        </span>
      </label>
      <input
        :id="field.id"
        type="file"
        class="sr-only"
        :disabled="uploading"
        :aria-invalid="invalid"
        :aria-describedby="error ? errorId : undefined"
        @change="handleFileUpload"
      />
    </div>

    <!-- Error -->
    <p
      v-if="error"
      :id="errorId"
      class="text-destructive flex items-center gap-1.5 text-xs font-medium"
      role="alert"
    >
      <AlertCircle class="h-3.5 w-3.5 shrink-0" />
      {{ error }}
    </p>
  </div>
</template>
