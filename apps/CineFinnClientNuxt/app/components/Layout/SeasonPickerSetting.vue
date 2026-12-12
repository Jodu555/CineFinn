<template>
	<section class="season-layout-setting mb-4" aria-labelledby="seasonLayoutSettingLabel">
		<div class="d-flex align-items-start justify-content-between gap-2">
			<div>
				<h3 id="seasonLayoutSettingLabel" class="h6 mb-1">Season picker design</h3>
				<p class="small text-secondary mb-0">Choose how seasons are displayed on series pages. The preview updates live.</p>
			</div>
			<span class="badge rounded-pill season-layout-setting-badge">Preview</span>
		</div>

		<div class="season-layout-options mt-3" role="radiogroup" aria-label="Season picker design">
			<label
				v-for="option in seasonLayoutOptions"
				:key="option.value"
				class="season-layout-option"
				:class="{ active: seasonPickerLayout === option.value }"
			>
				<input
					@input="(event) => changeSeasonPickerLayout((event.target as any).value as SeasonPickerLayout)"
					class="visually-hidden"
					type="radio"
					name="seasonPickerLayout"
					:value="option.value"
				/>
				<span class="season-layout-option-icon" aria-hidden="true">
					<font-awesome-icon :icon="option.icon" />
				</span>
				<span class="season-layout-option-text">
					<span class="season-layout-option-title">{{ option.title }}</span>
					<span class="season-layout-option-description">{{ option.description }}</span>
				</span>
				<font-awesome-icon
					v-if="seasonPickerLayout === option.value"
					:icon="['fas', 'check-circle']"
					class="season-layout-option-check"
					aria-hidden="true"
				/>
			</label>
		</div>

		<div class="season-layout-preview mt-3">
			<div class="season-layout-preview-head">
				<span class="season-layout-preview-title">
					<font-awesome-icon :icon="['fas', 'eye']" aria-hidden="true" />
					Live preview
				</span>
				<span class="season-layout-preview-layout">{{ activeSeasonLayoutLabel }}</span>
			</div>
			<div class="season-layout-preview-body">
				<SeasonPicker
					v-model="previewSelectedSeason"
					:seasons="previewSeasons"
					:missing-seasons="previewMissingSeasons"
					:layout="seasonPickerLayout"
					:progress-override="previewProgress"
				/>
			</div>
		</div>
	</section>
</template>

<script lang="ts" setup>
import type { Season, SeasonPickerLayout } from '@cinefinn/types';
import SeasonPicker from '~/components/SID/SeasonPicker.vue';

const props = defineProps<{
	updateSettings: () => void;
}>();

type SeasonLayoutOption = {
	value: SeasonPickerLayout;
	title: string;
	description: string;
	icon: ['fas', string];
};

const seasonLayoutOptions: SeasonLayoutOption[] = [
	{ value: 'dropdown', title: 'Dropdown', description: 'Compact dropdown', icon: ['fas', 'chevron-down'] },
	{ value: 'pills', title: 'Pills', description: 'Horizontal rail', icon: ['fas', 'grip-lines'] },
	{ value: 'timeline', title: 'Timeline', description: 'Progress stepper', icon: ['fas', 'timeline'] },
	// { value: 'cards', title: 'Cards', description: 'Grid overview', icon: ['fas', 'table-cells-large'] },
];

const authStore = useAuthStore();

const changeSeasonPickerLayout = (value: SeasonPickerLayout) => {
	authStore.user.settings.seasonPicker.value = value;
	props.updateSettings();
};

const seasonPickerLayout = computed(() => authStore.user.settings?.seasonPicker?.value || 'timeline');

const activeSeasonLayoutLabel = computed(() => seasonLayoutOptions.find((option) => option.value === seasonPickerLayout.value)?.title ?? '');

// Mock Data to preview, how it would look
const previewSeasons: Season[] = [
	{ UUID: 'preview-season-1', serie_UUID: 'preview-series', season_IDX: 1, episodes: 15 },
	{ UUID: 'preview-season-2', serie_UUID: 'preview-series', season_IDX: 2, episodes: 12 },
	{ UUID: 'preview-season-3', serie_UUID: 'preview-series', season_IDX: 3, episodes: 25 },
];

const previewMissingSeasons = [{ season: 4, episodeCount: 5 }];

const previewProgress: Record<string, number> = {
	'preview-season-1': 100,
	'preview-season-2': 64,
	'preview-season-3': 25,
};

const previewSelectedSeason = ref('preview-season-2');
</script>

<style scoped>
.season-layout-setting {
	padding: 0.9rem;
	border: 1px solid rgba(255, 255, 255, 0.09);
	border-radius: 1rem;
	background: linear-gradient(145deg, rgba(255, 255, 255, 0.055), rgba(255, 255, 255, 0.015));
}

.season-layout-setting-badge {
	border: 1px solid rgba(var(--bs-primary-rgb), 0.45);
	background: rgba(var(--bs-primary-rgb), 0.18);
	color: var(--bs-primary-text-emphasis);
	font-size: 0.6rem;
	font-weight: 700;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}

.season-layout-options {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 0.5rem;
}

.season-layout-option {
	position: relative;
	display: flex;
	align-items: center;
	gap: 0.55rem;
	min-width: 0;
	margin: 0;
	padding: 0.55rem 0.65rem;
	border: 1px solid rgba(255, 255, 255, 0.09);
	border-radius: 0.7rem;
	background: rgba(255, 255, 255, 0.035);
	color: rgba(255, 255, 255, 0.65);
	cursor: pointer;
	transition:
		background 0.2s ease,
		border-color 0.2s ease,
		color 0.2s ease,
		transform 0.2s ease,
		box-shadow 0.2s ease;
}

.season-layout-option:hover {
	border-color: rgba(255, 255, 255, 0.2);
	background: rgba(255, 255, 255, 0.07);
	color: #fff;
	transform: translateY(-1px);
}

.season-layout-option.active {
	border-color: rgba(var(--bs-primary-rgb), 0.8);
	color: #fff;
	box-shadow:
		0 0.4rem 1.1rem rgba(0, 0, 0, 0.28),
		inset 0 0 0 1px rgba(var(--bs-primary-rgb), 0.2);
}

.season-layout-option:has(input:focus-visible) {
	outline: 2px solid rgba(var(--bs-primary-rgb), 0.9);
	outline-offset: 2px;
}

.season-layout-option-icon {
	display: grid;
	place-items: center;
	width: 1.85rem;
	height: 1.85rem;
	flex: 0 0 1.85rem;
	border-radius: 0.55rem;
	background: rgba(255, 255, 255, 0.06);
	color: rgba(255, 255, 255, 0.7);
	font-size: 0.8rem;
}

.season-layout-option.active .season-layout-option-icon {
	background: rgba(var(--bs-primary-rgb), 0.32);
	color: #fff;
}

.season-layout-option-text {
	display: flex;
	flex-direction: column;
	min-width: 0;
	line-height: 1.15;
}

.season-layout-option-title {
	overflow: hidden;
	font-size: 0.8rem;
	font-weight: 700;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.season-layout-option-description {
	margin-top: 0.12rem;
	overflow: hidden;
	color: inherit;
	font-size: 0.65rem;
	opacity: 0.55;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.season-layout-option.active .season-layout-option-description {
	opacity: 0.75;
}

.season-layout-option-check {
	margin-left: auto;
	flex: 0 0 auto;
	color: var(--bs-primary-text-emphasis);
	font-size: 0.8rem;
}

.season-layout-preview {
	overflow: hidden;
	border: 1px solid rgba(255, 255, 255, 0.08);
	border-radius: 0.85rem;
	background: var(--bs-body-bg);
}

.season-layout-preview-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
	padding: 0.5rem 0.75rem;
	border-bottom: 1px solid rgba(255, 255, 255, 0.07);
	background: rgba(255, 255, 255, 0.035);
}

.season-layout-preview-title {
	display: inline-flex;
	align-items: center;
	gap: 0.4rem;
	color: rgba(255, 255, 255, 0.58);
	font-size: 0.66rem;
	font-weight: 700;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}

.season-layout-preview-layout {
	color: rgba(255, 255, 255, 0.4);
	font-size: 0.68rem;
	font-weight: 600;
}

.season-layout-preview-body {
	padding: 0.85rem 0.75rem 0.9rem;
	background: var(--bs-body-bg);
}

.season-layout-preview-body :deep(.season-picker) {
	margin-bottom: 0 !important;
}

@media (max-width: 575.98px) {
	.season-layout-setting {
		padding: 0.75rem;
	}

	.season-layout-option {
		padding: 0.5rem 0.55rem;
	}

	.season-layout-option-check {
		display: none;
	}

	.season-layout-preview-body {
		padding-inline: 0.6rem;
	}
}
</style>
