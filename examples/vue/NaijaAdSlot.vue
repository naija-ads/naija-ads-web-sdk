<!-- Reference Vue 3 wrapper for `naija-ads-web-sdk` (COMMUNITY_SDKS.md) -->
<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { createAds, isNaijaAdsError } from 'naija-ads-web-sdk';
import type { AdMode, AdTheme, BannerLayout, NativeLayout } from 'naija-ads-web-sdk';

const props = withDefaults(
  defineProps<{
    appId: string;
    placementId: string;
    format?: 'banner' | 'native' | 'audio';
    mode?: AdMode;
    bannerLayout?: BannerLayout;
    nativeLayout?: NativeLayout;
    theme?: AdTheme;
  }>(),
  { format: 'banner', mode: 'test', bannerLayout: 'inline', nativeLayout: 'card' },
);

const emit = defineEmits<{
  impression: [impressionId: string];
  noFill: [reason: string];
}>();

const slotRef = ref<HTMLElement | null>(null);
const collapsed = ref(false);
let destroyAd: (() => void) | null = null;

onMounted(async () => {
  if (!slotRef.value) return;
  const ads = createAds({ appId: props.appId, mode: props.mode, theme: props.theme });
  try {
    const ad =
      props.format === 'banner'
        ? await ads.loadBanner(props.placementId, { container: slotRef.value, layout: props.bannerLayout })
        : props.format === 'native'
          ? await ads.loadNative(props.placementId, { container: slotRef.value, layout: props.nativeLayout })
          : await ads.loadAudio(props.placementId, { container: slotRef.value, playbackMode: 'card' });
    ad.on('impression', ({ impressionId }) => emit('impression', impressionId));
    destroyAd = () => ads.destroyAll();
  } catch (err) {
    if (isNaijaAdsError(err) && err.code === 'no_fill') {
      collapsed.value = true;
      emit('noFill', err.reason ?? 'no_campaigns');
    }
  }
});

onUnmounted(() => {
  destroyAd?.();
  destroyAd = null;
});
</script>

<template>
  <div v-if="!collapsed" ref="slotRef" style="width: 100%" />
</template>
