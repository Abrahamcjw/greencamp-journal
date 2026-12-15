<script setup lang="ts">
import { computed } from 'vue'
import { icons, symbolNames, type IconName } from '../ui/icons.ts'

const props = defineProps<{ name: IconName }>()
const shape = computed<readonly [string,string,number?]>(() => icons[props.name])
</script>

<template>
  <svg class="ui-icon" aria-hidden="true" :data-symbol="symbolNames[name]" :viewBox="shape[0]">
    <path fill="currentColor" :transform="shape[2] ? 'translate(0 ' + shape[2] + ') scale(1 -1)' : undefined" :d="shape[1]" />
  </svg>
</template>
