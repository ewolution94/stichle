<!--
  The big screen's link opened on a phone: it's laid out for a projector or a shared window and falls
  apart here, so the page says where it belongs and leads back to the table (the user, 2026-12-26).
-->
<script lang="ts">
  import { t } from '../lib/i18n.svelte';

  let { code, onback }: { code: string; onback: () => void } = $props();
  const address = $derived(`${location.host}/${code}/screen`);
</script>

<div class="small">
  <div class="sheet card">
    <span class="label">{t('bigScreen')}</span>
    <b class="code display pressed">{code}</b>
    <h1 class="display">{t('screenSmall')}</h1>
    <p class="hint">{t('screenSmallHint')}</p>
    <span class="url">{address}</span>
    <button class="btn primary block" type="button" onclick={onback}>{t('screenSmallBack')}</button>
  </div>
</div>

<style>
  .small {
    max-width: 440px;
    margin: 14px auto 0;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    padding: 26px 22px 22px;
    text-align: center;
  }
  .code {
    font-size: 52px;
    line-height: 1;
    letter-spacing: 0.08em;
    margin-right: -0.08em;
  }
  h1 {
    margin: 0;
    font-size: 26px;
    line-height: 1.15;
    text-wrap: balance;
  }
  .hint {
    margin: 0;
    color: var(--mute);
    text-wrap: balance;
  }
  .url {
    font: 500 14px/1.4 var(--ewo-mono);
    overflow-wrap: anywhere;
    user-select: all;
  }
</style>
