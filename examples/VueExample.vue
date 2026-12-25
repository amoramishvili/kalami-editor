<script setup>
import { ref } from "vue";
import { KalamiEditor } from "kalami-editor/vue";
import { callout } from "./callout-plugin.js";

const html = ref("<p>Hello from Vue</p>");
const options = { extraPlugins: [callout] };
</script>

<template>
  <KalamiEditor v-model="html" :options="options" />
  <pre>{{ html }}</pre>
</template>
