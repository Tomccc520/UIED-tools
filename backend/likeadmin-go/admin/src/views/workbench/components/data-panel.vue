<!--
/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-04-12
 */
-->
<template>
    <dl class="metric-grid">
        <div v-for="item in metricItems" :key="item.key" class="metric-item">
            <dt>{{ item.label }}</dt>
            <dd class="metric-value">{{ item.value }}</dd>
            <dd class="metric-total">
                <span>{{ item.totalLabel }}</span
                ><strong>{{ item.totalValue }}</strong>
            </dd>
        </div>
    </dl>
</template>

<script lang="ts" setup>
interface MetricItem {
    key: string
    label: string
    value: string
    totalLabel: string
    totalValue: string
}
defineProps<{ metricItems: MetricItem[] }>()
</script>

<style lang="scss" scoped>
.metric-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin: 0;
    padding: 0 0 16px;
    gap: 8px;
}
.metric-item {
    min-width: 0;
    padding: 12px;
    border-radius: 6px;
    background: var(--color-fill-1);
}
dt {
    color: var(--color-text-2);
    font-size: 13px;
}
dd {
    margin: 0;
}
.metric-value {
    margin-top: 8px;
    color: var(--uied-admin-ink);
    font-size: 24px;
    line-height: 1.25;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
}
.metric-total {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
    font-size: 12px;
    color: var(--color-text-3);
}
.metric-total strong {
    color: var(--color-text-2);
    font-weight: 500;
}
@container (min-width: 680px) {
    .metric-grid {
        grid-template-columns: repeat(4, minmax(0, 1fr));
    }
}
@media (max-width: 400px) {
    .metric-item {
        padding: 10px;
    }
    .metric-value {
        font-size: 22px;
    }
}
</style>
