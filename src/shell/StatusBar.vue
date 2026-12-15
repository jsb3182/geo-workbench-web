<script setup lang="ts">
import type {XY} from '../core/geo'
defineProps<{mouse:XY,zoom:number,mode:string,osm:boolean}>()
</script>

<template>
<footer>
  <a v-if="osm" class="osm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
  <span>EPSG:5186</span>
  <span>X {{mouse[0].toFixed(2)}}　 Y {{mouse[1].toFixed(2)}}</span>
  <span>줌 {{zoom.toFixed(1)}}</span>
  <small :data-vworld="mode!=='예제'">{{mode==='예제'?'합성 공간 데이터':'국토교통부 브이월드(V-World)'}}</small>
</footer>
</template>
