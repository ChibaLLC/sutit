<script setup lang="ts">
  import { computed, ref } from "vue";

  /**
   * Single-series bar chart over time. One measure, one axis: show revenue and
   * responses as two views (toggle), never on a shared dual axis.
   */
  const props = defineProps<{
    points: { date: string; value: number }[];
    bucket: "day" | "week" | "month";
    label: string;
    format: (value: number) => string;
  }>();

  const hovered = ref<number | null>(null);

  const niceMax = (max: number) => {
    if (max <= 0) return 4;
    const exp = Math.pow(10, Math.floor(Math.log10(max)));
    const step = [1, 2, 2.5, 5, 10].find((m) => m * exp >= max / 4)! * exp;
    return Math.ceil(max / step) * step;
  };

  const max = computed(() => niceMax(Math.max(0, ...props.points.map((p) => p.value))));
  const ticks = computed(() => [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max.value * f)));

  const dateLabel = (iso: string, long = false) => {
    const d = new Date(iso);
    if (props.bucket === "month")
      return d.toLocaleDateString(undefined, { month: long ? "long" : "short", year: "numeric" });
    if (props.bucket === "week")
      return `${long ? "Week of " : ""}${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
    return d.toLocaleDateString(undefined, {
      weekday: long ? "short" : undefined,
      day: "numeric",
      month: "short",
    });
  };

  // Label roughly 6 positions on the x-axis so text never collides.
  const labelEvery = computed(() => Math.max(1, Math.ceil(props.points.length / 6)));

  const compact = (v: number) =>
    v >= 1_000_000
      ? `${(v / 1_000_000).toFixed(1)}M`
      : v >= 1000
        ? `${(v / 1000).toFixed(1)}K`
        : `${v}`;

  const active = computed(() => (hovered.value == null ? null : props.points[hovered.value]));
</script>

<template>
  <div class="relative">
    <!-- Tooltip -->
    <div
      v-if="active && hovered != null"
      class="bg-popover text-popover-foreground pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-md border px-3 py-2 text-xs whitespace-nowrap shadow-md"
      :style="{ left: `calc(2.5rem + (100% - 2.5rem) * ${(hovered + 0.5) / points.length})` }"
    >
      <p class="text-muted-foreground">{{ dateLabel(active.date, true) }}</p>
      <p class="text-sm font-semibold">{{ format(active.value) }}</p>
    </div>

    <div class="flex h-56 gap-2" aria-hidden="true">
      <!-- Y axis -->
      <div class="text-muted-foreground relative w-8 shrink-0 text-[10px] tabular-nums">
        <span
          v-for="t in ticks"
          :key="t"
          class="absolute right-0 -translate-y-1/2"
          :style="{ bottom: `${(t / max) * 100}%` }"
          >{{ compact(t) }}</span
        >
      </div>

      <!-- Plot -->
      <div class="relative flex-1" @mouseleave="hovered = null">
        <div
          v-for="t in ticks"
          :key="t"
          class="border-border/60 absolute inset-x-0 border-t"
          :class="t === 0 ? 'border-border' : 'border-dashed'"
          :style="{ bottom: `${(t / max) * 100}%` }"
        />
        <div class="absolute inset-0 flex items-end">
          <div
            v-for="(p, i) in points"
            :key="p.date"
            class="flex h-full flex-1 cursor-default items-end justify-center px-[1px]"
            @mouseenter="hovered = i"
          >
            <div
              class="bg-primary w-full max-w-6 rounded-t-[4px] transition-opacity"
              :class="hovered != null && hovered !== i ? 'opacity-40' : ''"
              :style="{
                height: p.value > 0 ? `max(2px, ${(p.value / max) * 100}%)` : '0',
              }"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- X axis -->
    <div class="text-muted-foreground mt-2 flex pl-10 text-[10px]" aria-hidden="true">
      <span
        v-for="(p, i) in points"
        :key="p.date"
        class="flex-1 truncate text-center"
        :class="i % labelEvery === 0 ? '' : 'invisible'"
        >{{ dateLabel(p.date) }}</span
      >
    </div>

    <!-- Screen-reader table view -->
    <table class="sr-only">
      <caption>
        {{
          label
        }}
      </caption>
      <thead>
        <tr>
          <th scope="col">Period</th>
          <th scope="col">{{ label }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="p in points" :key="p.date">
          <td>{{ dateLabel(p.date, true) }}</td>
          <td>{{ format(p.value) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
